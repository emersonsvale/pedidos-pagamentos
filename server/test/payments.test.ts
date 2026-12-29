import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createHarness, type Harness } from './harness.js';

let h: Harness;
beforeAll(async () => {
  h = await createHarness();
});
beforeEach(() => h.reset());
afterAll(() => h?.close());

/** Muda a situação no provedor e entrega a notificação assinada, como a Pagsmile faria. */
async function notify(status: string, trade = h.lastTrade()) {
  trade.trade_status = status;
  const { body, signature } = h.simulator.notificationFor(trade);
  return h.request('POST', '/webhooks/pagsmile', body, { 'pagsmile-signature': signature });
}
const statuses = async () =>
  (await h.db.query('SELECT status FROM payments ORDER BY created_at')).rows.map((r) => r.status);

describe('cobrança Pix', () => {
  it('gera o Pix e confirma o pagamento pela notificação', async () => {
    const order = await h.placeOrder();
    const created = await order.pay();
    expect(created.statusCode).toBe(200);
    expect(created.json().payments[0]).toMatchObject({ status: 'pending', amountCents: 6980 });
    expect(created.json().payments[0].qrCode).toContain('PIX-SIMULADO');

    expect((await notify('SUCCESS')).body).toBe('success');
    expect((await order.get()).status).toBe('awaiting_payment');
    await h.runWorker();
    const paid = await order.get();
    expect(paid.status).toBe('paid');
    expect(paid.payments[0].status).toBe('paid');
    expect(paid.history.at(-1)).toMatchObject({ fromStatus: 'awaiting_payment', toStatus: 'paid' });
  });

  it('confirma mesmo se a notificação nunca chegar', async () => {
    const order = await h.placeOrder();
    await order.pay();
    h.lastTrade().trade_status = 'SUCCESS';
    await h.runWorker();
    expect((await order.get()).status).toBe('paid');
  });

  it('cliques simultâneos geram uma cobrança só', async () => {
    const order = await h.placeOrder();
    const responses = await Promise.all(Array.from({ length: 6 }, () => order.pay()));
    expect(responses.every((r) => r.statusCode === 200)).toBe(true);
    expect(h.simulator.payCalls).toBe(1);
    expect(await statuses()).toEqual(['pending']);
  });

  it('não cobra um pedido já pago', async () => {
    const order = await h.placeOrder();
    await order.pay();
    await notify('SUCCESS');
    await h.runWorker();
    expect((await order.pay()).json().error.code).toBe('order_not_payable');
  });

  it('não salva o CPF em lugar nenhum', async () => {
    const order = await h.placeOrder();
    await order.pay();
    for (const table of ['orders', 'payments', 'order_events', 'webhook_inbox']) {
      const { rows } = await h.db.query(`SELECT * FROM ${table}`);
      expect(JSON.stringify(rows)).not.toContain('11032341882');
    }
  });

  it('permite gerar outro Pix depois que o primeiro expira', async () => {
    const order = await h.placeOrder();
    await order.pay();
    await notify('EXPIRED');
    await h.runWorker();
    await order.pay();
    expect(await statuses()).toEqual(['expired', 'pending']);
  });
});

describe('falhas do provedor', () => {
  it('timeout antes de criar: a nova tentativa usa o mesmo identificador', async () => {
    const order = await h.placeOrder();
    h.simulator.failures.push('timeout');
    const response = await order.pay();
    expect(response.statusCode).toBe(503);
    expect(response.json().error.code).toBe('provider_unavailable');
    expect(await statuses()).toEqual(['uncertain']);

    expect((await order.pay()).statusCode).toBe(200);
    expect(await statuses()).toEqual(['pending']);
    expect(h.simulator.trades.size).toBe(1);
  });

  it('timeout depois de criar: troca a cobrança cujo QR code se perdeu', async () => {
    const order = await h.placeOrder();
    h.simulator.failures.push('timeout_after_create');
    expect((await order.pay()).statusCode).toBe(503);
    expect((await order.pay()).statusCode).toBe(200);
    expect(await statuses()).toEqual(['superseded', 'pending']);
  });

  it('timeout com pagamento feito: a reconciliação descobre', async () => {
    const order = await h.placeOrder();
    h.simulator.failures.push('timeout_after_create');
    await order.pay();
    h.lastTrade().trade_status = 'SUCCESS';
    await h.runWorker();
    expect((await order.get()).status).toBe('paid');
  });

  it('erro 500 e resposta ilegível também ficam como incertos', async () => {
    for (const failure of ['http_500', 'invalid_body'] as const) {
      const order = await h.placeOrder();
      h.simulator.failures.push(failure);
      expect((await order.pay()).statusCode).toBe(503);
      expect((await order.get()).payments[0].status).toBe('uncertain');
    }
  });

  it('recusa definitiva encerra a cobrança e libera outra', async () => {
    const order = await h.placeOrder();
    h.simulator.failures.push('rejected');
    expect((await order.pay()).json().error.code).toBe('provider_rejected');
    await order.pay();
    expect(await statuses()).toEqual(['failed', 'pending']);
  });

  it('retoma uma cobrança abandonada por queda do processo', async () => {
    const order = await h.placeOrder();
    await order.pay();
    h.simulator.trades.clear();
    await h.db.query(
      `UPDATE payments SET status = 'creating', qr_code = NULL, updated_at = now() - interval '5 minutes'`,
    );
    expect((await order.pay()).json().payments[0].status).toBe('pending');
    expect(await statuses()).toEqual(['pending']);
  });

  it('provedor fora do ar ao confirmar: tenta de novo depois', async () => {
    const order = await h.placeOrder();
    await order.pay();
    await notify('SUCCESS');
    h.simulator.failures.push('http_500', 'http_500');
    await h.runWorker();
    expect((await order.get()).status).toBe('awaiting_payment');
    await h.runWorker();
    expect((await order.get()).status).toBe('paid');
  });
});

describe('notificações', () => {
  it('recusa assinatura inválida, ausente ou de outro corpo', async () => {
    const order = await h.placeOrder();
    await order.pay();
    const { body, signature } = h.simulator.notificationFor(h.lastTrade());
    const forged = body.replace('PROCESSING', 'SUCCESS');
    const attempts: Record<string, string>[] = [
      {},
      { 'pagsmile-signature': 't=1,v2=abc' },
      { 'pagsmile-signature': signature },
    ];
    for (const headers of attempts) {
      const response = await h.request('POST', '/webhooks/pagsmile', forged, headers);
      expect(response.statusCode).toBe(401);
    }
    expect((await h.db.query('SELECT 1 FROM webhook_inbox')).rowCount).toBe(0);
  });

  it('assinada, mas desmentida pela consulta, não paga o pedido', async () => {
    const order = await h.placeOrder();
    await order.pay();
    await notify('SUCCESS');
    h.lastTrade().trade_status = 'PROCESSING';
    await h.runWorker();
    expect((await order.get()).status).toBe('awaiting_payment');
  });

  it('repetida não duplica efeitos', async () => {
    const order = await h.placeOrder();
    await order.pay();
    const trade = h.lastTrade();
    trade.trade_status = 'SUCCESS';
    const { body, signature } = h.simulator.notificationFor(trade);
    const headers = { 'pagsmile-signature': signature };
    for (let i = 0; i < 3; i++) {
      expect((await h.request('POST', '/webhooks/pagsmile', body, headers)).statusCode).toBe(200);
      await h.runWorker();
    }
    const { history } = await order.get();
    expect(history.filter((e: { toStatus: string }) => e.toStatus === 'paid')).toHaveLength(2);
  });

  it('valor diferente do cobrado não paga o pedido', async () => {
    const order = await h.placeOrder();
    await order.pay();
    h.lastTrade().order_amount = '0.01';
    await notify('SUCCESS');
    await h.runWorker();
    const { status, history } = await order.get();
    expect(status).toBe('awaiting_payment');
    expect(history.at(-1).type).toBe('amount_mismatch');
  });

  it('segundo pagamento fica sinalizado e pode ser devolvido sem desfazer o pedido', async () => {
    const order = await h.placeOrder();
    h.simulator.failures.push('timeout_after_create');
    await order.pay();
    const lost = h.lastTrade();
    await order.pay();
    await notify('SUCCESS');
    await h.runWorker();
    await notify('SUCCESS', lost);
    await h.runWorker();
    expect((await order.get()).history.at(-1).type).toBe('duplicate_payment');

    await notify('REFUNDED', lost);
    await h.runWorker();
    expect((await order.get()).status).toBe('paid');
  });

  it('reembolso do único pagamento muda o pedido', async () => {
    const order = await h.placeOrder();
    await order.pay();
    await notify('SUCCESS');
    await h.runWorker();
    await notify('REFUNDED');
    await h.runWorker();
    expect((await order.get()).status).toBe('refunded');
  });
});
