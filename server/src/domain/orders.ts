import { createHash } from 'node:crypto';
import { z } from 'zod';
import { transaction, type Db, type Queryable } from '../db/pool.js';
import { enqueue } from '../messaging/outbox.js';
import { AppError, notFound } from './errors.js';
import { decodeCursor, toPage, type Page } from './pagination.js';
import type { PaymentStatus } from './payment-status.js';

/** Limite por transação Pix informado na documentação da Pagsmile (R$ 50.000,00). */
const MAX_TOTAL_CENTS = 5_000_000;

export const orderStatus = z.enum(['awaiting_payment', 'paid', 'refunded']);
export type OrderStatus = z.infer<typeof orderStatus>;

export const grind = z.enum(['whole', 'fine', 'medium', 'coarse']);
export type Grind = z.infer<typeof grind>;

// strictObject: um campo a mais, como um preço enviado pelo navegador, é recusado.
export const orderInput = z.strictObject({
  customer: z.strictObject({
    name: z
      .string()
      .trim()
      .min(3)
      .max(100)
      .regex(/^[\p{L}\p{M}' .-]+$/u, 'Use só letras no nome'),
    email: z.email().max(200),
  }),
  items: z
    .array(
      z.strictObject({
        productId: z.uuid(),
        quantity: z.number().int().min(1).max(99),
        /** Uma moagem para cada café do produto, na ordem em que ele os lista. */
        grinds: z.array(grind).max(8).default([]),
      }),
    )
    .min(1)
    .max(50)
    .refine((items) => new Set(items.map(lineKey)).size === items.length, {
      message: 'Produto repetido: some as quantidades em um único item',
    }),
  /** Total mostrado ao comprador. Nunca é usado no cálculo, só comparado com ele. */
  expectedTotalCents: z.number().int().positive(),
});
/** O mesmo produto em duas moagens são duas linhas do pedido. */
function lineKey(item: { productId: string; grinds: Grind[] }) {
  return `${item.productId}:${item.grinds.join()}`;
}

export type OrderInput = z.infer<typeof orderInput>;

export interface OrderSummary {
  id: string;
  customerName: string;
  customerEmail: string;
  status: OrderStatus;
  totalCents: number;
  currency: string;
  createdAt: Date;
}

export interface OrderDetail extends OrderSummary {
  items: {
    productId: string;
    name: string;
    coffees: { name: string; grind: Grind }[];
    unitPriceCents: number;
    quantity: number;
  }[];
  payments: {
    id: string;
    status: PaymentStatus;
    amountCents: number;
    qrCode: string | null;
    payUrl: string | null;
    createdAt: Date;
  }[];
  history: {
    type: string;
    fromStatus: string | null;
    toStatus: string | null;
    source: string;
    createdAt: Date;
  }[];
}

const SUMMARY = `id, customer_name AS "customerName", customer_email AS "customerEmail", status,
  total_cents AS "totalCents", currency, created_at AS "createdAt"`;

export interface OrderEvent {
  orderId: string;
  paymentId?: string;
  type: string;
  from?: string | null;
  to?: string;
  source: string;
  correlationId: string;
}

const MESSAGES = {
  awaiting_payment: 'order.created',
  paid: 'order.paid',
  refunded: 'order.refunded',
} as const satisfies Record<OrderStatus, string>;

/** Toda mudança de situação do pedido passa por aqui, e por isso também sai para a fila. */
export async function recordEvent(db: Queryable, e: OrderEvent): Promise<void> {
  await db.query(
    `INSERT INTO order_events
       (order_id, payment_id, type, from_status, to_status, source, correlation_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [e.orderId, e.paymentId, e.type, e.from, e.to, e.source, e.correlationId],
  );
  if (e.type === 'order_status') {
    await enqueue(db, {
      type: MESSAGES[e.to as OrderStatus],
      orderId: e.orderId,
      correlationId: e.correlationId,
    });
  }
}

function hashRequest(input: OrderInput): string {
  const items = [...input.items].sort((a, b) => lineKey(a).localeCompare(lineKey(b)));
  const canonical = [
    input.customer.name,
    input.customer.email,
    items.map((i) => [i.productId, i.quantity, i.grinds]),
    input.expectedTotalCents,
  ];
  return createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
}

async function findByKey(db: Queryable, key: string, hash: string): Promise<string | null> {
  const { rows } = await db.query<{ id: string; request_hash: string }>(
    'SELECT id, request_hash FROM orders WHERE idempotency_key = $1',
    [key],
  );
  if (!rows[0]) return null;
  if (rows[0].request_hash !== hash) {
    throw new AppError(
      409,
      'idempotency_key_reused',
      'Esta Idempotency-Key já foi usada com outro pedido',
    );
  }
  return rows[0].id;
}

/** Cria o pedido uma única vez por chave. Repetir a mesma requisição devolve o mesmo pedido. */
export async function createOrder(
  db: Db,
  key: string,
  input: OrderInput,
  correlationId: string,
): Promise<{ id: string; created: boolean }> {
  const hash = hashRequest(input);
  // Antes de olhar preços: uma repetição vale mesmo que o produto tenha mudado depois.
  const existing = await findByKey(db, key, hash);
  if (existing) return { id: existing, created: false };

  return transaction(db, async (tx) => {
    const { rows: products } = await tx.query<{
      id: string;
      name: string;
      price_cents: number;
      coffees: string[];
    }>(
      'SELECT id, name, price_cents, coffees FROM products WHERE id = ANY($1::uuid[]) AND active',
      [input.items.map((i) => i.productId)],
    );
    const byId = new Map(products.map((p) => [p.id, p]));
    const items = input.items.map(({ productId, quantity, grinds }) => {
      const product = byId.get(productId);
      if (!product) {
        throw new AppError(422, 'product_unavailable', 'Um dos produtos não está disponível');
      }
      if (product.coffees.length !== grinds.length) {
        throw new AppError(
          422,
          'invalid_grind',
          product.coffees.length
            ? `Escolha a moagem de ${product.name}`
            : `${product.name} não tem opção de moagem`,
        );
      }
      return { product, quantity, grinds };
    });

    const total = items.reduce((sum, i) => sum + i.product.price_cents * i.quantity, 0);
    if (total !== input.expectedTotalCents) {
      throw new AppError(
        409,
        'total_mismatch',
        'O total enviado não confere com os preços atuais. Atualize o carrinho',
      );
    }
    if (total > MAX_TOTAL_CENTS) {
      throw new AppError(422, 'total_too_high', 'O pedido passa do limite de R$ 50.000,00 por Pix');
    }

    const inserted = await tx.query<{ id: string }>(
      `INSERT INTO orders (idempotency_key, request_hash, customer_name, customer_email, total_cents)
       VALUES ($1, $2, $3, $4, $5) ON CONFLICT (idempotency_key) DO NOTHING RETURNING id`,
      [key, hash, input.customer.name, input.customer.email, total],
    );
    const id = inserted.rows[0]?.id;
    if (!id) {
      // Outra requisição com a mesma chave venceu a corrida entre a busca acima e este INSERT.
      return { id: (await findByKey(tx, key, hash))!, created: false };
    }

    // JSON em vez de unnest: listas de listas com tamanhos diferentes não cabem num array.
    await tx.query(
      `INSERT INTO order_items
         (order_id, product_id, product_name, unit_price_cents, quantity, coffees, grinds)
       SELECT $1, * FROM jsonb_to_recordset($2::jsonb) AS i
         (id uuid, name text, price integer, quantity integer, coffees text[], grinds text[])`,
      [
        id,
        JSON.stringify(
          items.map(({ product, quantity, grinds }) => ({
            id: product.id,
            name: product.name,
            price: product.price_cents,
            quantity,
            coffees: product.coffees,
            grinds,
          })),
        ),
      ],
    );
    await recordEvent(tx, {
      orderId: id,
      type: 'order_status',
      to: 'awaiting_payment',
      source: 'api',
      correlationId,
    });
    return { id, created: true };
  });
}

export async function getOrder(db: Db, id: string): Promise<OrderDetail> {
  const [order, items, payments, history] = await Promise.all([
    db.query<OrderSummary>(`SELECT ${SUMMARY} FROM orders WHERE id = $1`, [id]),
    db.query<OrderDetail['items'][number]>(
      `SELECT product_id AS "productId", product_name AS name,
         (SELECT COALESCE(json_agg(json_build_object('name', c, 'grind', g) ORDER BY n), '[]')
          FROM unnest(coffees, grinds) WITH ORDINALITY AS t (c, g, n)) AS coffees,
         unit_price_cents AS "unitPriceCents", quantity
       FROM order_items WHERE order_id = $1 ORDER BY product_name, id`,
      [id],
    ),
    db.query<OrderDetail['payments'][number]>(
      `SELECT id, status, amount_cents AS "amountCents", qr_code AS "qrCode",
         pay_url AS "payUrl", created_at AS "createdAt"
       FROM payments WHERE order_id = $1 ORDER BY created_at DESC`,
      [id],
    ),
    db.query<OrderDetail['history'][number]>(
      `SELECT type, from_status AS "fromStatus", to_status AS "toStatus", source,
         created_at AS "createdAt"
       FROM order_events WHERE order_id = $1 ORDER BY order_events.id`,
      [id],
    ),
  ]);
  if (!order.rows[0]) throw notFound('Pedido');
  return {
    ...order.rows[0],
    items: items.rows,
    payments: payments.rows,
    history: history.rows,
  };
}

export async function listOrders(
  db: Db,
  options: { limit: number; cursor?: string; status?: OrderStatus; email?: string },
): Promise<Page<OrderSummary>> {
  const [at, id] = decodeCursor(options.cursor);
  const result = await db.query<OrderSummary & { cursor_at: string }>(
    `SELECT ${SUMMARY}, created_at::text AS cursor_at FROM orders
     WHERE ($1::text IS NULL OR status = $1)
       AND ($5::text IS NULL OR lower(customer_email) = lower($5))
       AND ($2::timestamptz IS NULL OR (created_at, id) < ($2::timestamptz, $3::uuid))
     ORDER BY orders.created_at DESC, id DESC LIMIT $4`,
    [options.status ?? null, at, id, options.limit + 1, options.email ?? null],
  );
  const { rows, nextCursor } = toPage(result.rows, options.limit);
  return { items: rows.map(({ cursor_at: _, ...order }) => order), nextCursor };
}
