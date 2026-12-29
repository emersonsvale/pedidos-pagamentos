/** Número com DDI e DDD, só dígitos. O padrão não existe (DDD 00): defina o real no build. */
const WHATSAPP = import.meta.env.VITE_WHATSAPP_NUMBER || '5500000000000';

export const whatsappUrl = `https://wa.me/${WHATSAPP}?text=${encodeURIComponent('Olá! Vim pela loja Torra e queria uma ajuda.')}`;

/** Faixa do topo. No celular só a primeira aparece. */
export const HIGHLIGHTS = [
  'Frete grátis para todo o Brasil',
  'Café moído na hora do envio',
  'Pix confirmado na hora',
];
