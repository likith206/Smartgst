import { getDatabase, runInTransaction } from '../database';
import { InventoryTransaction, Product, TaxMode } from '../../types/models';
import { generateId } from '../../utils/id';
import { nowISO } from '../../utils/dateUtils';
import { round2 } from '../../utils/gstCalculator';

interface ProductRow {
  id: string;
  business_id: string;
  name: string;
  product_code: string;
  hsn_code: string;
  gst_rate: number;
  purchase_price: number;
  selling_price: number;
  stock_quantity: number;
  low_stock_threshold: number;
  unit: string;
  tax_mode: TaxMode;
  sync_id: string;
  sync_status: 'pending' | 'synced' | 'error';
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
}

function mapProduct(row: ProductRow): Product {
  return {
    id: row.id,
    businessId: row.business_id,
    name: row.name,
    productCode: row.product_code,
    hsnCode: row.hsn_code,
    gstRate: row.gst_rate,
    purchasePrice: row.purchase_price,
    sellingPrice: row.selling_price,
    stockQuantity: row.stock_quantity,
    lowStockThreshold: row.low_stock_threshold,
    unit: row.unit,
    taxMode: row.tax_mode,
    syncId: row.sync_id,
    syncStatus: row.sync_status,
    deletedAt: row.deleted_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export interface ProductInput {
  name: string;
  productCode?: string;
  hsnCode?: string;
  gstRate: number;
  purchasePrice: number;
  sellingPrice: number;
  stockQuantity: number;
  lowStockThreshold?: number;
  unit: string;
  taxMode?: TaxMode;
}

export async function listProducts(
  businessId: string,
  search = '',
  lowStockOnly = false
): Promise<Product[]> {
  const db = await getDatabase();
  const q = search.trim().toLowerCase();

  const rows = await db.getAllAsync<ProductRow>(
    `SELECT * FROM products
     WHERE business_id = ? AND deleted_at IS NULL
       AND (? = '' OR LOWER(name) LIKE ? OR LOWER(product_code) LIKE ? OR LOWER(hsn_code) LIKE ?)
       AND (? = 0 OR stock_quantity <= low_stock_threshold)
     ORDER BY name COLLATE NOCASE ASC`,
    [businessId, q, `%${q}%`, `%${q}%`, `%${q}%`, lowStockOnly ? 1 : 0]
  );

  return rows.map(mapProduct);
}

export async function getProductById(
  businessId: string,
  id: string
): Promise<Product | null> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<ProductRow>(
    'SELECT * FROM products WHERE id = ? AND business_id = ? AND deleted_at IS NULL',
    [id, businessId]
  );
  return row ? mapProduct(row) : null;
}

export async function getLowStockProducts(businessId: string): Promise<Product[]> {
  return listProducts(businessId, '', true);
}

export async function createProduct(
  businessId: string,
  input: ProductInput
): Promise<Product> {
  const id = generateId();
  const syncId = generateId();
  const now = nowISO();
  const stockQty = Math.max(0, Number(input.stockQuantity) || 0);

  return runInTransaction(async (db) => {
    await db.runAsync(
      `INSERT INTO products (
        id, business_id, name, product_code, hsn_code, gst_rate,
        purchase_price, selling_price, stock_quantity, low_stock_threshold,
        unit, tax_mode, sync_id, sync_status, deleted_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', NULL, ?, ?)`,
      [
        id,
        businessId,
        input.name.trim(),
        (input.productCode ?? '').trim().toUpperCase(),
        (input.hsnCode ?? '').trim(),
        round2(Number(input.gstRate) || 0),
        round2(Number(input.purchasePrice) || 0),
        round2(Number(input.sellingPrice) || 0),
        stockQty,
        Math.max(0, Number(input.lowStockThreshold ?? 5)),
        (input.unit || 'PCS').trim().toUpperCase(),
        input.taxMode ?? 'exclusive',
        syncId,
        now,
        now,
      ]
    );

    if (stockQty > 0) {
      await db.runAsync(
        `INSERT INTO inventory_transactions (
          id, business_id, product_id, invoice_id, transaction_type,
          quantity_change, balance_after, notes, sync_id, sync_status, created_at
        ) VALUES (?, ?, ?, NULL, 'opening', ?, ?, 'Opening stock', ?, 'pending', ?)`,
        [generateId(), businessId, id, stockQty, stockQty, generateId(), now]
      );
    }

    const row = await db.getFirstAsync<ProductRow>(
      'SELECT * FROM products WHERE id = ?',
      [id]
    );
    return mapProduct(row!);
  });
}

export async function updateProduct(
  businessId: string,
  id: string,
  input: ProductInput
): Promise<Product> {
  const now = nowISO();

  return runInTransaction(async (db) => {
    const existing = await db.getFirstAsync<ProductRow>(
      'SELECT * FROM products WHERE id = ? AND business_id = ? AND deleted_at IS NULL',
      [id, businessId]
    );
    if (!existing) throw new Error('Product not found.');

    const nextStock = Math.max(0, Number(input.stockQuantity) || 0);
    const delta = nextStock - existing.stock_quantity;

    await db.runAsync(
      `UPDATE products SET
        name = ?,
        product_code = ?,
        hsn_code = ?,
        gst_rate = ?,
        purchase_price = ?,
        selling_price = ?,
        stock_quantity = ?,
        low_stock_threshold = ?,
        unit = ?,
        tax_mode = ?,
        sync_status = 'pending',
        updated_at = ?
      WHERE id = ? AND business_id = ?`,
      [
        input.name.trim(),
        (input.productCode ?? '').trim().toUpperCase(),
        (input.hsnCode ?? '').trim(),
        round2(Number(input.gstRate) || 0),
        round2(Number(input.purchasePrice) || 0),
        round2(Number(input.sellingPrice) || 0),
        nextStock,
        Math.max(0, Number(input.lowStockThreshold ?? existing.low_stock_threshold)),
        (input.unit || 'PCS').trim().toUpperCase(),
        input.taxMode ?? existing.tax_mode,
        now,
        id,
        businessId,
      ]
    );

    if (Math.abs(delta) > 0.0001) {
      await db.runAsync(
        `INSERT INTO inventory_transactions (
          id, business_id, product_id, invoice_id, transaction_type,
          quantity_change, balance_after, notes, sync_id, sync_status, created_at
        ) VALUES (?, ?, ?, NULL, 'adjustment', ?, ?, 'Manual stock update', ?, 'pending', ?)`,
        [
          generateId(),
          existing.business_id,
          id,
          delta,
          nextStock,
          generateId(),
          now,
        ]
      );
    }

    const updated = await db.getFirstAsync<ProductRow>(
      'SELECT * FROM products WHERE id = ?',
      [id]
    );
    return mapProduct(updated!);
  });
}

export async function recordProductReturn(
  businessId: string,
  productId: string,
  quantity: number,
  invoiceId: string | null = null,
  notes = 'Customer sales return'
): Promise<Product> {
  const qty = Math.max(0, Number(quantity) || 0);
  if (qty <= 0) throw new Error('Return quantity must be greater than zero.');
  const now = nowISO();

  return runInTransaction(async (db) => {
    const existing = await db.getFirstAsync<ProductRow>(
      'SELECT * FROM products WHERE id = ? AND business_id = ?',
      [productId, businessId]
    );
    if (!existing) throw new Error('Product not found.');

    const nextStock = existing.stock_quantity + qty;
    await db.runAsync(
      "UPDATE products SET stock_quantity = ?, sync_status = 'pending', updated_at = ? WHERE id = ?",
      [nextStock, now, productId]
    );

    await db.runAsync(
      `INSERT INTO inventory_transactions (
        id, business_id, product_id, invoice_id, transaction_type,
        quantity_change, balance_after, notes, sync_id, sync_status, created_at
      ) VALUES (?, ?, ?, ?, 'return', ?, ?, ?, ?, 'pending', ?)`,
      [generateId(), businessId, productId, invoiceId, qty, nextStock, notes, generateId(), now]
    );

    const updated = await db.getFirstAsync<ProductRow>(
      'SELECT * FROM products WHERE id = ?',
      [productId]
    );
    return mapProduct(updated!);
  });
}

export async function deleteProduct(
  businessId: string,
  id: string
): Promise<void> {
  const db = await getDatabase();
  const now = nowISO();
  await db.runAsync(
    "UPDATE products SET deleted_at = ?, sync_status = 'pending', updated_at = ? WHERE id = ? AND business_id = ?",
    [now, now, id, businessId]
  );
}

export async function getInventoryTransactions(
  businessId: string,
  productId: string
): Promise<InventoryTransaction[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<any>(
    `SELECT * FROM inventory_transactions
     WHERE product_id = ? AND business_id = ?
     ORDER BY created_at DESC LIMIT 50`,
    [productId, businessId]
  );

  return rows.map((r) => ({
    id: r.id,
    businessId: r.business_id,
    productId: r.product_id,
    invoiceId: r.invoice_id,
    transactionType: r.transaction_type,
    quantityChange: r.quantity_change,
    balanceAfter: r.balance_after,
    notes: r.notes,
    syncId: r.sync_id,
    syncStatus: r.sync_status,
    createdAt: r.created_at,
  }));
}
