export type PaymentStatus =
  | 'creating'
  | 'pending'
  | 'uncertain'
  | 'paid'
  | 'failed'
  | 'expired'
  | 'cancelled'
  | 'superseded'
  | 'refunded';

const FROM_PROVIDER: Record<string, PaymentStatus> = {
  SUCCESS: 'paid',
  // Um reembolso pedido e ainda não concluído não desfaz o pagamento.
  REFUND_VERIFYING: 'paid',
  REFUND_PROCESSING: 'paid',
  REFUND_REVOKE: 'paid',
  REFUND_REFUSED: 'paid',
  REFUNDED: 'refunded',
  EXPIRED: 'expired',
  CANCEL: 'cancelled',
  REFUSED: 'failed',
};

const OPEN: PaymentStatus[] = ['creating', 'pending', 'uncertain'];

export const isOpen = (status: PaymentStatus) => OPEN.includes(status);

/**
 * Próximo estado da cobrança, ou null quando nada muda. Mensagens podem chegar repetidas ou
 * fora de ordem, então um pagamento confirmado nunca regride por causa de um aviso atrasado.
 * O inverso vale: dinheiro recebido é registrado mesmo numa cobrança dada como encerrada.
 */
export function nextPaymentStatus(
  current: PaymentStatus,
  providerStatus: string,
): PaymentStatus | null {
  const target = FROM_PROVIDER[providerStatus];
  if (!target || target === current || current === 'refunded') return null;
  if (target === 'paid' || target === 'refunded') return target;
  return isOpen(current) ? target : null;
}
