import initSqlJs from 'sql.js/dist/sql-wasm-inline.js';
import type { Database as SqlJsDatabase, SqlValue } from 'sql.js';
import { SQLITE_SCHEMA_STATEMENTS } from './schema';

export type BindValue = string | number | Uint8Array | null;

export interface AppDatabase {
  getFirstAsync<T = Record<string, unknown>>(
    sql: string,
    params?: unknown[]
  ): Promise<T | null>;
  getAllAsync<T = Record<string, unknown>>(
    sql: string,
    params?: unknown[]
  ): Promise<T[]>;
  runAsync(
    sql: string,
    params?: unknown[]
  ): Promise<{ changes: number; lastInsertRowId: number }>;
  execAsync(sql: string): Promise<void>;
  withTransactionAsync(fn: () => Promise<void>): Promise<void>;
}

const IDB_NAME = 'smartgst_sqlite_store';
const IDB_STORE = 'databases';
const IDB_KEY = 'smartgst_v1';

let dbInstance: AppDatabase | null = null;
let initPromise: Promise<AppDatabase> | null = null;
let rawDbRef: SqlJsDatabase | null = null;
let persistTimer: ReturnType<typeof setTimeout> | null = null;

function sanitizeParam(val: unknown): SqlValue {
  if (val === undefined || val === null) return null;
  if (typeof val === 'boolean') return val ? 1 : 0;
  if (val instanceof Date) return val.toISOString();
  if (typeof val === 'number' || typeof val === 'string' || val instanceof Uint8Array) {
    return val;
  }
  return String(val);
}

function openIdb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const idb = req.result;
        if (!idb.objectStoreNames.contains(IDB_STORE)) {
          idb.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function loadPersistedBytes(): Promise<Uint8Array | null> {
  const idb = await openIdb();
  if (!idb) return null;
  return new Promise((resolve) => {
    try {
      const tx = idb.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(IDB_KEY);
      req.onsuccess = () => {
        const val = req.result;
        if (val instanceof Uint8Array) resolve(val);
        else if (val instanceof ArrayBuffer) resolve(new Uint8Array(val));
        else resolve(null);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function savePersistedBytes(bytes: Uint8Array): Promise<void> {
  const idb = await openIdb();
  if (!idb) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = idb.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(bytes, IDB_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

function schedulePersist(): void {
  if (!rawDbRef || typeof indexedDB === 'undefined') return;
  if (persistTimer) clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    persistTimer = null;
    if (rawDbRef) {
      const snapshot = rawDbRef.export();
      savePersistedBytes(snapshot).catch(() => {});
    }
  }, 150);
}

export async function flushDatabasePersistence(): Promise<void> {
  if (persistTimer) {
    clearTimeout(persistTimer);
    persistTimer = null;
  }
  if (rawDbRef && typeof indexedDB !== 'undefined') {
    await savePersistedBytes(rawDbRef.export());
  }
}

class WebSqliteDatabase implements AppDatabase {
  private raw: SqlJsDatabase;
  private txDepth = 0;
  private txQueue: Promise<unknown> = Promise.resolve();

  constructor(raw: SqlJsDatabase) {
    this.raw = raw;
  }

  async getFirstAsync<T = Record<string, unknown>>(
    sql: string,
    params: unknown[] = []
  ): Promise<T | null> {
    const stmt = this.raw.prepare(sql);
    try {
      if (params.length > 0) {
        stmt.bind(params.map(sanitizeParam));
      }
      if (!stmt.step()) return null;
      return stmt.getAsObject() as unknown as T;
    } finally {
      stmt.free();
    }
  }

  async getAllAsync<T = Record<string, unknown>>(
    sql: string,
    params: unknown[] = []
  ): Promise<T[]> {
    const stmt = this.raw.prepare(sql);
    const rows: T[] = [];
    try {
      if (params.length > 0) {
        stmt.bind(params.map(sanitizeParam));
      }
      while (stmt.step()) {
        rows.push(stmt.getAsObject() as unknown as T);
      }
      return rows;
    } finally {
      stmt.free();
    }
  }

  async runAsync(
    sql: string,
    params: unknown[] = []
  ): Promise<{ changes: number; lastInsertRowId: number }> {
    const stmt = this.raw.prepare(sql);
    try {
      if (params.length > 0) {
        stmt.bind(params.map(sanitizeParam));
      }
      stmt.step();
    } finally {
      stmt.free();
    }
    const changes = this.raw.getRowsModified();
    let lastInsertRowId = 0;
    const rowIdStmt = this.raw.prepare('SELECT last_insert_rowid() as id');
    try {
      if (rowIdStmt.step()) {
        const obj = rowIdStmt.getAsObject() as { id?: number };
        lastInsertRowId = Number(obj?.id ?? 0);
      }
    } finally {
      rowIdStmt.free();
    }
    if (this.txDepth === 0) {
      schedulePersist();
    }
    return { changes, lastInsertRowId };
  }

  async execAsync(sql: string): Promise<void> {
    this.raw.exec(sql);
    if (this.txDepth === 0) {
      schedulePersist();
    }
  }

  async withTransactionAsync(fn: () => Promise<void>): Promise<void> {
    if (this.txDepth > 0) {
      const sp = `sp_${this.txDepth}`;
      this.txDepth++;
      this.raw.exec(`SAVEPOINT ${sp};`);
      try {
        await fn();
        this.raw.exec(`RELEASE SAVEPOINT ${sp};`);
      } catch (err) {
        try {
          this.raw.exec(`ROLLBACK TO SAVEPOINT ${sp};`);
          this.raw.exec(`RELEASE SAVEPOINT ${sp};`);
        } catch {
          // Ignore rollback cleanup errors
        }
        throw err;
      } finally {
        this.txDepth--;
      }
      return;
    }

    const runExclusive = async () => {
      this.txDepth++;
      this.raw.exec('BEGIN TRANSACTION;');
      try {
        await fn();
        this.raw.exec('COMMIT;');
        schedulePersist();
      } catch (err) {
        try {
          this.raw.exec('ROLLBACK;');
        } catch {
          // Ignore rollback cleanup errors
        }
        throw err;
      } finally {
        this.txDepth--;
      }
    };

    const next = this.txQueue.then(runExclusive, runExclusive);
    this.txQueue = next.catch(() => {});
    await next;
  }
}

export async function getDatabase(): Promise<AppDatabase> {
  if (dbInstance) return dbInstance;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const SQL = await initSqlJs();
    const savedBytes = await loadPersistedBytes();
    const raw = savedBytes ? new SQL.Database(savedBytes) : new SQL.Database();
    rawDbRef = raw;
    const db = new WebSqliteDatabase(raw);

    await db.execAsync('PRAGMA foreign_keys = ON;');
    for (const stmt of SQLITE_SCHEMA_STATEMENTS) {
      await db.execAsync(stmt);
    }

    const invoiceCols = await db.getAllAsync<{ name: string }>(
      "PRAGMA table_info('invoices')"
    );
    const colNames = new Set(invoiceCols.map((c) => c.name));
    const missingInvoiceCols: [string, string][] = [
      ['delivery_mode', "TEXT NOT NULL DEFAULT ''"],
      ['vehicle_number', "TEXT NOT NULL DEFAULT ''"],
      ['eway_bill_number', "TEXT NOT NULL DEFAULT ''"],
      ['customer_pan', "TEXT NOT NULL DEFAULT ''"],
      ['consignee_same_as_buyer', 'INTEGER NOT NULL DEFAULT 1'],
      ['consignee_name', "TEXT NOT NULL DEFAULT ''"],
      ['consignee_address', "TEXT NOT NULL DEFAULT ''"],
      ['consignee_phone', "TEXT NOT NULL DEFAULT ''"],
      ['consignee_gstin', "TEXT NOT NULL DEFAULT ''"],
      ['consignee_state', "TEXT NOT NULL DEFAULT ''"],
      ['consignee_state_code', "TEXT NOT NULL DEFAULT ''"],
    ];
    for (const [col, def] of missingInvoiceCols) {
      if (!colNames.has(col)) {
        await db.execAsync(`ALTER TABLE invoices ADD COLUMN ${col} ${def};`);
      }
    }

    const khataCols = await db.getAllAsync<{ name: string }>(
      "PRAGMA table_info('khata_entries')"
    );
    const khataNames = new Set(khataCols.map((c) => c.name));
    const missingKhataCols: [string, string][] = [
      ['party_address', "TEXT NOT NULL DEFAULT ''"],
      ['product_id', 'TEXT'],
      ['product_name', "TEXT NOT NULL DEFAULT ''"],
      ['quantity', 'REAL NOT NULL DEFAULT 1'],
      ['unit', "TEXT NOT NULL DEFAULT 'PCS'"],
      ['rate', 'REAL NOT NULL DEFAULT 0'],
    ];
    for (const [col, def] of missingKhataCols) {
      if (!khataNames.has(col)) {
        await db.execAsync(`ALTER TABLE khata_entries ADD COLUMN ${col} ${def};`);
      }
    }

    if (typeof window !== 'undefined') {
      window.addEventListener('pagehide', () => {
        void flushDatabasePersistence();
      });
      if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'hidden') {
            void flushDatabasePersistence();
          }
        });
      }
    }

    dbInstance = db;
    return db;
  })();

  return initPromise;
}

export async function runInTransaction<T>(
  fn: (db: AppDatabase) => Promise<T>
): Promise<T> {
  const db = await getDatabase();
  let result!: T;
  await db.withTransactionAsync(async () => {
    result = await fn(db);
  });
  return result;
}
