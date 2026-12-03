import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { newDb } from 'pg-mem';
import { createHandler, b58encode, b58decode, isWallet, verifySolanaSignature } from '../netlify/lib/core.mjs';
import { parseFeed, parseLinks, matchPromises, FEEDS } from '../netlify/lib/news.mjs';

const ORIGIN = 'https://promesse.test';
const SECRET = 'x'.repeat(40);

function makeWallet() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const raw = Buffer.from(publicKey.export({ format: 'jwk' }).x, 'base64url');
  return { address: b58encode(raw), sign: (msg) => b58encode(crypto.sign(null, Buffer.from(msg, 'utf8'), privateKey)) };
}

function setup(adminWallet = '', extra = {}) {
  const db = newDb();
  db.public.registerFunction({ name: 'now', returns: 'timestamptz', implementation: () => new Date(), impure: true });
  const { Pool } = db.adapters.createPg();
  const handler = createHandler({ pool: new Pool(), env: { SESSION_SECRET: SECRET, ADMIN_WALLETS: adminWallet }, promiseIds: ['ponte', 'reddito'], ...extra });
  const jar = {};
  async function call(method, path, body, { who = 'default', origin = ORIGIN } = {}) {
    const headers = new Headers();
    if (jar[who]) headers.set('cookie', jar[who]);
    if (body !== undefined) headers.set('content-type', 'application/json');
    if (origin && method !== 'GET') headers.set('origin', origin);
    const res = await handler(new Request(ORIGIN + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }));
    const set = res.headers.get('set-cookie');
    if (set) jar[who] = set.split(';')[0];
    return { status: res.status, body: await res.json(), setCookie: set };
  }
  async function login(w, who = 'default') {
    const n = await call('GET', `/api/auth/nonce?wallet=${w.address}`, undefined, { who });
    return call('POST', '/api/auth/verify', { wallet: w.address, message: n.body.message, signature: w.sign(n.body.message) }, { who });
  }
  return { call, login, db, jar, handler };
}

test('base58 è reversibile e riconosce gli indirizzi', () => {
  const buf = crypto.randomBytes(32);
  assert.deepEqual(b58decode(b58encode(buf)), buf);
  assert.equal(b58encode(Buffer.from([0, 0, 1])), '112');
  assert.ok(isWallet(makeWallet().address));
  assert.ok(!isWallet('0OIl' + 'a'.repeat(40)));
  assert.ok(!isWallet('abc'));
});

test('verifica della firma ed25519', () => {
  const w = makeWallet();
  assert.ok(verifySolanaSignature(w.address, 'ciao', w.sign('ciao')));
  assert.ok(!verifySolanaSignature(w.address, 'ciao!', w.sign('ciao')));
  assert.ok(!verifySolanaSignature(makeWallet().address, 'ciao', w.sign('ciao')));
});

test('accesso con il wallet: nonce, firma, sessione, uscita', async () => {
  const { call } = setup();
  const w = makeWallet();
  assert.equal((await call('GET', '/api/me')).body.wallet, null);
  const n = await call('GET', `/api/auth/nonce?wallet=${w.address}`);
  assert.match(n.body.message, /non autorizza nessuna transazione/);
  const ok = await call('POST', '/api/auth/verify', { wallet: w.address, message: n.body.message, signature: w.sign(n.body.message) });
  assert.equal(ok.status, 200);
  assert.match(ok.setCookie, /HttpOnly/);
  assert.match(ok.setCookie, /Secure/);
  assert.equal((await call('GET', '/api/me')).body.wallet, w.address);
  // lo stesso nonce non si può riusare
  const again = await call('POST', '/api/auth/verify', { wallet: w.address, message: n.body.message, signature: w.sign(n.body.message) }, { who: 'other' });
  assert.equal(again.status, 400);
  await call('POST', '/api/auth/logout', {});
  assert.equal((await call('GET', '/api/me')).body.wallet, null);
});

test('firma di un altro wallet rifiutata', async () => {
  const { call } = setup();
  const w = makeWallet(), evil = makeWallet();
  const n = await call('GET', `/api/auth/nonce?wallet=${w.address}`);
  const r = await call('POST', '/api/auth/verify', { wallet: w.address, message: n.body.message, signature: evil.sign(n.body.message) });
  assert.equal(r.status, 401);
  assert.equal((await call('GET', '/api/me')).body.wallet, null);
});

test('richieste da un altro sito bloccate', async () => {
  const { call, login } = setup();
  await login(makeWallet());
  const r = await call('POST', '/api/supports', { type: 'promise', id: 'ponte' }, { origin: 'https://evil.example' });
  assert.equal(r.status, 403);
});

test('cookie manomesso ignorato', async () => {
  const { call, jar } = setup();
  const w = makeWallet();
  jar.x = 'pp_session=' + Buffer.from(JSON.stringify({ w: w.address, exp: Date.now() + 1e9 })).toString('base64url') + '.firmafalsa';
  assert.equal((await call('GET', '/api/me', undefined, { who: 'x' })).body.wallet, null);
  assert.equal((await call('POST', '/api/supports', { type: 'promise', id: 'ponte' }, { who: 'x' })).status, 401);
});

test('sostegni: uno per wallet, si può togliere', async () => {
  const { call, login } = setup();
  assert.equal((await call('POST', '/api/supports', { type: 'promise', id: 'ponte' })).status, 401);
  const a = makeWallet(), b = makeWallet();
  await login(a, 'a'); await login(b, 'b');
  assert.equal((await call('POST', '/api/supports', { type: 'promise', id: 'ponte' }, { who: 'a' })).body.count, 1);
  assert.equal((await call('POST', '/api/supports', { type: 'promise', id: 'ponte' }, { who: 'a' })).body.count, 1);
  assert.equal((await call('POST', '/api/supports', { type: 'promise', id: 'ponte' }, { who: 'b' })).body.count, 2);
  assert.equal((await call('POST', '/api/supports', { type: 'promise', id: 'inesistente' }, { who: 'a' })).status, 404);
  const s = await call('GET', '/api/supports', undefined, { who: 'a' });
  assert.equal(s.body.counts['promise:ponte'], 2);
  assert.deepEqual(s.body.mine, ['promise:ponte']);
  assert.equal((await call('POST', '/api/supports', { type: 'promise', id: 'ponte', on: false }, { who: 'a' })).body.count, 1);
});

test('proposte: invio, moderazione, pubblicazione, sostegno', async () => {
  const admin = makeWallet();
  const { call, login } = setup(admin.address);
  const user = makeWallet();
  await login(user, 'u'); await login(admin, 'adm');
  const good = { title: 'Rimborso automatico treni', problem: 'I rimborsi per i ritardi vanno chiesti a mano e pochi lo fanno.', proposal: 'Rimborso automatico sul mezzo di pagamento entro 30 giorni per ritardi oltre 30 minuti.', theme: 'Trasporti', level: 'Stato', instrument: 'Legge', source_url: 'https://example.org/dati' };
  assert.equal((await call('POST', '/api/proposals', { ...good, source_url: 'javascript:alert(1)' }, { who: 'u' })).status, 400);
  assert.equal((await call('POST', '/api/proposals', { ...good, theme: 'Inventato' }, { who: 'u' })).status, 400);
  const sent = await call('POST', '/api/proposals', good, { who: 'u' });
  assert.equal(sent.status, 201);
  // non è pubblica finché non viene moderata
  assert.equal((await call('GET', '/api/proposals')).body.proposals.length, 0);
  assert.equal((await call('GET', '/api/proposals/mine', undefined, { who: 'u' })).body.proposals[0].status, 'pending');
  // un utente normale non modera
  assert.equal((await call('GET', '/api/admin/queue', undefined, { who: 'u' })).status, 403);
  const q = await call('GET', '/api/admin/queue', undefined, { who: 'adm' });
  assert.equal(q.body.proposals.length, 1);
  assert.equal((await call('POST', '/api/admin/moderate', { id: sent.body.id, action: 'publish' }, { who: 'adm' })).status, 200);
  const pub = await call('GET', '/api/proposals');
  assert.equal(pub.body.proposals.length, 1);
  assert.equal(pub.body.proposals[0].wallet, undefined, 'il wallet dell\'autore non è esposto');
  assert.equal((await call('POST', '/api/supports', { type: 'proposal', id: sent.body.id }, { who: 'u' })).body.count, 1);
  assert.equal((await call('POST', '/api/admin/stage', { id: sent.body.id, stage: 'adottata' }, { who: 'adm' })).status, 200);
  assert.equal((await call('GET', '/api/proposals')).body.proposals[0].stage, 'adottata');
});

test('massimo 3 proposte al giorno per wallet', async () => {
  const { call, login } = setup();
  await login(makeWallet());
  const p = { title: 'Proposta di prova', problem: 'Un problema descritto abbastanza a lungo.', proposal: 'Una proposta descritta abbastanza a lungo da passare il controllo.', theme: 'Altro', level: 'Comune', instrument: 'Non so' };
  for (let i = 0; i < 3; i++) assert.equal((await call('POST', '/api/proposals', p)).status, 201);
  assert.equal((await call('POST', '/api/proposals', p)).status, 429);
});

test('segnalazioni: anche senza wallet, con limite giornaliero, gestite dai moderatori', async () => {
  const admin = makeWallet();
  const { call, login } = setup(admin.address);
  const r = { promise_id: 'ponte', kind: 'fonte', text: 'C\'è una delibera CIPESS nuova del 2026', source_url: 'https://example.org/delibera' };
  assert.equal((await call('POST', '/api/reports', { ...r, promise_id: 'boh' })).status, 404);
  assert.equal((await call('POST', '/api/reports', { ...r, kind: 'spam' })).status, 400);
  assert.equal((await call('POST', '/api/reports', { ...r, source_url: 'http://x.it' })).status, 400);
  for (let i = 0; i < 5; i++) assert.equal((await call('POST', '/api/reports', r)).status, 201);
  assert.equal((await call('POST', '/api/reports', r)).status, 429);
  // il campo trappola finge di accettare ma non salva
  assert.equal((await call('POST', '/api/reports', { ...r, website: 'http://spam' })).status, 201);
  assert.equal((await call('GET', '/api/admin/reports')).status, 403);
  await login(admin, 'adm');
  const list = await call('GET', '/api/admin/reports', undefined, { who: 'adm' });
  assert.equal(list.body.reports.length, 5);
  assert.equal((await call('POST', '/api/admin/report', { id: list.body.reports[0].id, status: 'resolved' }, { who: 'adm' })).status, 200);
  assert.equal((await call('GET', '/api/admin/reports', undefined, { who: 'adm' })).body.reports.length, 4);
});

test('statistiche: contatori aggregati e pannello', async () => {
  const admin = makeWallet();
  const { call, login } = setup(admin.address);
  await call('POST', '/api/hit', { p: 'home', r: 'www.t.co' });
  await call('POST', '/api/hit', { p: 'home', r: 'promesse.test' });
  await call('POST', '/api/hit', { p: 'p:ponte' });
  assert.equal((await call('POST', '/api/hit', { p: 'p:inventata' })).body.ok, false);
  assert.equal((await call('POST', '/api/hit', { p: '../admin' })).body.ok, false);
  await login(admin, 'adm');
  const s = (await call('GET', '/api/admin/stats', undefined, { who: 'adm' })).body;
  assert.equal(s.days.length, 1);
  assert.equal(s.days[0].n, 3);
  assert.match(s.days[0].day, /^\d{4}-\d{2}-\d{2}$/);
  assert.deepEqual(s.refs, [{ domain: 't.co', n: 1 }]);
  assert.equal(s.paths.find((x) => x.path === 'home').n, 2);
  assert.equal(s.supports.total, 0);
});

test('diritto di replica: invio con contatto, moderazione, pubblicazione senza contatto', async () => {
  const admin = makeWallet();
  const { call, login } = setup(admin.address);
  const r = { promise_id: 'ponte', author_name: 'Ufficio stampa MIT', author_role: 'Ministero delle Infrastrutture', text: 'La delibera CIPESS è attesa entro dicembre: il calendario è stato comunicato alla Corte dei conti.', contact: 'stampa@mit.gov.it', source_url: 'https://www.mit.gov.it/' };
  assert.equal((await call('POST', '/api/replies', { ...r, contact: 'non-una-mail' })).status, 400);
  assert.equal((await call('POST', '/api/replies', { ...r, text: 'troppo corto' })).status, 400);
  const sent = await call('POST', '/api/replies', r);
  assert.equal(sent.status, 201);
  assert.equal((await call('GET', '/api/replies')).body.replies.length, 0);
  await login(admin, 'adm');
  const q = await call('GET', '/api/admin/replies', undefined, { who: 'adm' });
  assert.equal(q.body.replies[0].contact, 'stampa@mit.gov.it');
  await call('POST', '/api/admin/reply', { id: sent.body.id, action: 'publish' }, { who: 'adm' });
  const pub = (await call('GET', '/api/replies')).body.replies;
  assert.equal(pub.length, 1);
  assert.equal(pub[0].contact, undefined, 'il contatto non è mai pubblico');
  assert.equal((await call('GET', '/api/admin/stats', undefined, { who: 'adm' })).body.pendingReplies, 0);
});

test('contatti: email e consenso obbligatori, visibili solo ai moderatori', async () => {
  const admin = makeWallet();
  const { call, login } = setup(admin.address);
  const c = { kind: 'redazione', name: 'Mario Rossi', org: 'Il Quotidiano', email: 'mario@example.org', message: 'Vorremmo incorporare le schede nel nostro speciale sulla manovra.', consent: true };
  assert.equal((await call('POST', '/api/contact', { ...c, consent: false })).status, 400);
  assert.equal((await call('POST', '/api/contact', { ...c, kind: 'spam' })).status, 400);
  assert.equal((await call('POST', '/api/contact', c)).status, 201);
  assert.equal((await call('GET', '/api/admin/contacts')).status, 403);
  await login(admin, 'adm');
  const list = await call('GET', '/api/admin/contacts', undefined, { who: 'adm' });
  assert.equal(list.body.contacts.length, 1);
  await call('POST', '/api/admin/contact', { id: list.body.contacts[0].id }, { who: 'adm' });
  assert.equal((await call('GET', '/api/admin/contacts', undefined, { who: 'adm' })).body.contacts.length, 0);
});

test('newsletter: consenso obbligatorio, niente doppioni, export solo admin, cancellazione con link firmato', async () => {
  const admin = makeWallet();
  const { call, login, jar, handler } = setup(admin.address);
  assert.equal((await call('POST', '/api/subscribe', { email: 'a@example.org' })).status, 400);
  assert.equal((await call('POST', '/api/subscribe', { email: 'A@example.org', consent: true, source: 'home' })).status, 201);
  assert.equal((await call('POST', '/api/subscribe', { email: 'a@example.org', consent: true })).status, 201);
  const csvFor = (cookie) => handler(new Request(ORIGIN + '/api/admin/subscribers.csv', { headers: cookie ? { cookie } : {} }));
  assert.equal((await csvFor(null)).status, 403);
  await login(admin, 'adm');
  assert.equal((await call('GET', '/api/admin/stats', undefined, { who: 'adm' })).body.subscribers, 1);
  const csv = await (await csvFor(jar.adm)).text();
  const line = csv.trim().split('\n')[1];
  assert.match(line, /^a@example\.org,home,/);
  const link = new URL(line.split(',').at(-1));
  assert.equal((await call('POST', '/api/unsubscribe', { email: 'a@example.org', token: 'sbagliato' })).status, 400);
  assert.equal((await call('POST', '/api/unsubscribe', { email: link.searchParams.get('e'), token: link.searchParams.get('t') })).status, 200);
  assert.equal((await call('GET', '/api/admin/stats', undefined, { who: 'adm' })).body.subscribers, 0);
});

// ---------- Dalla stampa ----------
const KW = [{ id: 'ponte', kw: ['ponte sullo stretto', 'stretto di messina'] }, { id: 'reddito', kw: ['reddito di cittadinanza', 'assegno di inclusione'] }];
const RSS = `<?xml version="1.0"?><rss version="2.0"><channel><title>T</title>
<item><title><![CDATA[Ponte sullo Stretto, la Corte dei conti &amp; il Cipess]]></title><link>https://www.ansa.it/a/1.html</link><pubDate>Tue, 01 Dec 2026 10:00:00 +0100</pubDate></item>
<item><title>Meteo: neve al Nord</title><link>https://www.ansa.it/a/2.html</link><pubDate>Tue, 01 Dec 2026 11:00:00 +0100</pubDate></item>
<item><title>L&#8217;assegno di inclusione a giugno</title><link>https://www.ansa.it/a/3.html</link><pubDate>Mon, 30 Nov 2026 09:00:00 +0100</pubDate></item>
<item><title>Vecchia notizia sul ponte sullo stretto</title><link>https://www.ansa.it/a/4.html</link><pubDate>Mon, 01 Jun 2026 09:00:00 +0100</pubDate></item>
</channel></rss>`;
const PP = `<main><a href="/articoli/governo-ponte-stretto-messina-delibera">Che cosa manca davvero al ponte sullo Stretto di Messina</a>
<a href="/articoli/balneari-concessioni-regole">Il governo ha cambiato ancora le regole sulle concessioni balneari</a>
<a href="/chi-siamo">Chi siamo</a><a href="/articoli/x">Breve</a></main>`;

test('parser dei feed: RSS, entità, CDATA e pagine elenco', () => {
  const it = parseFeed(RSS);
  assert.equal(it.length, 4);
  assert.equal(it[0].title, 'Ponte sullo Stretto, la Corte dei conti & il Cipess');
  assert.equal(it[2].title, 'L’assegno di inclusione a giugno');
  assert.ok(it[0].date instanceof Date);
  const atom = parseFeed('<feed><entry><title>Abc def</title><link href="https://x.it/1"/><updated>2026-12-01T10:00:00Z</updated></entry></feed>');
  assert.equal(atom[0].url, 'https://x.it/1');
  const l = parseLinks(PP, 'https://pagellapolitica.it/articoli', FEEDS[0].match);
  assert.deepEqual(l.map((x) => x.url), ['https://pagellapolitica.it/articoli/governo-ponte-stretto-messina-delibera', 'https://pagellapolitica.it/articoli/balneari-concessioni-regole']);
});

test('collegamento dei titoli alle promesse per parole intere', () => {
  assert.deepEqual(matchPromises('Il PONTE sullo Stretto: novità', KW), ['ponte']);
  assert.deepEqual(matchPromises("Più fondi per l'assegno di inclusione", KW), ['reddito']);
  assert.deepEqual(matchPromises('Un ponte sullo stretto e reddito di cittadinanza', KW), ['ponte', 'reddito']);
  assert.deepEqual(matchPromises('Il pontefice e lo stretto necessario', KW), []);
});

test('sincronizzazione della stampa e API /api/news', async () => {
  const admin = makeWallet();
  const fetchFn = async (u) => ({ ok: true, status: 200, text: async () => (u.includes('pagellapolitica') ? PP : u.includes('ansa') ? RSS : '<rss><channel></channel></rss>') });
  const { call, login } = setup(admin.address, { promiseKw: KW, fetchFn });
  assert.deepEqual((await call('GET', '/api/news')).body.items, []);
  assert.equal((await call('POST', '/api/admin/news/sync', {})).status, 403);
  await login(admin);
  const r = await call('POST', '/api/admin/news/sync', {});
  assert.equal(r.status, 200);
  const by = Object.fromEntries(r.body.report.map((x) => [x.source, x]));
  assert.equal(by['Pagella Politica'].saved, 2);
  assert.equal(by.ANSA.found, 4);
  // ANSA: solo i titoli collegati a una promessa e non troppo vecchi (la notizia di giugno è scartata se più vecchia di 21 giorni)
  const all = (await call('GET', '/api/news?n=30')).body.items;
  assert.ok(all.every((x) => /^https:\/\//.test(x.url) && x.title && x.source && x.date));
  assert.ok(!all.some((x) => x.title.startsWith('Meteo')));
  const ponte = (await call('GET', '/api/news?p=ponte')).body.items;
  assert.ok(ponte.length >= 2 && ponte.every((x) => x.promises.includes('ponte')));
  assert.equal((await call('GET', '/api/news?p=inesistente')).status, 400);
  // una seconda sincronizzazione non duplica
  const r2 = await call('POST', '/api/admin/news/sync', {});
  assert.equal(r2.body.report.reduce((a, x) => a + x.saved, 0), 0);
  // il moderatore può nascondere un titolo
  const url = ponte[0].url;
  assert.equal((await call('POST', '/api/admin/news/hide', { url })).status, 200);
  assert.ok(!(await call('GET', '/api/news?p=ponte')).body.items.some((x) => x.url === url));
});
