// "Dalla stampa": legge i feed di testate affidabili e collega i titoli alle promesse.
// Si salvano solo titolo, link, testata e data: niente testo degli articoli.

export const FEEDS = [
  { source: 'Pagella Politica', url: 'https://pagellapolitica.it/articoli', type: 'links', match: /^https:\/\/pagellapolitica\.it\/articoli\/[a-z0-9-]{8,}$/, all: true },
  { source: 'ANSA', url: 'https://www.ansa.it/sito/notizie/politica/politica_rss.xml', type: 'rss' },
  { source: 'Il Post', url: 'https://www.ilpost.it/feed/', type: 'rss' },
  { source: 'Open', url: 'https://www.open.online/feed/', type: 'rss' }
];

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', egrave: 'è', eacute: 'é', agrave: 'à', ograve: 'ò', ugrave: 'ù', igrave: 'ì', hellip: '…', ndash: '–', mdash: '—' };
export function decode(s) {
  return String(s || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
    .replace(/&([a-z]+);/gi, (m, k) => ENT[k.toLowerCase()] ?? m)
    .replace(/\s+/g, ' ').trim();
}
const tag = (block, name) => { const m = block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i')); return m ? m[1] : ''; };

// RSS 2.0 e Atom
export function parseFeed(xml) {
  const out = [];
  const blocks = String(xml).match(/<item[\s>][\s\S]*?<\/item>/gi) || String(xml).match(/<entry[\s>][\s\S]*?<\/entry>/gi) || [];
  for (const b of blocks) {
    const title = decode(tag(b, 'title'));
    let link = decode(tag(b, 'link'));
    if (!link) { const m = b.match(/<link[^>]*href="([^"]+)"/i); link = m ? m[1] : ''; }
    const d = decode(tag(b, 'pubDate') || tag(b, 'published') || tag(b, 'updated') || tag(b, 'dc:date'));
    const date = d && !isNaN(Date.parse(d)) ? new Date(d) : null;
    if (title && /^https:\/\//.test(link)) out.push({ title, url: link, date });
  }
  return out;
}

// Pagine elenco senza feed (es. Pagella Politica): link che rispettano lo schema dato, testo del link come titolo.
export function parseLinks(html, base, match) {
  const out = [], seen = new Set();
  for (const m of String(html).matchAll(/<a\s[^>]*href="([^"#?]+)"[^>]*>([\s\S]*?)<\/a>/gi)) {
    let url; try { url = new URL(m[1], base).href.replace(/\/$/, ''); } catch { continue; }
    const title = decode(m[2]);
    if (!match.test(url) || seen.has(url) || title.length < 25) continue;
    seen.add(url); out.push({ title, url, date: null });
  }
  return out;
}

export const norm = (s) => ' ' + String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim() + ' ';
// Una parola chiave corrisponde se compare come parole intere nel titolo.
export function matchPromises(title, promiseKw) {
  const t = norm(title);
  return promiseKw.filter((p) => p.kw.some((k) => t.includes(norm(k)))).map((p) => p.id);
}

async function get(fetchFn, url) {
  const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), 10000);
  try {
    const r = await fetchFn(url, { signal: ctl.signal, headers: { 'user-agent': 'PromessePolitiche/1.0 (+https://promessepolitiche.netlify.app)', accept: 'application/rss+xml, application/xml, text/html;q=0.8' } });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return (await r.text()).slice(0, 3_000_000);
  } finally { clearTimeout(to); }
}

// Scarica i feed, collega i titoli e salva le novità. Restituisce un riepilogo per fonte.
export async function syncNews({ pool, promiseKw, fetchFn = globalThis.fetch, feeds = FEEDS, now = new Date(), maxAgeDays = 21 }) {
  const report = [];
  const oldest = now.getTime() - maxAgeDays * 864e5;
  for (const f of feeds) {
    const rep = { source: f.source, found: 0, saved: 0, error: null };
    try {
      const body = await get(fetchFn, f.url);
      const items = f.type === 'links' ? parseLinks(body, f.url, f.match) : parseFeed(body);
      rep.found = items.length;
      for (const it of items.slice(0, 80)) {
        if (it.date && it.date.getTime() < oldest) continue;
        if (it.date && it.date.getTime() > now.getTime() + 864e5) it.date = now;
        const ids = matchPromises(it.title, promiseKw);
        if (!ids.length && !f.all) continue;
        const u = it.url.slice(0, 600);
        if ((await pool.query('SELECT 1 FROM news WHERE url = $1', [u])).rows.length) continue;
        const { rows } = await pool.query(
          'INSERT INTO news (url, title, source, published_at, promises) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (url) DO NOTHING RETURNING url',
          [u, it.title.slice(0, 300), f.source, (it.date || now).toISOString(), ids.length ? ',' + ids.join(',') + ',' : '']
        );
        rep.saved += rows.length;
      }
    } catch (e) { rep.error = String(e.message || e).slice(0, 200); }
    report.push(rep);
  }
  return report;
}
