import 'dotenv/config';
import { pool } from './db.js';
try { await pool.query("\n" + (await import('node:fs/promises')).readFile(new URL('../db/seed.sql', import.meta.url), 'utf8')); console.log('Dados de demonstração carregados.'); }
finally { await pool.end(); }
