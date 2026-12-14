// Build: valida i dati, li copia in public/, genera i file per le funzioni,
// le pagine di condivisione /p/<id>/ e le immagini di anteprima /og/<id>.png.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validate } from './validate.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const r = (...p) => path.join(root, ...p);
const data = JSON.parse(fs.readFileSync(r('data/promesse.json'), 'utf8'));
const errs = validate(data);
if (errs.length) { console.error('Dati non validi:\n' + errs.join('\n')); process.exit(1); }
const P = data.promesse;

// 1. dati per il sito
fs.mkdirSync(r('public/data'), { recursive: true });
const PARTITI_DATA = JSON.parse(fs.readFileSync(r('data/partiti.json'), 'utf8')).partiti;
for (const x of PARTITI_DATA) if (x.logo && !fs.existsSync(r('public/' + x.logo.replace(/^\//, '')))) { console.warn(`logo mancante per ${x.k}: ${x.logo}`); x.logo = null; }
// verdetto di base (la "pagella" di ogni promessa); il sito aggiunge "Ferma" / "Mai partita" in base ai giorni senza atti
export function verdetto(p) {
  if (p.v && p.v.k) return p.v;
  if (p.stage === 'att') {
    const half = (p.acts || []).some((a) => a[1] === 'half' || a[1] === 'no') || (p.tags || []).some((t) => /ridimension|parzial|solo |non raggiunt|lontan/i.test(t)) || /lontan|non raggiunt/i.test(p.imp?.st || '');
    return half ? { k: 'parz', l: 'Mantenuta in parte' } : { k: 'mant', l: 'Mantenuta' };
  }
  if (p.stage === 'abb') return { k: 'trad', l: p.lane === 'gov' ? 'Abbandonata' : 'Respinta' };
  if (p.stage === 'ann') return { k: 'ann', l: 'Solo annunciata' };
  return { k: 'cam', l: 'In cammino' };
}
const DAY_MS = 864e5;
const actDate = (d) => { const [y, m, g] = d.split('-').map(Number); return new Date(y, m - 1, g || 15); };
export function verdettoOggi(p, now = new Date()) {
  const v = verdetto(p);
  const days = Math.round((now - actDate(p.act)) / DAY_MS);
  if (!p.v && days > 180 && p.stage === 'ann') return { k: 'mai', l: 'Mai partita', days };
  if (!p.v && days > 180 && ['for', 'iter'].includes(p.stage)) return { k: 'ferma', l: 'Ferma', days };
  return { ...v, days };
}
fs.writeFileSync(r('public/data/promesse.json'), JSON.stringify({ ...data, promesse: P.map((p) => ({ ...p, verdetto: verdetto(p) })), partiti: PARTITI_DATA }));

// 1b. font in locale (niente richieste a servizi esterni)
fs.mkdirSync(r('public/fonts'), { recursive: true });
for (const [pkg, file] of [['inter', 'inter-latin-400-normal.woff2'], ['inter', 'inter-latin-600-normal.woff2'], ['inter', 'inter-latin-700-normal.woff2'], ['space-grotesk', 'space-grotesk-latin-500-normal.woff2'], ['space-grotesk', 'space-grotesk-latin-600-normal.woff2'], ['source-serif-4', 'source-serif-4-latin-600-normal.woff2'], ['source-serif-4', 'source-serif-4-latin-700-normal.woff2']]) {
  fs.copyFileSync(r('node_modules/@fontsource', pkg, 'files', file), r('public/fonts', file));
}

// 2. file generati per le funzioni
const gen = '// File generato da scripts/build.mjs: non modificare a mano.\n';
fs.writeFileSync(r('netlify/lib/promise-ids.mjs'), gen + `export const PROMISE_IDS = ${JSON.stringify(P.map((p) => p.id))};\nexport const PROMISE_KW = ${JSON.stringify(P.filter((p) => p.kw).map((p) => ({ id: p.id, kw: p.kw })))};\n`);
fs.writeFileSync(r('netlify/lib/schema.mjs'), gen + `export const SCHEMA_SQL = ${JSON.stringify(fs.readFileSync(r('db/schema.sql'), 'utf8'))};\n`);

// 3. pagine di condivisione
const SITE = (process.env.URL || process.env.SITE_URL || '').replace(/\/$/, '');
const STAGE_NAMES = { ann: 'Annunciata', for: 'Formalizzata', iter: 'In iter', app: 'Approvata', att: 'Attuata', abb: 'Abbandonata' };
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const who = (p) => (p.lane === 'gov' ? 'Governo' : p.who);
const desc = (p) => `${STAGE_NAMES[p.stage]}${p.tags[0] ? ' · ' + p.tags[0] : ''}. ${p.para ? 'Sintesi della promessa' : 'La promessa'}: ${p.para ? '' : '«'}${p.quote}${p.para ? '' : '»'}`;

function sharePage(p) {
  const url = `${SITE}/p/${p.id}/`;
  const img = `${SITE}/og/${p.id}.png`;
  const title = `${p.title} — ${STAGE_NAMES[p.stage]} | Promesse Politiche`;
  return `<!DOCTYPE html>
<html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc(p))}">
<link rel="canonical" href="${esc(url)}">
<meta property="og:type" content="article"><meta property="og:site_name" content="Promesse Politiche">
<meta property="og:title" content="${esc(p.title + ' — ' + STAGE_NAMES[p.stage])}">
<meta property="og:description" content="${esc(desc(p))}">
<meta property="og:url" content="${esc(url)}"><meta property="og:image" content="${esc(img)}">
<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta http-equiv="refresh" content="0; url=/#p-${esc(p.id)}">
<style>body{font:16px/1.5 system-ui,sans-serif;background:#dff1f7;color:#06222e;max-width:640px;margin:10vh auto;padding:0 20px}</style>
</head><body>
<p>${esc(who(p))}</p><h1>${esc(p.title)}</h1><p>${esc(desc(p))}</p>
<p><a href="/#p-${esc(p.id)}">Apri la scheda con fonti e cronologia</a></p>
<script>location.replace('/#p-${p.id}')</script>
</body></html>`;
}
for (const p of P) {
  fs.mkdirSync(r('public/p', p.id), { recursive: true });
  fs.writeFileSync(r('public/p', p.id, 'index.html'), sharePage(p));
}

// 3b. widget da incorporare /embed/<id>/
const ORDER = ['ann', 'for', 'iter', 'app', 'att'];
const COLORS = { ann: '#8aa3ad', for: '#5f8796', iter: '#2f6577', app: '#164a5c', att: '#06222e', abb: '#8a7f86' };
const MESI = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];
const fdIt = (d) => { const [y, m, g] = d.split('-'); return (g ? +g + ' ' : '') + MESI[+m - 1] + ' ' + y; };
const daysSince = (d) => { const [y, m, g] = d.split('-').map(Number); return Math.round((Date.now() - new Date(y, m - 1, g || 15)) / 864e5); };
function embedPage(p) {
  const out = p.stage === 'abb', i = ORDER.indexOf(p.stage);
  const stale = ['ann', 'for', 'iter'].includes(p.stage) && daysSince(p.act) > 180;
  const dots = ORDER.map((k, j) => `<i style="background:${(out ? j <= 1 : j <= i) ? (out ? COLORS.abb : '#06222e') : '#cfe7ef'}"></i>`).join('');
  const tag = stale ? `<span class="t hot">Nessun atto da ${daysSince(p.act)} giorni</span>` : p.tags[0] ? `<span class="t">${esc(p.tags[0])}</span>` : '';
  return `<!DOCTYPE html><html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(p.title)} — Promesse Politiche</title><meta name="robots" content="noindex">
<style>@font-face{font-family:SG;font-weight:600;src:url(/fonts/space-grotesk-latin-600-normal.woff2) format('woff2')}@font-face{font-family:IN;src:url(/fonts/inter-latin-400-normal.woff2) format('woff2')}
*{box-sizing:border-box}body{margin:0;font:15px/1.45 IN,system-ui,sans-serif;color:#06222e;background:#fff}a{color:inherit}
.c{border:1px solid #cfe7ef;border-radius:14px;padding:16px 18px;background:#fff;max-width:560px}
.w{font-size:13px;color:#3d5a66;margin:0}.h{font:600 20px/1.2 SG,system-ui,sans-serif;margin:6px 0 12px}
.d{display:grid;grid-template-columns:repeat(5,1fr);gap:4px;max-width:260px}.d i{height:7px;border-radius:4px}
.r{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:10px}.s{font-weight:700;color:${COLORS[p.stage]}}
.t{font-size:13px;background:#dff1f7;border-radius:6px;padding:2px 8px}.t.hot{background:#ff2e7e;color:#fff;font-weight:600}
.f{margin-top:12px;font-size:13px;color:#3d5a66;display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap}</style></head>
<body><div class="c"><p class="w">${esc(p.lane === 'gov' ? 'Governo' : p.who)}</p><p class="h">${esc(p.title)}</p><div class="d" aria-hidden="true">${dots}</div>
<div class="r"><span class="s">${STAGE_NAMES[p.stage]}</span>${tag}</div>
<div class="f"><span>Ultimo atto: ${fdIt(p.act)}</span><a href="${esc(SITE)}/p/${esc(p.id)}/" target="_blank" rel="noopener"><b>Promesse Politiche</b> · fonti e cronologia</a></div></div>
<script>try{fetch('/api/hit',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({p:'embed:${p.id}',r:document.referrer?new URL(document.referrer).hostname:''}),keepalive:true})}catch(e){}</script>
</body></html>`;
}
for (const p of P) {
  fs.mkdirSync(r('public/embed', p.id), { recursive: true });
  fs.writeFileSync(r('public/embed', p.id, 'index.html'), embedPage(p));
}

// 3c. feed RSS delle novità, sitemap, robots
const xml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
const evDate = (d) => { const [y, m, g] = d.split('-').map(Number); return new Date(Date.UTC(y, m - 1, g || 1, 12)); };
const events = P.flatMap((p) => p.ev.map((e, i) => ({ p, d: e[0], t: e[1], src: p.s[e[2]], st: e[3], i })))
  .sort((a, b) => b.d.localeCompare(a.d)).slice(0, 60);
const items = events.map((e) => `<item><title>${xml(`${e.p.title}${e.st ? ' → ' + STAGE_NAMES[e.st] : ''}`)}</title><link>${xml(`${SITE}/p/${e.p.id}/`)}</link><guid isPermaLink="false">${xml(`${e.p.id}-${e.d}-${e.i}`)}</guid><pubDate>${evDate(e.d).toUTCString()}</pubDate><description>${xml(`${e.p.lane === 'gov' ? 'Governo' : e.p.who}. ${e.t} Fonte: ${e.src.t} (${e.src.u})`)}</description></item>`).join('\n');
fs.writeFileSync(r('public/feed.xml'), `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel>
<title>Promesse Politiche · Novità</title><link>${xml(SITE + '/')}</link><description>Ogni passo avanti, stop o bocciatura delle promesse seguite, con la fonte.</description><language>it</language>
<atom:link href="${xml(SITE + '/feed.xml')}" rel="self" type="application/rss+xml"/>
<lastBuildDate>${new Date().toUTCString()}</lastBuildDate>
${items}
</channel></rss>`);
fs.writeFileSync(r('public/sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
<url><loc>${xml(SITE + '/')}</loc><lastmod>${data.updated}</lastmod></url>
${[...fs.readdirSync(r('data/politici')).filter((f) => f.endsWith('.json')).map((f) => 'politico/' + f.replace(/\.json$/, '')), 'politico', 'leggi', 'partiti', ...['governo', ...JSON.parse(fs.readFileSync(r('data/partiti.json'), 'utf8')).partiti.map((x) => x.k.toLowerCase())].map((x) => 'partiti/' + x), 'guida', 'quiz', 'stampa', 'politici', 'organizzazioni', 'manifesto', 'correzioni', 'newsletter'].map((x) => `<url><loc>${xml(`${SITE}/${x}/`)}</loc></url>`).join('\n')}
${P.map((p) => `<url><loc>${xml(`${SITE}/p/${p.id}/`)}</loc><lastmod>${p.ev.at(-1)[0].length === 10 ? p.ev.at(-1)[0] : p.ev.at(-1)[0] + '-01'}</lastmod></url>`).join('\n')}
</urlset>`);
fs.writeFileSync(r('public/robots.txt'), `User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /embed/\nSitemap: ${SITE}/sitemap.xml\n`);

// 3d. dati aperti (CSV + JSON) e un feed RSS per ogni promessa
fs.mkdirSync(r('public/dati'), { recursive: true });
const csv = (rows) => rows.map((row) => row.map((v) => { const x = v == null ? '' : String(v); return /[",\n;]/.test(x) ? '"' + x.replace(/"/g, '""') + '"' : x; }).join(',')).join('\n') + '\n';
const today0 = new Date();
fs.writeFileSync(r('public/dati/promesse.csv'), csv([
  ['id', 'corsia', 'partito', 'tema', 'chi', 'titolo', 'fase', 'fase_nome', 'ultimo_atto', 'giorni_senza_atti', 'ferma', 'etichetta', 'citazione', 'citazione_sintesi', 'fonte_citazione', 'fonti', 'fonti_primarie', 'effetto', 'scheda'],
  ...P.map((p) => { const g = daysSince(p.act); return [p.id, p.lane === 'gov' ? 'governo' : 'partito', p.party || '', p.tema, p.who, p.title, p.stage, STAGE_NAMES[p.stage], p.act, g, ['ann', 'for', 'iter'].includes(p.stage) && g > 180 ? 'si' : 'no', p.tags[0] || '', p.quote, p.para ? 'si' : 'no', p.src.u, p.s.length, p.s.filter((x) => x.l === 'A').length, p.imp ? p.imp.st : 'Non ancora misurabile', `${SITE}/p/${p.id}/`]; })
]));
fs.writeFileSync(r('public/dati/eventi.csv'), csv([
  ['promessa', 'data', 'nuova_fase', 'evento', 'fonte', 'fonte_url', 'livello_fonte'],
  ...P.flatMap((p) => p.ev.map((e) => [p.id, e[0], e[3] ? STAGE_NAMES[e[3]] : '', e[1], p.s[e[2]].t, p.s[e[2]].u, e[2] != null ? p.s[e[2]].l : '']))
]));
fs.writeFileSync(r('public/dati/promesse.json'), JSON.stringify({ licenza: 'CC BY 4.0 — citare "Promesse Politiche" con link alla scheda', aggiornato: data.updated, generato: today0.toISOString(), promesse: P }, null, 1));
fs.mkdirSync(r('public/feed'), { recursive: true });
for (const p of P) {
  const its = p.ev.slice().reverse().map((e, i) => `<item><title>${xml(`${fdIt(e[0])}${e[3] ? ' · ' + STAGE_NAMES[e[3]] : ''}`)}</title><link>${xml(`${SITE}/p/${p.id}/`)}</link><guid isPermaLink="false">${xml(`${p.id}-${e[0]}-${p.ev.length - 1 - i}`)}</guid><pubDate>${evDate(e[0]).toUTCString()}</pubDate><description>${xml(`${e[1]} Fonte: ${p.s[e[2]].t} (${p.s[e[2]].u})`)}</description></item>`).join('\n');
  fs.writeFileSync(r('public/feed', p.id + '.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0"><channel><title>${xml(p.title + ' · Promesse Politiche')}</title><link>${xml(`${SITE}/p/${p.id}/`)}</link><description>${xml('Ogni passo della promessa, con la fonte.')}</description><language>it</language>\n${its}\n</channel></rss>`);
}

// 3e. pagine editoriali: pages/<nome>.html → public/<nome>/index.html con l'impaginazione comune
const PAGES = [
  ['guida', 'Guida'], ['quiz', 'Quiz'], ['stampa', 'Stampa e dati'], ['politici', 'Per i politici'], ['organizzazioni', 'Organizzazioni'], ['privacy', 'Privacy'],
  ['manifesto', 'Manifesto'], ['correzioni', 'Correzioni'], ['newsletter', 'Newsletter']
];
const CORR = JSON.parse(fs.readFileSync(r('data/correzioni.json'), 'utf8')).sort((a, b) => b.data.localeCompare(a.data));
for (const c of CORR) if (!P.some((p) => p.id === c.promessa)) { console.error('Correzione su una promessa inesistente: ' + c.promessa); process.exit(1); }
const corrHtml = CORR.length ? '<ol class="corr">' + CORR.map((c) => { const p = P.find((x) => x.id === c.promessa); return `<li><time>${fdIt(c.data)}</time><div><b>${esc(c.tipo)}</b> · <a href="/#p-${esc(p.id)}">${esc(p.title)}</a><p>${esc(c.testo)}</p></div></li>`; }).join('') + '</ol>' : '<p class="empty">Nessuna correzione finora.</p>';
const footerLinks = `<nav class="fnav" aria-label="Altre pagine"><a href="/">Board</a><a href="/partiti/">Partiti e governo</a><a href="/politico/">I politici</a><a href="/leggi/">Le leggi della legislatura</a><a href="/guida/">Come nasce una legge</a><a href="/quiz/">Quiz</a><a href="/stampa/">Stampa e dati aperti</a><a href="/politici/">Per politici e uffici stampa</a><a href="/organizzazioni/">Per redazioni, scuole e organizzazioni</a><a href="/newsletter/">Newsletter</a><a href="/manifesto/">Manifesto</a><a href="/correzioni/">Correzioni</a><a href="/privacy/">Privacy</a><a href="/feed.xml">Feed RSS</a></nav>`;
const brand = `<a class="brand" href="/"><svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true"><rect x="1" y="1" width="26" height="26" rx="6" fill="none" stroke="currentColor" stroke-width="2"/><path d="M6 15h4l3 4 7-10" fill="none" stroke="#ff2e7e" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>Promesse Politiche</a>`;
const fill = (html) => html
  .replace(/\{\{N\}\}/g, String(P.length))
  .replace(/\{\{N_GOV\}\}/g, String(P.filter((p) => p.lane === 'gov').length))
  .replace(/\{\{N_FONTI\}\}/g, String(new Set(P.flatMap((p) => p.s.map((s) => s.u))).size))
  .replace(/\{\{AGGIORNATO\}\}/g, fdIt(data.updated))
  .replace(/\{\{SITE\}\}/g, SITE)
  .replace(/\{\{CORREZIONI\}\}/g, corrHtml)
  .replace(/\{\{OPZIONI_PROMESSE\}\}/g, P.slice().sort((a, b) => a.title.localeCompare(b.title, 'it')).map((p) => `<option value="${esc(p.id)}">${esc(p.title)} — ${esc(p.lane === 'gov' ? 'Governo' : p.party)}</option>`).join(''));
for (const [slug, label] of PAGES) {
  const src = fs.readFileSync(r('pages', slug + '.html'), 'utf8');
  const meta = (k) => (src.match(new RegExp(`<!--\\s*${k}:\\s*(.+?)\\s*-->`)) || [])[1] || '';
  const title = meta('title'), description = meta('description');
  const body = fill(src.replace(/<!--[\s\S]*?-->\n?/g, ''));
  fs.mkdirSync(r('public', slug), { recursive: true });
  fs.writeFileSync(r('public', slug, 'index.html'), `<!DOCTYPE html>
<html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} | Promesse Politiche</title><meta name="description" content="${esc(description)}">
<link rel="canonical" href="${esc(SITE + '/' + slug + '/')}">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}"><meta property="og:type" content="website"><meta property="og:image" content="${esc(SITE)}/og/sito.png"><meta name="twitter:card" content="summary_large_image">
<link rel="stylesheet" href="/style.css"><script src="/pages.js" defer></script></head>
<body class="pg pg-${slug}">
<header class="band top wrap">${brand}<span class="beta">Beta · dati al ${fdIt(data.updated)}</span>
<nav aria-label="Sezioni"><a href="/#board">Board</a><a href="/#novita">Novità</a><a href="/partiti/">Partiti</a><a href="/politico/">Politici</a><a href="/leggi/">Leggi</a><a href="/#proposte">Proposte</a>${PAGES.slice(0, 2).map(([s, l]) => `<a href="/${s}/"${s === slug ? ' aria-current="page"' : ''}>${l}</a>`).join('')}</nav></header>
<main class="band wrap prose">
${body}
</main>
<footer class="band wrap">${footerLinks}<p>Promesse Politiche · beta · Contenuti raccolti da fonti pubbliche, in attesa della doppia revisione redazionale.</p></footer>
<div class="toast" id="toast" role="status" aria-live="polite"></div>
</body></html>`);
}
let LEGGI_SUMMARY = null;
// 3f. pagine dei partiti e del governo: /partiti/ e /partiti/<sigla>/
const shell = (path, title, description, body, cls, current) => `<!DOCTYPE html>
<html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} | Promesse Politiche</title><meta name="description" content="${esc(description)}">
<link rel="canonical" href="${esc(SITE + path)}">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}"><meta property="og:type" content="website"><meta property="og:image" content="${esc(SITE)}/og/sito.png"><meta name="twitter:card" content="summary_large_image">
<link rel="stylesheet" href="/style.css"><script src="/pages.js" defer></script></head>
<body class="pg ${cls}">
<header class="band top wrap">${brand}<span class="beta">Beta · dati al ${fdIt(data.updated)}</span>
<nav aria-label="Sezioni"><a href="/#board">Board</a><a href="/#novita">Novità</a><a href="/partiti/"${current ? ' aria-current="page"' : ''}>Partiti</a><a href="/politico/"${path.startsWith('/politico/') ? ' aria-current="page"' : ''}>Politici</a><a href="/leggi/"${cls === 'pg-leggi' ? ' aria-current="page"' : ''}>Leggi</a><a href="/#proposte">Proposte</a><a href="/guida/">Guida</a><a href="/quiz/">Quiz</a></nav></header>
<main class="band wrap prose wide">
${body}
</main>
<footer class="band wrap">${footerLinks}<p>Promesse Politiche · beta · Contenuti raccolti da fonti pubbliche, in attesa della doppia revisione redazionale.</p></footer>
</body></html>`;
const VORD = ['mant', 'parz', 'cam', 'ann', 'ferma', 'mai', 'trad'];
const VNAME = { mant: 'Mantenute', parz: 'In parte', cam: 'In cammino', ann: 'Solo annunciate', ferma: 'Ferme', mai: 'Mai partite', trad: 'Abbandonate o respinte' };
const badgeHtml = (k, big) => { const x = PARTITI_DATA.find((y) => y.k === k); if (!x) return `<span class="pbadge gov${big ? ' big' : ''}">Governo</span>`; return x.logo ? `<img class="plogo${big ? ' big' : ''}" src="${esc(x.logo)}" alt="${esc(x.n)}">` : `<span class="pbadge${big ? ' big' : ''}" style="--pc:${esc(x.c)}">${esc(x.k)}</span>`; };
const vChip = (v) => `<span class="vchip v-${v.k}">${esc(v.l)}${v.days > 180 && ['ferma', 'mai'].includes(v.k) ? ` · ${v.days} giorni` : ''}</span>`;
const vBar = (list) => { const n = list.length || 1; return '<span class="vbar" role="img" aria-label="Verdetti">' + VORD.map((k) => { const c = list.filter((x) => x.v.k === k).length; return c ? `<i class="v-${k}" style="width:${(c / n * 100).toFixed(1)}%" title="${VNAME[k]}: ${c}"></i>` : ''; }).join('') + '</span>'; };
const vLegend = (list) => '<ul class="vleg">' + VORD.map((k) => { const c = list.filter((x) => x.v.k === k).length; return c ? `<li><span class="vdot v-${k}"></span>${VNAME[k]} <b>${c}</b></li>` : ''; }).join('') + '</ul>';
const groups = [{ slug: 'governo', k: null, n: 'Governo', leader: 'Giorgia Meloni, presidente del Consiglio', sub: 'Programma di coalizione 2022 e riforme dei ministri', list: P.filter((p) => p.lane === 'gov') }]
  .concat(PARTITI_DATA.map((x) => ({ slug: x.k.toLowerCase(), k: x.k, n: x.n, leader: x.leader, sub: x.area === 'maggioranza' ? 'Maggioranza' : 'Opposizione', list: P.filter((p) => p.lane === 'party' && p.party === x.k) })))
  .filter((g) => g.list.length);
for (const g of groups) g.vs = g.list.map((p) => ({ p, v: verdettoOggi(p) }));
const ORDER_V = Object.fromEntries(VORD.map((k, i) => [k, i]));
const rowsHtml = (vs) => '<ol class="prow-list">' + vs.slice().sort((a, b) => ORDER_V[a.v.k] - ORDER_V[b.v.k] || b.p.act.localeCompare(a.p.act)).map(({ p, v }) => `<li><a href="/#p-${esc(p.id)}"><span class="prt">${esc(p.title)}</span><span class="prm">${p.lane === 'gov' ? esc(p.who.split(' · ')[1] || '') + ' · ' : ''}${esc(p.tema)} · ${esc(STAGE_NAMES[p.stage])} · ultimo atto ${fdIt(p.act)}</span></a>${vChip(v)}</li>`).join('') + '</ol>';
fs.mkdirSync(r('public/partiti'), { recursive: true });
const idx = `<p class="kick">Partiti e governo</p><h1>Chi ha promesso cosa, e com'è andata</h1>
<p class="lede">Per il governo e per i leader di ${PARTITI_DATA.length} partiti: tutte le promesse che seguiamo, con il verdetto di oggi. Il governo può attuare, l'opposizione può solo proporre: i numeri delle due corsie non si confrontano.</p>
<div class="pgrid-p">${groups.map((g) => `<a class="pcard" href="/partiti/${g.slug}/">${g.k ? badgeHtml(g.k, true) : badgeHtml(null, true)}<b>${esc(g.n)}</b><span>${esc(g.leader)} · ${esc(g.sub)}</span>${vBar(g.vs)}<span class="pnum">${g.list.length} promess${g.list.length === 1 ? 'a' : 'e'} · ${g.vs.filter((x) => ['mant', 'parz'].includes(x.v.k)).length} mantenute</span></a>`).join('')}</div>
${(() => { const pd = r('data/politici'); const xs = fs.existsSync(pd) ? fs.readdirSync(pd).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(fs.readFileSync(path.join(pd, f), 'utf8'))) : []; if (!xs.length) return ''; return `<h2>I leader in Parlamento</h2><p>Che cosa hanno fatto in Parlamento: proposte di legge a prima firma, quali sono diventate legge, cofirme e atti di controllo. Per chi è al governo, anche le leggi che portano la sua firma.</p><div class="pgrid-pol">${xs.sort((a, b) => a.nome.split(' ').at(-1).localeCompare(b.nome.split(' ').at(-1))).map((x) => { const n = x.prima_firma.length, l = x.prima_firma.filter((y) => y.stato === 'legge').length; return `<a class="pcard" href="/politico/${esc(x.slug)}/">${badgeHtml(x.partito)}<b>${esc(x.nome)}</b><span>${esc(x.ruoli[0])}</span><span class="pnum">${x.governo ? `${x.governo.n_leggi} leggi del governo a sua firma` : `${n} proposte a prima firma · ${l} diventat${l === 1 ? 'a' : 'e'} legge`}</span></a>`; }).join('')}</div>`; })()}
<h2>Come leggiamo i verdetti</h2>
<ul class="vlegend-long">
<li><span class="vchip v-mant">Mantenuta</span> In vigore e operativa, come promesso.</li>
<li><span class="vchip v-parz">Mantenuta in parte</span> In vigore, ma ridimensionata, temporanea o lontana dall'obiettivo.</li>
<li><span class="vchip v-cam">In cammino</span> C'è un atto formale recente: proposta, esame in Parlamento o legge approvata non ancora operativa.</li>
<li><span class="vchip v-ann">Solo annunciata</span> Detta, ma senza atti formali da meno di sei mesi.</li>
<li><span class="vchip v-ferma">Ferma</span> Avviata, ma senza nessun atto da oltre sei mesi.</li>
<li><span class="vchip v-mai">Mai partita</span> Annunciata da oltre sei mesi senza alcun atto formale.</li>
<li><span class="vchip v-trad">Abbandonata o respinta</span> Ritirata, sostituita, bocciata dal Parlamento o al referendum.</li>
</ul>`;
fs.writeFileSync(r('public/partiti/index.html'), shell('/partiti/', 'Partiti e governo: le promesse e i verdetti', 'Le promesse del governo e dei leader di nove partiti, con il verdetto di oggi: mantenute, in cammino, ferme, abbandonate.', idx, 'pg-partiti', true));
for (const g of groups) {
  const mant = g.vs.filter((x) => ['mant', 'parz'].includes(x.v.k)).length;
  const body = `<p class="kick"><a href="/partiti/">Partiti e governo</a></p>
<div class="phead">${g.k ? badgeHtml(g.k, true) : badgeHtml(null, true)}<div><h1>${esc(g.n)}</h1><p class="lede">${esc(g.leader)} · ${esc(g.sub)}</p></div></div>
<div class="figs pfigs"><div class="fig1"><b>${g.list.length}</b><span>promesse seguite</span></div><div class="fig1"><b>${mant}</b><span>mantenute, anche solo in parte</span></div><div class="fig1"><b>${g.vs.filter((x) => x.v.k === 'cam').length}</b><span>in cammino</span></div><div class="fig1"><b>${g.vs.filter((x) => ['ferma', 'mai'].includes(x.v.k)).length}</b><span>ferme o mai partite</span></div></div>
${vBar(g.vs)}${vLegend(g.vs)}
${(() => { const pd = r('data/politici'); const xs = g.k && fs.existsSync(pd) ? fs.readdirSync(pd).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(fs.readFileSync(path.join(pd, f), 'utf8'))).filter((y) => y.partito === g.k) : []; return xs.map((x) => `<a class="lcall" href="/politico/${esc(x.slug)}/"><b>${esc(x.nome)}: cosa ha fatto ${x.governo ? 'al governo e in Parlamento' : 'in Parlamento'}</b><span>${x.governo ? 'Le leggi del governo che portano la sua firma, le proposte da parlamentare e le promesse →' : 'Proposte di legge a prima firma, quali sono diventate legge, cofirme e atti di controllo →'}</span></a>`).join(''); })()}${g.k ? '' : '<a class="lcall" href="/leggi/"><b>Quante leggi ha fatto il governo Meloni</b><span>Leggi pubblicate anno per anno, chi le ha scritte, decreti e fiducie, con le fonti ufficiali →</span></a>'}
<h2>Le promesse</h2>${rowsHtml(g.vs)}
<p class="note-p">${!g.k ? 'Le promesse del programma di coalizione 2022 e le riforme annunciate dai singoli ministri.' : g.sub === 'Opposizione' ? "Un partito d'opposizione non può attuare da solo: per l'opposizione contano le proposte depositate e quanto arrivano lontano in Parlamento." : 'Un partito di maggioranza può portare le sue promesse in Parlamento e al governo: qui seguiamo le bandiere del suo leader, oltre al programma comune della coalizione.'} Tocca una promessa per aprire la scheda con fonti, cronologia ed effetti. Hai trovato un errore? <a href="/stampa/#contatti">Scrivici</a>.</p>`;
  fs.mkdirSync(r('public/partiti', g.slug), { recursive: true });
  fs.writeFileSync(r('public/partiti', g.slug, 'index.html'), shell(`/partiti/${g.slug}/`, `${g.n}: le promesse e i verdetti`, `${g.list.length} promesse di ${g.n} seguite dalla parola alla legge: ${mant} mantenute, con fonti ufficiali e cronologia.`, body, 'pg-partito', true));
}
// 3g. pagina /leggi/: quante leggi ha fatto il governo, e quali
{
  const L = JSON.parse(fs.readFileSync(r('data/leggi.json'), 'utf8'));
  const pm = L.pubblicate.per_mese;
  const somma = Object.values(pm).reduce((a, b) => a + b, 0);
  if (somma !== L.pubblicate.totale) throw new Error(`leggi.json: la somma mensile (${somma}) non torna con il totale (${L.pubblicate.totale})`);
  const nfI = new Intl.NumberFormat('it-IT');
  const MESI = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];
  const srcA = (f) => `<a href="${esc(f.u)}" target="_blank" rel="noopener">${esc(f.t)}</a>`;
  const anni = {};
  for (const [k, v] of Object.entries(pm)) anni[k.slice(0, 4)] = (anni[k.slice(0, 4)] || 0) + v;
  const ultimoMese = Object.keys(pm).sort().at(-1);
  const annoLbl = (y) => y === '2022' ? '2022 · da novembre' : y === ultimoMese.slice(0, 4) ? `${y} · fino a ${MESI[+ultimoMese.slice(5) - 1]}` : y;
  // grafico 1: leggi per anno (barre orizzontali)
  const maxA = Math.max(...Object.values(anni));
  const barreAnni = `<div class="ybars">${Object.entries(anni).map(([y, n]) => `<div class="yrow"><span class="ly">${esc(annoLbl(y))}</span><span class="lt"><i style="width:${(n / maxA * 100).toFixed(1)}%"></i></span><b>${n}</b></div>`).join('')}</div>`;
  // grafico 2: leggi per mese (colonne SVG)
  const mesi = Object.entries(pm).sort();
  const W = 960, H = 200, pad = 28, bw = (W - pad) / mesi.length, maxM = Math.max(...mesi.map((m) => m[1]));
  const cols = mesi.map(([k, v], i) => { const h = Math.round(v / maxM * (H - 40)); const x = pad + i * bw; return `<rect x="${(x + 1).toFixed(1)}" y="${H - 20 - h}" width="${(bw - 2).toFixed(1)}" height="${h}" rx="2"><title>${MESI[+k.slice(5) - 1]} ${k.slice(0, 4)}: ${v} leggi</title></rect>`; }).join('');
  const ticks = mesi.map(([k], i) => k.endsWith('-01') ? `<text x="${(pad + i * bw).toFixed(1)}" y="${H - 4}">${k.slice(0, 4)}</text><line x1="${(pad + i * bw).toFixed(1)}" x2="${(pad + i * bw).toFixed(1)}" y1="10" y2="${H - 20}"/>` : '').join('');
  const svgMesi = `<svg class="lsvg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Leggi pubblicate in Gazzetta ogni mese, da novembre 2022 a ${MESI[+ultimoMese.slice(5) - 1]} ${ultimoMese.slice(0, 4)}"><g class="lgrid">${ticks}</g><text class="lmax" x="0" y="${H - 20 - (H - 40) + 4}">${maxM}</text><g class="lcols">${cols}</g></svg>`;
  // grafico 3: chi scrive le leggi
  const ini = L.pubblicate.iniziativa, tot = L.pubblicate.totale, pc = (n) => (n / tot * 100).toFixed(1).replace('.', ',');
  const segIni = [['dl', ini.conversioni_dl, 'Decreti del governo convertiti in legge'], ['gov', ini.altre_governative, 'Altri disegni di legge del governo'], ['parl', ini.parlamentare, 'Proposte di deputati e senatori'], ['alt', ini.popolare + ini.altre, 'Iniziativa popolare, regionale o mista']];
  const barIni = `<span class="ibar">${segIni.map(([k, n, t]) => `<i class="i-${k}" style="width:${(n / tot * 100).toFixed(2)}%" title="${esc(t)}: ${n}"></i>`).join('')}</span><ul class="ileg">${segIni.map(([k, n, t]) => `<li><span class="idot i-${k}"></span>${esc(t)} <b>${n}</b> <small>${pc(n)}%</small></li>`).join('')}</ul>`;
  // grafico 4: fiducia, giorni tra una fiducia e l'altra
  const maxF = Math.max(...L.fiducia.confronto.map((c) => c[1]));
  const barreF = `<div class="ybars fid">${L.fiducia.confronto.map(([g, d]) => `<div class="yrow${g === 'Meloni' ? ' me' : ''}"><span class="ly">${esc(g)}</span><span class="lt"><i style="width:${(d / maxF * 100).toFixed(1)}%"></i></span><b>${String(d).replace('.', ',')}</b></div>`).join('')}</div>`;
  // decreti-legge al mese
  const dlm = Object.entries(L.decreti.media_mensile_dl);
  const maxD = Math.max(...dlm.map((x) => x[1]));
  const barreDL = `<div class="ybars">${dlm.map(([y, v]) => `<div class="yrow"><span class="ly">${y}</span><span class="lt"><i style="width:${(v / maxD * 100).toFixed(1)}%"></i></span><b>${String(v).replace('.', ',')}</b></div>`).join('')}</div>`;
  // cosa hanno fatto: le promesse seguite che sono diventate legge
  const fatte = P.filter((p) => ['app', 'att'].includes(p.stage) || p.ev.some((e) => e[3] === 'app'))
    .map((p) => { const e = p.ev.find((x) => x[3] === 'app') || p.ev.find((x) => x[3] === 'att'); return e ? { p, d: e[0], t: e[1], v: verdettoOggi(p) } : null; })
    .filter(Boolean).filter((x) => x.d >= L.governo.inizio).sort((a, b) => b.d.localeCompare(a.d));
  const perAnno = {};
  for (const x of fatte) (perAnno[x.d.slice(0, 4)] ||= []).push(x);
  const fatteHtml = Object.keys(perAnno).sort().reverse().map((y) => `<h3>${y} <small>${perAnno[y].length} ${perAnno[y].length === 1 ? 'legge' : 'leggi'} tra quelle che seguiamo</small></h3><ol class="prow-list">${perAnno[y].map(({ p, d, t, v }) => `<li><a href="/#p-${esc(p.id)}"><span class="prt">${esc(p.title)}</span><span class="prm">${fdIt(d)} · ${p.lane === 'gov' ? esc(p.who.split(' · ')[1] || 'Governo') : esc(p.who.split(' · ')[0]) + ' (' + esc(p.party) + ')'} · ${esc(t)}</span></a>${vChip(v)}</li>`).join('')}</ol>`).join('');
  const giorni = Math.round((new Date(L.pubblicate.al) - new Date(L.governo.inizio)) / 864e5);
  const body = `<p class="kick">Cosa hanno fatto</p><h1>Quante leggi ha fatto il governo Meloni</h1>
<p class="lede">Dal giuramento del ${fdIt(L.governo.inizio)} a fine ${MESI[+ultimoMese.slice(5) - 1]} ${ultimoMese.slice(0, 4)}: quante leggi sono uscite in Gazzetta Ufficiale, chi le ha scritte, quanti decreti e quante fiducie. Poi, una per una, le leggi che seguiamo nella board.</p>
<div class="figs pfigs lfigs">
<div class="fig1"><b>${nfI.format(tot)}</b><span>leggi pubblicate in ${nfI.format(Math.round(giorni / 30.44))} mesi, circa ${String((tot / (giorni / 30.44)).toFixed(1)).replace('.', ',')} al mese</span></div>
<div class="fig1"><b>${pc(ini.governativa)}%</b><span>scritte dal governo (${ini.governativa}), di cui ${ini.conversioni_dl} decreti convertiti</span></div>
<div class="fig1"><b>${L.decreti.decreti_legge}</b><span>decreti-legge al ${fdIt(L.decreti.al)}${L.decreti.di_cui_draghi ? `, ${L.decreti.di_cui_draghi} ereditato dal governo Draghi` : ''}</span></div>
<div class="fig1"><b>${L.fiducia.totale}</b><span>questioni di fiducia al ${fdIt(L.fiducia.al)}: una ogni ${L.fiducia.ogni_giorni} giorni</span></div>
</div>
<p class="note-p">Le leggi le approva il Parlamento, non il governo: qui contiamo tutte le leggi della legislatura e mostriamo quante nascono da un testo del governo. Fonte dei totali: ${srcA(L.pubblicate.fonte)}, dati a fine ${MESI[+ultimoMese.slice(5) - 1]} ${ultimoMese.slice(0, 4)}.</p>

<h2>Anno per anno</h2>
<p>Leggi pubblicate in Gazzetta Ufficiale per anno di pubblicazione.</p>
${barreAnni}
<h2>Mese per mese</h2>
<p>${(() => { const top = mesi.slice().sort((a, b) => b[1] - a[1]).slice(0, 2); return `I mesi con più leggi sono ${top.map(([k, v]) => `${MESI[+k.slice(5) - 1] === 'ott' ? 'ottobre' : MESI[+k.slice(5) - 1] === 'dic' ? 'dicembre' : MESI[+k.slice(5) - 1]} ${k.slice(0, 4)} (${v})`).join(' e ')}. Passa il mouse su una colonna per il numero di ogni mese.`; })()}</p>
<figure class="lfig">${svgMesi}<figcaption>Leggi pubblicate ogni mese. Fonte: ${srcA(L.pubblicate.fonte)}.</figcaption></figure>

<h2>Chi scrive le leggi</h2>
<p>Tre leggi su quattro partono da un testo del governo, e una su tre è la conversione di un decreto già in vigore. Le proposte di deputati e senatori che arrivano fino in fondo sono meno di una su quattro.</p>
${barIni}
<p class="note-p">Fonte: ${srcA(L.pubblicate.fonte)}. Un conteggio diverso, sulle leggi approvate invece che pubblicate, dà ${L.approvate_camera.totale} leggi al ${fdIt(L.approvate_camera.al)}, il ${String(L.approvate_camera.quota_governo).replace('.', ',')}% di iniziativa del governo: ${srcA(L.approvate_camera.fonte)}.</p>

<h2>I decreti-legge</h2>
<p>Decreti-legge emanati in media ogni mese. Il governo ne fa meno che nel primo anno, ma restano la via più rapida: entrano in vigore subito e il Parlamento ha 60 giorni per convertirli. Al ${fdIt(L.decreti.al)} anche ${L.decreti.decreti_legislativi} decreti legislativi, scritti dal governo su delega del Parlamento.</p>
${barreDL}
<p class="note-p">Fonte: ${srcA(L.decreti.fonte)}. ${esc(Object.keys(L.decreti.media_mensile_dl)[0])} da metà ottobre, ${esc(Object.keys(L.decreti.media_mensile_dl).at(-1))} fino al ${fdIt(L.decreti.al)}.</p>

<h2>Le fiducie</h2>
<p>Con la questione di fiducia il governo blinda un testo: niente emendamenti, e se perde il voto cade. Giorni che passano in media tra una fiducia e l'altra, governi dal 2008 (meno giorni, più fiducie).</p>
${barreF}
<p class="note-p">Fonte: ${srcA(L.fiducia.fonte)}.</p>

<h2>Cosa hanno fatto, legge per legge</h2>
<p>Le promesse della board diventate legge o atto approvato durante il governo Meloni, dalla più recente. Per ognuna, la data dell'approvazione e il verdetto di oggi.</p>
${fatteHtml}
<p class="note-p">Vuoi un dato che qui manca? <a href="/stampa/#contatti">Scrivici</a>. Tutti i numeri hanno una fonte ufficiale o una testata: se una cifra cambia, la correggiamo e lo scriviamo in <a href="/correzioni/">Correzioni</a>.</p>`;
  fs.mkdirSync(r('public/leggi'), { recursive: true });
  fs.writeFileSync(r('public/leggi/index.html'), shell('/leggi/', 'Quante leggi ha fatto il governo Meloni', `${tot} leggi pubblicate dal 2022, ${pc(ini.governativa)}% scritte dal governo, ${L.decreti.decreti_legge} decreti-legge e ${L.fiducia.totale} fiducie: il bilancio della legislatura, anno per anno, con le fonti ufficiali.`, body, 'pg-leggi', false));
  LEGGI_SUMMARY = { tot, gov: pc(ini.governativa), dl: L.decreti.decreti_legge, fid: L.fiducia.totale, al: L.pubblicate.al };
}
// 3h. schede dei politici: /politico/<slug>/ (dati in data/politici/*.json)
const POLITICI = [];
{
  const dir = r('data/politici');
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.json')) : [];
  const LG = JSON.parse(fs.readFileSync(r('data/leggi.json'), 'utf8'));
  const STATO = { legge: ['Diventata legge', 'mant'], approvata_un_ramo: ['Approvata da una Camera', 'cam'], aula: ['In aula', 'cam'], commissione_esame: ['In esame in commissione', 'ann'], commissione: ['Ferma in commissione', 'ferma'], assorbita: ['Assorbita in un altro testo', 'parz'], ritirata: ['Ritirata', 'mai'], respinta: ['Respinta', 'trad'] };
  const COF = [['legge', 'Diventate legge', 'mant'], ['approvata_un_ramo', 'Approvate da una Camera', 'cam'], ['aula', 'In discussione in aula', 'cam'], ['commissione_esame', 'In esame in commissione', 'ann'], ['commissione_assegnata', 'Assegnate, esame mai iniziato', 'ferma'], ['assorbita', 'Assorbite in altri testi', 'parz'], ['ritirata', 'Ritirate', 'mai'], ['respinta', 'Respinte', 'trad']];
  for (const f of files) {
    const X = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    const party = PARTITI_DATA.find((p) => p.k === X.partito);
    const cognome = X.nome.split(' ').at(-1);
    const proms = P.filter((p) => (p.lane === 'party' && p.party === X.partito && p.who.includes(X.nome)) || (p.lane === 'gov' && p.who.includes(cognome))).map((p) => ({ p, v: verdettoOggi(p) }));
    const SEN = X.ramo === 'senato';
    const RANK = { legge: 0, approvata_un_ramo: 1, aula: 2, commissione_esame: 3, assorbita: 4, respinta: 5, ritirata: 6, commissione: 7 };
    const pf = X.prima_firma.slice().sort((a, b) => (RANK[a.stato] ?? 5) - (RANK[b.stato] ?? 5) || b.presentata.localeCompare(a.presentata));
    const nLeggi = pf.filter((b) => b.stato === 'legge').length;
    const nResp = pf.filter((b) => b.stato === 'respinta').length;
    const src = `<a href="${esc(X.fonte.u)}" target="_blank" rel="noopener">${esc(X.fonte.t)}</a>`;
    const cofTot = X.cofirmate.totale;
    const cofBar = `<span class="ibar">${COF.map(([k, , v]) => X.cofirmate.stati[k] ? `<i class="v-${v}" style="background:var(--vc);width:${(X.cofirmate.stati[k] / cofTot * 100).toFixed(2)}%"></i>` : '').join('')}</span><ul class="ileg">${COF.map(([k, t, v]) => X.cofirmate.stati[k] ? `<li><span class="idot v-${v}" style="background:var(--vc)"></span>${esc(t)} <b>${X.cofirmate.stati[k]}</b></li>` : '').join('')}</ul>`;
    const billUrl = (b) => b.as ? `https://www.senato.it/leggi-e-documenti/disegni-di-legge/scheda-ddl?tab=datiGenerali&amp;did=${esc(b.did)}` : `https://www.camera.it/leg19/126?leg=19&amp;idDocumento=${esc(b.ac)}`;
    const billLi = (b) => { const [lbl, k] = STATO[b.stato] || [b.stato, 'ann']; const pr = b.promessa && P.find((p) => p.id === b.promessa); return `<li><div class="bl"><a class="prt" href="${billUrl(b)}" target="_blank" rel="noopener">${esc(b.titolo)}</a><span class="prm">${b.as ? 'S. ' + esc(b.as) : 'A.C. ' + esc(b.ac)} · presentata il ${fdIt(b.presentata)}${b.nota ? ' · ' + esc(b.nota) : ''}${pr ? ` · <a href="/#p-${esc(pr.id)}">scheda della promessa</a>` : ''}</span></div><span class="vchip v-${k}">${esc(lbl)}</span></li>`; };
    const mosse = pf.filter((b) => b.stato !== 'commissione'), ferme = pf.filter((b) => b.stato === 'commissione');
    const bills = !pf.length ? `<p>Nessuna proposta di legge a sua prima firma in questa legislatura${X.governo ? ': da quando è al governo, le sue iniziative passano dal Consiglio dei ministri' : ''}.</p>` : (mosse.length ? `<ol class="prow-list bills">${mosse.map(billLi).join('')}</ol>` : '') + (ferme.length ? `<details class="ferme"${mosse.length ? '' : ' open'}><summary>${ferme.length} ${ferme.length === 1 ? 'proposta ferma' : 'proposte ferme'} in commissione, mai esaminat${ferme.length === 1 ? 'a' : 'e'}</summary><ol class="prow-list bills">${ferme.map(billLi).join('')}</ol></details>` : '');
    const promHtml = proms.length ? `<ol class="prow-list">${proms.map(({ p, v }) => `<li><a href="/#p-${esc(p.id)}"><span class="prt">${esc(p.title)}</span><span class="prm">${p.lane === 'gov' ? 'Governo · ' : ''}${esc(p.tema)} · ${esc(STAGE_NAMES[p.stage])} · ultimo atto ${fdIt(p.act)}</span></a>${vChip(v)}</li>`).join('')}</ol>` : '<p>Nessuna promessa seguita per ora.</p>';
    const parlTot = LG.pubblicate.iniziativa.parlamentare;
    const G = X.governo;
    let govHtml = '';
    if (G) {
      const gl = (x) => { const pr = x.promessa && P.find((p) => p.id === x.promessa); return `<li><div class="bl"><span class="prt">${esc(x.t)}</span>${pr ? `<span class="prm"><a href="/#p-${esc(pr.id)}">scheda della promessa</a></span>` : ''}</div><span class="vchip v-mant">${esc(x.l)}</span></li>`; };
      const gsrc = G.fonte ? `<a href="${esc(G.fonte.u)}" target="_blank" rel="noopener">${esc(G.fonte.t)}</a>` : src;
      govHtml = `<h2>Al governo, da ${esc(G.ruolo)}</h2>
<p>${esc(G.intro)}</p>
<h3>${G.leggi_extra ? 'Le principali leggi' : 'Diventati legge'}</h3>
<ol class="prow-list bills">${G.leggi.slice(0, 6).map(gl).join('')}</ol>
${G.leggi.length > 6 ? `<details class="ferme"><summary>Mostra ${G.leggi.length > 6 ? `le altre ${G.leggi.length - 6}` : ''}</summary><ol class="prow-list bills">${G.leggi.slice(6).map(gl).join('')}</ol></details>` : ''}
${G.leggi_extra ? `<p>${esc(G.leggi_extra)}</p>` : ''}
${G.in_corso ? `<h3>Ancora in corso o non arrivati</h3><ol class="prow-list bills">${G.in_corso.map((x) => `<li><div class="bl"><span class="prt">${esc(x.t)}</span>${x.d ? `<span class="prm">${esc(x.d)}</span>` : ''}</div><span class="vchip v-${esc(x.k)}">${esc(x.s)}</span></li>`).join('')}</ol>` : ''}
${G.link ? `<a class="lcall" href="${esc(G.link[0])}"><b>${esc(G.link[1])}</b><span>Leggi pubblicate anno per anno, chi le ha scritte, decreti e fiducie →</span></a>` : ''}
<p class="note-p">${esc(G.nota)} Fonte: ${gsrc}.</p>`;
    }
    const lede = G ? `Che cosa ha fatto in questa legislatura: le leggi del governo che portano la sua firma, le proposte presentate da ${SEN ? 'senatore' : X.ruoli.some((r) => /Deputata/.test(r)) ? 'deputata' : 'deputato'} e le promesse che seguiamo nella board.` : 'Che cosa ha fatto in Parlamento in questa legislatura: le proposte di legge che ha firmato per prima, dove sono arrivate, e le promesse che seguiamo nella board.';
    const figs = G ? G.figure.map(([n, t]) => `<div class="fig1"><b>${esc(n)}</b><span>${esc(t)}</span></div>`).join('') + `<div class="fig1"><b>${pf.length}</b><span>${pf.length === 1 ? 'proposta' : 'proposte'} di legge a sua prima firma da parlamentare${nLeggi ? `, ${nLeggi} diventat${nLeggi === 1 ? 'a' : 'e'} legge` : ''}</span></div>` : `<div class="fig1"><b>${pf.length}</b><span>proposte di legge a sua prima firma</span></div>
<div class="fig1"><b>${nLeggi}</b><span>diventat${nLeggi === 1 ? 'a' : 'e'} legge${nResp ? `, ${nResp} respint${nResp === 1 ? 'a' : 'e'}` : ''}</span></div>
<div class="fig1"><b>${cofTot}</b><span>proposte firmate insieme ad altri ${SEN ? 'senatori' : 'deputati'}</span></div>
<div class="fig1"><b>${X.atti_indirizzo.totale}</b><span>mozioni, interrogazioni e altri atti a sua prima firma</span></div>`;
    const body = `<p class="kick"><a href="/politico/">Politici</a> · <a href="/partiti/${esc(X.partito.toLowerCase())}/">${esc(party ? party.n : X.partito)}</a></p>
<div class="phead pol">${badgeHtml(X.partito, true)}<div><h1>${esc(X.nome)}</h1><p class="lede">${X.ruoli.map(esc).join(' · ')}</p></div></div>
<p class="lede">${lede}</p>
<div class="figs pfigs">
${figs}
</div>
${govHtml}
<h2>Le sue proposte di legge${G ? ' da parlamentare' : ''}</h2>
${pf.length ? `<p>Il primo firmatario si intesta la proposta e ne risponde politicamente. ${X.ruoli.includes('Maggioranza') ? 'Anche per un leader di maggioranza portarne una fino alla Gazzetta Ufficiale non è scontato' : "Per un leader d'opposizione portarne una fino alla Gazzetta Ufficiale è raro"}: in tutta la legislatura le leggi nate da proposte di deputati e senatori sono ${parlTot} su ${LG.pubblicate.totale} (<a href="/leggi/">vedi le leggi della legislatura</a>).</p>` : ''}
${bills}
<h2>Le promesse che seguiamo</h2>
${promHtml}
${cofTot ? `<h2>Le proposte firmate con altri</h2>
<p>${cofTot === 1 ? 'L\'unica proposta di un collega che ha sottoscritto, e a che punto è.' : `Le ${cofTot} proposte di colleghi che ha sottoscritto, e a che punto sono.`}${X.cofirmate.leggi.length ? ` ${X.cofirmate.leggi.length === 1 ? 'Quella diventata legge' : 'Quelle diventate legge'}: ${X.cofirmate.leggi.map(esc).join('; ')}.` : ''}</p>
${cofBar}` : ''}
${X.atti_indirizzo.totale ? `<h2>Controllo sul governo</h2>
<p>Gli atti con cui un ${SEN ? 'senatore' : 'deputato'} chiede conto al governo o impegna ${SEN ? 'il Senato' : 'la Camera'} su un tema, a sua prima firma:</p>
<ul class="ileg tipi">${X.atti_indirizzo.tipi.map(([t, n]) => `<li>${esc(t)} <b>${n}</b></li>`).join('')}</ul>` : ''}
<p class="note-p">${X.nota_extra ? esc(X.nota_extra) + ' ' : ''}Fonte: ${src}. Dati al ${fdIt(X.dati_al)}. Le proposte "assorbite" sono confluite in un testo unificato con altre: non sono state respinte. Hai trovato un errore? <a href="/stampa/#contatti">Scrivici</a>.</p>`;
    fs.mkdirSync(r('public/politico', X.slug), { recursive: true });
    fs.writeFileSync(r('public/politico', X.slug, 'index.html'), shell(`/politico/${X.slug}/`, `${X.nome}: cosa ha fatto ${G ? 'al governo e in Parlamento' : 'in Parlamento'}`, G ? `${X.nome}: ${G.figure[0][0]} ${G.figure[0][1]}, ${pf.length} proposte da parlamentare e ${proms.length} promesse seguite, con le fonti ufficiali.` : `${X.nome}: ${pf.length} proposte di legge a prima firma, ${nLeggi} diventate legge, ${cofTot} cofirmate e ${proms.length} promesse seguite, con le fonti ufficiali ${SEN ? 'del Senato' : 'della Camera'}.`, body, 'pg-politico', false));
    POLITICI.push({ slug: X.slug, nome: X.nome, partito: X.partito, ruolo: X.ruoli[0], area: party ? party.area : '', pf: pf.length, leggi: nLeggi, cof: cofTot, atti: X.atti_indirizzo.totale, proms: proms.length, al: X.dati_al, gov: G ? G.n_leggi : null, ramo: SEN ? 'Senato' : 'Camera' });
  }
}
// 3i. indice dei politici: /politico/
if (POLITICI.length) {
  const cognome = (n) => n.split(' ').at(-1);
  const fatti = new Set(POLITICI.map((x) => x.nome));
  const card = (x) => `<a class="pcard polc" href="/politico/${esc(x.slug)}/" data-q="${esc((x.nome + ' ' + x.partito + ' ' + (PARTITI_DATA.find((y) => y.k === x.partito) || {}).n).toLowerCase())}">${badgeHtml(x.partito)}<b>${esc(x.nome)}</b><span>${esc(x.ruolo)}</span><dl class="polnum"><div><dt>Proposte a prima firma</dt><dd>${x.pf}</dd></div><div><dt>Diventate legge</dt><dd>${x.leggi}</dd></div>${x.gov ? `<div><dt>Leggi del governo a sua firma</dt><dd>${x.gov}</dd></div>` : `<div><dt>Cofirmate</dt><dd>${x.cof}</dd></div>`}<div><dt>Promesse seguite</dt><dd>${x.proms}</dd></div></dl></a>`;
  const area = (a, t) => { const xs = POLITICI.filter((x) => x.area === a).sort((p, q) => cognome(p.nome).localeCompare(cognome(q.nome))); return xs.length ? `<h2>${t}</h2><div class="pgrid-pol">${xs.map(card).join('')}</div>` : ''; };
  const prossimi = PARTITI_DATA.flatMap((y) => y.leader.split(' e ').map((n) => ({ n: n.trim(), y }))).filter((z) => !fatti.has(z.n));
  const body = `<p class="kick">Politici</p><h1>Cosa hanno fatto, politico per politico</h1>
<p class="lede">Una scheda per ogni leader: le proposte di legge firmate per primo e dove sono arrivate, quelle sottoscritte con altri, gli atti di controllo sul governo e le promesse che seguiamo nella board. Per chi è al governo, anche le leggi che portano la sua firma. Dati ufficiali di Camera e Senato.</p>
<label class="polfind"><span>Cerca un politico o un partito</span><input type="search" id="polq" placeholder="Es. Conte, PD, Lega" autocomplete="off"></label>
${area('maggioranza', 'Maggioranza')}${area('opposizione', 'Opposizione')}
<p class="polnone" id="polnone" hidden>Nessun politico trovato. Prova con il cognome o la sigla del partito.</p>
${prossimi.length ? `<h2>Schede in preparazione</h2><ul class="polnext">${prossimi.map((z) => `<li>${badgeHtml(z.y.k)}<span>${esc(z.n)}</span><a href="/partiti/${esc(z.y.k.toLowerCase())}/">promesse del partito →</a></li>`).join('')}</ul><p class="note-p">Per i senatori servono i dati del Senato, che vanno verificati proposta per proposta; per chi è al governo contiamo anche gli atti dei ministeri. Il bilancio complessivo del governo Meloni è già nella pagina <a href="/leggi/">Le leggi della legislatura</a>.</p>` : ''}
<script>(()=>{const q=document.getElementById('polq'),cs=[...document.querySelectorAll('.polc')],none=document.getElementById('polnone');q.addEventListener('input',()=>{const v=q.value.trim().toLowerCase();let n=0;cs.forEach(c=>{const ok=!v||c.dataset.q.includes(v);c.hidden=!ok;if(ok)n++;});document.querySelectorAll('.pg-politici-idx h2').forEach(h=>{const g=h.nextElementSibling;if(g&&g.classList.contains('pgrid-pol'))h.hidden=g.hidden=![...g.children].some(c=>!c.hidden);});none.hidden=n>0;});})();</script>`;
  fs.writeFileSync(r('public/politico/index.html'), shell('/politico/', 'I politici: cosa hanno fatto in Parlamento', `Le schede di ${POLITICI.length} leader politici: proposte di legge a prima firma, quante sono diventate legge, cofirme, atti di controllo e promesse seguite.`, body, 'pg-politici-idx', false));
}
fs.writeFileSync(r('public/footer-links.html'), footerLinks);

// 4. immagini di anteprima (se la libreria grafica non è disponibile, restano quelle già nel repository)
try {
  const { createCanvas, GlobalFonts } = await import('@napi-rs/canvas');
  const font = (pkg, file) => r('node_modules/@fontsource', pkg, 'files', file);
  GlobalFonts.registerFromPath(font('space-grotesk', 'space-grotesk-latin-600-normal.woff2'), 'SG');
  GlobalFonts.registerFromPath(font('inter', 'inter-latin-400-normal.woff2'), 'IN');
  GlobalFonts.registerFromPath(font('inter', 'inter-latin-600-normal.woff2'), 'IN6');
  fs.mkdirSync(r('public/og'), { recursive: true });
  const INK = '#06222e', BG = '#dff1f7', MUTE = '#3d5a66', HOT = '#ff2e7e', COL = '#cfe7ef', GREY = '#8a7f86';
  const order = ['ann', 'for', 'iter', 'app', 'att'];
  const wrap = (x, text, maxW, maxLines) => {
    const words = text.split(' '), lines = [];
    let cur = '';
    for (const w of words) {
      const t = cur ? cur + ' ' + w : w;
      if (x.measureText(t).width > maxW && cur) { lines.push(cur); cur = w; } else cur = t;
    }
    if (cur) lines.push(cur);
    if (lines.length > maxLines) { lines.length = maxLines; lines[maxLines - 1] = lines[maxLines - 1].replace(/\s+\S*$/, '') + '…'; }
    return lines;
  };
  const days = (d) => { const [y, m, g] = d.split('-').map(Number); return Math.round((Date.now() - new Date(y, m - 1, g || 15)) / 864e5); };

  function draw(p) {
    const c = createCanvas(1200, 630), x = c.getContext('2d');
    x.fillStyle = BG; x.fillRect(0, 0, 1200, 630);
    // marchio
    x.strokeStyle = INK; x.lineWidth = 4; x.beginPath(); x.roundRect(64, 56, 48, 48, 10); x.stroke();
    x.strokeStyle = HOT; x.lineWidth = 5; x.lineCap = 'round'; x.lineJoin = 'round';
    x.beginPath(); x.moveTo(75, 82); x.lineTo(83, 82); x.lineTo(89, 90); x.lineTo(102, 70); x.stroke();
    x.fillStyle = INK; x.font = '600 30px SG'; x.fillText('Promesse Politiche', 128, 91);
    // chi
    x.fillStyle = MUTE; x.font = '400 28px IN'; x.fillText(p.lane === 'gov' ? 'Governo · programma di coalizione 2022' : p.who, 64, 176);
    // titolo
    x.fillStyle = INK; x.font = '600 64px SG';
    const lines = wrap(x, p.title, 1072, 3);
    lines.forEach((l, i) => x.fillText(l, 64, 252 + i * 72));
    // pipeline
    const y = 252 + lines.length * 72 + 40, out = p.stage === 'abb', idx = order.indexOf(p.stage);
    order.forEach((k, i) => {
      x.fillStyle = (out ? i <= 1 : i <= idx) ? (out ? GREY : INK) : COL;
      x.beginPath(); x.roundRect(64 + i * 140, y, 128, 14, 7); x.fill();
    });
    x.font = '600 34px IN6'; x.fillStyle = out ? GREY : INK;
    x.fillText(STAGE_NAMES[p.stage], 64, y + 66);
    const stale = ['ann', 'for', 'iter'].includes(p.stage) && days(p.act) > 180;
    const badge = stale ? `Nessun atto da ${days(p.act)} giorni` : p.tags[0];
    if (badge) {
      x.font = '600 26px IN6';
      const bx = 64 + x.measureText(STAGE_NAMES[p.stage]).width * (34 / 26) + 36, w = Math.min(x.measureText(badge).width + 32, 1136 - bx);
      x.fillStyle = stale ? HOT : COL; x.beginPath(); x.roundRect(bx, y + 34, w, 44, 8); x.fill();
      x.fillStyle = stale ? '#fff' : INK; x.fillText(wrap(x, badge, w - 32, 1)[0], bx + 16, y + 65);
    }
    x.fillStyle = MUTE; x.font = '400 24px IN';
    x.fillText('Fonti, cronologia ed effetti nella scheda', 64, 586);
    return c.toBuffer('image/png');
  }
  for (const p of P) fs.writeFileSync(r('public/og', p.id + '.png'), draw(p));
  // anteprima generica del sito
  const c = createCanvas(1200, 630), x = c.getContext('2d');
  x.fillStyle = BG; x.fillRect(0, 0, 1200, 630);
  x.fillStyle = INK; x.font = '600 84px SG'; x.fillText('Promesse Politiche', 64, 260);
  x.font = '400 34px IN'; x.fillStyle = MUTE;
  wrap(x, `Dalla parola alla legge: ${P.length} promesse seguite fase per fase, con fonti, tempi ed effetti.`, 1072, 3).forEach((l, i) => x.fillText(l, 64, 340 + i * 46));
  ['#8aa3ad', '#5f8796', '#2f6577', '#164a5c', INK].forEach((col, i) => { x.fillStyle = col; x.beginPath(); x.roundRect(64 + i * 140, 500, 128, 14, 7); x.fill(); });
  fs.writeFileSync(r('public/og', 'sito.png'), c.toBuffer('image/png'));
  console.log(`build ok · ${P.length} promesse · pagine e immagini di anteprima generate`);
} catch (e) {
  console.warn('Immagini di anteprima non rigenerate:', e.message);
  console.log(`build ok · ${P.length} promesse · pagine di anteprima generate`);
}
