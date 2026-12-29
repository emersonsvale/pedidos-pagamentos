import { migrate } from './migrate.js';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('Defina DATABASE_URL');
const applied = await migrate(url);
console.log(applied.length ? `Migrações aplicadas: ${applied.join(', ')}` : 'Banco já atualizado');
