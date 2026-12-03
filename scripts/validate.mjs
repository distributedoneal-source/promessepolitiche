// Controlla la coerenza di data/promesse.json. Esce con codice 1 se trova errori.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

export const STAGES = ['ann', 'for', 'iter', 'app', 'att', 'abb'];
export const PARTITI = JSON.parse(fs.readFileSync(new URL('../data/partiti.json', import.meta.url))).partiti;
export const PARTIES = PARTITI.map((x) => x.k);
export const TEMI = ['Fisco', 'Pensioni', 'Lavoro e welfare', 'Sanità', 'Casa', 'Giustizia', 'Istituzioni', 'Immigrazione', 'Infrastrutture e trasporti', 'Energia e ambiente', 'Pubblica amministrazione', 'Cultura', 'Esteri', 'Scuola e università'];

export function validate(data) {
  const errs = [];
  const ids = new Set();
  const date = /^\d{4}-\d{2}(-\d{2})?$/;
  if (!Array.isArray(data.promesse)) return ['manca l\'elenco "promesse"'];
  for (const p of data.promesse) {
    const e = (m) => errs.push(`${p.id || '?'}: ${m}`);
    if (!/^[a-z0-9-]{2,40}$/.test(p.id || '')) e('id non valido');
    if (ids.has(p.id)) e('id duplicato'); ids.add(p.id);
    if (!['gov', 'party'].includes(p.lane)) e('corsia non valida');
    if (p.lane === 'party' && !PARTIES.includes(p.party)) e('partito non valido');
    for (const k of ['who', 'title', 'quote']) if (typeof p[k] !== 'string' || !p[k].trim()) e(`manca ${k}`);
    if (!STAGES.includes(p.stage)) e('fase non valida');
    if (!TEMI.includes(p.tema)) e('tema non valido');
    if (!date.test(p.act || '')) e('data ultimo atto non valida');
    if (!Array.isArray(p.s) || !p.s.length) e('nessuna fonte');
    if (p.kw && !(Array.isArray(p.kw) && p.kw.every((k) => typeof k === 'string' && /^[a-z0-9 ]{3,60}$/.test(k)))) e('parole chiave non valide (minuscole, senza accenti né apostrofi)');
    for (const s of p.s || []) {
      if (!/^https:\/\/\S+$/.test(s.u || '')) e(`fonte senza https: ${s.u}`);
      if (!['A', 'B'].includes(s.l)) e(`livello fonte non valido: ${s.t}`);
    }
    if (!/^https:\/\//.test(p.src?.u || '')) e('fonte della citazione non valida');
    for (const a of p.acts || []) if (!['ok', 'no', 'half', 'todo'].includes(a[1])) e(`azione non valida: ${a[0]}`);
    const staged = [];
    for (const ev of p.ev || []) {
      if (!date.test(ev[0])) e(`data evento non valida: ${ev[0]}`);
      if (!(Number.isInteger(ev[2]) && ev[2] >= 0 && ev[2] < p.s.length)) e(`evento senza fonte valida: ${ev[0]}`);
      if (ev[3]) { if (!STAGES.includes(ev[3])) e(`fase evento non valida: ${ev[3]}`); staged.push(ev); }
    }
    const sorted = [...(p.ev || [])].sort((a, b) => a[0].localeCompare(b[0]));
    if (JSON.stringify(sorted) !== JSON.stringify(p.ev)) e('eventi non in ordine di data');
    if (!staged.length) e('nessun evento che fissa una fase');
    else if (staged.at(-1)[3] !== p.stage) e(`l'ultimo cambio di fase (${staged.at(-1)[3]}) non coincide con la fase (${p.stage})`);
    for (const ind of p.imp?.ind || []) for (const pt of ind.pts) if (!(pt[3] >= 0 && pt[3] < p.s.length)) e('indicatore senza fonte valida');
    if (p.imp?.fs != null && !(p.imp.fs < p.s.length)) e('fonte della previsione non valida');
  }
  return errs;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const data = JSON.parse(fs.readFileSync(new URL('../data/promesse.json', import.meta.url)));
  const errs = validate(data);
  if (errs.length) { console.error(errs.join('\n')); process.exit(1); }
  console.log(`ok · ${data.promesse.length} promesse`);
}
