/* Promesse Politiche — frontend (nessuna dipendenza esterna) */
(() => {
'use strict';
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const MES = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];
const fd = (d) => { const p = d.split('-'); return (p[2] ? (+p[2]) + ' ' : '') + MES[+p[1] - 1] + ' ' + p[0]; };
const fdD = (d) => `${d.getDate()} ${MES[d.getMonth()]} ${d.getFullYear()}`;
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const toDate = (d) => { const p = d.split('-'); return new Date(+p[0], +p[1] - 1, p[2] ? +p[2] : 15); };
const DAY = 864e5;
const today = new Date(); today.setHours(12, 0, 0, 0);
const START = new Date(2022, 7, 1, 12), END_LEG = new Date(2027, 9, 13), GANTT_END = new Date(2027, 11, 31);
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
const norm = (s) => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const dur = (d) => d >= 365 ? (d / 365).toFixed(1).replace('.', ',') + ' anni' : d + (d === 1 ? ' giorno' : ' giorni');
const nf = new Intl.NumberFormat('it-IT');

const STAGES = [
  { k: 'ann', n: 'Annunciata', d: 'Detta in campagna, in TV o nel programma. Nessun atto formale.', c: 'var(--s1)' },
  { k: 'for', n: 'Formalizzata', d: 'Proposta, disegno di legge o decreto depositato.', c: 'var(--s2)' },
  { k: 'iter', n: 'In iter', d: 'In esame in Parlamento o in un procedimento amministrativo.', c: 'var(--s3)' },
  { k: 'app', n: 'Approvata', d: 'Legge o atto adottato, anche solo in parte.', c: 'var(--s4)' },
  { k: 'att', n: 'Attuata', d: 'In vigore e operativa, con effetto misurabile.', c: 'var(--s5)' },
  { k: 'abb', n: 'Abbandonata', d: 'Respinta, bocciata, ritirata o sostituita.', c: 'var(--s6)' }];
const STC = Object.fromEntries(STAGES.map((x) => [x.k, x.c]));
const STN = Object.fromEntries(STAGES.map((x) => [x.k, x.n]));
const si = (k) => STAGES.findIndex((s) => s.k === k);
let PARTITI = [], PARTY_ORDER = ['FdI', 'Lega', 'FI', 'NM', 'PD', 'M5S', 'AVS', 'Azione', 'IV'];
const srcLbl = (l) => l === 'A' ? 'fonte ufficiale' : 'fonte stampa';
const PT = (k) => PARTITI.find((x) => x.k === k);
// badge del partito: logo ufficiale se caricato in public/loghi, altrimenti sigla su colore del partito
function badge(k, big) {
  const x = PT(k); if (!x) return `<b>${esc(k)}</b>`;
  if (x.logo) return `<img class="plogo${big ? ' big' : ''}" src="${esc(x.logo)}" alt="${esc(x.n)}" loading="lazy">`;
  return `<span class="pbadge${big ? ' big' : ''}" style="--pc:${esc(x.c)}" title="${esc(x.n)}">${esc(x.k)}</span>`;
}
const PST = [{ k: 'pubblicata', n: 'Pubblicata', d: 'visibile a tutti' }, { k: 'adottata', n: 'Adottata', d: 'un politico o partito la fa propria' }, { k: 'depositata', n: 'Depositata', d: 'testo depositato in Parlamento o in consiglio' }, { k: 'approvata', n: 'Approvata', d: 'è diventata legge o delibera' }];
const TEMI = ['Fisco', 'Lavoro', 'Sanità', 'Scuola e università', 'Giustizia', 'Casa', 'Trasporti', 'Ambiente ed energia', 'Pubblica amministrazione', 'Sicurezza', 'Diritti', 'Altro'];

// ---------- stato ----------
let P = [];
const S = { q: '', lane: 'all', party: '', tema: '', stale: false, sort: 'recent' };
let scMode = 'corsia';
const A = { api: null, me: { wallet: null, isAdmin: false }, counts: {}, mine: new Set(), props: [], myProps: [], queue: [], stats: null, reports: [], replies: [], aReplies: [], aContacts: [] };
let openId = null, lastFocus = null;

// ---------- utilità ----------
let toastT;
function toast(msg) { const t = $('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 3200); }
async function api(method, path, body) {
  const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), 12000);
  try {
    const r = await fetch(path, { method, credentials: 'same-origin', signal: ctl.signal, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
    const ct = r.headers.get('content-type') || '';
    const data = ct.includes('json') ? await r.json() : null;
    if (!r.ok) { const e = new Error((data && data.error) || 'Errore ' + r.status); e.status = r.status; throw e; }
    if (!data) throw new Error('Risposta non valida');
    return data;
  } finally { clearTimeout(to); }
}
const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function b58(bytes) {
  const d = [0];
  for (const b of bytes) { let c = b; for (let i = 0; i < d.length; i++) { c += d[i] << 8; d[i] = c % 58; c = (c / 58) | 0; } while (c) { d.push(c % 58); c = (c / 58) | 0; } }
  let out = ''; for (const b of bytes) { if (b === 0) out += '1'; else break; }
  for (let i = d.length - 1; i >= 0; i--) out += B58[d[i]];
  return out;
}
const shortW = (w) => w ? w.slice(0, 4) + '…' + w.slice(-4) : '';
const cnt = (type, id) => A.counts[`${type}:${id}`] || 0;
const isMine = (type, id) => A.mine.has(`${type}:${id}`);

// ---------- calcoli sulle promesse ----------
function stageAt(p, t) {
  if (Math.abs(t - today) <= DAY) return p.stage;
  let k = null;
  for (const e of p.ev) if (e[3] && toDate(e[0]) <= t) k = e[3];
  return k;
}
function lastActAt(p, t) {
  if (Math.abs(t - today) <= DAY) return p.act;
  if (toDate(p.act) <= t) return p.act;
  let d = null;
  for (const e of p.ev) if (e[3] && toDate(e[0]) <= t) d = e[0];
  return d;
}
function verd(v) {
  const b = v.p.verdetto || { k: 'cam', l: 'In cammino' };
  if (!v.p.v && v.days > 180 && v.stage === 'ann') return { k: 'mai', l: 'Mai partita', d: v.days };
  if (!v.p.v && v.days > 180 && ['for', 'iter'].includes(v.stage)) return { k: 'ferma', l: 'Ferma', d: v.days };
  return b;
}
const vchip = (vd, big) => `<span class="vchip v-${vd.k}${big ? ' big' : ''}">${esc(vd.l)}${vd.d ? ` · ${nf.format(vd.d)} giorni` : ''}</span>`;
const pslug = (p) => p.lane === 'gov' ? 'governo' : String(p.party).toLowerCase();
function view(p, t = today) {
  const stage = stageAt(p, t);
  if (!stage) return null;
  const act = lastActAt(p, t) || p.act;
  const days = Math.max(0, Math.round((t - toDate(act)) / DAY));
  return { p, stage, act, days, stale: ['ann', 'for', 'iter'].includes(stage) && days > 180 };
}
function matches(v) {
  const p = v.p;
  if (S.lane !== 'all' && p.lane !== S.lane) return false;
  if (S.party) { if (S.party === 'gov' ? p.lane !== 'gov' : p.party !== S.party) return false; }
  if (S.tema && p.tema !== S.tema) return false;
  if (S.stale && !v.stale) return false;
  if (S.q) {
    const hay = norm([p.title, p.who, p.party, p.tema, p.quote, ...p.tags, ...p.acts.map((a) => a[0]), ...p.ev.map((e) => e[1])].join(' '));
    if (!norm(S.q).split(/\s+/).filter(Boolean).every((w) => hay.includes(w))) return false;
  }
  return true;
}
function sorted(list) {
  const by = {
    recent: (a, b) => b.act.localeCompare(a.act),
    stale: (a, b) => (b.stale - a.stale) || (b.days - a.days),
    support: (a, b) => cnt('promise', b.p.id) - cnt('promise', a.p.id) || b.act.localeCompare(a.act),
    az: (a, b) => a.p.title.localeCompare(b.p.title, 'it')
  }[S.sort];
  return list.slice().sort(by);
}
const allViews = () => P.map((p) => view(p)).filter(Boolean);
const shown = () => sorted(allViews().filter(matches));
// ordine di lettura della board (colonna per colonna): serve per ‹ › nella scheda
const readingOrder = () => { const l = shown(); return STAGES.flatMap((s) => l.filter((v) => v.stage === s.k)); };

function hl(text) {
  const words = norm(S.q).split(/\s+/).filter((w) => w.length > 1);
  if (!words.length) return esc(text);
  const n = norm(text); const marks = new Array(text.length).fill(false);
  for (const w of words) { let i = n.indexOf(w); while (i >= 0) { for (let j = i; j < i + w.length; j++) marks[j] = true; i = n.indexOf(w, i + w.length); } }
  let out = '', on = false;
  for (let i = 0; i < text.length; i++) { if (marks[i] !== on) { out += marks[i] ? '<mark>' : '</mark>'; on = marks[i]; } out += esc(text[i]); }
  return out + (on ? '</mark>' : '');
}

// ---------- board ----------
const sub = (p) => { const w = p.who.split(' · ')[p.lane === 'gov' ? 1 : 0] || ''; return /^Coalizione/.test(w) ? '' : w; };
function card(v) {
  const p = v.p, i = si(v.stage), out = v.stage === 'abb';
  const dots = STAGES.slice(0, 5).map((s, j) => `<i class="${(out ? j <= 1 : j <= i) ? 'on' : ''}"></i>`).join('');
  const lane = p.lane === 'gov' ? '<span class="pbadge gov">Governo</span>' : badge(p.party);
  const tags = []
    .concat(p.tags.map((t) => `<span class="tag">${esc(t)}</span>`))
    .concat(p.imp && p.imp.ind ? [`<span class="tag" style="background:var(--ink);color:var(--bg)">Effetto: ${esc(p.imp.st.toLowerCase())}</span>`] : []).join('');
  const n = cnt('promise', p.id), mine = isMine('promise', p.id);
  const sp = A.api && (n || mine) ? `<span class="sp ${mine ? 'mine' : ''}" title="${mine ? 'Hai sostenuto questa promessa' : 'Sostegni'}">${mine ? '♥' : '♡'} ${nf.format(n)}</span>` : '';
  return `<button class="card" data-id="${esc(p.id)}" style="view-transition-name:c-${esc(p.id)}" aria-label="${esc(p.title)}, ${STN[v.stage]}"><span class="lane">${lane}${sub(p) ? `<span>${esc(sub(p))}</span>` : ''}</span><h4>${hl(p.title)}</h4>${vchip(verd(v))}<span class="dots ${out ? 'out' : ''}" aria-hidden="true">${dots}</span>${tags ? `<span class="tags">${tags}</span>` : ''}<span class="meta"><span class="when">${v.stage === 'ann' ? 'Annunciata' : 'Ultimo atto'}: ${fd(v.act)}</span>${sp}</span></button>`;
}
let DATA_UPD = '';
const COLMAX = 5, openCols = new Set();
function renderBoard() {
  const list = shown();
  const cols = $('cols');
  cols.innerHTML = STAGES.map((s) => {
    const cs = list.filter((v) => v.stage === s.k);
    return `<section class="colm" style="--sc:${s.c}" aria-label="${s.n}: ${cs.length}"><div class="colh"><h3>${s.n}<i>${cs.length}</i></h3><p>${s.d}</p></div>${cs.length ? cs.slice(0, openCols.has(s.k) ? 99 : COLMAX).map(card).join('') + (cs.length > COLMAX ? `<button class="more" type="button" data-more="${s.k}">${openCols.has(s.k) ? 'Mostra meno' : `Mostra tutte (${cs.length})`}</button>` : '') : '<p class="empty">Nessuna promessa in questa fase.</p>'}</section>`;
  }).join('');
  cols.classList.toggle('empty-all', !list.length);
  const all = allViews();
  const filtered = list.length !== all.length;
  $('count').innerHTML = filtered ? `${list.length} di ${all.length} promesse <button type="button" id="reset">Azzera filtri</button>` : '';
}
// ---------- prima pagina ----------
function renderFront() {
  if (!$('primo')) return;
  // in primo piano: l'ultimo cambio di fase
  const evs = P.flatMap((p) => p.ev.filter((e) => e[3]).map((e) => ({ p, e }))).sort((a, b) => b.e[0].localeCompare(a.e[0]));
  const top = evs[0];
  if (top) {
    const p = top.p, vd = verd(view(p));
    $('primo').style.setProperty('--vc', `var(--v-${vd.k})`);
    $('primo').innerHTML = `<p class="kick">In primo piano · ${fd(top.e[0])}</p><div class="pverd">${p.lane === 'gov' ? '<span class="pbadge gov">Governo</span>' : badge(p.party)}${vchip(vd)}</div><h2><button type="button" data-open="${esc(p.id)}">${esc(p.title)}</button></h2><p>${esc(top.e[1])}</p><span class="meta-p">${esc(p.who)} · passa a «${STN[top.e[3]]}» · <a href="${esc(p.s[top.e[2]].u)}" target="_blank" rel="noopener">${srcLbl(p.s[top.e[2]].l)}</a></span>`;
  }
  // il dato del giorno: ruota ogni giorno tra fatti calcolati dai dati
  const vs = P.map((p) => view(p));
  const facts = [];
  const stale = vs.filter((v) => v.stale).sort((a, b) => b.days - a.days)[0];
  if (stale) facts.push({ n: nf.format(stale.days), t: `giorni senza un atto: tanto è ferma «${stale.p.title}»`, id: stale.p.id });
  const gov = vs.filter((v) => v.p.lane === 'gov'), govOk = gov.filter((v) => v.stage === 'att').length;
  if (gov.length) facts.push({ n: `${govOk} su ${gov.length}`, t: 'promesse del governo che seguiamo sono già in vigore' });
  const opp = vs.filter((v) => v.p.lane === 'party' && PT(v.p.party)?.area === 'opposizione'), oppNo = opp.filter((v) => v.stage === 'abb').length;
  if (opp.length) facts.push({ n: `${oppNo} su ${opp.length}`, t: "proposte dell'opposizione respinte o sostituite dalla maggioranza" });
  const fast = vs.filter((v) => v.stage === 'att').map((v) => { const s = segs(v.p); return { v, d: s.length ? Math.round((s.at(-1).a - s[0].a) / DAY) : 0 }; }).filter((x) => x.d > 0).sort((a, b) => a.d - b.d)[0];
  if (fast) facts.push({ n: nf.format(fast.d), t: `giorni dal primo atto all'entrata in vigore: la più rapida è «${fast.v.p.title}»`, id: fast.v.p.id });
  const ann = vs.filter((v) => v.stage === 'ann');
  if (ann.length) facts.push({ n: String(ann.length), t: `promess${ann.length === 1 ? 'a è' : 'e sono'} ancora solo parole: nessun atto formale` });
  const nSrc = new Set(P.flatMap((p) => p.s.map((s) => s.u))).size;
  facts.push({ n: nf.format(nSrc), t: 'fonti collegate alle schede, tra atti ufficiali e articoli di stampa' });
  const f = facts[Math.floor(today / DAY) % facts.length];
  $('dato').innerHTML = `<p class="kick">Il dato del giorno</p><b>${esc(f.n)}</b><p>${esc(f.t)}</p>${f.id ? `<button type="button" data-open="${esc(f.id)}">Apri la scheda</button>` : '<a href="/partiti/" style="color:inherit">Vedi i verdetti per partito</a>'}`;
  // striscia dei partiti
  $('pstrip').innerHTML = '<span class="lbl">Le promesse di:</span><a href="/partiti/governo/"><span class="pbadge gov">Governo</span>Meloni</a>' + PARTY_ORDER.filter((k) => P.some((p) => p.party === k)).map((k) => `<a href="/partiti/${esc(k.toLowerCase())}/">${badge(k)}${esc((PT(k)?.leader || k).replace(/^(\S+) (\S+)( e (\S+) (\S+))?$/, (m, a, b, c, d, e) => c ? b + ' e ' + e : b))}</a>`).join('');
}
function renderHero() {
  const list = shown(), n = list.length;
  const c = (f) => list.filter(f).length;
  const att = c((v) => v.stage === 'att'), mid = c((v) => ['for', 'iter', 'app'].includes(v.stage)), abb = c((v) => v.stage === 'abb'), ann = c((v) => v.stage === 'ann'), stale = c((v) => v.stale);
  const ridim = c((v) => v.stage === 'att' && v.p.tags.some((t) => /idimension|parzial|solo/i.test(t)));
  const when = '';
  $('kick').textContent = 'Dalla parola alla legge' + (DATA_UPD ? ` · dati aggiornati al ${fd(DATA_UPD)}` : '');
  $('headline').innerHTML = n ? `${n} promess${n > 1 ? 'e' : 'a'}. <em>${att} ${att === 1 ? 'è diventata' : 'sono diventate'} realtà${ridim ? `, ${ridim} solo in parte` : ''}.</em>` : 'Nessuna promessa con questi filtri';
  const srcs = list.flatMap((v) => v.p.s), prim = srcs.filter((s) => s.l === 'A').length;
  const sup = list.reduce((a, v) => a + cnt('promise', v.p.id), 0);
  const figs = [
    [mid, 'a metà strada'],
    [abb, abb === 1 ? 'respinta o abbandonata' : 'respinte o abbandonate'],
    [stale, 'ferme da oltre 6 mesi', 'stale'],
    A.api && sup ? [nf.format(sup), 'sostegni dei cittadini'] : [`${prim}/${srcs.length}`, 'fonti primarie']
  ];
  $('figs').innerHTML = figs.map(([b, t, k]) => k === 'stale'
    ? `<button class="fig1 ${stale ? 'hotfig' : ''}" id="figstale" aria-pressed="${S.stale}" title="Mostra solo le promesse ferme"><b>${esc(b)}</b><span>${esc(t)}</span></button>`
    : `<div class="fig1"><b>${esc(b)}</b><span>${esc(t)}</span></div>`).join('');
}

// ---------- pagella ----------
function renderScore() {
  const vs = allViews();
  const byTema = scMode === 'tema';
  const rows = byTema
    ? [...new Set(P.map((p) => p.tema))].map((t) => ({ key: 't:' + t, tema: t, name: t, sub: '', f: (v) => v.p.tema === t })).sort((a, b) => vs.filter(b.f).length - vs.filter(a.f).length || a.name.localeCompare(b.name, 'it'))
    : [{ key: 'gov', name: 'Governo', sub: 'programma di coalizione 2022', f: (v) => v.p.lane === 'gov' }]
      .concat(PARTY_ORDER.filter((pt) => P.some((p) => p.party === pt)).map((pt) => { const x = PT(pt); return { key: pt, name: pt, badge: true, sub: x ? `${x.n} · ${x.leader}` : '', f: (v) => v.p.party === pt }; }));
  const head = `<thead><tr><th scope="col">${byTema ? 'Tema' : 'Chi'}</th><th scope="col">Promesse</th><th scope="col">Attuate</th><th scope="col">A metà strada</th><th scope="col">Solo annunciate</th><th scope="col">Abbandonate</th><th scope="col">Ferme</th>${A.api ? '<th scope="col">Sostegni</th>' : ''}<th scope="col">Fasi</th></tr></thead>`;
  const body = rows.map((r, i) => {
    const l = vs.filter(r.f), c = (f) => l.filter(f).length;
    const bar = STAGES.map((s) => { const k = c((v) => v.stage === s.k); return k ? `<i style="width:${(k / l.length * 100).toFixed(1)}%;background:${s.c}" title="${s.n}: ${k}"></i>` : ''; }).join('');
    const sel = r.tema ? S.tema === r.tema : S.party === r.key;
    const lanehead = byTema ? '' : i === 0 ? '<tr class="lanehead"><td colspan="9">Corsia governo</td></tr>' : i === 1 ? '<tr class="lanehead"><td colspan="9">Corsia leader di partito</td></tr>' : '';
    return `${lanehead}<tr class="row" data-k="${esc(r.key)}"${r.tema ? ` data-t="${esc(r.tema)}"` : ''} tabindex="0" aria-selected="${sel}"><td>${r.badge ? badge(r.key) : esc(r.name)}${r.sub ? `<small>${esc(r.sub)}</small>` : ''}</td><td>${l.length}</td><td>${c((v) => v.stage === 'att')}</td><td>${c((v) => ['for', 'iter', 'app'].includes(v.stage))}</td><td>${c((v) => v.stage === 'ann')}</td><td>${c((v) => v.stage === 'abb')}</td><td>${c((v) => v.stale) || '–'}</td>${A.api ? `<td>${nf.format(l.reduce((a, v) => a + cnt('promise', v.p.id), 0))}</td>` : ''}<td><span class="sb" role="img" aria-label="Distribuzione per fase">${bar}</span></td></tr>`;
  }).join('');
  $('sc').innerHTML = head + '<tbody>' + body + '</tbody>';
}

// ---------- vita delle promesse ----------
function segs(p) {
  const ch = p.ev.filter((e) => e[3]).map((e) => ({ k: e[3], d: toDate(e[0]) })).sort((a, b) => a.d - b.d);
  const out = []; ch.forEach((c) => { if (out.length && out[out.length - 1].k === c.k) return; out.push({ k: c.k, a: c.d }); });
  out.forEach((o, i) => { o.b = i < out.length - 1 ? out[i + 1].a : today; o.days = Math.max(0, Math.round((o.b - o.a) / DAY)); });
  return out;
}
let ganttAll = false;
function renderGantt() {
  const span = GANTT_END - START, x = (d) => +((d - START) / span * 100).toFixed(2);
  const yrs = [2023, 2024, 2025, 2026, 2027];
  const all = P.map((p) => view(p, today)).filter(matches).sort((a, b) => (segs(a.p)[0]?.a || 0) - (segs(b.p)[0]?.a || 0));
  const list = ganttAll ? all : all.slice(0, 12);
  $('gantt').innerHTML = `<div class="gax"><span></span><div>${yrs.map((y) => `<span style="left:${x(new Date(y, 0, 1))}%">${y}</span>`).join('')}</div></div>` + (list.length ? list.map((v) => {
    const p = v.p, sg = segs(p);
    return `<button class="gr" data-id="${esc(p.id)}"><span class="gl">${hl(p.title)}<small>${p.lane === 'gov' ? 'Governo' : esc(p.party)} · ${STN[p.stage]}</small></span><span class="gt">${sg.map((o) => `<i style="left:${x(o.a)}%;width:${(x(o.b) - x(o.a)).toFixed(2)}%;background:${STC[o.k]}" title="${STN[o.k]} · ${dur(o.days)}"></i>`).join('')}<span class="now" style="left:${x(today)}%"></span><span class="end" style="left:${x(END_LEG)}%"></span></span></button>`;
  }).join('') : '<p class="empty">Nessuna promessa con questi filtri.</p>') + (all.length > 12 ? `<button class="chip gantt-more" type="button" id="gmore">${ganttAll ? 'Mostra meno' : `Mostra tutte (${all.length})`}</button>` : '');
}

// ---------- scheda ----------
function lifeHtml(p) {
  const sg = segs(p); if (!sg.length) return '';
  const tot = sg.reduce((a, x) => a + x.days, 0) || 1;
  return `<div class="sec"><h3>Vita della promessa · ${dur(tot)}</h3><div class="life"><div class="lbar" role="img" aria-label="Tempo per fase">${sg.map((x) => `<i style="width:${(x.days / tot * 100).toFixed(2)}%;background:${STC[x.k]}"></i>`).join('')}</div><div class="lleg">${sg.map((x) => `<span><b style="background:${STC[x.k]}"></b>${STN[x.k]} · ${dur(x.days)}</span>`).join('')}</div></div></div>`;
}
function impHtml(p) {
  const im = p.imp;
  if (!im) return `<div class="sec"><h3>Effetto</h3><p class="when" style="margin:0">Non ancora misurabile: la promessa non è in vigore. Se diventerà legge, qui verranno definiti gli indicatori da seguire nel tempo.</p></div>`;
  const inds = (im.ind || []).map((d) => {
    const max = Math.max(d.target || 0, ...d.pts.map((x) => x[1])) || 1;
    const rows = d.pts.map(([l, v, t, k]) => `<div class="ir"><span>${esc(l)}</span><span class="tr"><i style="width:${(v / max * 100).toFixed(1)}%"></i></span><span>${esc(t)} <a href="${esc(p.s[k].u)}" target="_blank" rel="noopener" class="when">${p.s[k].l}</a></span></div>`).join('');
    const tg = d.target ? `<div class="ir tg"><span>Obiettivo</span><span class="tr"><i style="width:100%"></i></span><span>${esc(d.tl)}</span></div>` : '';
    return `<div class="ind"><h4>${esc(d.n)}</h4>${rows}${tg}</div>`;
  }).join('');
  const fut = im.fut ? `<p style="margin:0 0 8px;font-size:15px">${esc(im.fut)}${im.fs != null ? ` <a href="${esc(p.s[im.fs].u)}" target="_blank" rel="noopener" class="when">${srcLbl(p.s[im.fs].l)}</a>` : ''}</p>` : '';
  return `<div class="sec"><h3>Effetto · ${esc(im.st)}</h3><p class="when" style="margin:0 0 8px">Orizzonte di misura: ${esc(im.h)}</p>${fut}${inds}${im.nota ? `<p class="when" style="margin:0">${esc(im.nota)}</p>` : ''}</div>`;
}
function repliesHtml(p) {
  const list = A.replies.filter((r) => r.promise_id === p.id);
  const items = list.map((r) => { const src = safeUrl(r.source_url); return `<div class="reply"><p>${esc(r.body)}</p><span class="when"><b style="color:var(--ink)">${esc(r.author_name)}</b> · ${esc(r.author_role)} · ${new Date(r.published_at).toLocaleDateString('it-IT')}${src ? ` · <a href="${esc(src)}" target="_blank" rel="noopener nofollow">fonte</a>` : ''}</span></div>`; }).join('');
  return `<div class="sec"><h3>Risposte ufficiali${list.length ? ' · ' + list.length : ''}</h3>${items || '<p class="when" style="margin:0">Nessuna risposta finora.</p>'}<p class="when" style="margin:8px 0 0">Sei ${p.lane === 'gov' ? 'nel governo o nel suo ufficio stampa' : 'il leader o il suo ufficio stampa'}? <a href="/politici/?p=${esc(p.id)}#replica">Pubblica una replica</a></p></div>`;
}
const shareUrl = (id) => `${location.origin}/p/${id}/`;
function supBtn(type, id, big) {
  if (!A.api) return '';
  const on = isMine(type, id), n = cnt(type, id);
  return big
    ? `<button class="bigsup" data-sup="${type}" data-id="${esc(id)}" aria-pressed="${on}"><span aria-hidden="true">${on ? '♥' : '♡'}</span>${on ? 'Sostenuta' : 'Sostieni'} <b>${nf.format(n)}</b></button>`
    : `<button class="sup" data-sup="${type}" data-id="${esc(id)}" aria-pressed="${on}"><span aria-hidden="true">${on ? '♥' : '♡'}</span>${on ? 'Sostenuta' : 'Sostieni'} <b>${nf.format(n)}</b></button>`;
}
function open(id) {
  const p = P.find((x) => x.id === id); if (!p) return close(false);
  if (!openId) lastFocus = document.activeElement;
  if (openId !== id) hit('p:' + id);
  openId = id;
  const st = STAGES[si(p.stage)], days = Math.round((today - toDate(p.act)) / DAY), stale = ['ann', 'for', 'iter'].includes(p.stage) && days > 180;
  const order = readingOrder().map((v) => v.p.id), pos = order.indexOf(id);
  const mk = { ok: '✓', no: '✕', half: '', todo: '' };
  const txt = encodeURIComponent(`${p.title}: ${STN[p.stage]}`), u = encodeURIComponent(shareUrl(p.id));
  $('panel').innerHTML = `<div class="ph"><span class="when phd"><a href="/partiti/${pslug(p)}/" title="Tutte le promesse">${p.lane === 'gov' ? '<span class="pbadge gov">Governo</span>' : badge(p.party)}</a> <span>${esc(p.who.split(' · ')[p.lane === 'gov' ? 1 : 0])} · ${esc(p.tema)}</span></span><span class="pnav">${pos >= 0 ? `<button class="x" data-nav="-1" aria-label="Promessa precedente" ${order.length < 2 ? 'disabled' : ''}>‹</button><span class="when">${pos + 1}/${order.length}</span><button class="x" data-nav="1" aria-label="Promessa successiva" ${order.length < 2 ? 'disabled' : ''}>›</button>` : ''}<button class="x" id="cl" aria-label="Chiudi">×</button></span></div>
  <h2 id="ptitle">${esc(p.title)}</h2>
  <div class="pverd">${vchip(verd(view(p)), true)}<small>Verdetto di oggi · <a href="/partiti/">come leggiamo i verdetti</a></small></div>
  <blockquote class="q">${p.para ? '<span class="when">Sintesi della promessa:</span> ' + esc(p.quote) : '«' + esc(p.quote) + '»'}<small><a href="${esc(p.src.u)}" target="_blank" rel="noopener">${esc(p.src.t)}</a></small></blockquote>
  <div class="st"><span class="tag" style="background:${st.c};color:var(--bg);font-weight:600">${st.n}</span>${p.tags.map((t) => `<span class="tag">${esc(t)}</span>`).join('')}</div>
  <div class="pact">${supBtn('promise', p.id, true)}<button class="ghost" id="share" type="button">Condividi</button><button class="ghost" id="embed" type="button" title="Copia il codice per mostrare questa scheda su un altro sito">Incorpora</button></div>
  <p class="shr">Oppure su <a href="https://wa.me/?text=${txt}%20${u}" target="_blank" rel="noopener">WhatsApp</a> · <a href="https://t.me/share/url?url=${u}&text=${txt}" target="_blank" rel="noopener">Telegram</a> · <a href="https://x.com/intent/post?text=${txt}&url=${u}" target="_blank" rel="noopener">X</a>${A.api ? ' · Un wallet, un sostegno: mostriamo solo il totale.' : ''}</p>
  ${lifeHtml(p)}
  <div class="sec"><h3>Azioni concrete</h3><ul class="acts">${p.acts.map(([t, s]) => `<li class="${s}"><span aria-hidden="true">${mk[s]}</span><span>${esc(t)}<span class="when"> · ${{ ok: 'fatto', no: 'non riuscito', half: 'in parte', todo: 'da fare' }[s]}</span></span></li>`).join('')}</ul></div>
  <div class="sec"><h3>Cronologia</h3><ol class="tl">${p.ev.slice().reverse().map(([d, t, k, s]) => `<li${s ? ` style="--dot:${STC[s]}"` : ''}><time>${fd(d)}${s ? ` · ${STN[s]}` : ''}</time>${esc(t)} <a href="${esc(p.s[k].u)}" target="_blank" rel="noopener">${srcLbl(p.s[k].l)}</a></li>`).join('')}</ol></div>
  ${impHtml(p)}
  <div class="sec"><h3>Fonti della scheda</h3><ol style="padding-left:20px;margin:0;font-size:14px">${p.s.map((s) => `<li><span class="lv lv${s.l}" title="${s.l === 'A' ? 'Fonte primaria: atto ufficiale o dato istituzionale' : 'Fonte secondaria: testata o organizzazione'}">${s.l === 'A' ? 'Primaria' : 'Stampa'}</span> <a href="${esc(s.u)}" target="_blank" rel="noopener">${esc(s.t)}</a></li>`).join('')}</ol></div>
  ${repliesHtml(p)}
  <div class="rev"><b>Stato della verifica:</b> fonti raccolte e collegate · revisione umana 0/2 · non ancora "Verificata". <button class="lnk" id="rep" type="button">Hai trovato un errore o una fonte nuova? Segnalalo</button></div>`;
  const ov = $('ov');
  if (!ov.classList.contains('open')) { ov.classList.add('open'); ov.setAttribute('aria-hidden', 'false'); document.body.style.overflow = 'hidden'; }
  $('panel').scrollTop = 0;
  $('ptitle').setAttribute('tabindex', '-1'); $('ptitle').focus({ preventScroll: true });
}

function close(clearHash) {
  const ov = $('ov'); if (!ov.classList.contains('open')) return;
  ov.classList.remove('open'); ov.setAttribute('aria-hidden', 'true'); document.body.style.overflow = '';
  openId = null;
  if (clearHash && location.hash.startsWith('#p-')) history.replaceState(null, '', location.pathname + location.search);
  if (lastFocus && document.contains(lastFocus)) lastFocus.focus();
}
function nav(step) {
  const order = readingOrder().map((v) => v.p.id); if (order.length < 2) return;
  const i = order.indexOf(openId);
  const next = order[(i + step + order.length) % order.length];
  history.replaceState(null, '', '#p-' + next); open(next);
}
function route() { const h = location.hash; if (h.startsWith('#p-')) open(decodeURIComponent(h.slice(3))); else close(false); }
async function share(id) {
  const p = P.find((x) => x.id === id), url = shareUrl(id);
  if (navigator.share) { try { await navigator.share({ title: p.title, text: `${p.title}: ${STN[p.stage]}`, url }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  try { await navigator.clipboard.writeText(url); toast('Link copiato'); } catch { toast('Copia non riuscita: ' + url); }
}

// ---------- render generale + URL ----------
function writeUrl() {
  const q = new URLSearchParams();
  if (S.q) q.set('q', S.q); if (S.lane !== 'all') q.set('corsia', S.lane); if (S.party) q.set('partito', S.party); if (S.tema) q.set('tema', S.tema);
  if (S.stale) q.set('ferme', '1'); if (S.sort !== 'recent') q.set('ordine', S.sort);
  const s = q.toString();
  history.replaceState(null, '', location.pathname + (s ? '?' + s : '') + location.hash);
}
function readUrl() {
  const q = new URLSearchParams(location.search);
  S.q = q.get('q') || ''; S.lane = ['gov', 'party'].includes(q.get('corsia')) ? q.get('corsia') : 'all';
  S.party = ['gov', ...PARTY_ORDER].includes(q.get('partito')) ? q.get('partito') : '';
  S.tema = q.get('tema') || '';
  S.stale = q.get('ferme') === '1'; S.sort = ['recent', 'stale', 'support', 'az'].includes(q.get('ordine')) ? q.get('ordine') : 'recent';
}
function syncControls() {
  $('q').value = S.q;
  document.querySelectorAll('[data-lane]').forEach((c) => c.setAttribute('aria-pressed', c.dataset.lane === S.lane));
  $('party').value = S.party === 'gov' ? '' : S.party; $('tema').value = S.tema; $('stale').setAttribute('aria-pressed', S.stale); $('sort').value = S.sort;
}
function renderAll(withTransition) {
  const go = () => { renderBoard(); renderHero(); renderScore(); renderGantt(); };
  if (withTransition && !reduced && document.startViewTransition) document.startViewTransition(go); else go();
  writeUrl();
}
function setFilter(patch) { Object.assign(S, patch); syncControls(); renderAll(true); }

// ---------- wallet ----------
function providers() {
  const w = window, out = [];
  if (w.phantom?.solana?.isPhantom) out.push({ id: 'phantom', name: 'Phantom', p: w.phantom.solana });
  if (w.solflare?.isSolflare) out.push({ id: 'solflare', name: 'Solflare', p: w.solflare });
  if (w.backpack?.isBackpack) out.push({ id: 'backpack', name: 'Backpack', p: w.backpack });
  if (!out.length && w.solana?.signMessage) out.push({ id: 'solana', name: 'Wallet Solana del browser', p: w.solana });
  return out;
}
let afterLogin = null;
function walletDialog(then) {
  afterLogin = then || null;
  const d = $('wdlg'), b = $('wbody');
  if (A.me.wallet) {
    const n = A.mine.size;
    b.innerHTML = `<button class="x dlgx" data-close aria-label="Chiudi">×</button><h2 id="wdlgt">Il tuo wallet</h2><p class="addr">${esc(A.me.wallet)}</p><p>Hai dato ${n} sostegn${n === 1 ? 'o' : 'i'}.${A.me.isAdmin ? ' Sei un moderatore.' : ''}</p><button class="ghost" id="logout" type="button">Scollega</button><p class="fine">Scollegando, i tuoi sostegni restano contati.</p>`;
  } else {
    const list = providers();
    const here = location.href.split('#')[0];
    const opts = list.length
      ? list.map((x, i) => `<button class="wopt" data-w="${i}" type="button"><span class="wi" aria-hidden="true">${x.name[0]}</span><span>${esc(x.name)}<small>Rilevato in questo browser</small></span></button>`).join('')
      : isMobile
        ? `<a class="wopt" href="https://phantom.app/ul/browse/${encodeURIComponent(here)}?ref=${encodeURIComponent(location.origin)}"><span class="wi" aria-hidden="true">P</span><span>Apri in Phantom<small>Il sito si apre nel browser dell'app</small></span></a><a class="wopt" href="https://solflare.com/ul/v1/browse/${encodeURIComponent(here)}?ref=${encodeURIComponent(location.origin)}"><span class="wi" aria-hidden="true">S</span><span>Apri in Solflare<small>Il sito si apre nel browser dell'app</small></span></a>`
        : `<a class="wopt" href="https://phantom.com/download" target="_blank" rel="noopener"><span class="wi" aria-hidden="true">P</span><span>Installa Phantom<small>Estensione per il browser</small></span></a><a class="wopt" href="https://solflare.com/download" target="_blank" rel="noopener"><span class="wi" aria-hidden="true">S</span><span>Installa Solflare<small>Estensione per il browser</small></span></a><a class="wopt" href="https://backpack.app/downloads" target="_blank" rel="noopener"><span class="wi" aria-hidden="true">B</span><span>Installa Backpack<small>Estensione per il browser</small></span></a>`;
    b.innerHTML = `<button class="x dlgx" data-close aria-label="Chiudi">×</button><h2 id="wdlgt">Collega un wallet Solana</h2><p>Serve per sostenere promesse e proposte e per inviare una proposta. Leggere il sito non richiede nulla.</p>${list.length ? '' : `<p class="fine">${isMobile ? 'Nessun wallet in questo browser. Apri il sito dall\'app del tuo wallet:' : 'Nessun wallet trovato in questo browser.'}</p>`}<div class="wlist">${opts}</div><p class="fine">Ti chiederemo di firmare un messaggio: è gratis e non autorizza nessuna transazione. Non salviamo email né dati personali; un wallet vale un sostegno.</p><p class="msg" id="wmsg" role="status"></p>`;
  }
  if (!d.open) d.showModal();
}
async function connect(x) {
  const msg = $('wmsg'); const set = (t) => { if (msg) msg.textContent = t; };
  try {
    set(`Apri ${x.name} e approva il collegamento…`);
    const res = await x.p.connect();
    const pk = (res && res.publicKey) || x.p.publicKey;
    if (!pk) throw new Error('Il wallet non ha restituito un indirizzo');
    const wallet = typeof pk.toBase58 === 'function' ? pk.toBase58() : String(pk);
    const { message } = await api('GET', '/api/auth/nonce?wallet=' + encodeURIComponent(wallet));
    set('Firma il messaggio nel wallet: è gratis, nessuna transazione.');
    const out = await x.p.signMessage(new TextEncoder().encode(message));
    const sig = Uint8Array.from(out && out.signature ? out.signature : out);
    const me = await api('POST', '/api/auth/verify', { wallet, message, signature: b58(sig) });
    A.me = me;
    $('wdlg').close();
    toast('Wallet collegato: ' + shortW(me.wallet));
    await loadMine(); await loadAdmin();
    renderWallet(); renderAll(); if (openId) open(openId);
    const f = afterLogin; afterLogin = null; if (f) f();
  } catch (e) {
    const rejected = e && (e.code === 4001 || /reject|cancel|denied|declined/i.test(e.message || ''));
    set(rejected ? 'Richiesta annullata nel wallet.' : 'Collegamento non riuscito: ' + (e.message || 'errore'));
  }
}
function renderWallet() {
  const b = $('wbtn');
  b.hidden = !A.api;
  b.classList.toggle('on', !!A.me.wallet);
  $('wlabel').innerHTML = A.me.wallet ? esc(shortW(A.me.wallet)) : '<span class="wlong">Collega wallet</span><span class="wshort">Wallet</span>';
  b.setAttribute('aria-label', A.me.wallet ? 'Wallet collegato ' + A.me.wallet : 'Collega un wallet Solana');
}
async function logout() {
  try { await api('POST', '/api/auth/logout', {}); } catch {}
  A.me = { wallet: null, isAdmin: false }; A.mine = new Set(); A.myProps = []; A.queue = []; A.stats = null; A.reports = [];
  $('wdlg').close(); renderWallet(); renderAdmin(); renderAll(); renderProps(); if (openId) open(openId);
  toast('Wallet scollegato');
}

// ---------- sostegni ----------
async function toggleSupport(type, id) {
  if (!A.api) return toast('I sostegni non sono ancora attivi su questo sito.');
  if (!A.me.wallet) return walletDialog(() => toggleSupport(type, id));
  const key = `${type}:${id}`, on = !A.mine.has(key);
  // aggiornamento immediato, poi conferma dal server
  if (on) A.mine.add(key); else A.mine.delete(key);
  A.counts[key] = Math.max(0, (A.counts[key] || 0) + (on ? 1 : -1));
  refreshSupportUI();
  try {
    const r = await api('POST', '/api/supports', { type, id, on });
    A.counts[key] = r.count;
    if (on) toast(type === 'promise' ? 'Hai sostenuto questa promessa' : 'Hai sostenuto questa proposta');
  } catch (e) {
    if (on) A.mine.delete(key); else A.mine.add(key);
    A.counts[key] = Math.max(0, (A.counts[key] || 0) + (on ? -1 : 1));
    if (e.status === 401) { A.me = { wallet: null, isAdmin: false }; renderWallet(); walletDialog(() => toggleSupport(type, id)); }
    else toast('Non riuscito: ' + e.message);
  }
  refreshSupportUI();
}
function refreshSupportUI() {
  renderBoard(); renderHero(); renderScore(); renderProps();
  if (openId) { const sc = $('panel').scrollTop; const f = document.activeElement?.dataset?.sup; open(openId); $('panel').scrollTop = sc; if (f) $('panel').querySelector('[data-sup]')?.focus(); }
}

// ---------- proposte ----------
const safeUrl = (u) => typeof u === 'string' && /^https:\/\/[^\s<>"']+$/.test(u) ? u : '';
const pStage = (k) => (PST.find((p) => p.k === k) || PST[0]).n;
function renderProps() {
  const el = $('plist');
  if (A.api === null) { el.innerHTML = '<p class="empty">Caricamento delle proposte…</p>'; return; }
  if (A.api === false) { el.innerHTML = '<p class="empty">Il servizio delle proposte non è raggiungibile in questo momento. Puoi comunque leggere tutte le promesse.</p>'; renderForm(); return; }
  const tema = $('ptema').value, so = $('psort').value;
  let list = A.props.filter((p) => !tema || p.theme === tema);
  list = list.sort(so === 'support' ? (a, b) => cnt('proposal', b.id) - cnt('proposal', a.id) || String(b.published_at).localeCompare(String(a.published_at)) : (a, b) => String(b.published_at).localeCompare(String(a.published_at)));
  el.innerHTML = list.length ? list.map((p) => {
    const age = Math.max(0, Math.round((Date.now() - new Date(p.published_at || p.created_at)) / DAY)), k = PST.findIndex((x) => x.k === p.stage), src = safeUrl(p.source_url);
    return `<article class="pc"><span class="lane when"><b style="color:var(--ink)">${esc(p.theme)}</b> · ${esc(p.level)} · ${esc(p.instrument)}</span><h4>${esc(p.title)}</h4><p>${esc(p.problem)}</p><details><summary>Leggi la proposta</summary><p style="white-space:pre-line">${esc(p.proposal)}</p>${src ? `<p style="margin-top:6px"><a href="${esc(src)}" target="_blank" rel="noopener nofollow ugc">Dati o fonte</a></p>` : ''}</details><div class="prow"><span class="tags"><span class="tag">${esc(pStage(p.stage))}</span><span class="when">${p.signature_name ? esc(p.signature_name) : 'Anonima'} · in vita da ${dur(age)}</span><span class="dots" style="width:90px" aria-hidden="true">${PST.map((x, j) => `<i class="${j <= Math.max(0, k) ? 'on' : ''}"></i>`).join('')}</span></span>${supBtn('proposal', p.id)}</div></article>`;
  }).join('') : `<p class="empty">${A.props.length ? 'Nessuna proposta su questo tema.' : 'Nessuna proposta pubblicata ancora. Sii il primo: usa il modulo qui accanto.'}</p>`;
  renderMine(); renderMod(); renderForm();
}
function renderMine() {
  const box = $('minebox'); box.hidden = !A.myProps.length;
  const lab = { pending: 'In moderazione', published: 'Pubblicata', rejected: 'Non pubblicata' };
  $('mine').innerHTML = A.myProps.map((p) => `<li><span>${esc(p.title)}</span><span class="when">${p.status === 'published' ? esc(pStage(p.stage)) : lab[p.status]}${p.reject_reason ? ': ' + esc(p.reject_reason) : ''}</span></li>`).join('');
}
function renderMod() {
  const m = $('mod');
  if (!A.me.isAdmin) { m.hidden = true; m.innerHTML = ''; return; }
  m.hidden = false;
  m.innerHTML = `<h3>Moderazione · ${A.queue.length} in attesa</h3>` + (A.queue.length ? A.queue.map((p) => `<div class="mi" data-mid="${esc(p.id)}"><b>${esc(p.title)}</b><span class="when">${esc(p.theme)} · ${esc(p.level)} · ${esc(p.instrument)} · ${esc(p.signature_name || 'Anonima')}</span><p style="margin:0">${esc(p.problem)}</p><p style="margin:0;white-space:pre-line">${esc(p.proposal)}</p>${safeUrl(p.source_url) ? `<a href="${esc(p.source_url)}" target="_blank" rel="noopener nofollow">${esc(p.source_url)}</a>` : ''}<input placeholder="Motivo se non pubblichi (visibile all'autore)" maxlength="140" aria-label="Motivo del rifiuto"><div class="mb"><button data-mod="publish">Pubblica</button><button data-mod="reject">Non pubblicare</button></div></div>`).join('') : '<p class="empty">Nessuna proposta da moderare.</p>')
    + (A.props.length ? `<h3 style="margin-top:16px">Fase delle proposte pubblicate</h3>` + A.props.map((p) => `<div class="mi"><b>${esc(p.title)}</b><div class="mb"><select data-stage="${esc(p.id)}" aria-label="Fase">${PST.map((s) => `<option value="${s.k}" ${s.k === p.stage ? 'selected' : ''}>${s.n}</option>`).join('')}</select></div></div>`).join('') : '');
}
function renderForm() {
  const ready = $('f-ok').checked && $('f-t').value.trim().length >= 8 && $('f-prob').value.trim().length >= 20 && $('f-prop').value.trim().length >= 30;
  const send = $('send');
  $('cnt').textContent = $('f-prop').value.length;
  if (A.api === false) { send.disabled = true; send.textContent = 'Invio non disponibile'; return; }
  if (!A.me.wallet) { send.disabled = !ready; send.textContent = 'Collega il wallet e invia'; return; }
  send.disabled = !ready; send.textContent = 'Firma e invia la proposta';
}
async function submitProposal(e) {
  e.preventDefault(); if ($('send').disabled) return;
  const src = $('f-src').value.trim();
  if (src && !safeUrl(src)) { $('fmsg').textContent = 'Il link della fonte deve iniziare con https://'; return; }
  if (!A.me.wallet) return walletDialog(() => submitProposal(new Event('submit')));
  $('send').disabled = true; $('fmsg').textContent = 'Invio in corso…';
  try {
    await api('POST', '/api/proposals', { title: $('f-t').value, problem: $('f-prob').value, proposal: $('f-prop').value, theme: $('f-tema').value, level: $('f-liv').value, instrument: $('f-str').value, source_url: src, signature_name: $('f-firma').value });
    $('pf').reset(); $('fmsg').textContent = 'Proposta inviata. La vedrai pubblicata qui dopo la moderazione.';
    await loadMine(); renderProps();
  } catch (err) {
    if (err.status === 401) { A.me = { wallet: null, isAdmin: false }; renderWallet(); walletDialog(() => submitProposal(new Event('submit'))); $('fmsg').textContent = ''; }
    else $('fmsg').textContent = 'Invio non riuscito: ' + err.message;
  }
  renderForm();
}
async function loadMine() {
  if (!A.me.wallet) { A.myProps = []; A.queue = []; return; }
  const [s, mp, q] = await Promise.all([
    api('GET', '/api/supports').catch(() => null),
    api('GET', '/api/proposals/mine').catch(() => ({ proposals: [] })),
    A.me.isAdmin ? api('GET', '/api/admin/queue').catch(() => ({ proposals: [] })) : { proposals: [] }
  ]);
  if (s) { A.counts = s.counts; A.mine = new Set(s.mine); }
  A.myProps = mp.proposals; A.queue = q.proposals;
}
async function moderate(id, action, reason) {
  try { await api('POST', '/api/admin/moderate', { id, action, reason }); toast(action === 'publish' ? 'Proposta pubblicata' : 'Proposta non pubblicata'); }
  catch (e) { return toast('Non riuscito: ' + e.message); }
  const [pr] = await Promise.all([api('GET', '/api/proposals'), loadMine()]); A.props = pr.proposals; renderProps(); loadAdmin();
}


// ---------- novità ----------
let nvN = 10;
function renderNews() {
  const evs = P.flatMap((p) => p.ev.map((e) => ({ p, e }))).sort((a, b) => b.e[0].localeCompare(a.e[0]));
  $('nv').innerHTML = evs.slice(0, nvN).map(({ p, e }) => `<li><time>${fd(e[0])}</time><div><button type="button" data-open="${esc(p.id)}">${esc(p.title)}</button>${e[3] ? `<span class="stg" style="background:${STC[e[3]]}">${STN[e[3]]}</span>` : ''}<p>${esc(e[1])} <a href="${esc(p.s[e[2]].u)}" target="_blank" rel="noopener" class="when">${srcLbl(p.s[e[2]].l)}</a></p><span class="who">${p.lane === 'gov' ? 'Governo' : esc(p.who)}</span></div></li>`).join('');
  $('nvmore').hidden = nvN >= evs.length;
}

// ---------- statistiche anonime ----------
const dnt = navigator.doNotTrack === '1' || window.doNotTrack === '1';
const pendingHits = [];
function hit(p) {
  if (dnt || A.api === false) return;
  if (A.api === null) { pendingHits.push(p); return; }
  let r = '';
  if (p === 'home' && document.referrer) { try { r = new URL(document.referrer).hostname; } catch {} }
  fetch('/api/hit', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ p, r }), keepalive: true }).catch(() => {});
}

// ---------- incorpora e segnalazioni ----------
async function copyEmbed(id) {
  const p = P.find((x) => x.id === id);
  const code = `<iframe src="${location.origin}/embed/${id}/" title="${esc(p.title)} — Promesse Politiche" width="100%" height="220" style="border:0;max-width:560px" loading="lazy"></iframe>`;
  try { await navigator.clipboard.writeText(code); toast('Codice copiato: incollalo nel tuo sito o articolo'); } catch { toast('Copia non riuscita'); }
}
let repFor = 'generale';
function reportDialog(pid) {
  repFor = pid || 'generale';
  const p = P.find((x) => x.id === repFor);
  $('rwhat').textContent = p ? `Scheda: ${p.title}` : 'Segnalazione generale sul sito';
  $('rmsg').textContent = ''; $('r-send').disabled = false;
  $('rdlg').showModal(); $('r-text').focus();
}
async function submitReport(e) {
  e.preventDefault();
  if (!A.api) { $('rmsg').textContent = 'Il servizio non è raggiungibile in questo momento.'; return; }
  const src = $('r-src').value.trim();
  if ($('r-text').value.trim().length < 10) { $('rmsg').textContent = 'Scrivi almeno qualche parola sui dettagli.'; return; }
  if (src && !safeUrl(src)) { $('rmsg').textContent = 'Il link deve iniziare con https://'; return; }
  $('r-send').disabled = true; $('rmsg').textContent = 'Invio…';
  try {
    await api('POST', '/api/reports', { promise_id: repFor, kind: $('r-kind').value, text: $('r-text').value, source_url: src, website: $('r-web').value });
    $('rform').reset(); $('rmsg').textContent = 'Grazie, la segnalazione è arrivata alla redazione.';
    setTimeout(() => $('rdlg').open && $('rdlg').close(), 1600);
    if (A.me.isAdmin) loadAdmin();
  } catch (err) { $('rmsg').textContent = 'Non riuscito: ' + err.message; $('r-send').disabled = false; }
}

// ---------- pannello per i moderatori ----------
async function loadAdmin() {
  if (!A.me.isAdmin) { renderAdmin(); return; }
  try {
    const [st, rp, rl, ct] = await Promise.all([api('GET', '/api/admin/stats'), api('GET', '/api/admin/reports'), api('GET', '/api/admin/replies'), api('GET', '/api/admin/contacts')]);
    A.stats = st; A.reports = rp.reports; A.aReplies = rl.replies; A.aContacts = ct.contacts;
  } catch {}
  renderAdmin();
}
const romeDay = (d) => d.toLocaleDateString('sv-SE', { timeZone: 'Europe/Rome' });
function pathLabel(k) {
  if (k === 'home') return 'Home';
  if (k.startsWith('page:')) return 'Pagina · ' + ({ guida: 'Guida', quiz: 'Quiz', stampa: 'Stampa e dati', politici: 'Per i politici', organizzazioni: 'Organizzazioni', privacy: 'Privacy' }[k.slice(5)] || k.slice(5));
  const [t, id] = k.split(':'); const p = P.find((x) => x.id === id);
  return (t === 'embed' ? 'Widget · ' : '') + (p ? p.title : id);
}
function renderAdmin() {
  const on = !!A.me.isAdmin && !!A.stats;
  $('pannello').hidden = !on; $('navadmin').hidden = !on;
  if (!on) return;
  const st = A.stats, byDay = Object.fromEntries(st.days.map((d) => [d.day, d.n]));
  const days = []; for (let i = 29; i >= 0; i--) days.push(romeDay(new Date(Date.now() - i * DAY)));
  const vals = days.map((d) => byDay[d] || 0), max = Math.max(1, ...vals);
  const last = (n) => vals.slice(-n).reduce((a, b) => a + b, 0);
  const k = [[last(1), 'visite oggi'], [last(7), 'visite in 7 giorni'], [last(30), 'visite in 30 giorni'], [st.supports.wallets, 'wallet che hanno sostenuto'], [st.supports.total, 'sostegni totali'], [st.proposals.pending || 0, 'proposte in attesa'], [st.openReports, 'segnalazioni aperte'], [st.pendingReplies || 0, 'repliche da verificare'], [st.openContacts || 0, 'richieste di contatto'], [st.subscribers || 0, 'iscritti alla newsletter']];
  $('kpis').innerHTML = k.map(([b, t]) => `<div><b>${nf.format(b)}</b><span>${t}</span></div>`).join('');
  $('kpis').insertAdjacentHTML('beforeend', `<div><b>CSV</b><span><a href="/api/admin/subscribers.csv" download>scarica gli iscritti</a></span></div>`);
  $('bars').innerHTML = vals.map((v, i) => `<i style="height:${(v / max * 100).toFixed(1)}%" title="${fd(days[i])}: ${v}"></i>`).join('');
  $('toppaths').innerHTML = st.paths.length ? st.paths.map((x) => `<li>${esc(pathLabel(x.path))}<span>${nf.format(x.n)}</span></li>`).join('') : '<li>Nessun dato ancora</li>';
  $('toprefs').innerHTML = st.refs.length ? st.refs.map((x) => `<li>${esc(x.domain)}<span>${nf.format(x.n)}</span></li>`).join('') : '<li>Nessun dato ancora</li>';
  const kl = { errore: 'Errore', fonte: 'Fonte', aggiornamento: 'Novità', altro: 'Altro' };
  $('reps').innerHTML = A.reports.length ? A.reports.map((r) => { const p = P.find((x) => x.id === r.promise_id); const src = safeUrl(r.source_url); return `<div class="rp"><span class="when"><b style="color:var(--ink)">${kl[r.kind]}</b> · ${p ? `<button class="lnk" data-open="${esc(p.id)}">${esc(p.title)}</button>` : 'Generale'} · ${new Date(r.created_at).toLocaleDateString('it-IT')}${r.with_wallet ? ' · con wallet' : ''}</span><p>${esc(r.body)}</p>${src ? `<a href="${esc(src)}" target="_blank" rel="noopener nofollow">${esc(src)}</a>` : ''}<div class="mb"><button data-rep="${esc(r.id)}" data-st="resolved">Fatto: scheda aggiornata</button><button data-rep="${esc(r.id)}" data-st="dismissed">Scarta</button></div></div>`; }).join('') : '<p class="empty">Nessuna segnalazione aperta.</p>';
  $('arepl').innerHTML = A.aReplies.length ? A.aReplies.map((r) => { const p = P.find((x) => x.id === r.promise_id); const src = safeUrl(r.source_url); return `<div class="rp"><span class="when"><b style="color:var(--ink)">${esc(r.author_name)}</b> · ${esc(r.author_role)} · ${p ? esc(p.title) : esc(r.promise_id)}</span><p>${esc(r.body)}</p>${src ? `<a href="${esc(src)}" target="_blank" rel="noopener nofollow">${esc(src)}</a>` : ''}<span class="when">Verifica scrivendo a <a href="mailto:${esc(r.contact)}">${esc(r.contact)}</a> prima di pubblicare.</span><div class="mb"><button data-rpl="${esc(r.id)}" data-act="publish">Verificata: pubblica</button><button data-rpl="${esc(r.id)}" data-act="reject">Rifiuta</button></div></div>`; }).join('') : '<p class="empty">Nessuna replica in attesa.</p>';
  const ck = { redazione: 'Redazione', organizzazione: 'Organizzazione', scuola: 'Scuola', politica: 'Politica', altro: 'Altro' };
  $('acont').innerHTML = A.aContacts.length ? A.aContacts.map((c) => `<div class="rp"><span class="when"><b style="color:var(--ink)">${ck[c.kind] || esc(c.kind)}</b> · ${esc(c.name)}${c.org ? ' · ' + esc(c.org) : ''} · ${new Date(c.created_at).toLocaleDateString('it-IT')}</span><p>${esc(c.message)}</p><span class="when"><a href="mailto:${esc(c.email)}">${esc(c.email)}</a></span><div class="mb"><button data-cnt="${esc(c.id)}">Fatto</button></div></div>`).join('') : '<p class="empty">Nessuna richiesta aperta.</p>';
}


// ---------- effetti in numeri ----------
function renderEffects() {
  const cards = [];
  for (const p of P) for (const d of (p.imp && p.imp.ind) || []) {
    const max = Math.max(d.target || 0, ...d.pts.map((x) => x[1])) || 1;
    const bars = d.pts.map(([l, v, t, k]) => `<div class="ir"><span>${esc(l)}</span><span class="tr"><i style="width:${(v / max * 100).toFixed(1)}%"></i></span><span>${esc(t)} <a href="${esc(p.s[k].u)}" target="_blank" rel="noopener" class="when">${p.s[k].l}</a></span></div>`).join('');
    const tg = d.target ? `<div class="ir tg"><span>Obiettivo</span><span class="tr"><i style="width:100%"></i></span><span>${esc(d.tl)}</span></div>` : '';
    cards.push(`<article class="eff"><span class="when">${esc(p.tema)} · ${p.lane === 'gov' ? 'Governo' : esc(p.party)} · ${esc(p.imp.st)}</span><h3>${esc(d.n)}</h3>${bars}${tg}<button class="lnk" type="button" data-open="${esc(p.id)}">${esc(p.title)}: apri la scheda</button></article>`);
  }
  $('effs').innerHTML = cards.join('') || '<p class="empty">Nessun indicatore ancora.</p>';
}

// ---------- newsletter ----------
async function subscribe(e) {
  e.preventDefault();
  const msg = $('nlmsg'), email = $('nl-email').value.trim();
  if (!A.api) { msg.textContent = 'Il servizio non è raggiungibile in questo momento.'; return; }
  if (!/^\S+@\S+\.\S+$/.test(email)) { msg.textContent = 'Scrivi un indirizzo email valido.'; return; }
  if (!$('nl-ok').checked) { msg.textContent = 'Serve il consenso per iscriverti.'; return; }
  msg.textContent = 'Iscrizione…';
  try { await api('POST', '/api/subscribe', { email, consent: true, source: 'home', website: $('nl-web').value }); $('nlform').reset(); msg.textContent = 'Iscrizione registrata: riceverai la newsletter dalla prima uscita.'; }
  catch (err) { msg.textContent = 'Non riuscito: ' + err.message; }
}

// ---------- avvio ----------
async function boot() {
  try {
    const r = await fetch('/data/promesse.json');
    const d = await r.json(); P = d.promesse; PARTITI = d.partiti || [];
    if (PARTITI.length) PARTY_ORDER = PARTITI.map((x) => x.k);
    DATA_UPD = d.updated || '';
    if (d.updated) $('beta').textContent = `Beta · dati al ${fd(d.updated)}`;
  } catch { $('cols').innerHTML = '<p class="empty">Non è stato possibile caricare i dati. Ricarica la pagina.</p>'; return; }
  document.querySelector('meta[property="og:description"]')?.setAttribute('content', `Dalla parola alla legge: ${P.length} promesse seguite fase per fase, con fonti ufficiali, tempi ed effetti.`);
  $('party').innerHTML = '<option value="">Tutti i partiti</option>' + PARTY_ORDER.filter((k) => P.some((p) => p.party === k)).map((k) => `<option value="${esc(k)}">${esc(PT(k)?.n || k)}</option>`).join('');
  readUrl();
  $('steps').innerHTML = STAGES.map((s) => `<li style="--sc:${s.c}"><i></i><span><b>${s.n}.</b> ${s.d}</span></li>`).join('');
  const seen = new Set(), all = P.flatMap((p) => p.s).filter((s) => !seen.has(s.u) && seen.add(s.u));
  $('srcn').textContent = `(${all.length})`;
  $('srclist').innerHTML = all.map((s) => `<li><span class="lv lv${s.l}" title="${s.l === 'A' ? 'Fonte primaria: atto ufficiale o dato istituzionale' : 'Fonte secondaria: testata o organizzazione'}">${s.l === 'A' ? 'Primaria' : 'Stampa'}</span> <a href="${esc(s.u)}" target="_blank" rel="noopener">${esc(s.t)}</a></li>`).join('');
  $('f-tema').innerHTML = TEMI.map((t) => `<option>${t}</option>`).join('');
  $('tema').innerHTML = '<option value="">Tutti i temi</option>' + [...new Set(P.map((p) => p.tema))].sort((a, b) => a.localeCompare(b, 'it')).map((t) => `<option>${esc(t)}</option>`).join('');
  renderEffects();
  $('ptema').innerHTML = '<option value="">Tutti i temi</option>' + TEMI.map((t) => `<option>${t}</option>`).join('');
  $('pst').innerHTML = PST.map((p, i) => `<span class="tag">${i + 1}. <b>${p.n}</b> · ${p.d}</span>`).join('');
  syncControls(); renderAll(); renderFront(); renderProps(); renderNews(); hit('home'); route();
  bind();
  // backend: se non risponde il sito resta leggibile
  try {
    await api('GET', '/api/health');
    A.api = true;
    const [me, sup, pr, rp] = await Promise.all([api('GET', '/api/me'), api('GET', '/api/supports'), api('GET', '/api/proposals'), api('GET', '/api/replies').catch(() => ({ replies: [] }))]);
    A.me = me; A.counts = sup.counts; A.mine = new Set(sup.mine); A.props = pr.proposals; A.replies = rp.replies;
    await loadMine();
    pendingHits.splice(0).forEach(hit);
    await loadAdmin();
  } catch { A.api = false; }
  renderWallet(); renderAll(); renderProps(); if (openId) open(openId);
}

function bind() {
  let qT;
  $('q').addEventListener('input', (e) => { clearTimeout(qT); qT = setTimeout(() => { S.q = e.target.value.trim(); renderAll(); }, 120); });
  document.querySelector('.chips').addEventListener('click', (e) => { const b = e.target.closest('[data-lane]'); if (!b) return; const lane = b.dataset.lane; setFilter({ lane, party: lane === 'party' && S.party !== 'gov' ? S.party : '' }); });
  $('party').addEventListener('change', (e) => setFilter({ party: e.target.value, lane: e.target.value ? 'party' : S.lane }));
  $('stale').addEventListener('click', () => setFilter({ stale: !S.stale }));
  $('sort').addEventListener('change', (e) => setFilter({ sort: e.target.value }));
  $('tema').addEventListener('change', (e) => setFilter({ tema: e.target.value }));
  $('scmode').addEventListener('click', (e) => { const b = e.target.closest('[data-m]'); if (!b) return; scMode = b.dataset.m; document.querySelectorAll('#scmode [data-m]').forEach((x) => x.setAttribute('aria-pressed', x.dataset.m === scMode)); renderScore(); });
  $('nlform').addEventListener('submit', subscribe);
  $('apertura').addEventListener('click', (e) => { if (e.target.closest('#figstale')) { setFilter({ stale: !S.stale }); document.getElementById('board').scrollIntoView({ behavior: reduced ? 'auto' : 'smooth' }); return; } const b = e.target.closest('[data-open]'); if (b) location.hash = 'p-' + b.dataset.open; });
  $('effs').addEventListener('click', (e) => { const b = e.target.closest('[data-open]'); if (b) location.hash = 'p-' + b.dataset.open; });
  $('board').addEventListener('click', (e) => {
    if (e.target.id === 'reset') { setFilter({ q: '', lane: 'all', party: '', tema: '', stale: false }); $('q').focus(); return; }
    if (e.target.closest('#figstale')) return setFilter({ stale: !S.stale });
    const m = e.target.closest('[data-more]'); if (m) { const k = m.dataset.more; openCols.has(k) ? openCols.delete(k) : openCols.add(k); renderBoard(); if (!openCols.has(k)) document.querySelector(`#cols [data-more="${k}"]`)?.closest('.colm')?.scrollIntoView({ block: 'nearest' }); return; }
    const c = e.target.closest('.card'); if (c) location.hash = 'p-' + c.dataset.id;
  });
  $('gantt').addEventListener('click', (e) => { if (e.target.id === 'gmore') { ganttAll = !ganttAll; renderGantt(); return; } const c = e.target.closest('.gr'); if (c) location.hash = 'p-' + c.dataset.id; });
  const pickRow = (row) => { const k = row.dataset.k; if (row.dataset.t) { setFilter({ tema: S.tema === row.dataset.t ? '' : row.dataset.t }); } else { const same = S.party === k; setFilter({ party: same ? '' : k, lane: same ? 'all' : (k === 'gov' ? 'gov' : 'party') }); } document.getElementById('board').scrollIntoView({ behavior: reduced ? 'auto' : 'smooth' }); };
  $('sc').addEventListener('click', (e) => { const r = e.target.closest('tr.row'); if (r) pickRow(r); });
  $('sc').addEventListener('keydown', (e) => { const r = e.target.closest('tr.row'); if (r && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); pickRow(r); } });
  // scheda
  $('ov').addEventListener('click', (e) => { if (e.target.id === 'ov') close(true); });
  $('panel').addEventListener('click', (e) => {
    if (e.target.closest('#cl')) return close(true);
    const n = e.target.closest('[data-nav]'); if (n) return nav(+n.dataset.nav);
    if (e.target.closest('#share')) return share(openId);
    if (e.target.closest('#embed')) return copyEmbed(openId);
    if (e.target.closest('#rep')) return reportDialog(openId);
    const s = e.target.closest('[data-sup]'); if (s) toggleSupport(s.dataset.sup, s.dataset.id);
  });
  window.addEventListener('hashchange', route);
  document.addEventListener('keydown', (e) => {
    const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '');
    const panelOpen = $('ov').classList.contains('open'), dlg = $('wdlg').open || $('rdlg').open;
    if (e.key === 'Escape' && panelOpen && !dlg) { close(true); return; }
    if (panelOpen && !typing && !dlg) {
      if (e.key === 'ArrowRight') { e.preventDefault(); nav(1); }
      if (e.key === 'ArrowLeft') { e.preventDefault(); nav(-1); }
      if (e.key === 'Tab') { // focus dentro la scheda
        const f = [...$('panel').querySelectorAll('a[href],button:not([disabled])')]; if (!f.length) return;
        if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f.at(-1).focus(); }
        else if (!e.shiftKey && document.activeElement === f.at(-1)) { e.preventDefault(); f[0].focus(); }
      }
      return;
    }
    if (e.key === '/' && !typing && !dlg) { e.preventDefault(); $('q').focus(); $('q').select(); }
  });
  // wallet
  $('wbtn').addEventListener('click', () => walletDialog());
  $('wdlg').addEventListener('click', (e) => {
    if (e.target === $('wdlg') || e.target.closest('[data-close]')) { afterLogin = null; return $('wdlg').close(); }
    if (e.target.closest('#logout')) return logout();
    const o = e.target.closest('[data-w]'); if (o) connect(providers()[+o.dataset.w]);
  });
  // proposte
  ['f-t', 'f-prob', 'f-prop', 'f-ok'].forEach((id) => $(id).addEventListener('input', renderForm));
  $('f-ok').addEventListener('change', renderForm);
  $('pf').addEventListener('submit', submitProposal);
  $('ptema').addEventListener('change', renderProps); $('psort').addEventListener('change', renderProps);
  $('proposte').addEventListener('click', (e) => {
    const s = e.target.closest('[data-sup]'); if (s) return toggleSupport(s.dataset.sup, s.dataset.id);
    const m = e.target.closest('[data-mod]'); if (m) { const box = m.closest('[data-mid]'); m.disabled = true; moderate(box.dataset.mid, m.dataset.mod, box.querySelector('input').value); }
  });
  $('proposte').addEventListener('change', async (e) => {
    const s = e.target.closest('[data-stage]'); if (!s) return;
    try { await api('POST', '/api/admin/stage', { id: s.dataset.stage, stage: s.value }); const p = A.props.find((x) => x.id === s.dataset.stage); if (p) p.stage = s.value; renderProps(); toast('Fase aggiornata'); }
    catch (err) { toast('Non riuscito: ' + err.message); }
  });
  // novità, segnalazioni, pannello
  $('nv').addEventListener('click', (e) => { const b = e.target.closest('[data-open]'); if (b) location.hash = 'p-' + b.dataset.open; });
  $('nvmore').addEventListener('click', () => { nvN += 10; renderNews(); });
  $('repgen').addEventListener('click', () => reportDialog('generale'));
  $('rform').addEventListener('submit', submitReport);
  $('rdlg').addEventListener('click', (e) => { if (e.target === $('rdlg') || e.target.closest('[data-close]')) $('rdlg').close(); });
  $('pannello').addEventListener('click', async (e) => {
    const o = e.target.closest('[data-open]'); if (o) { location.hash = 'p-' + o.dataset.open; return; }
    const rb = e.target.closest('[data-rpl]');
    if (rb) { rb.disabled = true; try { await api('POST', '/api/admin/reply', { id: rb.dataset.rpl, action: rb.dataset.act }); toast(rb.dataset.act === 'publish' ? 'Replica pubblicata' : 'Replica rifiutata'); const r2 = await api('GET', '/api/replies'); A.replies = r2.replies; loadAdmin(); } catch (err) { toast('Non riuscito: ' + err.message); rb.disabled = false; } return; }
    const cb = e.target.closest('[data-cnt]');
    if (cb) { cb.disabled = true; try { await api('POST', '/api/admin/contact', { id: cb.dataset.cnt }); loadAdmin(); } catch (err) { toast('Non riuscito: ' + err.message); cb.disabled = false; } return; }
    const b = e.target.closest('[data-rep]'); if (!b) return;
    b.disabled = true;
    try { await api('POST', '/api/admin/report', { id: b.dataset.rep, status: b.dataset.st }); toast(b.dataset.st === 'resolved' ? 'Segnalazione chiusa' : 'Segnalazione scartata'); loadAdmin(); }
    catch (err) { toast('Non riuscito: ' + err.message); b.disabled = false; }
  });
}

boot();
})();
