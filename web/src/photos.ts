const files = import.meta.glob<string>('./assets/products/*.webp', {
  eager: true,
  import: 'default',
  query: '?url',
});

/** Foto do produto pelo SKU. Produto criado no admin ainda não tem foto: devolve undefined. */
export const photoOf = (sku: string) => files[`./assets/products/${sku.toLowerCase()}.webp`];
