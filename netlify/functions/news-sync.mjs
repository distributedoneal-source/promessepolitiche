// Funzione programmata: ogni ora legge i feed delle testate e aggiorna "Dalla stampa".
import pg from 'pg';
import { syncNews } from '../lib/news.mjs';
import { SCHEMA_SQL } from '../lib/schema.mjs';
import { PROMISE_KW } from '../lib/promise-ids.mjs';

export default async () => {
  const connectionString = process.env.DATABASE_URL || process.env.NETLIFY_DATABASE_URL;
  if (!connectionString) { console.log('[news] DATABASE_URL mancante'); return new Response('no db', { status: 503 }); }
  const pool = new pg.Pool({ connectionString, max: 1, ssl: /localhost|127\.0\.0\.1/.test(connectionString) ? false : { rejectUnauthorized: false } });
  try {
    await pool.query(SCHEMA_SQL);
    const report = await syncNews({ pool, promiseKw: PROMISE_KW });
    console.log('[news]', JSON.stringify(report));
    return new Response(JSON.stringify(report), { headers: { 'content-type': 'application/json' } });
  } finally { await pool.end(); }
};

export const config = { schedule: '@hourly' };
