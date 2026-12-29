import { randomUUID } from 'node:crypto';
import { transaction, type Db } from './pool.js';

const PEOPLE = [
  'Ana Souza',
  'Bruno Lima',
  'Carla Dias',
  'Diego Rocha',
  'Elisa Prado',
  'Fábio Nunes',
  'Gabriela Reis',
  'Hugo Martins',
  'Isabela Castro',
  'João Freitas',
  'Karina Lopes',
  'Lucas Teixeira',
];
const GRINDS = ['whole', 'coarse', 'medium', 'fine'];
const ORDERS = 90;

/**
 * Pedidos e acessos inventados dos últimos 90 dias, para o painel ter o que mostrar numa
 * demonstração. Só entra em um banco sem pedidos. Os números são fixos, não sorteados.
 */
export function seedDemoOrders(db: Db): Promise<number> {
  return transaction(db, async (tx) => {
    if ((await tx.query('SELECT 1 FROM orders LIMIT 1')).rowCount) return 0;
    const products = (
      await tx.query<{ id: string; name: string; price_cents: number; coffees: string[] }>(
        'SELECT id, name, price_cents, coffees FROM products WHERE active ORDER BY sku',
      )
    ).rows;

    for (let n = 0; n < ORDERS; n++) {
      // Mais pedidos perto de hoje: a loja parece estar crescendo.
      const hoursAgo = Math.round(2 + 90 * 24 * (n / ORDERS) ** 1.6);
      const status = n % 9 === 4 ? 'awaiting_payment' : n % 17 === 8 ? 'refunded' : 'paid';
      const person = PEOPLE[(n * 5) % PEOPLE.length]!;
      const lines = products
        .filter((_, i) => (n * 7 + i * 5) % 11 < 4 - (i % 3))
        .map((product, i) => ({ product, quantity: 1 + ((n + i) % 2) }));
      if (!lines.length) lines.push({ product: products[n % products.length]!, quantity: 1 });
      const total = lines.reduce((sum, l) => sum + l.product.price_cents * l.quantity, 0);
      const email = `${person.normalize('NFD').replace(/[^A-Za-z ]/g, '')}@example.com`;

      const order = await tx.query<{ id: string; created_at: string }>(
        `INSERT INTO orders (idempotency_key, request_hash, customer_name, customer_email, status,
           total_cents, created_at, updated_at)
         SELECT $1, 'demo', $2, $3, $4, $5, t, t
         FROM (SELECT now() - $6 * interval '1 hour' AS t) AS moment
         RETURNING id, created_at::text`,
        [randomUUID(), person, email.toLowerCase().replace(' ', '.'), status, total, hoursAgo],
      );
      const { id, created_at } = order.rows[0]!;
      for (const { product, quantity } of lines) {
        await tx.query(
          `INSERT INTO order_items
             (order_id, product_id, product_name, unit_price_cents, quantity, coffees, grinds)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [
            id,
            product.id,
            product.name,
            product.price_cents,
            quantity,
            product.coffees,
            product.coffees.map((_, i) => GRINDS[(n + i) % GRINDS.length]),
          ],
        );
      }
      await tx.query(
        `INSERT INTO order_events (order_id, type, to_status, source, created_at)
         VALUES ($1, 'order_status', 'awaiting_payment', 'api', $2)`,
        [id, created_at],
      );
      if (status === 'awaiting_payment') continue;
      await tx.query(
        `INSERT INTO payments (order_id, out_trade_no, amount_cents, status, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $5)`,
        [id, `demo-${n}`, total, status, created_at],
      );
      await tx.query(
        `INSERT INTO order_events (order_id, type, from_status, to_status, source, created_at)
         VALUES ($1, 'order_status', 'awaiting_payment', 'paid', 'webhook',
                 $2::timestamptz + interval '2 minutes')`,
        [id, created_at],
      );
      if (status === 'refunded') {
        await tx.query(
          `INSERT INTO order_events (order_id, type, from_status, to_status, source, created_at)
           VALUES ($1, 'order_status', 'paid', 'refunded', 'webhook',
                   $2::timestamptz + interval '1 hour')`,
          [id, created_at],
        );
      }
    }

    await tx.query(
      `INSERT INTO product_views (product_id, day, views)
       SELECT p.id, (now() AT TIME ZONE 'America/Sao_Paulo')::date - d,
              12 + (p.position * 13 + d * 7) % 23 + 6 * (7 - p.position)
       FROM (SELECT id, row_number() OVER (ORDER BY sku) AS position FROM products) p,
            generate_series(0, 89) AS d
       ON CONFLICT DO NOTHING`,
    );
    return ORDERS;
  });
}
