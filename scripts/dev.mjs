// Server locale per sviluppo: sito statico da public/ + API su /api/*.
// Usa DATABASE_URL se c'è, altrimenti un database in memoria (si azzera a ogni avvio).
//   npm run build && npm run dev        → http://localhost:8888
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHandler } from '../netlify/lib/core.mjs';
import { PROMISE_IDS, PROMISE_KW } from '../netlify/lib/promise-ids.mjs';
import { syncNews } from '../netlify/lib/news.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../public');
const PORT = +process.env.PORT || 8888;
const env = { SESSION_SECRET: 'sviluppo-locale-'.padEnd(40, 'x'), ...process.env };

let pool;
if (env.DATABASE_URL) {
  const pg = (await import('pg')).default;
  pool = new pg.Pool({ connectionString: env.DATABASE_URL });
  console.log('Database: ' + env.DATABASE_URL.replace(/:[^:@/]+@/, ':***@'));
} else {
  const { newDb } = await import('pg-mem');
  const db = newDb();
  db.public.registerFunction({ name: 'now', returns: 'timestamptz', implementation: () => new Date(), impure: true });
  pool = new (db.adapters.createPg().Pool)();
  console.log('Database: in memoria (imposta DATABASE_URL per usare Postgres)');
}
// NEWS_FIXTURE=cartella → i feed si leggono da file locali (pagellapolitica.html, ansa.xml, ilpost.xml, open.xml)
const fetchFn = env.NEWS_FIXTURE
  ? async (u) => { const f = u.includes('pagellapolitica') ? 'pagellapolitica.html' : u.includes('ansa') ? 'ansa.xml' : u.includes('ilpost') ? 'ilpost.xml' : 'open.xml'; const p = path.join(env.NEWS_FIXTURE, f); return { ok: fs.existsSync(p), status: fs.existsSync(p) ? 200 : 404, text: async () => fs.readFileSync(p, 'utf8') }; }
  : globalThis.fetch;
const handler = createHandler({ pool, env, promiseIds: PROMISE_IDS, promiseKw: PROMISE_KW, fetchFn });
if (env.NEWS_FIXTURE) handler(new Request('http://localhost/api/health')).then(() => syncNews({ pool, promiseKw: PROMISE_KW, fetchFn })).then((r) => console.log('Stampa: ' + r.map((x) => `${x.source} +${x.saved}${x.error ? ' (' + x.error + ')' : ''}`).join(' · '))).catch((e) => console.log('Stampa non aggiornata: ' + e.message));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };

http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  if (url.pathname.startsWith('/api/')) {
    const chunks = []; for await (const c of req) chunks.push(c);
    const r = await handler(new Request(url, { method: req.method, headers: req.headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(chunks) }));
    const headers = Object.fromEntries(r.headers); res.writeHead(r.status, headers); res.end(Buffer.from(await r.arrayBuffer()));
    return;
  }
  let file = path.join(root, decodeURIComponent(url.pathname));
  if (!file.startsWith(root)) { res.writeHead(403); return res.end(); }
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  if (!fs.existsSync(file)) { res.writeHead(404, { 'content-type': 'text/plain' }); return res.end('Non trovato'); }
  res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
}).listen(PORT, () => console.log(`Promesse Politiche in locale: http://localhost:${PORT}`));
