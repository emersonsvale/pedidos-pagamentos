export interface ChargeRequest {
  outTradeNo: string;
  amountCents: number;
  orderId: string;
  customer: { name: string; email: string; cpf: string };
}

export interface CreatedCharge {
  tradeNo: string;
  providerStatus: string;
  qrCode: string;
  payUrl: string | null;
}

export interface ChargeState {
  outTradeNo: string;
  tradeNo: string;
  providerStatus: string;
  /** null quando o provedor devolve um valor que não é dinheiro exato. */
  amountCents: number | null;
  currency: string;
}

/** O que o domínio precisa de um provedor Pix. Trocar de provedor é implementar isto. */
export interface PaymentProvider {
  createCharge(request: ChargeRequest): Promise<CreatedCharge>;
  getCharge(outTradeNo: string): Promise<ChargeState>;
}

/**
 * - rejected: o provedor respondeu que não criou a cobrança.
 * - duplicate: já existe cobrança com este identificador.
 * - unknown: timeout, rede, 5xx ou resposta ilegível. A cobrança pode ou não existir.
 */
export type ProviderErrorKind = 'rejected' | 'duplicate' | 'unknown';

export class ProviderError extends Error {
  constructor(
    readonly kind: ProviderErrorKind,
    /** Código curto e seguro para log, sem corpo de resposta nem dados do comprador. */
    readonly reason: string,
    options?: ErrorOptions,
  ) {
    super(`Pagsmile: ${kind} (${reason})`, options);
  }
}
