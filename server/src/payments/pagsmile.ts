import { z } from 'zod';
import { centsToDecimal, decimalToCents } from '../domain/money.js';
import {
  ProviderError,
  type ChargeRequest,
  type ChargeState,
  type CreatedCharge,
  type PaymentProvider,
} from './provider.js';

// Contratos: https://docs.pagsmile.com/payin/submit-a-payin/brazil/pix
//            https://docs.pagsmile.com/reference/payin/payin-detail
const envelope = z.object({
  code: z.string(),
  sub_code: z
    .string()
    .regex(/^[\w-]{1,60}$/)
    .optional()
    .catch(undefined),
});

const createdSchema = z.object({
  trade_no: z.string().min(1),
  out_trade_no: z.string(),
  trade_status: z.string().min(1),
  qr_code: z.string().min(1),
  pay_url: z.string().optional(),
});

const stateSchema = z.object({
  trade_no: z.string().min(1),
  out_trade_no: z.string(),
  trade_status: z.string().min(1),
  order_amount: z.coerce.string(),
  order_currency: z.string(),
});

export interface PagsmileConfig {
  baseUrl: string;
  appId: string;
  securityKey: string;
  timeoutMs: number;
  notifyUrl: string;
}

const timestamp = () => new Date().toISOString().slice(0, 19).replace('T', ' ');

/** Só http(s): o endereço vira link na tela do comprador. */
function safeUrl(value: string | undefined): string | null {
  if (!value || !URL.canParse(value)) return null;
  return /^https?:$/.test(new URL(value).protocol) ? value : null;
}

export class PagsmileProvider implements PaymentProvider {
  constructor(private readonly config: PagsmileConfig) {}

  async createCharge(request: ChargeRequest): Promise<CreatedCharge> {
    const body = await this.post('/trade/pay', createdSchema, {
      out_trade_no: request.outTradeNo,
      method: 'PIX',
      order_amount: centsToDecimal(request.amountCents),
      order_currency: 'BRL',
      subject: `Pedido ${request.orderId}`,
      notify_url: this.config.notifyUrl,
      buyer_id: request.orderId,
      customer: {
        name: request.customer.name,
        email: request.customer.email,
        identify: { type: 'CPF', number: request.customer.cpf },
      },
    });
    this.assertSameTrade(body.out_trade_no, request.outTradeNo);
    return {
      tradeNo: body.trade_no,
      providerStatus: body.trade_status,
      qrCode: body.qr_code,
      payUrl: safeUrl(body.pay_url),
    };
  }

  async getCharge(outTradeNo: string): Promise<ChargeState> {
    const body = await this.post('/trade/query', stateSchema, { out_trade_no: outTradeNo });
    this.assertSameTrade(body.out_trade_no, outTradeNo);
    return {
      outTradeNo,
      tradeNo: body.trade_no,
      providerStatus: body.trade_status,
      amountCents: decimalToCents(body.order_amount),
      currency: body.order_currency,
    };
  }

  private assertSameTrade(received: string, expected: string) {
    if (received !== expected) throw new ProviderError('unknown', 'trade_mismatch');
  }

  private async post<T>(path: string, schema: z.ZodType<T>, payload: object): Promise<T> {
    const { baseUrl, appId, securityKey, timeoutMs } = this.config;
    let status: number;
    let json: unknown;
    try {
      const response = await fetch(new URL(path, baseUrl), {
        method: 'POST',
        headers: {
          'content-type': 'application/json; charset=UTF-8',
          authorization: `Basic ${Buffer.from(`${appId}:${securityKey}`).toString('base64')}`,
        },
        body: JSON.stringify({ app_id: appId, timestamp: timestamp(), ...payload }),
        redirect: 'error',
        // Cobre também a leitura do corpo, não só a chegada dos cabeçalhos.
        signal: AbortSignal.timeout(timeoutMs),
      });
      status = response.status;
      json = await response.json();
    } catch (error) {
      const timedOut = error instanceof Error && error.name === 'TimeoutError';
      throw new ProviderError('unknown', timedOut ? 'timeout' : 'network_or_invalid_body', {
        cause: error,
      });
    }

    const head = envelope.safeParse(json);
    if (status >= 500 || !head.success) throw new ProviderError('unknown', `http_${status}`);
    if (head.data.code !== '10000') {
      const reason = head.data.sub_code ?? `code_${status}`;
      if (reason === 'duplicate-out_trade_no') throw new ProviderError('duplicate', reason);
      // 40002 é recusa de negócio, e no sandbox ela chega com HTTP 200. Dos 4xx, só 408 e 429
      // são temporários.
      const definitive =
        head.data.code === '40002' || (status >= 400 && status !== 408 && status !== 429);
      throw new ProviderError(definitive ? 'rejected' : 'unknown', reason);
    }
    const parsed = schema.safeParse(json);
    if (!parsed.success) throw new ProviderError('unknown', 'unexpected_response');
    return parsed.data;
  }
}
