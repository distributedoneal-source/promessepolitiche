// Logica del backend, separata dal runtime Netlify così si può testare con un DB in memoria.
import crypto from 'node:crypto';
import { SCHEMA_SQL } from './schema.mjs';
import { syncNews } from './news.mjs';

// ---------- base58 (alfabeto Bitcoin, usato da Solana) ----------
const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
export function b58decode(str) {
  if (typeof str !== 'string' || !str.length || str.length > 120) throw new Error('base58 non valido');
  let bytes = [0];
  for (const ch of str) {
    const v = B58.indexOf(ch);
    if (v < 0) throw new Error('base58 non valido');
    let carry = v;
    for (let i = 0; i < bytes.length; i++) { carry += bytes[i] * 58; bytes[i] = carry & 0xff; carry >>= 8; }
    while (carry) { bytes.push(carry & 0xff); carry >>= 8; }
  }
  for (const ch of str) { if (ch === '1') bytes.push(0); else break; }
  return Buffer.from(bytes.reverse());
}
export function b58encode(buf) {
  const bytes = [...buf];
  let digits = [0];
  for (const b of bytes) {
    let carry = b;
    for (let i = 0; i < digits.length; i++) { carry += digits[i] << 8; digits[i] = carry % 58; carry = (carry / 58) | 0; }
    while (carry) { digits.push(carry % 58); carry = (carry / 58) | 0; }
  }
  let out = '';
  for (const b of bytes) { if (b === 0) out += '1'; else break; }
  for (let i = digits.length - 1; i >= 0; i--) out += B58[digits[i]];
  return out;
}

// ---------- firma Solana (ed25519) ----------
export function isWallet(w) {
  try { return typeof w === 'string' && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(w) && b58decode(w).length === 32; } catch { return false; }
}
export function verifySolanaSignature(wallet, message, signature) {
  const pub = b58decode(wallet);
  let sig;
  try { sig = b58decode(signature); } catch { sig = Buffer.from(String(signature), 'base64'); }
  if (pub.length !== 32 || sig.length !== 64) return false;
  const key = crypto.createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: pub.toString('base64url') }, format: 'jwk' });
  return crypto.verify(null, Buffer.from(message, 'utf8'), key, sig);
}

// ---------- sessione firmata (cookie HttpOnly) ----------
const COOKIE = 'pp_session';
const SESSION_DAYS = 30;
function hmac(secret, data) { return crypto.createHmac('sha256', secret).update(data).digest('base64url'); }
export function makeSession(secret, wallet, now = Date.now()) {
  const body = Buffer.from(JSON.stringify({ w: wallet, exp: now + SESSION_DAYS * 864e5 })).toString('base64url');
  return body + '.' + hmac(secret, body);
}
export function readSession(secret, token, now = Date.now()) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [body, mac] = token.split('.');
  const good = hmac(secret, body);
  if (mac.length !== good.length || !crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(good))) return null;
  try { const d = JSON.parse(Buffer.from(body, 'base64url').toString()); return d.exp > now && isWallet(d.w) ? d.w : null; } catch { return null; }
}
function getCookie(req, name) {
  const raw = req.headers.get('cookie') || '';
  for (const part of raw.split(';')) { const [k, ...v] = part.trim().split('='); if (k === name) return v.join('='); }
  return null;
}

// ---------- utilità HTTP ----------
const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers }
});
const fail = (status, error) => json({ error }, status);
const STAGES_PROP = ['pubblicata', 'adottata', 'depositata', 'approvata'];
const THEMES = ['Fisco', 'Lavoro', 'Sanità', 'Scuola e università', 'Giustizia', 'Casa', 'Trasporti', 'Ambiente ed energia', 'Pubblica amministrazione', 'Sicurezza', 'Diritti', 'Altro'];
const LEVELS = ['Comune', 'Regione', 'Stato', 'Unione europea'];
const INSTRUMENTS = ['Legge', 'Decreto', 'Delibera', 'Non so'];
const REPORT_KINDS = ['errore', 'fonte', 'aggiornamento', 'altro'];
const CONTACT_KINDS = ['redazione', 'organizzazione', 'scuola', 'politica', 'altro'];
const isEmail = (e) => /^[^\s@<>"']{1,64}@[^\s@<>"']{1,190}\.[a-z]{2,}$/i.test(e);
const romeDay = (d = new Date()) => d.toLocaleDateString('sv-SE', { timeZone: 'Europe/Rome' });
const clientIp = (req) => req.headers.get('x-nf-client-connection-ip') || (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'sconosciuto';
const clean = (v, max) => typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, max) : '';

export function nonceMessage(wallet, nonce, iso) {
  return `Promesse Politiche vuole verificare che questo wallet è tuo.\n\nWallet: ${wallet}\nNonce: ${nonce}\nData: ${iso}\n\nFirmare non costa nulla e non autorizza nessuna transazione.`;
}

// ---------- handler ----------
export function createHandler({ pool, env, promiseIds, promiseKw = [], fetchFn }) {
  let ready = null;
  const migrate = () => (ready ??= pool.query(SCHEMA_SQL).catch((e) => { ready = null; throw e; }));
  const admins = new Set(String(env.ADMIN_WALLETS || '').split(',').map((s) => s.trim()).filter(Boolean));
  const secret = env.SESSION_SECRET;
  const promiseSet = new Set(promiseIds);

  return async function handler(req) {
    if (!secret || secret.length < 32) return fail(500, 'SESSION_SECRET mancante o troppo corto');
    const url = new URL(req.url);
    const path = url.pathname.replace(/^\/\.netlify\/functions\/api/, '/api').replace(/\/+$/, '');
    const method = req.method.toUpperCase();

    // Le richieste che modificano dati devono arrivare dal sito stesso (difesa CSRF insieme a SameSite=Lax).
    if (method !== 'GET') {
      const origin = req.headers.get('origin');
      const allowed = (env.SITE_ORIGIN || url.origin).replace(/\/$/, '');
      if (origin && origin !== allowed && origin !== url.origin) return fail(403, 'Origine non consentita');
      if (!(req.headers.get('content-type') || '').includes('application/json')) return fail(415, 'Serve JSON');
    }
    const body = method === 'POST' ? await req.json().catch(() => ({})) : {};
    const wallet = readSession(secret, getCookie(req, COOKIE));
    const isAdmin = !!wallet && admins.has(wallet);
    const cookieAttrs = `Path=/; HttpOnly; SameSite=Lax${url.protocol === 'https:' ? '; Secure' : ''}`;

    try {
      await migrate();

      if (path === '/api/health') return json({ ok: true });

      // --- autenticazione con firma del wallet ---
      if (path === '/api/auth/nonce' && method === 'GET') {
        const w = url.searchParams.get('wallet');
        if (!isWallet(w)) return fail(400, 'Indirizzo wallet non valido');
        const nonce = crypto.randomBytes(16).toString('hex');
        const message = nonceMessage(w, nonce, new Date().toISOString());
        await pool.query("DELETE FROM auth_nonces WHERE created_at < now() - interval '1 hour'");
        await pool.query('INSERT INTO auth_nonces (nonce, wallet, message) VALUES ($1, $2, $3)', [nonce, w, message]);
        return json({ message });
      }
      if (path === '/api/auth/verify' && method === 'POST') {
        const w = body.wallet, message = String(body.message || ''), sig = String(body.signature || '');
        if (!isWallet(w)) return fail(400, 'Indirizzo wallet non valido');
        const nonce = (message.match(/Nonce: ([0-9a-f]{32})/) || [])[1];
        if (!nonce) return fail(400, 'Messaggio non valido');
        const { rows } = await pool.query("SELECT wallet, message, used, created_at > now() - interval '10 minutes' AS fresh FROM auth_nonces WHERE nonce = $1", [nonce]);
        const row = rows[0];
        if (!row || row.used || !row.fresh || row.wallet !== w || row.message !== message) return fail(400, 'Richiesta scaduta: riprova');
        if (!verifySolanaSignature(w, message, sig)) return fail(401, 'Firma non valida');
        await pool.query('UPDATE auth_nonces SET used = true WHERE nonce = $1', [nonce]);
        return json({ wallet: w, isAdmin: admins.has(w) }, 200, { 'set-cookie': `${COOKIE}=${makeSession(secret, w)}; ${cookieAttrs}; Max-Age=${SESSION_DAYS * 86400}` });
      }
      if (path === '/api/auth/logout' && method === 'POST') {
        return json({ ok: true }, 200, { 'set-cookie': `${COOKIE}=; ${cookieAttrs}; Max-Age=0` });
      }
      if (path === '/api/me' && method === 'GET') return json({ wallet, isAdmin });

      // --- sostegni: 1 wallet = 1 sostegno ---
      if (path === '/api/supports' && method === 'GET') {
        const { rows } = await pool.query('SELECT target_type, target_id, count(*)::int AS n FROM supports GROUP BY target_type, target_id');
        const counts = {};
        for (const r of rows) counts[`${r.target_type}:${r.target_id}`] = r.n;
        let mine = [];
        if (wallet) mine = (await pool.query('SELECT target_type, target_id FROM supports WHERE wallet = $1', [wallet])).rows.map((r) => `${r.target_type}:${r.target_id}`);
        return json({ counts, mine });
      }
      if (path === '/api/supports' && method === 'POST') {
        if (!wallet) return fail(401, 'Collega il wallet');
        const type = body.type, id = String(body.id || '');
        if (type === 'promise') { if (!promiseSet.has(id)) return fail(404, 'Promessa inesistente'); }
        else if (type === 'proposal') {
          const { rows } = await pool.query("SELECT 1 FROM proposals WHERE id = $1 AND status = 'published'", [id]);
          if (!rows.length) return fail(404, 'Proposta inesistente');
        } else return fail(400, 'Tipo non valido');
        if (body.on === false) await pool.query('DELETE FROM supports WHERE wallet = $1 AND target_type = $2 AND target_id = $3', [wallet, type, id]);
        else await pool.query('INSERT INTO supports (wallet, target_type, target_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [wallet, type, id]);
        const { rows } = await pool.query('SELECT count(*)::int AS n FROM supports WHERE target_type = $1 AND target_id = $2', [type, id]);
        return json({ count: rows[0].n, on: body.on !== false });
      }

      // --- proposte dei cittadini ---
      if (path === '/api/proposals' && method === 'GET') {
        const { rows } = await pool.query("SELECT id, title, problem, proposal, theme, level, instrument, source_url, signature_name, stage, created_at, published_at FROM proposals WHERE status = 'published' ORDER BY published_at DESC LIMIT 500");
        return json({ proposals: rows });
      }
      if (path === '/api/proposals/mine' && method === 'GET') {
        if (!wallet) return json({ proposals: [] });
        const { rows } = await pool.query('SELECT id, title, status, stage, reject_reason, created_at FROM proposals WHERE wallet = $1 ORDER BY created_at DESC LIMIT 50', [wallet]);
        return json({ proposals: rows });
      }
      if (path === '/api/proposals' && method === 'POST') {
        if (!wallet) return fail(401, 'Collega il wallet per inviare una proposta');
        const p = {
          title: clean(body.title, 90), problem: clean(body.problem, 600), proposal: clean(body.proposal, 1200),
          theme: clean(body.theme, 40), level: clean(body.level, 30), instrument: clean(body.instrument, 20),
          source_url: clean(body.source_url, 300), signature_name: clean(body.signature_name, 40)
        };
        if (p.title.length < 8 || p.problem.length < 20 || p.proposal.length < 30) return fail(400, 'Titolo, problema e proposta sono troppo brevi');
        if (!THEMES.includes(p.theme) || !LEVELS.includes(p.level) || !INSTRUMENTS.includes(p.instrument)) return fail(400, 'Tema, livello o strumento non validi');
        if (p.source_url && !/^https:\/\/[^\s<>"']+$/.test(p.source_url)) return fail(400, 'La fonte deve iniziare con https://');
        const { rows: recent } = await pool.query("SELECT count(*)::int AS n FROM proposals WHERE wallet = $1 AND created_at > now() - interval '1 day'", [wallet]);
        if (recent[0].n >= 3) return fail(429, 'Massimo 3 proposte al giorno per wallet');
        const id = crypto.randomBytes(6).toString('hex');
        await pool.query(
          'INSERT INTO proposals (id, wallet, title, problem, proposal, theme, level, instrument, source_url, signature_name) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
          [id, wallet, p.title, p.problem, p.proposal, p.theme, p.level, p.instrument, p.source_url || null, p.signature_name || null]
        );
        return json({ id, status: 'pending' }, 201);
      }

      // --- segnalazioni di errori o fonti (wallet facoltativo) ---
      if (path === '/api/reports' && method === 'POST') {
        if (body.website) return json({ ok: true }, 201); // campo trappola per i bot
        const pid = String(body.promise_id || '');
        if (pid !== 'generale' && !promiseSet.has(pid)) return fail(404, 'Promessa inesistente');
        const kind = body.kind, text = clean(body.text, 800), src = clean(body.source_url, 300);
        if (!REPORT_KINDS.includes(kind)) return fail(400, 'Tipo di segnalazione non valido');
        if (text.length < 10) return fail(400, 'Descrivi la segnalazione in almeno 10 caratteri');
        if (src && !/^https:\/\/[^\s<>"']+$/.test(src)) return fail(400, 'La fonte deve iniziare con https://');
        const ipHash = hmac(secret, 'ip:' + romeDay() + ':' + clientIp(req));
        const { rows } = await pool.query("SELECT count(*)::int AS n FROM reports WHERE ip_day_hash = $1", [ipHash]);
        if (rows[0].n >= 5) return fail(429, 'Hai già inviato 5 segnalazioni oggi: grazie, riprova domani');
        const id = crypto.randomBytes(6).toString('hex');
        await pool.query('INSERT INTO reports (id, promise_id, kind, body, source_url, wallet, ip_day_hash) VALUES ($1,$2,$3,$4,$5,$6,$7)', [id, pid, kind, text, src || null, wallet, ipHash]);
        return json({ id }, 201);
      }

      // --- diritto di replica (senza wallet: chi risponde lascia un contatto per la verifica) ---
      if (path === '/api/replies' && method === 'GET') {
        const { rows } = await pool.query("SELECT id, promise_id, author_name, author_role, body, source_url, published_at FROM replies WHERE status = 'published' ORDER BY published_at DESC LIMIT 500");
        return json({ replies: rows });
      }
      if (path === '/api/replies' && method === 'POST') {
        if (body.website) return json({ ok: true }, 201);
        const pid = String(body.promise_id || '');
        if (!promiseSet.has(pid)) return fail(404, 'Promessa inesistente');
        const r = { name: clean(body.author_name, 80), role: clean(body.author_role, 120), text: clean(body.text, 1500), src: clean(body.source_url, 300), contact: clean(body.contact, 200) };
        if (r.name.length < 3 || r.role.length < 3) return fail(400, 'Indica nome e ruolo');
        if (r.text.length < 30) return fail(400, 'La replica deve avere almeno 30 caratteri');
        if (!isEmail(r.contact)) return fail(400, 'Serve un indirizzo email istituzionale per la verifica');
        if (r.src && !/^https:\/\/[^\s<>"']+$/.test(r.src)) return fail(400, 'La fonte deve iniziare con https://');
        const ipHash = hmac(secret, 'ip:' + romeDay() + ':' + clientIp(req));
        const { rows } = await pool.query('SELECT count(*)::int AS n FROM replies WHERE ip_day_hash = $1', [ipHash]);
        if (rows[0].n >= 3) return fail(429, 'Massimo 3 repliche al giorno');
        const id = crypto.randomBytes(6).toString('hex');
        await pool.query('INSERT INTO replies (id, promise_id, author_name, author_role, body, source_url, contact, ip_day_hash) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)', [id, pid, r.name, r.role, r.text, r.src || null, r.contact, ipHash]);
        return json({ id, status: 'pending' }, 201);
      }

      // --- contatti da redazioni, organizzazioni, scuole ---
      if (path === '/api/contact' && method === 'POST') {
        if (body.website) return json({ ok: true }, 201);
        const c = { kind: body.kind, name: clean(body.name, 80), org: clean(body.org, 120), email: clean(body.email, 200), msg: clean(body.message, 2000) };
        if (!CONTACT_KINDS.includes(c.kind)) return fail(400, 'Tipo di richiesta non valido');
        if (c.name.length < 2 || c.msg.length < 10) return fail(400, 'Indica nome e messaggio');
        if (!isEmail(c.email)) return fail(400, 'Indirizzo email non valido');
        if (body.consent !== true) return fail(400, 'Serve il consenso al trattamento dei dati per risponderti');
        const ipHash = hmac(secret, 'ip:' + romeDay() + ':' + clientIp(req));
        const { rows } = await pool.query('SELECT count(*)::int AS n FROM contacts WHERE ip_day_hash = $1', [ipHash]);
        if (rows[0].n >= 3) return fail(429, 'Massimo 3 richieste al giorno');
        const id = crypto.randomBytes(6).toString('hex');
        await pool.query('INSERT INTO contacts (id, kind, name, org, email, message, ip_day_hash) VALUES ($1,$2,$3,$4,$5,$6,$7)', [id, c.kind, c.name, c.org || null, c.email, c.msg, ipHash]);
        return json({ id }, 201);
      }

      // --- newsletter: iscrizione con consenso, cancellazione con link firmato ---
      if (path === '/api/subscribe' && method === 'POST') {
        if (body.website) return json({ ok: true }, 201);
        const email = clean(body.email, 200).toLowerCase();
        if (!isEmail(email)) return fail(400, 'Indirizzo email non valido');
        if (body.consent !== true) return fail(400, 'Serve il consenso per iscriverti');
        const ipHash = hmac(secret, 'ip:' + romeDay() + ':' + clientIp(req));
        const { rows } = await pool.query("SELECT count(*)::int AS n FROM subscribers WHERE ip_day_hash = $1", [ipHash]);
        if (rows[0].n >= 5) return fail(429, 'Troppe iscrizioni da questa connessione oggi');
        await pool.query('INSERT INTO subscribers (email, source, ip_day_hash) VALUES ($1, $2, $3) ON CONFLICT (email) DO NOTHING', [email, clean(body.source, 40) || null, ipHash]);
        return json({ ok: true }, 201);
      }
      if (path === '/api/unsubscribe' && method === 'POST') {
        const email = clean(body.email, 200).toLowerCase(), token = String(body.token || '');
        const good = hmac(secret, 'unsub:' + email);
        if (token.length !== good.length || !crypto.timingSafeEqual(Buffer.from(token), Buffer.from(good))) return fail(400, 'Link di cancellazione non valido');
        await pool.query('DELETE FROM subscribers WHERE email = $1', [email]);
        return json({ ok: true });
      }

      // --- statistiche aggregate (nessun cookie, nessun dato personale) ---
      if (path === '/api/news' && method === 'GET') {
        const pid = url.searchParams.get('p') || '';
        const n = Math.min(30, Math.max(1, parseInt(url.searchParams.get('n') || '12', 10) || 12));
        if (pid && !promiseSet.has(pid)) return fail(400, 'Promessa sconosciuta');
        const { rows } = pid
          ? await pool.query('SELECT url, title, source, published_at, promises FROM news WHERE hidden = false AND promises LIKE $1 ORDER BY published_at DESC LIMIT $2', ['%,' + pid + ',%', n])
          : await pool.query('SELECT url, title, source, published_at, promises FROM news WHERE hidden = false ORDER BY published_at DESC LIMIT $1', [n]);
        const items = rows.map((r) => ({ url: r.url, title: r.title, source: r.source, date: new Date(r.published_at).toISOString(), promises: r.promises.split(',').filter((x) => promiseSet.has(x)) }));
        return json({ items }, 200, { 'cache-control': 'public, max-age=300' });
      }

      if (path === '/api/hit' && method === 'POST') {
        const pg = String(body.p || '');
        const okPath = pg === 'home' || /^page:(guida|quiz|stampa|politici|organizzazioni|privacy|manifesto|correzioni|newsletter)$/.test(pg) || /^(p|embed):[a-z0-9-]{2,40}$/.test(pg) && promiseSet.has(pg.split(':')[1]);
        if (!okPath) return json({ ok: false });
        const day = romeDay();
        await pool.query('INSERT INTO page_views (day, path, n) VALUES ($1, $2, 1) ON CONFLICT (day, path) DO UPDATE SET n = page_views.n + 1', [day, pg]);
        const ref = String(pg === 'home' || pg.startsWith('page:') || pg.startsWith('embed:') ? body.r || '' : '').toLowerCase().replace(/^www\./, '');
        if (/^[a-z0-9.-]{3,80}$/.test(ref) && ref.includes('.') && ref !== url.hostname.replace(/^www\./, '')) {
          await pool.query('INSERT INTO referrers (day, domain, n) VALUES ($1, $2, 1) ON CONFLICT (day, domain) DO UPDATE SET n = referrers.n + 1', [day, ref]);
        }
        return json({ ok: true });
      }

      // --- moderazione (solo wallet in ADMIN_WALLETS) ---
      if (path.startsWith('/api/admin/')) {
        if (!isAdmin) return fail(403, 'Solo per i moderatori');
        if (path === '/api/admin/queue' && method === 'GET') {
          const { rows } = await pool.query("SELECT id, title, problem, proposal, theme, level, instrument, source_url, signature_name, created_at FROM proposals WHERE status = 'pending' ORDER BY created_at ASC LIMIT 200");
          return json({ proposals: rows });
        }
        if (path === '/api/admin/moderate' && method === 'POST') {
          const id = String(body.id || ''), action = body.action;
          if (action === 'publish') await pool.query("UPDATE proposals SET status = 'published', published_at = now() WHERE id = $1 AND status = 'pending'", [id]);
          else if (action === 'reject') await pool.query("UPDATE proposals SET status = 'rejected', reject_reason = $2 WHERE id = $1 AND status = 'pending'", [id, clean(body.reason, 140) || null]);
          else return fail(400, 'Azione non valida');
          await pool.query('INSERT INTO audit_log (actor, action, target, data) VALUES ($1, $2, $3, $4)', [wallet, action, id, JSON.stringify({ reason: clean(body.reason, 140) })]);
          return json({ ok: true });
        }
        if (path === '/api/admin/stage' && method === 'POST') {
          const id = String(body.id || ''), stage = body.stage;
          if (!STAGES_PROP.includes(stage)) return fail(400, 'Fase non valida');
          await pool.query("UPDATE proposals SET stage = $2 WHERE id = $1 AND status = 'published'", [id, stage]);
          await pool.query('INSERT INTO audit_log (actor, action, target, data) VALUES ($1, $2, $3, $4)', [wallet, 'stage', id, JSON.stringify({ stage })]);
          return json({ ok: true });
        }
        if (path === '/api/admin/reports' && method === 'GET') {
          const { rows } = await pool.query("SELECT id, promise_id, kind, body, source_url, created_at, (wallet IS NOT NULL) AS with_wallet FROM reports WHERE status = 'open' ORDER BY created_at ASC LIMIT 200");
          return json({ reports: rows });
        }
        if (path === '/api/admin/report' && method === 'POST') {
          const id = String(body.id || ''), status = body.status;
          if (!['resolved', 'dismissed'].includes(status)) return fail(400, 'Stato non valido');
          await pool.query('UPDATE reports SET status = $2 WHERE id = $1', [id, status]);
          await pool.query('INSERT INTO audit_log (actor, action, target, data) VALUES ($1, $2, $3, $4)', [wallet, 'report-' + status, id, null]);
          return json({ ok: true });
        }
        if (path === '/api/admin/replies' && method === 'GET') {
          const { rows } = await pool.query("SELECT id, promise_id, author_name, author_role, body, source_url, contact, created_at FROM replies WHERE status = 'pending' ORDER BY created_at ASC LIMIT 200");
          return json({ replies: rows });
        }
        if (path === '/api/admin/reply' && method === 'POST') {
          const id = String(body.id || ''), action = body.action;
          if (action === 'publish') await pool.query("UPDATE replies SET status = 'published', published_at = now() WHERE id = $1 AND status = 'pending'", [id]);
          else if (action === 'reject') await pool.query("UPDATE replies SET status = 'rejected' WHERE id = $1 AND status = 'pending'", [id]);
          else return fail(400, 'Azione non valida');
          await pool.query('INSERT INTO audit_log (actor, action, target, data) VALUES ($1, $2, $3, $4)', [wallet, 'reply-' + action, id, null]);
          return json({ ok: true });
        }
        if (path === '/api/admin/contacts' && method === 'GET') {
          const { rows } = await pool.query("SELECT id, kind, name, org, email, message, created_at FROM contacts WHERE status = 'open' ORDER BY created_at ASC LIMIT 200");
          return json({ contacts: rows });
        }
        if (path === '/api/admin/contact' && method === 'POST') {
          await pool.query("UPDATE contacts SET status = 'done' WHERE id = $1", [String(body.id || '')]);
          return json({ ok: true });
        }
        if (path === '/api/admin/subscribers.csv' && method === 'GET') {
          const { rows } = await pool.query('SELECT email, source, consent_at FROM subscribers ORDER BY consent_at');
          const site = (env.SITE_ORIGIN || url.origin).replace(/\/$/, '');
          const lines = ['email,fonte,consenso,link_cancellazione', ...rows.map((r) => [r.email, r.source || '', new Date(r.consent_at).toISOString(), `${site}/newsletter/?e=${encodeURIComponent(r.email)}&t=${hmac(secret, 'unsub:' + r.email)}`].map((v) => /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v).join(','))];
          await pool.query('INSERT INTO audit_log (actor, action, target, data) VALUES ($1, $2, $3, $4)', [wallet, 'export-subscribers', 'subscribers', JSON.stringify({ n: rows.length })]);
          return new Response(lines.join('\n') + '\n', { status: 200, headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="iscritti-newsletter.csv"', 'cache-control': 'no-store' } });
        }
        if (path === '/api/admin/news/sync' && method === 'POST') {
          const report = await syncNews({ pool, promiseKw, fetchFn });
          await pool.query('INSERT INTO audit_log (actor, action, target, data) VALUES ($1, $2, $3, $4)', [wallet, 'news-sync', 'news', JSON.stringify({ report })]);
          return json({ report });
        }
        if (path === '/api/admin/news/hide' && method === 'POST') {
          const u = clean(body.url, 600);
          const { rowCount } = await pool.query('UPDATE news SET hidden = $2 WHERE url = $1', [u, body.hidden !== false]);
          if (!rowCount) return fail(404, 'Notizia non trovata');
          await pool.query('INSERT INTO audit_log (actor, action, target, data) VALUES ($1, $2, $3, $4)', [wallet, body.hidden !== false ? 'news-hide' : 'news-show', u, null]);
          return json({ ok: true });
        }
        if (path === '/api/admin/stats' && method === 'GET') {
          const since = romeDay(new Date(Date.now() - 29 * 864e5));
          const q = async (sql, args = []) => (await pool.query(sql, args)).rows;
          const [days, paths, refs, sup, props, reps, repl, cont, subs] = await Promise.all([
            q('SELECT day, sum(n)::int AS n FROM page_views WHERE day >= $1 GROUP BY day ORDER BY day', [since]),
            q('SELECT path, sum(n)::int AS n FROM page_views WHERE day >= $1 GROUP BY path ORDER BY n DESC LIMIT 12', [since]),
            q('SELECT domain, sum(n)::int AS n FROM referrers WHERE day >= $1 GROUP BY domain ORDER BY n DESC LIMIT 10', [since]),
            q('SELECT count(*)::int AS total, count(DISTINCT wallet)::int AS wallets FROM supports'),
            q('SELECT status, count(*)::int AS n FROM proposals GROUP BY status'),
            q("SELECT count(*)::int AS n FROM reports WHERE status = 'open'"),
            q("SELECT count(*)::int AS n FROM replies WHERE status = 'pending'"),
            q("SELECT count(*)::int AS n FROM contacts WHERE status = 'open'"),
            q('SELECT count(*)::int AS n FROM subscribers')
          ]);
          return json({ since, days, paths, refs, supports: sup[0], proposals: Object.fromEntries(props.map((r) => [r.status, r.n])), openReports: reps[0].n, pendingReplies: repl[0].n, openContacts: cont[0].n, subscribers: subs[0].n });
        }
      }
      return fail(404, 'Non trovato');
    } catch (e) {
      console.error('[api]', e);
      return fail(500, 'Errore interno');
    }
  };
}
