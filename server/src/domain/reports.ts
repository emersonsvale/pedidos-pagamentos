import { z } from 'zod';
import type { Db } from '../db/pool.js';
import { decodeCursor, pageQuery, toPage, type Page } from './pagination.js';

/** O dia do relatório vira à meia-noite de Brasília, não à do servidor. */
const ZONE = 'America/Sao_Paulo';
const RANKING_SIZE = 5;

export const overviewQuery = z.object({
  days: z.enum(['7', '30', '90']).default('30').transform(Number),
});

interface Totals {
  revenueCents: number;
  paidOrders: number;
  orders: number;
}
interface ProductStats {
  id: string;
  sku: string;
  name: string;
  sold: number;
  revenueCents: number;
  views: number;
}
export interface Overview {
  current: Totals;
  /** Mesmo número de dias, logo antes do período atual. */
  previous: Totals;
  daily: { day: string; revenueCents: number; paidOrders: number }[];
  bestSellers: ProductStats[];
  worstSellers: ProductStats[];
  mostViewed: ProductStats[];
}

/** Soma um acesso. Produto inexistente ou fora da loja é ignorado sem erro. */
export async function countView(db: Db, productId: string): Promise<void> {
  await db.query(
    `INSERT INTO product_views (product_id, day)
     SELECT id, (now() AT TIME ZONE '${ZONE}')::date FROM products WHERE id = $1 AND active
     ON CONFLICT (product_id, day) DO UPDATE SET views = product_views.views + 1`,
    [productId],
  );
}

/** Vendas contam pela data do pedido e só quando ele está pago: reembolsado sai da conta. */
export async function getOverview(db: Db, days: number): Promise<Overview> {
  const totals = db.query<Totals & { current: boolean }>(
    `WITH period AS (
       SELECT ((now() AT TIME ZONE '${ZONE}')::date - $1::int + 1)::timestamp
         AT TIME ZONE '${ZONE}' AS start)
     SELECT created_at >= start AS current,
       COALESCE(sum(total_cents) FILTER (WHERE status = 'paid'), 0)::float8 AS "revenueCents",
       count(*) FILTER (WHERE status = 'paid')::int AS "paidOrders",
       count(*)::int AS orders
     FROM orders, period
     WHERE created_at >= start - make_interval(days => $1::int)
     GROUP BY 1`,
    [days],
  );
  const daily = db.query<Overview['daily'][number]>(
    `WITH days AS (
       SELECT (now() AT TIME ZONE '${ZONE}')::date - n AS day FROM generate_series(0, $1::int - 1) n),
     sales AS (
       SELECT (created_at AT TIME ZONE '${ZONE}')::date AS day, sum(total_cents) AS cents, count(*) AS n
       FROM orders WHERE status = 'paid' AND created_at >= now() - make_interval(days => $1::int + 1)
       GROUP BY 1)
     SELECT day::text, COALESCE(cents, 0)::float8 AS "revenueCents", COALESCE(n, 0)::int AS "paidOrders"
     FROM days LEFT JOIN sales USING (day) ORDER BY day`,
    [days],
  );
  const products = db.query<ProductStats & { best: number; worst: number; viewed: number }>(
    `WITH period AS (SELECT (now() AT TIME ZONE '${ZONE}')::date - $1::int + 1 AS start),
     sales AS (
       SELECT i.product_id, sum(i.quantity) AS sold, sum(i.quantity::bigint * i.unit_price_cents) AS cents
       FROM orders o JOIN order_items i ON i.order_id = o.id, period
       WHERE o.status = 'paid' AND o.created_at >= start::timestamp AT TIME ZONE '${ZONE}'
       GROUP BY 1),
     visits AS (
       SELECT product_id, sum(views) AS views FROM product_views, period WHERE day >= start GROUP BY 1),
     stats AS (
       SELECT p.id, p.sku, p.name, COALESCE(sold, 0)::int AS sold,
         COALESCE(cents, 0)::float8 AS "revenueCents", COALESCE(views, 0)::int AS views
       FROM products p LEFT JOIN sales s ON s.product_id = p.id LEFT JOIN visits v ON v.product_id = p.id
       WHERE p.active),
     ranked AS (
       SELECT *, row_number() OVER (ORDER BY sold DESC, name)::int AS best,
         row_number() OVER (ORDER BY sold, name)::int AS worst,
         row_number() OVER (ORDER BY views DESC, name)::int AS viewed
       FROM stats)
     SELECT * FROM ranked WHERE LEAST(best, worst, viewed) <= $2`,
    [days, RANKING_SIZE],
  );

  const [totalRows, dailyRows, productRows] = await Promise.all([totals, daily, products]);
  const pick = (current: boolean): Totals => {
    const row = totalRows.rows.find((r) => r.current === current);
    return {
      revenueCents: row?.revenueCents ?? 0,
      paidOrders: row?.paidOrders ?? 0,
      orders: row?.orders ?? 0,
    };
  };
  const ranking = (by: 'best' | 'worst' | 'viewed') =>
    productRows.rows
      .filter((p) => p[by] <= RANKING_SIZE)
      .sort((a, b) => a[by] - b[by])
      .map(({ best: _b, worst: _w, viewed: _v, ...product }) => product);
  return {
    current: pick(true),
    previous: pick(false),
    daily: dailyRows.rows,
    bestSellers: ranking('best').filter((p) => p.sold > 0),
    worstSellers: ranking('worst'),
    mostViewed: ranking('viewed').filter((p) => p.views > 0),
  };
}

export const customersQuery = pageQuery.extend({
  search: z.string().trim().max(200).optional(),
});

export interface Customer {
  /** Id do último pedido, usado só para paginar. */
  id: string;
  name: string;
  email: string;
  orders: number;
  paidCents: number;
  lastOrderAt: Date;
}

/** Quem comprou, com o nome do pedido mais recente. */
export async function listCustomers(
  db: Db,
  options: z.infer<typeof customersQuery>,
): Promise<Page<Customer>> {
  const [at, id] = decodeCursor(options.cursor);
  // Os curingas do LIKE digitados na busca valem como texto comum.
  const search = options.search?.replace(/[\\%_]/g, '\\$&');
  const result = await db.query<Customer & { cursor_at: string }>(
    `SELECT *, "lastOrderAt"::text AS cursor_at FROM (
       SELECT (array_agg(id ORDER BY created_at DESC, id DESC))[1] AS id,
         (array_agg(customer_name ORDER BY created_at DESC, id DESC))[1] AS name,
         lower(customer_email) AS email, count(*)::int AS orders,
         COALESCE(sum(total_cents) FILTER (WHERE status = 'paid'), 0)::float8 AS "paidCents",
         max(created_at) AS "lastOrderAt"
       FROM orders GROUP BY lower(customer_email)) c
     WHERE ($1::text IS NULL OR name ILIKE '%' || $1 || '%' OR email ILIKE '%' || $1 || '%')
       AND ($2::timestamptz IS NULL OR ("lastOrderAt", id) < ($2::timestamptz, $3::uuid))
     ORDER BY "lastOrderAt" DESC, id DESC LIMIT $4`,
    [search || null, at, id, options.limit + 1],
  );
  const { rows, nextCursor } = toPage(result.rows, options.limit);
  return { items: rows.map(({ cursor_at: _, ...customer }) => customer), nextCursor };
}
