import { z } from 'zod';
import type { Db } from '../db/pool.js';
import { AppError, notFound } from './errors.js';
import { decodeCursor, toPage, type Page } from './pagination.js';

export const productInput = z.strictObject({
  sku: z
    .string()
    .trim()
    .regex(/^[A-Z0-9-]{2,40}$/, 'Use letras maiúsculas, números e hífen'),
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(500).default(''),
  priceCents: z.number().int().min(100).max(5_000_000),
  /** Cafés que vêm no produto: o comprador escolhe a moagem de cada um. */
  coffees: z
    .array(z.string().trim().min(2).max(60))
    .max(8)
    .refine((names) => new Set(names).size === names.length, 'Café repetido')
    .default([]),
  active: z.boolean().default(true),
});

export type ProductInput = z.infer<typeof productInput>;

export interface Product extends ProductInput {
  id: string;
}

const COLUMNS = `id, sku, name, description, price_cents AS "priceCents", coffees, active`;

export async function listProducts(
  db: Db,
  options: { limit: number; cursor?: string; includeInactive?: boolean },
): Promise<Page<Product>> {
  const [at, id] = decodeCursor(options.cursor);
  const result = await db.query<Product & { cursor_at: string }>(
    `SELECT ${COLUMNS}, created_at::text AS cursor_at FROM products
     WHERE (active OR $1)
       AND ($2::timestamptz IS NULL OR (created_at, id) < ($2::timestamptz, $3::uuid))
     ORDER BY created_at DESC, id DESC LIMIT $4`,
    [options.includeInactive ?? false, at, id, options.limit + 1],
  );
  const { rows, nextCursor } = toPage(result.rows, options.limit);
  return { items: rows.map(({ cursor_at: _, ...product }) => product), nextCursor };
}

export async function getActiveProduct(db: Db, id: string): Promise<Product> {
  const { rows } = await db.query<Product>(
    `SELECT ${COLUMNS} FROM products WHERE id = $1 AND active`,
    [id],
  );
  if (!rows[0]) throw notFound('Produto');
  return rows[0];
}

const values = (p: ProductInput) => [
  p.sku,
  p.name,
  p.description,
  p.priceCents,
  p.coffees,
  p.active,
];

function rethrowDuplicateSku(error: unknown): never {
  if ((error as { code?: string }).code === '23505') {
    throw new AppError(409, 'duplicate_sku', 'Já existe um produto com este SKU');
  }
  throw error;
}

export async function createProduct(db: Db, input: ProductInput): Promise<Product> {
  const { rows } = await db
    .query<Product>(
      `INSERT INTO products (sku, name, description, price_cents, coffees, active)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING ${COLUMNS}`,
      values(input),
    )
    .catch(rethrowDuplicateSku);
  return rows[0]!;
}

export async function updateProduct(db: Db, id: string, input: ProductInput): Promise<Product> {
  const { rows } = await db
    .query<Product>(
      `UPDATE products SET sku = $1, name = $2, description = $3, price_cents = $4,
         coffees = $5, active = $6, updated_at = now() WHERE id = $7 RETURNING ${COLUMNS}`,
      [...values(input), id],
    )
    .catch(rethrowDuplicateSku);
  if (!rows[0]) throw notFound('Produto');
  return rows[0];
}
