import { setTimeout as sleep } from 'node:timers/promises';
import { connect, type ChannelModel, type ConfirmChannel, type ConsumeMessage } from 'amqplib';
import type { FastifyBaseLogger } from 'fastify';
import type { Db } from '../db/pool.js';
import { orderEvent, type OrderMessage } from './events.js';
import { flushOutbox } from './outbox.js';

export const EXCHANGE = 'orders';
export const DEAD_EXCHANGE = 'orders.dead';
export const QUEUE = 'fulfillment';
export const DEAD_QUEUE = 'fulfillment.dead';

const PREFETCH = 10;
const TIMEOUT_MS = 5000;
const MAX_RECONNECT_MS = 30_000;

export interface BrokerOptions {
  url: string;
  intervalMs: number;
  /** Tentativas por mensagem antes de ir para a fila de mensagens mortas. */
  attempts?: number;
  /** Espera depois da primeira falha; dobra a cada tentativa. */
  retryDelayMs?: number;
}

/**
 * Liga a caixa de saída ao RabbitMQ e consome a fila de separação. Sem broker, a loja continua
 * vendendo: os eventos esperam no banco e saem quando a conexão voltar.
 */
export class Broker {
  private readonly aborter = new AbortController();
  private running: Promise<void> = Promise.resolve();
  private readonly inFlight = new Set<Promise<void>>();

  constructor(
    private readonly db: Db,
    private readonly handle: (message: OrderMessage) => Promise<void>,
    private readonly log: FastifyBaseLogger,
    private readonly options: BrokerOptions,
  ) {}

  start() {
    this.running = this.run();
  }

  async stop() {
    this.aborter.abort();
    await this.running;
  }

  private async run() {
    let failures = 0;
    while (!this.aborter.signal.aborted) {
      try {
        await this.session(() => (failures = 0));
      } catch (err) {
        if (this.aborter.signal.aborted) return;
        this.log.warn({ err }, 'RabbitMQ indisponível; os eventos aguardam no banco');
      }
      await this.pause(Math.min(1000 * 2 ** failures++, MAX_RECONNECT_MS));
    }
  }

  /** Uma conexão, do começo ao fim. Qualquer falha encerra e `run` abre outra. */
  private async session(onReady: () => void) {
    const connection = await connect(this.options.url, { timeout: TIMEOUT_MS });
    let failure: Error | undefined;
    const fail = (error: Error) => (failure ??= error);
    connection.on('error', fail);
    connection.on('close', () => fail(new Error('conexão com o RabbitMQ encerrada')));
    try {
      const channel = await connection.createConfirmChannel();
      channel.on('error', fail);
      channel.on('close', () => fail(new Error('canal do RabbitMQ encerrado')));
      await this.declare(channel);
      await channel.prefetch(PREFETCH);
      const consumer = await channel.consume(QUEUE, (message) => {
        if (!message) return void fail(new Error('a fila foi removida no broker'));
        const work = this.process(channel, message).catch(fail as (e: unknown) => void);
        this.inFlight.add(work as Promise<void>);
        void work.finally(() => this.inFlight.delete(work as Promise<void>));
      });
      this.log.info('conectado ao RabbitMQ');
      onReady();
      while (!failure && !this.aborter.signal.aborted) {
        const sent = await flushOutbox(this.db, (messages) => this.publish(channel, messages));
        if (!sent) await this.pause(this.options.intervalMs);
      }
      if (failure) throw failure;
      // Encerramento normal: para de receber e termina o que já começou.
      await channel.cancel(consumer.consumerTag);
      await Promise.all(this.inFlight);
      await channel.waitForConfirms();
    } finally {
      await this.close(connection);
    }
  }

  private async declare(channel: ConfirmChannel) {
    await channel.assertExchange(EXCHANGE, 'topic', { durable: true });
    await channel.assertExchange(DEAD_EXCHANGE, 'topic', { durable: true });
    await channel.assertQueue(DEAD_QUEUE, {
      durable: true,
      arguments: { 'x-queue-type': 'quorum' },
    });
    await channel.bindQueue(DEAD_QUEUE, DEAD_EXCHANGE, '#');
    // Quorum: replicada entre os nós, e não perde mensagem se um deles cair.
    await channel.assertQueue(QUEUE, {
      durable: true,
      arguments: {
        'x-queue-type': 'quorum',
        // Mensagem que derruba o processo volta para a fila; este limite impede que derrube todos.
        'x-delivery-limit': 5,
        'x-dead-letter-exchange': DEAD_EXCHANGE,
        'x-dead-letter-strategy': 'at-least-once',
        'x-overflow': 'reject-publish',
      },
    });
    await channel.bindQueue(QUEUE, EXCHANGE, 'order.paid');
    await channel.bindQueue(QUEUE, EXCHANGE, 'order.refunded');
  }

  private async publish(channel: ConfirmChannel, messages: OrderMessage[]) {
    for (const message of messages) {
      channel.publish(EXCHANGE, message.type, Buffer.from(JSON.stringify(message)), {
        persistent: true,
        contentType: 'application/json',
        messageId: message.eventId,
        type: message.type,
        correlationId: message.correlationId,
      });
    }
    // A transação da caixa de saída está aberta: um broker mudo não pode prendê-la.
    await Promise.race([
      channel.waitForConfirms(),
      sleep(TIMEOUT_MS, undefined, { ref: false }).then(() => {
        throw new Error('o RabbitMQ não confirmou a publicação a tempo');
      }),
    ]);
  }

  private async process(channel: ConfirmChannel, raw: ConsumeMessage) {
    const log = this.log.child({
      reqId: raw.properties.correlationId,
      messageId: raw.properties.messageId,
    });
    const parsed = parse(raw.content);
    if (!parsed) {
      // Repetir não conserta uma mensagem fora do contrato.
      log.error('mensagem inválida enviada para a fila de mortas');
      return channel.nack(raw, false, false);
    }
    // As tentativas acontecem aqui, e não devolvendo a mensagem: o RabbitMQ 4 deixou de contar
    // devoluções no limite de entregas, e ela giraria para sempre.
    const attempts = this.options.attempts ?? 5;
    for (let attempt = 1; !this.aborter.signal.aborted; attempt++) {
      try {
        await this.handle(parsed);
        return channel.ack(raw);
      } catch (err) {
        if (attempt >= attempts) {
          log.error({ err, attempt }, 'mensagem enviada para a fila de mortas após tentativas');
          return channel.nack(raw, false, false);
        }
        log.warn({ err, attempt }, 'falha ao processar mensagem; vou tentar de novo');
        await this.pause((this.options.retryDelayMs ?? 1000) * 2 ** (attempt - 1));
      }
    }
    // Encerrando no meio das tentativas: outra instância continua.
    channel.nack(raw, false, true);
  }

  private pause(ms: number): Promise<void> {
    return sleep(ms, undefined, { signal: this.aborter.signal }).catch(() => {});
  }

  private async close(connection: ChannelModel) {
    await connection.close().catch(() => {});
  }
}

function parse(content: Buffer): OrderMessage | null {
  try {
    return orderEvent.parse(JSON.parse(content.toString('utf8')));
  } catch {
    return null;
  }
}
