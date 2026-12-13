import * as SQLite from 'expo-sqlite';
import { SQLITE_SCHEMA_STATEMENTS } from './schema';

let dbInstance: SQLite.SQLiteDatabase | null = null;
let initPromise: Promise<SQLite.SQLiteDatabase> | null = null;

export async function getDatabase(): Promise<SQLite.SQLiteDatabase> {
  if (dbInstance) return dbInstance;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const db = await SQLite.openDatabaseAsync('smartgst.db');
    await db.execAsync('PRAGMA journal_mode = WAL;');
    await db.execAsync('PRAGMA foreign_keys = ON;');
    for (const stmt of SQLITE_SCHEMA_STATEMENTS) {
      await db.execAsync(stmt);
    }
    // Safe migrations for existing local SQLite databases
    const invoiceCols = await db.getAllAsync<{ name: string }>(
      "PRAGMA table_info('invoices')"
    );
    const colNames = new Set(invoiceCols.map((c) => c.name));
    if (!colNames.has('delivery_mode')) {
      await db.execAsync(
        "ALTER TABLE invoices ADD COLUMN delivery_mode TEXT NOT NULL DEFAULT '';"
      );
    }
    if (!colNames.has('vehicle_number')) {
      await db.execAsync(
        "ALTER TABLE invoices ADD COLUMN vehicle_number TEXT NOT NULL DEFAULT '';"
      );
    }
    if (!colNames.has('eway_bill_number')) {
      await db.execAsync(
        "ALTER TABLE invoices ADD COLUMN eway_bill_number TEXT NOT NULL DEFAULT '';"
      );
    }
    if (!colNames.has('customer_pan')) {
      await db.execAsync(
        "ALTER TABLE invoices ADD COLUMN customer_pan TEXT NOT NULL DEFAULT '';"
      );
    }
    if (!colNames.has('consignee_same_as_buyer')) {
      await db.execAsync(
        'ALTER TABLE invoices ADD COLUMN consignee_same_as_buyer INTEGER NOT NULL DEFAULT 1;'
      );
    }
    if (!colNames.has('consignee_name')) {
      await db.execAsync(
        "ALTER TABLE invoices ADD COLUMN consignee_name TEXT NOT NULL DEFAULT '';"
      );
    }
    if (!colNames.has('consignee_address')) {
      await db.execAsync(
        "ALTER TABLE invoices ADD COLUMN consignee_address TEXT NOT NULL DEFAULT '';"
      );
    }
    if (!colNames.has('consignee_phone')) {
      await db.execAsync(
        "ALTER TABLE invoices ADD COLUMN consignee_phone TEXT NOT NULL DEFAULT '';"
      );
    }
    if (!colNames.has('consignee_gstin')) {
      await db.execAsync(
        "ALTER TABLE invoices ADD COLUMN consignee_gstin TEXT NOT NULL DEFAULT '';"
      );
    }
    if (!colNames.has('consignee_state')) {
      await db.execAsync(
        "ALTER TABLE invoices ADD COLUMN consignee_state TEXT NOT NULL DEFAULT '';"
      );
    }
    if (!colNames.has('consignee_state_code')) {
      await db.execAsync(
        "ALTER TABLE invoices ADD COLUMN consignee_state_code TEXT NOT NULL DEFAULT '';"
      );
    }

    const khataCols = await db.getAllAsync<{ name: string }>(
      "PRAGMA table_info('khata_entries')"
    );
    const khataNames = new Set(khataCols.map((c) => c.name));
    if (!khataNames.has('party_address')) {
      await db.execAsync(
        "ALTER TABLE khata_entries ADD COLUMN party_address TEXT NOT NULL DEFAULT '';"
      );
    }
    if (!khataNames.has('product_id')) {
      await db.execAsync('ALTER TABLE khata_entries ADD COLUMN product_id TEXT;');
    }
    if (!khataNames.has('product_name')) {
      await db.execAsync(
        "ALTER TABLE khata_entries ADD COLUMN product_name TEXT NOT NULL DEFAULT '';"
      );
    }
    if (!khataNames.has('quantity')) {
      await db.execAsync(
        'ALTER TABLE khata_entries ADD COLUMN quantity REAL NOT NULL DEFAULT 1;'
      );
    }
    if (!khataNames.has('unit')) {
      await db.execAsync(
        "ALTER TABLE khata_entries ADD COLUMN unit TEXT NOT NULL DEFAULT 'PCS';"
      );
    }
    if (!khataNames.has('rate')) {
      await db.execAsync(
        'ALTER TABLE khata_entries ADD COLUMN rate REAL NOT NULL DEFAULT 0;'
      );
    }
    dbInstance = db;
    return db;
  })();

  return initPromise;
}

export async function runInTransaction<T>(
  fn: (db: SQLite.SQLiteDatabase) => Promise<T>
): Promise<T> {
  const db = await getDatabase();
  let result!: T;
  await db.withTransactionAsync(async () => {
    result = await fn(db);
  });
  return result;
}