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

  it('responde aos health checks e devolve o id de correlação', async () => {
    const headers = { 'x-request-id': 'teste-correlacao-1' };
    const response = await h.request('GET', '/health/ready', undefined, headers);
    expect(response.statusCode).toBe(200);
    expect(response.headers['x-request-id']).toBe('teste-correlacao-1');
  });
});
