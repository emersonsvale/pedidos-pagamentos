import { randomUUID } from 'node:crypto';
import type { FastifyBaseLogger } from 'fastify';
import { transaction, type Db } from '../db/pool.js';
import { AppError, notFound } from '../domain/errors.js';
import { recordEvent, type OrderStatus } from '../domain/orders.js';
import { nextPaymentStatus, type PaymentStatus } from '../domain/payment-status.js';
import { ProviderError, type ChargeState, type PaymentProvider } from './provider.js';

interface OrderRow {
  id: string;
  status: OrderStatus;
  total_cents: number;
  customer_name: string;
  customer_email: string;
}

interface PaymentRow {
  id: string;
  order_id: string;
  out_trade_no: string;
  amount_cents: number;
  currency: string;
  status: PaymentStatus;
}

export interface Context {
  correlationId: string;
  log: FastifyBaseLogger;
}

/** Depois disso, uma cobrança em "creating" é de um processo que caiu e pode ser retomada. */
const CREATING_LEASE = '60 seconds';

export class PaymentService {
  constructor(
    private readonly db: Db,
    private readonly provider: PaymentProvider,
  ) {}

  /**
   * Garante uma cobrança Pix em aberto para o pedido. Pode ser chamado quantas vezes for: se já
   * há cobrança pronta, ou outra requisição está criando uma, nada novo é enviado ao provedor.
   */
  async start(orderId: string, cpf: string, ctx: Context): Promise<void> {
    // Duas voltas bastam: a segunda só acontece quando a primeira descobre uma cobrança que
    // existe no provedor mas cujo QR code nunca chegou até nós.
    for (let round = 0; round < 2; round++) {
      const claim = await this.claim(orderId, ctx);
      if (!claim) return;
      const outcome = await this.submit(claim.order, claim.payment, cpf, ctx);
      if (outcome === 'done') return;
    }
    throw new AppError(502, 'provider_error', 'Não foi possível gerar o Pix. Tente novamente');
  }

  /** Reserva o direito de falar com o provedor. A chamada HTTP fica fora da transação. */
  private claim(
    orderId: string,
    ctx: Context,
  ): Promise<{ order: OrderRow; payment: PaymentRow } | null> {
    return transaction(this.db, async (tx) => {
      const orders = await tx.query<OrderRow>('SELECT * FROM orders WHERE id = $1 FOR UPDATE', [
        orderId,
      ]);
      const order = orders.rows[0];
      if (!order) throw notFound('Pedido');
      if (order.status !== 'awaiting_payment') {
        throw new AppError(409, 'order_not_payable', 'Este pedido não está aguardando pagamento');
      }

      const open = await tx.query<PaymentRow & { stale: boolean }>(
        `SELECT *, updated_at < now() - $2::interval AS stale FROM payments
         WHERE order_id = $1 AND status IN ('creating', 'pending', 'uncertain') FOR UPDATE`,
        [orderId, CREATING_LEASE],
      );
      const current = open.rows[0];
      if (current) {
        const canRetry =
          current.status === 'uncertain' || (current.status === 'creating' && current.stale);
        if (!canRetry) return null;
        // Mesmo out_trade_no: se a tentativa anterior chegou lá, o provedor acusa duplicidade.
        await tx.query(
          `UPDATE payments SET status = 'creating', updated_at = now() WHERE id = $1`,
          [current.id],
        );
        return { order, payment: current };
      }

      const id = randomUUID();
      const inserted = await tx.query<PaymentRow>(
        `INSERT INTO payments (id, order_id, out_trade_no, amount_cents, next_check_at)
         VALUES ($1, $2, $3, $4, now() + $5::interval) RETURNING *`,
        [id, orderId, id.replaceAll('-', ''), order.total_cents, CREATING_LEASE],
      );
      await recordEvent(tx, {
        orderId,
        paymentId: id,
        type: 'payment_status',
        to: 'creating',
        source: 'api',
        correlationId: ctx.correlationId,
      });
      return { order, payment: inserted.rows[0]! };
    });
  }

  private async submit(
    order: OrderRow,
    payment: PaymentRow,
    cpf: string,
    ctx: Context,
  ): Promise<'done' | 'retry_with_new_charge'> {
    try {
      const charge = await this.provider.createCharge({
        outTradeNo: payment.out_trade_no,
        amountCents: payment.amount_cents,
        orderId: order.id,
        customer: { name: order.customer_name, email: order.customer_email, cpf },
      });
      await this.leaveCreating(payment, 'pending', ctx, charge);
      return 'done';
    } catch (error) {
      if (!(error instanceof ProviderError)) throw error;
      ctx.log.warn(
        { paymentId: payment.id, kind: error.kind, reason: error.reason },
        'falha ao criar cobrança',
      );
      if (error.kind === 'duplicate') {
        // O QR code não é devolvido na consulta. Como o comprador nunca o viu, é seguro trocar
        // por uma cobrança nova; a antiga segue vigiada caso algum pagamento apareça nela.
        await this.leaveCreating(payment, 'superseded', ctx);
        return 'retry_with_new_charge';
      }
      if (error.kind === 'rejected') {
        await this.leaveCreating(payment, 'failed', ctx);
        throw new AppError(502, 'provider_rejected', 'O provedor de pagamento recusou a cobrança');
      }
      await this.leaveCreating(payment, 'uncertain', ctx);
      throw new AppError(
        503,
        'provider_unavailable',
        'O provedor de pagamento não respondeu. Tente de novo: você não será cobrado duas vezes',
      );
    }
  }

  /** Só muda quem ainda está em "creating": um webhook pode ter confirmado o Pix antes. */
  private leaveCreating(
    payment: PaymentRow,
    to: PaymentStatus,
    ctx: Context,
    charge?: { tradeNo: string; providerStatus: string; qrCode: string; payUrl: string | null },
  ): Promise<void> {
    return transaction(this.db, async (tx) => {
      // Toda transação trava o pedido antes da cobrança. Sem isto, a chave estrangeira do evento
      // travaria o pedido por último e haveria deadlock com um clique simultâneo.
      await tx.query('SELECT 1 FROM orders WHERE id = $1 FOR UPDATE', [payment.order_id]);
      const { rowCount } = await tx.query(
        `UPDATE payments SET status = $2, trade_no = COALESCE($3, trade_no),
           provider_status = COALESCE($4, provider_status), qr_code = $5, pay_url = $6,
           check_attempts = 0, updated_at = now(),
           next_check_at = CASE WHEN $2 = 'failed' THEN NULL ELSE now() + interval '15 seconds' END
         WHERE id = $1 AND status = 'creating'`,
        [payment.id, to, charge?.tradeNo, charge?.providerStatus, charge?.qrCode, charge?.payUrl],
      );
      if (!rowCount) return;
      await recordEvent(tx, {
        orderId: payment.order_id,
        paymentId: payment.id,
        type: 'payment_status',
        from: 'creating',
        to,
        source: 'api',
        correlationId: ctx.correlationId,
      });
    });
  }

  /** Pergunta o estado ao provedor e aplica. Único caminho que marca um pedido como pago. */
  async sync(outTradeNo: string, source: 'webhook' | 'reconciliation', ctx: Context) {
    const state = await this.provider.getCharge(outTradeNo);
    await this.apply(state, source, ctx);
  }

  private apply(state: ChargeState, source: string, ctx: Context): Promise<void> {
    return transaction(this.db, async (tx) => {
      // Trava o pedido antes da cobrança, como em todas as outras transações.
      const orders = await tx.query<OrderRow>(
        `SELECT o.* FROM orders o JOIN payments p ON p.order_id = o.id
         WHERE p.out_trade_no = $1 FOR UPDATE OF o`,
        [state.outTradeNo],
      );
      const payments = await tx.query<PaymentRow>(
        'SELECT * FROM payments WHERE out_trade_no = $1 FOR UPDATE',
        [state.outTradeNo],
      );
      const order = orders.rows[0];
      const payment = payments.rows[0];
      if (!order || !payment) return;

      const to = nextPaymentStatus(payment.status, state.providerStatus);
      if (!to) return;
      const event = {
        orderId: order.id,
        paymentId: payment.id,
        source,
        correlationId: ctx.correlationId,
      };

      if (
        to === 'paid' &&
        (state.amountCents !== payment.amount_cents || state.currency !== payment.currency)
      ) {
        ctx.log.error({ paymentId: payment.id }, 'valor confirmado difere do cobrado');
        await recordEvent(tx, { ...event, type: 'amount_mismatch' });
        await tx.query('UPDATE payments SET next_check_at = NULL WHERE id = $1', [payment.id]);
        return;
      }

      await tx.query(
        `UPDATE payments SET status = $2, provider_status = $3, trade_no = $4,
           next_check_at = NULL, updated_at = now() WHERE id = $1`,
        [payment.id, to, state.providerStatus, state.tradeNo],
      );
      await recordEvent(tx, { ...event, type: 'payment_status', from: payment.status, to });

      if (to === 'paid') {
        if (order.status === 'awaiting_payment') {
          await this.setOrderStatus(tx, order, 'paid', event);
        } else {
          ctx.log.error({ orderId: order.id }, 'segundo pagamento recebido no mesmo pedido');
          await recordEvent(tx, { ...event, type: 'duplicate_payment' });
        }
      }
      if (to === 'refunded' && order.status === 'paid') {
        // Devolver um pagamento em duplicidade não desfaz o pedido, que segue pago pelo outro.
        const others = await tx.query(
          `SELECT 1 FROM payments WHERE order_id = $1 AND status = 'paid' LIMIT 1`,
          [order.id],
        );
        if (!others.rowCount) await this.setOrderStatus(tx, order, 'refunded', event);
      }
    });
  }

  private async setOrderStatus(
    tx: Parameters<typeof recordEvent>[0],
    order: OrderRow,
    to: OrderStatus,
    event: { orderId: string; paymentId: string; source: string; correlationId: string },
  ) {
    await tx.query('UPDATE orders SET status = $2, updated_at = now() WHERE id = $1', [
      order.id,
      to,
    ]);
    await recordEvent(tx, { ...event, type: 'order_status', from: order.status, to });
  }
}
