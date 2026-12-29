import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createHarness, type Harness } from './harness.js';

let h: Harness;
beforeAll(async () => {
  h = await createHarness();
});
beforeEach(() => h.reset());
afterAll(() => h?.close());

const key = () => ({ 'idempotency-key': randomUUID() });
const countOrders = async () => (await h.db.query('SELECT 1 FROM orders')).rowCount;

describe('criação de pedido', () => {
  it('calcula o total no servidor e registra o histórico', async () => {
    const body = h.orderBody(await h.product(3490), 3);
    const response = await h.request('POST', '/api/orders', body, key());
    expect(response.statusCode).toBe(201);
    expect(response.json().order).toMatchObject({
      status: 'awaiting_payment',
      totalCents: 10470,
      items: [{ quantity: 3, unitPriceCents: 3490 }],
      history: [{ type: 'order_status', toStatus: 'awaiting_payment' }],
    });
  });

  it('recusa total adulterado', async () => {
    const body = { ...h.orderBody(await h.product()), expectedTotalCents: 1 };
    const response = await h.request('POST', '/api/orders', body, key());
    expect(response.statusCode).toBe(409);
    expect(response.json().error.code).toBe('total_mismatch');
    expect(await countOrders()).toBe(0);
  });

  it('recusa preço enviado pelo navegador e quantidades inválidas', async () => {
    const body = h.orderBody(await h.product());
    const item = body.items[0]!;
    for (const items of [
      [{ ...item, unitPriceCents: 1 }],
      [{ ...item, quantity: 0 }],
      [{ ...item, quantity: -1 }],
      [{ ...item, quantity: 1.5 }],
      [item, item],
      [],
    ]) {
      const response = await h.request('POST', '/api/orders', { ...body, items }, key());
      expect(response.statusCode).toBe(400);
    }
    expect(await countOrders()).toBe(0);
  });

  it('recusa produto inativo', async () => {
    const product = await h.product();
    await h.db.query('UPDATE products SET active = false');
    const response = await h.request('POST', '/api/orders', h.orderBody(product), key());
    expect(response.json().error.code).toBe('product_unavailable');
  });

  it('exige Idempotency-Key', async () => {
    const response = await h.request('POST', '/api/orders', h.orderBody(await h.product()));
    expect(response.json().error.code).toBe('idempotency_key_required');
  });
});

describe('moagem', () => {
  it('guarda a moagem e aceita o mesmo café em duas', async () => {
    const coffee = await h.product(3490, ['Café']);
    const body = {
      ...h.orderBody(coffee),
      items: [
        { productId: coffee.id, quantity: 1, grinds: ['whole'] },
        { productId: coffee.id, quantity: 2, grinds: ['medium'] },
      ],
      expectedTotalCents: 3490 * 3,
    };
    const response = await h.request('POST', '/api/orders', body, key());
    expect(response.statusCode).toBe(201);
    expect(response.json().order.items).toMatchObject([
      { coffees: [{ name: 'Café', grind: 'whole' }], quantity: 1 },
      { coffees: [{ name: 'Café', grind: 'medium' }], quantity: 2 },
    ]);
  });

  it('exige no café, recusa no resto e não aceita valor inventado ou linha repetida', async () => {
    const coffee = h.orderBody(await h.product(3490, ['Café']), 1);
    const mug = h.orderBody(await h.product(4500), 1);
    const send = (body: typeof coffee, ...lines: string[][]) => {
      const items = lines.map((grinds) => ({ ...body.items[0], grinds }));
      const expectedTotalCents = body.expectedTotalCents * lines.length;
      return h.request('POST', '/api/orders', { ...body, items, expectedTotalCents }, key());
    };
    expect((await send(coffee, [])).json().error.code).toBe('invalid_grind');
    expect((await send(mug, ['fine'])).json().error.code).toBe('invalid_grind');
    expect((await send(coffee, ['turca'])).statusCode).toBe(400);
    expect((await send(coffee, ['fine'], ['fine'])).statusCode).toBe(400);
    expect(await countOrders()).toBe(0);
  });

  it('no kit, cada café tem a sua moagem', async () => {
    const kit = h.orderBody(await h.product(6990, ['Cerrado', 'Mogiana', 'Sul de Minas']), 1);
    const send = (grinds: string[]) =>
      h.request('POST', '/api/orders', { ...kit, items: [{ ...kit.items[0], grinds }] }, key());
    expect((await send(['fine', 'whole'])).json().error.code).toBe('invalid_grind');
    expect((await send(['fine', 'whole', 'fine'])).json().order.items[0].coffees).toEqual([
      { name: 'Cerrado', grind: 'fine' },
      { name: 'Mogiana', grind: 'whole' },
      { name: 'Sul de Minas', grind: 'fine' },
    ]);
  });

  it('a mesma chave com outra moagem é outro pedido', async () => {
    const body = h.orderBody(await h.product(3490, ['Café']), 1);
    const headers = key();
    const send = (grind: string) =>
      h.request(
        'POST',
        '/api/orders',
        { ...body, items: [{ ...body.items[0], grinds: [grind] }] },
        headers,
      );
    expect((await send('fine')).statusCode).toBe(201);
    expect((await send('coarse')).json().error.code).toBe('idempotency_key_reused');
  });
});

describe('idempotência do pedido', () => {
  it('requisições simultâneas com a mesma chave criam um pedido só', async () => {
    const body = h.orderBody(await h.product());
    const headers = key();
    const responses = await Promise.all(
      Array.from({ length: 8 }, () => h.request('POST', '/api/orders', body, headers)),
    );
    expect(await countOrders()).toBe(1);
    expect(responses.map((r) => r.statusCode).sort()).toEqual([...Array(7).fill(200), 201]);
    expect(new Set(responses.map((r) => r.json().accessToken)).size).toBe(1);
  });

  it('a repetição vale mesmo se o preço mudou depois', async () => {
    const body = h.orderBody(await h.product());
    const headers = key();
    const first = await h.request('POST', '/api/orders', body, headers);
    await h.db.query('UPDATE products SET price_cents = 9999');
    const again = await h.request('POST', '/api/orders', body, headers);
    expect(again.statusCode).toBe(200);
    expect(again.json().order.id).toBe(first.json().order.id);
  });

  it('recusa a mesma chave com outro conteúdo', async () => {
    const product = await h.product();
    const headers = key();
    await h.request('POST', '/api/orders', h.orderBody(product, 1), headers);
    const response = await h.request('POST', '/api/orders', h.orderBody(product, 2), headers);
    expect(response.json().error.code).toBe('idempotency_key_reused');
  });
});

describe('acesso ao pedido', () => {
  it('só abre com o token do próprio pedido', async () => {
    const order = await h.placeOrder();
    const other = await h.request('POST', '/api/orders', h.orderBody(await h.product()), key());
    const url = `/api/orders/${order.id}`;
    expect((await h.request('GET', url)).statusCode).toBe(404);
    const headers = { 'x-order-token': other.json().accessToken };
    expect((await h.request('GET', url, undefined, headers)).statusCode).toBe(404);
    expect((await order.get()).id).toBe(order.id);
  });
});
