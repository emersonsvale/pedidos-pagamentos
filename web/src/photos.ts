const files = import.meta.glob<string>('./assets/products/*.webp', {
  eager: true,
  import: 'default',
  query: '?url',
});

/** Foto do produto pelo SKU. Produto criado no admin ainda não tem foto: devolve undefined. */
export const photoOf = (sku: string) => files[`./assets/products/${sku.toLowerCase()}.webp`];

/** Cor de fundo de cada foto, para a tela inteira continuar o cenário dela. */
const BACKDROPS: Record<string, { back: string; ink: 'dark' | 'light' }> = {
  'cafe-250': { back: '#f3b02c', ink: 'dark' },
  'caneca-01': { back: '#ae1b32', ink: 'light' },
  'filtro-v60': { back: '#0c3f30', ink: 'light' },
  'moedor-m': { back: '#f0c3c4', ink: 'dark' },
  'kit-degusta': { back: '#2e1c15', ink: 'light' },
  'balanca-t': { back: '#f0b22f', ink: 'dark' },
};
export const backdropOf = (sku: string) => BACKDROPS[sku.toLowerCase()];
