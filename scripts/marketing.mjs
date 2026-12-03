// Genera i materiali di marketing in marketing/: immagini quadrate per i social e calendario editoriale.
// Non pubblica nulla. Uso: npm run marketing  (SITE_URL=https://... per i link)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCanvas, GlobalFonts } from '@napi-rs/canvas';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const r = (...p) => path.join(root, ...p);
const SITE = (process.env.SITE_URL || 'https://promessepolitiche.netlify.app').replace(/\/$/, '');
const { promesse: P, updated } = JSON.parse(fs.readFileSync(r('data/promesse.json'), 'utf8'));
const N = { ann: 'Annunciata', for: 'Formalizzata', iter: 'In iter', app: 'Approvata', att: 'Attuata', abb: 'Abbandonata' };
const MESI = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];
const fd = (d) => { const [y, m, g] = d.split('-'); return (g ? +g + ' ' : '') + MESI[+m - 1] + ' ' + y; };
const days = (d) => { const [y, m, g] = d.split('-').map(Number); return Math.round((Date.now() - new Date(y, m - 1, g || 15)) / 864e5); };
const stale = (p) => ['ann', 'for', 'iter'].includes(p.stage) && days(p.act) > 180;
const who = (p) => (p.lane === 'gov' ? 'Governo' : p.who);

const font = (pkg, file) => r('node_modules/@fontsource', pkg, 'files', file);
GlobalFonts.registerFromPath(font('space-grotesk', 'space-grotesk-latin-600-normal.woff2'), 'SG');
GlobalFonts.registerFromPath(font('inter', 'inter-latin-400-normal.woff2'), 'IN');
GlobalFonts.registerFromPath(font('inter', 'inter-latin-600-normal.woff2'), 'IN6');
const INK = '#06222e', BG = '#dff1f7', MUTE = '#3d5a66', HOT = '#ff2e7e', COL = '#cfe7ef', GREY = '#8a7f86', PAPER = '#ffffff';
const ORDER = ['ann', 'for', 'iter', 'app', 'att'];

function wrap(x, text, maxW, maxLines) {
  const words = text.split(' '), lines = []; let cur = '';
  for (const w of words) { const t = cur ? cur + ' ' + w : w; if (x.measureText(t).width > maxW && cur) { lines.push(cur); cur = w; } else cur = t; }
  if (cur) lines.push(cur);
  if (lines.length > maxLines) { lines.length = maxLines; lines[maxLines - 1] = lines[maxLines - 1].replace(/\s+\S*$/, '') + '…'; }
  return lines;
}
function brand(x, X, Y) {
  x.strokeStyle = INK; x.lineWidth = 4; x.beginPath(); x.roundRect(X, Y, 52, 52, 11); x.stroke();
  x.strokeStyle = HOT; x.lineWidth = 5.5; x.lineCap = 'round'; x.lineJoin = 'round';
  x.beginPath(); x.moveTo(X + 12, Y + 28); x.lineTo(X + 21, Y + 28); x.lineTo(X + 27, Y + 37); x.lineTo(X + 41, Y + 16); x.stroke();
  x.fillStyle = INK; x.font = '600 32px SG'; x.fillText('Promesse Politiche', X + 70, Y + 37);
}
function square(p) {
  const S = 1080, c = createCanvas(S, S), x = c.getContext('2d');
  x.fillStyle = BG; x.fillRect(0, 0, S, S);
  brand(x, 72, 64);
  x.fillStyle = MUTE; x.font = '400 32px IN'; x.fillText(who(p), 72, 196);
  x.fillStyle = INK; x.font = '600 74px SG';
  const tl = wrap(x, p.title, 936, 3); tl.forEach((l, i) => x.fillText(l, 72, 290 + i * 84));
  let y = 290 + tl.length * 84 + 24;
  const out = p.stage === 'abb', idx = ORDER.indexOf(p.stage);
  ORDER.forEach((k, i) => { x.fillStyle = (out ? i <= 1 : i <= idx) ? (out ? GREY : INK) : COL; x.beginPath(); x.roundRect(72 + i * 186, y, 172, 16, 8); x.fill(); });
  y += 76; x.font = '600 44px IN6'; x.fillStyle = out ? GREY : INK; x.fillText(N[p.stage], 72, y);
  const badge = stale(p) ? `Nessun atto da ${days(p.act)} giorni` : p.tags[0];
  if (badge) {
    y += 30; x.font = '600 30px IN6';
    const w = Math.min(x.measureText(badge).width + 36, 936);
    x.fillStyle = stale(p) ? HOT : COL; x.beginPath(); x.roundRect(72, y, w, 54, 10); x.fill();
    x.fillStyle = stale(p) ? '#fff' : INK; x.fillText(wrap(x, badge, w - 36, 1)[0], 90, y + 37); y += 54;
  }
  // ultimo passo
  const last = p.ev.at(-1);
  y += 44; x.fillStyle = PAPER; x.beginPath(); x.roundRect(72, y, 936, 1080 - y - 150, 18); x.fill();
  x.fillStyle = MUTE; x.font = '600 26px IN6'; x.fillText('Ultimo passo · ' + fd(last[0]), 104, y + 52);
  x.fillStyle = INK; x.font = '400 32px IN';
  const room = Math.max(1, Math.floor((1080 - y - 150 - 90) / 44));
  wrap(x, last[1], 872, room).forEach((l, i) => x.fillText(l, 104, y + 104 + i * 44));
  x.fillStyle = MUTE; x.font = '400 28px IN'; x.fillText(`${SITE.replace(/^https?:\/\//, '')}/p/${p.id}`, 72, 1020);
  return c.toBuffer('image/png');
}
function summary() {
  const S = 1080, c = createCanvas(S, S), x = c.getContext('2d');
  x.fillStyle = BG; x.fillRect(0, 0, S, S); brand(x, 72, 64);
  const cnt = (k) => P.filter((p) => p.stage === k).length;
  x.fillStyle = INK; x.font = '600 80px SG';
  wrap(x, `${P.length} promesse seguite dalla parola alla legge`, 936, 3).forEach((l, i) => x.fillText(l, 72, 250 + i * 90));
  const rows = [['att', 'attuate'], ['app', 'approvate'], ['iter', 'in iter'], ['for', 'formalizzate'], ['ann', 'solo annunciate'], ['abb', 'abbandonate']];
  const colors = { ann: '#8aa3ad', for: '#5f8796', iter: '#2f6577', app: '#164a5c', att: INK, abb: GREY };
  const max = Math.max(...rows.map(([k]) => cnt(k)));
  rows.forEach(([k, l], i) => {
    const y = 560 + i * 66, n = cnt(k);
    x.fillStyle = colors[k]; x.beginPath(); x.roundRect(72, y, Math.max(16, n / max * 560), 44, 8); x.fill();
    x.fillStyle = INK; x.font = '600 36px IN6'; x.fillText(`${n} ${l}`, 72 + Math.max(16, n / max * 560) + 20, y + 33);
  });
  x.fillStyle = MUTE; x.font = '400 28px IN'; x.fillText(`Dati al ${fd(updated)} · ${SITE.replace(/^https?:\/\//, '')}`, 72, 1020);
  return c.toBuffer('image/png');
}

fs.mkdirSync(r('marketing/social'), { recursive: true });
for (const p of P) fs.writeFileSync(r('marketing/social', p.id + '.png'), square(p));
fs.writeFileSync(r('marketing/social', '_riepilogo.png'), summary());

// calendario: alterna governo e partiti, poi le promesse ferme, con un testo pronto per ogni giorno
const gov = P.filter((p) => p.lane === 'gov'), party = P.filter((p) => p.lane === 'party');
const seq = []; while (gov.length || party.length) { if (gov.length) seq.push(gov.shift()); if (party.length) seq.push(party.shift()); }
const post = (p) => {
  const last = p.ev.at(-1);
  const head = stale(p) ? `⏳ Ferma da ${days(p.act)} giorni.` : p.stage === 'att' ? '✅ Attuata.' : p.stage === 'abb' ? '✖️ Abbandonata.' : `➡️ ${N[p.stage]}.`;
  return `${p.title} — ${who(p)}\n${head}${p.tags[0] && !stale(p) ? ' ' + p.tags[0] + '.' : ''}\nUltimo passo (${fd(last[0])}): ${last[1]}\nFonti e cronologia: ${SITE}/p/${p.id}/`;
};
const cal = [`# Calendario editoriale · 30 giorni\n\nGenerato da \`npm run marketing\` con i dati al ${fd(updated)}. **Non pubblicare finché il fondatore non dà il via.** Rigenera il file prima di ogni settimana: le fasi possono cambiare.\n\nOgni giorno: un post (Telegram, X, Instagram) con l'immagine quadrata indicata. Domenica: il riepilogo.\n`];
let k = 0;
for (let day = 1; day <= 30; day++) {
  if (day % 7 === 0) { cal.push(`## Giorno ${day} · riepilogo della settimana\n\nImmagine: \`social/_riepilogo.png\`\n\n\`\`\`\n${P.length} promesse seguite dalla parola alla legge. Questa settimana: le schede aggiornate e le novità sono su ${SITE}/#novita\nQuanto ne sai? Prova il quiz: ${SITE}/quiz/\n\`\`\`\n`); continue; }
  const p = seq[k++ % seq.length];
  cal.push(`## Giorno ${day} · ${p.title}\n\nImmagine: \`social/${p.id}.png\`\n\n\`\`\`\n${post(p)}\n\`\`\`\n`);
}
fs.writeFileSync(r('marketing/calendario-30-giorni.md'), cal.join('\n'));
console.log(`marketing ok · ${P.length + 1} immagini · calendario 30 giorni`);
