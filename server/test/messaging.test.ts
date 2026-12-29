import { randomUUID } from 'node:crypto';
import { connect, type Channel, type ChannelModel } from 'amqplib';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  Broker,
  DEAD_EXCHANGE,
  DEAD_QUEUE,
  EXCHANGE,
  QUEUE,
  type BrokerOptions,
} from '../src/messaging/broker.js';
import type { OrderMessage } from '../src/messaging/events.js';
import { handleFulfillment } from '../src/messaging/fulfillment.js';
import { flushOutbox } from '../src/messaging/outbox.js';
import { createHarness, type Harness } from './harness.js';

const url = process.env.TEST_RABBITMQ_URL ?? 'amqp://guest:guest@localhost:5672';

let h: Harness;
let connection: ChannelModel;
let channel: Channel;
let brokers: Broker[] = [];

beforeAll(async () => {
  h = await createHarness();
  connection = await connect(url);
  channel = await connection.createChannel();
});
beforeEach(async () => {
  await h.reset();
  for (const queue of [QUEUE, DEAD_QUEUE]) await channel.deleteQueue(queue);
  for (const exchange of [EXCHANGE, DEAD_EXCHANGE]) await channel.deleteExchange(exchange);
});
afterEach(async () => {
  await Promise.all(brokers.map((b) => b.stop()));
  brokers = [];
});
afterAll(async () => {
  await connection?.close();
  await h?.close();
});

const start = (
  handle = (m: OrderMessage) => handleFulfillment(h.db, m),
  options: Partial<BrokerOptions> = {},
) => {
  const broker = new Broker(h.db, handle, h.app.log, {
    url,
    intervalMs: 20,
    retryDelayMs: 1,
    ...options,
  });
  brokers.push(broker);
  broker.start();
  return broker;
};
const count = async (table: 'outbox' | 'fulfillments') =>
  (await h.db.query(`SELECT 1 FROM ${table}`)).rowCount;
const deadLetters = async () => (await channel.checkQueue(DEAD_QUEUE)).messageCount;
const history = async (id: string) =>
  (
    await h.db.query<{ to_status: string }>(
      `SELECT to_status FROM order_events WHERE order_id = $1 AND type = 'fulfillment_status'
       ORDER BY id`,
      [id],
    )
  ).rows.map((r) => r.to_status);
const message = (orderId: string, type: OrderMessage['type']): OrderMessage => ({
  eventId: randomUUID(),
  type,
  orderId,
  correlationId: 'teste-1',
  occurredAt: new Date().toISOString(),
});

describe('caixa de saída', () => {
  it('leva o pedido pago pela fila até a separação', async () => {
    const order = await h.placeOrder();
    await order.pay();
    h.lastTrade().trade_status = 'SUCCESS';
    await h.runWorker();
    expect((await order.get()).status).toBe('paid');
    expect(await count('outbox')).toBe(2);

    start();
    await vi.waitFor(async () => expect(await history(order.id)).toEqual(['queued']), 5000);
    expect(await count('outbox')).toBe(0);
  });

  it('não guarda evento de um pedido que não foi gravado', async () => {
    const body = { ...h.orderBody(await h.product()), expectedTotalCents: 1 };
    const headers = { 'idempotency-key': randomUUID() };
    expect((await h.request('POST', '/api/orders', body, headers)).statusCode).toBe(409);
    expect(await count('outbox')).toBe(0);
  });

  it('mantém o evento no banco enquanto o broker não confirma', async () => {
    await h.placeOrder();
    const refuse = () => Promise.reject(new Error('sem confirmação'));
    await expect(flushOutbox(h.db, refuse)).rejects.toThrow('sem confirmação');
    expect(await count('outbox')).toBe(1);
  });

  it('com o broker fora do ar a loja vende, e o evento sai quando ele volta', async () => {
    start(undefined, { url: 'amqp://localhost:1' });
    const order = await h.placeOrder();
    expect((await order.pay()).statusCode).toBe(200);
    expect(await count('outbox')).toBe(1);

    start();
    await vi.waitFor(async () => expect(await count('outbox')).toBe(0), 5000);
  });
});

describe('consumidor', () => {
  it('mensagem repetida ou fora de ordem não separa duas vezes', async () => {
    const { id } = await h.placeOrder();
    for (let i = 0; i < 2; i++) await handleFulfillment(h.db, message(id, 'order.paid'));
    expect(await history(id)).toEqual(['queued']);

    const late = await h.placeOrder();
    await handleFulfillment(h.db, message(late.id, 'order.refunded'));
    await handleFulfillment(h.db, message(late.id, 'order.paid'));
    expect(await history(late.id)).toEqual(['cancelled']);
  });

  it('tenta de novo depois de uma falha passageira', async () => {
    const { id } = await h.placeOrder();
    let calls = 0;
    start(async (m) => {
      if (++calls < 3) throw new Error('banco ocupado');
      await handleFulfillment(h.db, m);
    });
    // Caixa vazia: o broker já conectou e declarou o exchange.
    await vi.waitFor(async () => expect(await count('outbox')).toBe(0), 5000);
    channel.publish(EXCHANGE, 'order.paid', Buffer.from(JSON.stringify(message(id, 'order.paid'))));
    await vi.waitFor(async () => expect(await history(id)).toEqual(['queued']), 5000);
    expect(calls).toBe(3);
    expect(await deadLetters()).toBe(0);
  });

  it('separa na fila de mortas o que nunca vai funcionar', async () => {
    let calls = 0;
    start(
      async () => {
        calls++;
        throw new Error('sempre falha');
      },
      { attempts: 3 },
    );
    await h.placeOrder();
    await vi.waitFor(async () => expect(await count('outbox')).toBe(0), 5000);

    const good = JSON.stringify(message(randomUUID(), 'order.paid'));
    channel.publish(EXCHANGE, 'order.paid', Buffer.from('isto não é JSON'));
    channel.publish(EXCHANGE, 'order.paid', Buffer.from(good));
    await vi.waitFor(async () => expect(await deadLetters()).toBe(2), 8000);
    expect(calls).toBe(3);
  });
});
