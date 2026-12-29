import { seedDemoOrders } from './demo-orders.js';
import { createPool } from './pool.js';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('Defina DATABASE_URL');

const products = [
  [
    'CAFE-250',
    'Café especial 250 g',
    'Torra média, notas de chocolate e castanha.',
    3490,
    ['Café especial'],
  ],
  ['CANECA-01', 'Caneca esmaltada', 'Caneca de 350 ml, resistente a quedas.', 4500],
  ['FILTRO-V60', 'Coador V60', 'Suporte cônico de cerâmica para café filtrado.', 8990],
  ['MOEDOR-M', 'Moedor manual', 'Lâminas cônicas de aço com ajuste de moagem.', 15900],
  [
    'KIT-DEGUSTA',
    'Kit degustação',
    'Quatro cafés de regiões diferentes, 100 g cada.',
    6990,
    ['Sul de Minas', 'Cerrado Mineiro', 'Mogiana', 'Chapada Diamantina'],
  ],
  ['BALANCA-T', 'Balança com cronômetro', 'Precisão de 0,1 g e recarga por USB-C.', 12900],
];

const db = createPool(url);
// A loja mostra o mais novo primeiro: gravar de trás para a frente mantém a ordem da lista.
for (const product of products.toReversed()) {
  await db.query(
    `INSERT INTO products (sku, name, description, price_cents, coffees)
     VALUES ($1, $2, $3, $4, COALESCE($5::text[], '{}'))
     ON CONFLICT (sku) DO NOTHING`,
    [...product, ...(product.length === 4 ? [null] : [])],
  );
}
console.log(`${products.length} produtos de exemplo garantidos`);
if (process.env.DEMO_ORDERS === 'true') {
  console.log(`${await seedDemoOrders(db)} pedidos de demonstração criados`);
}
await db.end();
