/** Dinheiro circula em centavos inteiros; o texto decimal só existe na borda com o provedor. */
export function centsToDecimal(cents: number): string {
  return `${Math.trunc(cents / 100)}.${String(cents % 100).padStart(2, '0')}`;
}

/** Devolve null quando o texto não é um valor monetário exato, em vez de arredondar. */
export function decimalToCents(value: string): number | null {
  const match = /^(\d{1,9})(?:\.(\d{1,2})0*)?$/.exec(value);
  if (!match) return null;
  return Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
}
