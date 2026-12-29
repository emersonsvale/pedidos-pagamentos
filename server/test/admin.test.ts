import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createHarness, type Harness } from './harness.js';

let h: Harness;
beforeAll(async () => {
  h = await createHarness();
});
beforeEach(() => h.reset());
afterAll(() => h?.close());

const newProduct = { sku: 'NOVO-1', name: 'Novo', description: '', priceCents: 1000, active: true };

describe('controle de acesso', () => {
  it('bloqueia todas as rotas administrativas sem sessão', async () => {
    const id = '00000000-0000-4000-8000-000000000000';
    const routes = [
      ['GET', '/api/admin/session'],
      ['GET', '/api/admin/overview'],
      ['GET', '/api/admin/customers'],
      ['GET', '/api/admin/orders'],
      ['GET', `/api/admin/orders/${id}`],
      ['GET', '/api/admin/products'],
      ['POST', '/api/admin/products'],
      ['PUT', `/api/admin/products/${id}`],
      ['POST', '/api/admin/logout'],
    ] as const;
    for (const [method, url] of routes) {
      const body = method === 'GET' ? undefined : newProduct;
      const headers = { cookie: 'admin_session=inventado' };
      expect((await h.request(method, url, body)).statusCode, url).toBe(401);
      expect((await h.request(method, url, body, headers)).statusCode, url).toBe(401);
    }
    expect((await h.db.query('SELECT 1 FROM products')).rowCount).toBe(0);
  });

  it('recusa senha errada e limita tentativas', async () => {
    const attempt = () =>
      h.app.inject({
        method: 'POST',
        url: '/api/admin/login',
        payload: { email: h.env.ADMIN_EMAIL, password: 'errada' },
        remoteAddress: '192.0.2.1',
      });
    const codes: number[] = [];
    for (let i = 0; i < 6; i++) codes.push((await attempt()).statusCode);
    expect(codes).toEqual([401, 401, 401, 401, 401, 429]);
  });

  it('sair invalida a sessão no servidor', async () => {
    const session = await h.loginAdmin();
    expect((await h.request('GET', '/api/admin/session', undefined, session)).statusCode).toBe(200);
    await h.request('POST', '/api/admin/logout', undefined, session);
    expect((await h.request('GET', '/api/admin/session', undefined, session)).statusCode).toBe(401);
  });
});

describe('operação', () => {
  it('cadastra, valida e edita produtos', async () => {
    const session = await h.loginAdmin();
    const send = (method: 'POST' | 'PUT', url: string, body: object) =>
      h.request(method, url, body, session);
    const created = await send('POST', '/api/admin/products', newProduct);
    expect(created.statusCode).toBe(201);
    expect((await send('POST', '/api/admin/products', newProduct)).statusCode).toBe(409);
    const invalid = { ...newProduct, sku: 'X-2', priceCents: -5 };
    expect((await send('POST', '/api/admin/products', invalid)).statusCode).toBe(400);

    const url = `/api/admin/products/${created.json().id}`;
    await send('PUT', url, { ...newProduct, active: false });
    expect((await h.request('GET', '/api/products')).json().items).toEqual([]);
  });

  it('pagina os pedidos sem pular nem repetir', async () => {
    const session = await h.loginAdmin();
    const ids: string[] = [];
    for (let i = 0; i < 5; i++) ids.unshift((await h.placeOrder()).id);

    const seen: string[] = [];
    let cursor: string | null = '';
    while (cursor !== null) {
      const url: string = `/api/admin/orders?limit=2${cursor && `&cursor=${cursor}`}`;
      const page = (await h.request('GET', url, undefined, session)).json();
      seen.push(...page.items.map((o: { id: string }) => o.id));
      cursor = page.nextCursor;
    }
    expect(seen).toEqual(ids);

    const paid = await h.request('GET', '/api/admin/orders?status=paid', undefined, session);
    expect(paid.json().items).toEqual([]);
    const bad = await h.request('GET', '/api/admin/orders?cursor=xx', undefined, session);
    expect(bad.json().error.code).toBe('invalid_cursor');
  });

  it('resume vendas, produtos mais e menos vendidos e os mais acessados', async () => {
    const session = await h.loginAdmin();
    const [coffee, mug] = [await h.product(1000), await h.product(2000)];
    for (const quantity of [3, 2]) {
      const order = await h.placeOrder(coffee, quantity);
      await h.db.query(`UPDATE orders SET status = 'paid' WHERE id = $1`, [order.id]);
    }
    await h.placeOrder(mug, 1);
    for (const id of [mug.id, mug.id, coffee.id, '00000000-0000-4000-8000-000000000000']) {
      expect((await h.request('POST', `/api/products/${id}/views`)).statusCode).toBe(204);
    }

    const url = '/api/admin/overview?days=7';
    const report = (await h.request('GET', url, undefined, session)).json();
    expect(report.current).toEqual({ revenueCents: 5000, paidOrders: 2, orders: 3 });
    expect(report.previous).toEqual({ revenueCents: 0, paidOrders: 0, orders: 0 });
    expect(report.daily).toHaveLength(7);
    expect(report.daily.at(-1)).toMatchObject({ revenueCents: 5000, paidOrders: 2 });
    expect(report.bestSellers).toEqual([
      expect.objectContaining({ id: coffee.id, sold: 5, revenueCents: 5000, views: 1 }),
    ]);
    expect(report.worstSellers[0]).toMatchObject({ id: mug.id, sold: 0 });
    expect(report.mostViewed.map((p: { id: string }) => p.id)).toEqual([mug.id, coffee.id]);

    const bad = await h.request('GET', '/api/admin/overview?days=5', undefined, session);
    expect(bad.statusCode).toBe(400);
  });

  it('agrupa clientes pelo e-mail, busca e pagina', async () => {
    const session = await h.loginAdmin();
    const [first] = [await h.placeOrder(), await h.placeOrder(), await h.placeOrder()];
    await h.db.query(
      `UPDATE orders SET customer_name = 'Outra 100%', customer_email = 'OUTRA@example.com' WHERE id = $1`,
      [first.id],
    );
    const get = async (query: string) =>
      (await h.request('GET', `/api/admin/${query}`, undefined, session)).json();

    const page = await get('customers?limit=1');
    expect(page.items).toEqual([
      expect.objectContaining({ email: 'teste@example.com', orders: 2, paidCents: 0 }),
    ]);
    const next = await get(`customers?limit=1&cursor=${page.nextCursor}`);
    expect(next.items[0]).toMatchObject({ email: 'outra@example.com', orders: 1 });
    expect(next.nextCursor).toBeNull();

    expect((await get('customers?search=0%25')).items).toHaveLength(1);
    expect((await get('customers?search=_')).items).toHaveLength(0);
    expect((await get('orders?email=outra@example.com')).items).toHaveLength(1);
  });

  it('responde aos health checks e devolve o id de correlação', async () => {
    const headers = { 'x-request-id': 'teste-correlacao-1' };
    const response = await h.request('GET', '/health/ready', undefined, headers);
    expect(response.statusCode).toBe(200);
    expect(response.headers['x-request-id']).toBe('teste-correlacao-1');
  });
});
