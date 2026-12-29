import type { Grind } from './api';

const money = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const date = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

export const brl = (cents: number) => money.format(cents / 100);
export const when = (iso: string) => date.format(new Date(iso));

/** "2026-12-29" vira "29/12", sem passar por Date, que mudaria o dia conforme o fuso. */
export const dayLabel = (day: string) => day.slice(5).split('-').reverse().join('/');

const LABELS: Record<string, string> = {
  awaiting_payment: 'Aguardando pagamento',
  paid: 'Pago',
  refunded: 'Reembolsado',
  creating: 'Gerando Pix',
  pending: 'Pix gerado',
  uncertain: 'Sem resposta do provedor',
  failed: 'Recusado',
  expired: 'Pix expirado',
  cancelled: 'Pix cancelado',
  superseded: 'Substituído por outro Pix',
};
export const statusLabel = (status: string | null) => (status && LABELS[status]) || status || '';

const SOURCES: Record<string, string> = {
  api: 'loja',
  queue: 'fila de mensagens',
  webhook: 'aviso do provedor',
  reconciliation: 'conferência automática',
};
export const sourceLabel = (source: string) => SOURCES[source] ?? source;

export function eventLabel(event: { type: string; toStatus: string | null }): string {
  if (event.type === 'amount_mismatch') return 'Atenção: valor pago diferente do cobrado';
  if (event.type === 'duplicate_payment') return 'Atenção: segundo pagamento, precisa de reembolso';
  if (event.type === 'fulfillment_status') {
    return event.toStatus === 'cancelled' ? 'Separação cancelada' : 'Pedido na fila de separação';
  }
  const subject = event.type === 'order_status' ? 'Pedido' : 'Cobrança';
  return `${subject}: ${statusLabel(event.toStatus)}`;
}

/** Da mais grossa para a mais fina, que é a ordem em que o moedor é regulado. */
export const GRINDS: { value: Grind; option: string; use: string; label: string }[] = [
  { value: 'whole', option: 'Em grão', use: 'Para moer em casa', label: 'em grão' },
  { value: 'coarse', option: 'Grossa', use: 'Prensa francesa', label: 'moagem grossa' },
  { value: 'medium', option: 'Média', use: 'Coador e cafeteira elétrica', label: 'moagem média' },
  { value: 'fine', option: 'Fina', use: 'Espresso e cafeteira italiana', label: 'moagem fina' },
];

const grindLabel = (grind: Grind) => GRINDS.find((g) => g.value === grind)?.label ?? grind;

/** Uma frase por café. Num produto de um café só, o nome dele já está no do produto. */
export const grindLines = (coffees: { name: string; grind: Grind }[]) =>
  coffees.map((c) =>
    coffees.length > 1 ? `${c.name}: ${grindLabel(c.grind)}` : grindLabel(c.grind),
  );
