import { describe, expect, it } from 'vitest';
import { loadEnv } from '../src/config/env.js';
import { isValidCpf } from '../src/domain/cpf.js';
import { centsToDecimal, decimalToCents } from '../src/domain/money.js';
import { nextPaymentStatus } from '../src/domain/payment-status.js';
import { isValidSignature, signBody } from '../src/payments/signature.js';

describe('dinheiro', () => {
  it('converte sem perder centavos', () => {
    for (const cents of [1, 10, 105, 3490, 5_000_000]) {
      expect(decimalToCents(centsToDecimal(cents))).toBe(cents);
    }
    expect(decimalToCents('12')).toBe(1200);
    expect(decimalToCents('12.5')).toBe(1250);
    expect(decimalToCents('12.500')).toBe(1250);
  });

  it('recusa em vez de arredondar', () => {
    for (const value of ['12.345', '-1.00', '1e3', '1,00', '', ' 1.00']) {
      expect(decimalToCents(value)).toBeNull();
    }
  });
});

describe('CPF', () => {
  it('confere os dígitos verificadores', () => {
    expect(isValidCpf('11032341882')).toBe(true);
    expect(isValidCpf('11032341883')).toBe(false);
    expect(isValidCpf('11111111111')).toBe(false);
    expect(isValidCpf('1103234188')).toBe(false);
  });
});

describe('transições da cobrança', () => {
  it('não regride um pagamento confirmado', () => {
    for (const late of ['PROCESSING', 'EXPIRED', 'CANCEL', 'REFUSED', 'SUCCESS']) {
      expect(nextPaymentStatus('paid', late)).toBeNull();
    }
  });

  it('registra dinheiro recebido mesmo em cobrança encerrada', () => {
    for (const closed of ['expired', 'cancelled', 'superseded', 'failed'] as const) {
      expect(nextPaymentStatus(closed, 'SUCCESS')).toBe('paid');
    }
  });

  it('ignora status desconhecido e não reabre reembolso', () => {
    expect(nextPaymentStatus('pending', 'NOVO_STATUS')).toBeNull();
    expect(nextPaymentStatus('refunded', 'SUCCESS')).toBeNull();
    expect(nextPaymentStatus('paid', 'REFUNDED')).toBe('refunded');
  });
});

describe('assinatura da notificação', () => {
  const body = Buffer.from('{"a":1}');
  const valid = signBody('chave', body);

  it('aceita a correta e recusa o resto', () => {
    expect(isValidSignature('chave', body, `t=1700000000,v2=${valid}`)).toBe(true);
    expect(isValidSignature('chave', Buffer.from('{"a":2}'), `t=1,v2=${valid}`)).toBe(false);
    expect(isValidSignature('outra', body, `t=1,v2=${valid}`)).toBe(false);
    for (const header of [undefined, '', 'v2=', `v2=${valid}`, `t=1,v2=${valid}00`, 't=1,v2=zz']) {
      expect(isValidSignature('chave', body, header)).toBe(false);
    }
  });
});

describe('configuração', () => {
  it('falha ao iniciar sem mostrar o valor do segredo', () => {
    const run = () => loadEnv({ ADMIN_PASSWORD: 'curta', DATABASE_URL: 'x' });
    expect(run).toThrow(/ADMIN_PASSWORD/);
    expect(run).not.toThrow(/curta/);
  });
});
