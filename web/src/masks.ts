/** Cada máscara recebe o que foi digitado e devolve só o que o campo aceita, já formatado. */
export type Mask = (typed: string) => string;

const digits = (text: string, max: number) => text.replace(/\D/g, '').slice(0, max);

/** 110.323.418-82 */
export const cpfMask: Mask = (typed) =>
  digits(typed, 11)
    .replace(/^(\d{3})(\d)/, '$1.$2')
    .replace(/^(\d{3}\.\d{3})(\d)/, '$1.$2')
    .replace(/^(\d{3}\.\d{3}\.\d{3})(\d)/, '$1-$2');

const decimal = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2 });

/** Preenche pela direita, como numa maquininha: 3 4 9 0 vira 34,90. */
export const moneyMask: Mask = (typed) => {
  const cents = moneyCents(typed);
  return cents ? decimal.format(cents / 100) : '';
};
export const moneyCents = (text: string) => Number(digits(text.replace(/^[\s0.,]+/, ''), 7));

export const personMask: Mask = (typed) =>
  typed.replace(/[^\p{L}\p{M}' .-]/gu, '').replace(/^\s+|\s(?=\s)/g, '');

export const emailMask: Mask = (typed) => {
  const [local = '', ...domain] = typed.replace(/[^\w.%+'@-]/g, '').split('@');
  return domain.length ? `${local}@${domain.join('')}` : local;
};

export const skuMask: Mask = (typed) =>
  typed
    .normalize('NFD')
    .toUpperCase()
    .replace(/\s/g, '-')
    .replace(/[^A-Z0-9-]/g, '')
    .slice(0, 40);

/** Nome de produto ou de café: letras, números e a pontuação comum num rótulo. */
export const labelMask: Mask = (typed) =>
  typed.replace(/[^\p{L}\p{M}\p{N} ,.()/&%+'°\n-]/gu, '').replace(/^\s+| (?= )/g, '');

/** Confere os dois dígitos verificadores. O servidor confere de novo. */
export function isValidCpf(text: string): boolean {
  const cpf = digits(text, 11);
  if (cpf.length !== 11 || /^(\d)\1+$/.test(cpf)) return false;
  return [9, 10].every((size) => {
    const sum = [...cpf.slice(0, size)].reduce((acc, d, i) => acc + Number(d) * (size + 1 - i), 0);
    return ((sum * 10) % 11) % 10 === Number(cpf[size]);
  });
}
