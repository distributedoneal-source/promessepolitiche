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
${['partiti', ...['governo', ...JSON.parse(fs.readFileSync(r('data/partiti.json'), 'utf8')).partiti.map((x) => x.k.toLowerCase())].map((x) => 'partiti/' + x), 'guida', 'quiz', 'stampa', 'politici', 'organizzazioni', 'manifesto', 'correzioni', 'newsletter'].map((x) => `<url><loc>${xml(`${SITE}/${x}/`)}</loc></url>`).join('\n')}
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
const footerLinks = `<nav class="fnav" aria-label="Altre pagine"><a href="/">Board</a><a href="/partiti/">Partiti e governo</a><a href="/guida/">Come nasce una legge</a><a href="/quiz/">Quiz</a><a href="/stampa/">Stampa e dati aperti</a><a href="/politici/">Per politici e uffici stampa</a><a href="/organizzazioni/">Per redazioni, scuole e organizzazioni</a><a href="/newsletter/">Newsletter</a><a href="/manifesto/">Manifesto</a><a href="/correzioni/">Correzioni</a><a href="/privacy/">Privacy</a><a href="/feed.xml">Feed RSS</a></nav>`;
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
<nav aria-label="Sezioni"><a href="/#board">Board</a><a href="/#novita">Novità</a><a href="/partiti/">Partiti</a><a href="/#proposte">Proposte</a>${PAGES.slice(0, 2).map(([s, l]) => `<a href="/${s}/"${s === slug ? ' aria-current="page"' : ''}>${l}</a>`).join('')}</nav></header>
<main class="band wrap prose">
${body}
</main>
<footer class="band wrap">${footerLinks}<p>Promesse Politiche · beta · Contenuti raccolti da fonti pubbliche, in attesa della doppia revisione redazionale.</p></footer>
<div class="toast" id="toast" role="status" aria-live="polite"></div>
</body></html>`);
}
// 3f. pagine dei partiti e del governo: /partiti/ e /partiti/<sigla>/
const shell = (path, title, description, body, cls, current) => `<!DOCTYPE html>
<html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} | Promesse Politiche</title><meta name="description" content="${esc(description)}">
<link rel="canonical" href="${esc(SITE + path)}">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}"><meta property="og:type" content="website"><meta property="og:image" content="${esc(SITE)}/og/sito.png"><meta name="twitter:card" content="summary_large_image">
<link rel="stylesheet" href="/style.css"><script src="/pages.js" defer></script></head>
<body class="pg ${cls}">
<header class="band top wrap">${brand}<span class="beta">Beta · dati al ${fdIt(data.updated)}</span>
<nav aria-label="Sezioni"><a href="/#board">Board</a><a href="/#novita">Novità</a><a href="/partiti/"${current ? ' aria-current="page"' : ''}>Partiti</a><a href="/#proposte">Proposte</a><a href="/guida/">Guida</a><a href="/quiz/">Quiz</a></nav></header>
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
<h2>Le promesse</h2>${rowsHtml(g.vs)}
<p class="note-p">${!g.k ? 'Le promesse del programma di coalizione 2022 e le riforme annunciate dai singoli ministri.' : g.sub === 'Opposizione' ? "Un partito d'opposizione non può attuare da solo: per l'opposizione contano le proposte depositate e quanto arrivano lontano in Parlamento." : 'Un partito di maggioranza può portare le sue promesse in Parlamento e al governo: qui seguiamo le bandiere del suo leader, oltre al programma comune della coalizione.'} Tocca una promessa per aprire la scheda con fonti, cronologia ed effetti. Hai trovato un errore? <a href="/stampa/#contatti">Scrivici</a>.</p>`;
  fs.mkdirSync(r('public/partiti', g.slug), { recursive: true });
  fs.writeFileSync(r('public/partiti', g.slug, 'index.html'), shell(`/partiti/${g.slug}/`, `${g.n}: le promesse e i verdetti`, `${g.list.length} promesse di ${g.n} seguite dalla parola alla legge: ${mant} mantenute, con fonti ufficiali e cronologia.`, body, 'pg-partito', true));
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
