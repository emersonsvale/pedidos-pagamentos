import { randomUUID } from 'node:crypto';
import Fastify, { type FastifyInstance } from 'fastify';
import { z } from 'zod';
import { signBody } from '../payments/signature.js';

/**
 * Imita, no desenvolvimento e nos testes, os dois endpoints da Pagsmile que usamos e o envio de
 * notificações assinadas. Segue a documentação pública; não substitui a homologação no sandbox.
 */
export type Failure = 'timeout' | 'timeout_after_create' | 'http_500' | 'invalid_body' | 'rejected';

interface Trade {
  trade_no: string;
  out_trade_no: string;
  order_amount: string;
  notify_url: string;
  trade_status: string;
}

export interface SimulatorOptions {
  appId: string;
  securityKey: string;
  publicUrl: string;
  /** Tempo que uma resposta "sem retorno" fica pendurada. */
  hangMs?: number;
}

const payInput = z.object({
  app_id: z.string(),
  out_trade_no: z.string().min(1).max(64),
  method: z.literal('PIX'),
  order_amount: z.string().regex(/^\d+\.\d{2}$/),
  order_currency: z.literal('BRL'),
  subject: z.string().min(1).max(128),
  notify_url: z.url(),
  buyer_id: z.string().min(1),
  timestamp: z.string().length(19),
  customer: z.object({
    name: z.string().min(1),
    identify: z.object({ type: z.literal('CPF'), number: z.string().regex(/^\d{11}$/) }),
  }),
});

export class Simulator {
  readonly trades = new Map<string, Trade>();
  /** Falhas a aplicar nas próximas chamadas, na ordem. */
  readonly failures: Failure[] = [];
  payCalls = 0;
  readonly app: FastifyInstance;

  constructor(private readonly options: SimulatorOptions) {
    this.app = Fastify({ forceCloseConnections: true });
    this.app.addContentTypeParser(
      'application/x-www-form-urlencoded',
      { parseAs: 'string' },
      (_request, _body, done) => done(null, null),
    );
    this.routes();
  }

  notificationFor(trade: Trade) {
    const body = JSON.stringify({
      trade_no: trade.trade_no,
      out_trade_no: trade.out_trade_no,
      app_id: this.options.appId,
      trade_status: trade.trade_status,
      amount: trade.order_amount,
      currency: 'BRL',
      method: 'PIX',
      timestamp: new Date().toISOString().slice(0, 19).replace('T', ' '),
    });
    const signature = signBody(this.options.securityKey, Buffer.from(body));
    return { body, signature: `t=${Math.floor(Date.now() / 1000)},v2=${signature}` };
  }

  private async setStatus(trade: Trade, status: string) {
    trade.trade_status = status;
    const { body, signature } = this.notificationFor(trade);
    await fetch(trade.notify_url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'pagsmile-signature': signature },
      body,
      signal: AbortSignal.timeout(5000),
    });
  }

  private routes() {
    const { appId, securityKey, publicUrl, hangMs = 60_000 } = this.options;
    const expectedAuth = `Basic ${Buffer.from(`${appId}:${securityKey}`).toString('base64')}`;
    const failed = (sub_code: string) => ({ code: '40002', msg: 'Business Failed', sub_code });
    const hang = () => new Promise((resolve) => setTimeout(resolve, hangMs).unref());

    this.app.register(async (api) => {
      api.addHook('preHandler', async (request, reply) => {
        if (request.headers.authorization !== expectedAuth) {
          return reply.status(400).send(failed('invalid-signature'));
        }
        const failure = this.failures[0];
        if (!failure || failure === 'timeout_after_create') return;
        this.failures.shift();
        if (failure === 'timeout') await hang();
        if (failure === 'invalid_body') {
          return reply.type('text/html').send('<html>gateway</html>');
        }
        if (failure === 'rejected') return reply.status(400).send(failed('invalid-parameter'));
        return reply.status(500).send({ code: '20000', msg: 'Service Unavailable' });
      });

      api.post('/trade/pay', async (request, reply) => {
        this.payCalls++;
        const input = payInput.safeParse(request.body);
        if (!input.success) return reply.status(400).send(failed('invalid-parameter'));
        const { out_trade_no, order_amount, notify_url } = input.data;
        if (this.trades.has(out_trade_no)) {
          return reply.status(400).send(failed('duplicate-out_trade_no'));
        }
        const trade: Trade = {
          trade_no: `SIM${randomUUID().replaceAll('-', '')}`,
          out_trade_no,
          order_amount,
          notify_url,
          trade_status: 'PROCESSING',
        };
        this.trades.set(out_trade_no, trade);
        if (this.failures[0] === 'timeout_after_create') {
          this.failures.shift();
          await hang();
        }
        return {
          code: '10000',
          msg: 'Success',
          trade_no: trade.trade_no,
          out_trade_no,
          trade_status: trade.trade_status,
          pay_url: `${publicUrl}/checkout/${out_trade_no}`,
          qr_code: `PIX-SIMULADO-SEM-VALOR-${trade.trade_no}`,
        };
      });

      api.post('/trade/query', async (request, reply) => {
        const { out_trade_no } = z.object({ out_trade_no: z.string() }).parse(request.body);
        const trade = this.trades.get(out_trade_no);
        // O código para "não encontrado" não está documentado; este é uma suposição.
        if (!trade) return reply.status(400).send(failed('trade-not-exist'));
        return {
          code: '10000',
          msg: 'Success',
          trade_no: trade.trade_no,
          out_trade_no,
          trade_status: trade.trade_status,
          order_amount: trade.order_amount,
          order_currency: 'BRL',
        };
      });
    });

    const params = z.object({
      outTradeNo: z.string().regex(/^[\w-]{1,64}$/),
      action: z.enum(['SUCCESS', 'EXPIRED', 'REFUNDED']).optional(),
    });

    this.app.get('/checkout/:outTradeNo', async (request, reply) => {
      const trade = this.trades.get(params.parse(request.params).outTradeNo);
      if (!trade) return reply.status(404).send('Cobrança não encontrada');
      const button = (action: string, label: string) =>
        `<form method="post" action="/checkout/${trade.out_trade_no}/${action}">
           <button>${label}</button></form>`;
      return reply.type('text/html').send(`<!doctype html><html lang="pt-BR">
        <meta charset="utf-8"><meta name="viewport" content="width=device-width">
        <title>Simulador de Pix</title>
        <style>body{font:16px system-ui;max-width:28rem;margin:3rem auto;padding:0 1rem}
        button{font:inherit;padding:.7rem 1rem;margin:.3rem 0;width:100%}</style>
        <h1>Simulador de Pix</h1>
        <p>Nenhum dinheiro é movimentado aqui.</p>
        <p>Valor: <b>R$ ${trade.order_amount.replace('.', ',')}</b><br>
        Situação: <b>${trade.trade_status}</b></p>
        ${button('SUCCESS', 'Simular pagamento')}
        ${button('EXPIRED', 'Simular expiração')}
        ${button('REFUNDED', 'Simular reembolso')}</html>`);
    });

    this.app.post('/checkout/:outTradeNo/:action', async (request, reply) => {
      const { outTradeNo, action } = params.parse(request.params);
      const trade = this.trades.get(outTradeNo);
      if (!trade || !action) return reply.status(404).send('Cobrança não encontrada');
      // Se o aviso não chegar, a reconciliação da aplicação descobre sozinha.
      await this.setStatus(trade, action).catch((error: unknown) => console.error(error));
      return reply.redirect(`/checkout/${outTradeNo}`, 303);
    });
  }
}
