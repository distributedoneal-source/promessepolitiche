/* Promesse Politiche — script delle pagine editoriali: moduli e quiz */
(() => {
'use strict';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const MES = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];
const fd = (d) => { const p = d.split('-'); return (p[2] ? (+p[2]) + ' ' : '') + MES[+p[1] - 1] + ' ' + p[0]; };
let tt;
const toast = (m) => { const t = document.getElementById('toast'); if (!t) return; t.textContent = m; t.classList.add('show'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('show'), 3200); };
async function post(path, body) {
  const r = await fetch(path, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || 'Errore ' + r.status);
  return d;
}
const val = (f, n) => (f.elements[n] ? f.elements[n].value.trim() : '');

// ---------- moduli di contatto ----------
document.querySelectorAll('form.cform').forEach((f) => {
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const msg = f.querySelector('.msg'), btn = f.querySelector('button[type=submit]');
    if (!f.elements.consent.checked) { msg.textContent = 'Serve il consenso per poterti rispondere.'; return; }
    if (!val(f, 'name') || !val(f, 'email') || val(f, 'message').length < 10) { msg.textContent = 'Compila nome, email e messaggio.'; return; }
    btn.disabled = true; msg.textContent = 'Invio…';
    try {
      await post('/api/contact', { kind: f.dataset.kind || val(f, 'kind'), name: val(f, 'name'), org: val(f, 'org'), email: val(f, 'email'), message: val(f, 'message'), consent: true, website: val(f, 'website') });
      f.reset(); msg.textContent = 'Grazie, ti risponderemo all\'indirizzo che hai indicato.';
    } catch (err) { msg.textContent = 'Invio non riuscito: ' + err.message; }
    btn.disabled = false;
  });
});

// ---------- diritto di replica ----------
const rf = document.querySelector('form.rform2');
if (rf) {
  const pre = new URLSearchParams(location.search).get('p');
  if (pre && rf.elements.promise_id.querySelector(`option[value="${CSS.escape(pre)}"]`)) rf.elements.promise_id.value = pre;
  rf.addEventListener('submit', async (e) => {
    e.preventDefault();
    const msg = rf.querySelector('.msg'), btn = rf.querySelector('button[type=submit]');
    const src = val(rf, 'source_url');
    if (!val(rf, 'promise_id')) { msg.textContent = 'Scegli la scheda a cui rispondi.'; return; }
    if (val(rf, 'text').length < 30) { msg.textContent = 'La replica deve avere almeno 30 caratteri.'; return; }
    if (src && !/^https:\/\//.test(src)) { msg.textContent = 'Il link deve iniziare con https://'; return; }
    btn.disabled = true; msg.textContent = 'Invio…';
    try {
      await post('/api/replies', { promise_id: val(rf, 'promise_id'), author_name: val(rf, 'author_name'), author_role: val(rf, 'author_role'), contact: val(rf, 'contact'), text: val(rf, 'text'), source_url: src, website: val(rf, 'website') });
      rf.reset(); msg.textContent = 'Replica ricevuta. Ti scriveremo per verificare l\'identità e poi la pubblicheremo nella scheda.';
    } catch (err) { msg.textContent = 'Invio non riuscito: ' + err.message; }
    btn.disabled = false;
  });
}

// ---------- quiz ----------
const qz = document.getElementById('quiz');
if (qz) {
  const ST = [['ann', 'Annunciata'], ['for', 'Formalizzata'], ['iter', 'In iter'], ['app', 'Approvata'], ['att', 'Attuata'], ['abb', 'Abbandonata']];
  const STN = Object.fromEntries(ST);
  let P = [], round = [], i = 0, score = 0, answers = [];
  const shuffle = (a) => { for (let k = a.length - 1; k > 0; k--) { const j = Math.floor(Math.random() * (k + 1)); [a[k], a[j]] = [a[j], a[k]]; } return a; };
  const start = () => { round = shuffle(P.slice()).slice(0, 10); i = 0; score = 0; answers = []; show(); };
  function show() {
    const p = round[i];
    qz.innerHTML = `<div class="qbar" aria-hidden="true"><i style="width:${(i / round.length * 100).toFixed(0)}%"></i></div>
      <p class="when">Domanda ${i + 1} di ${round.length} · ${score} giuste</p>
      <p class="qwho">${esc(p.lane === 'gov' ? 'Governo' : p.who)}</p>
      <h2 class="qt">${esc(p.title)}</h2>
      <blockquote class="q">${p.para ? '<span class="when">Sintesi:</span> ' + esc(p.quote) : '«' + esc(p.quote) + '»'}</blockquote>
      <p><b>A che punto è oggi?</b></p>
      <div class="qopts">${ST.map(([k, n]) => `<button type="button" class="qo" data-k="${k}">${n}</button>`).join('')}</div>
      <div class="qres" id="qres"></div>`;
    qz.querySelector('.qo').focus();
  }
  function answer(k) {
    const p = round[i], ok = k === p.stage;
    if (ok) score++;
    answers.push(ok);
    qz.querySelectorAll('.qo').forEach((b) => { b.disabled = true; if (b.dataset.k === p.stage) b.classList.add('right'); else if (b.dataset.k === k) b.classList.add('wrong'); });
    const last = p.ev.filter((e) => e[3]).at(-1), src = p.s[last[2]];
    const res = document.getElementById('qres');
    res.innerHTML = `<p class="${ok ? 'qok' : 'qno'}"><b>${ok ? 'Giusto.' : 'Non proprio.'}</b> È <b>${STN[p.stage]}</b>${p.tags[0] ? ' · ' + esc(p.tags[0]) : ''}.</p>
      <p>${fd(last[0])}: ${esc(last[1])} <a href="${esc(src.u)}" target="_blank" rel="noopener">fonte ${src.l}</a></p>
      <p class="qnav"><a href="/#p-${esc(p.id)}" target="_blank" rel="noopener">Apri la scheda</a> <button type="button" class="send" id="qnext">${i + 1 < round.length ? 'Avanti' : 'Vedi il risultato'}</button></p>`;
    document.getElementById('qnext').focus();
  }
  function end() {
    const msg = score >= 9 ? 'Segui la politica meglio di un cronista parlamentare.' : score >= 6 ? 'Niente male: conosci bene le promesse più discusse.' : score >= 3 ? 'Molte promesse si perdono per strada, ed è facile perderle di vista.' : 'Non sei il solo: tra annunci e voti è difficile orientarsi. Per questo esiste questo sito.';
    const text = `Ho fatto ${score}/10 al quiz di Promesse Politiche: sai a che punto sono le promesse dei politici?`;
    const url = location.origin + '/quiz/';
    const enc = encodeURIComponent;
    qz.innerHTML = `<div class="qend"><p class="when">Risultato</p><p class="qscore">${score}<span>/10</span></p><p>${esc(msg)}</p>
      <div class="qdots" aria-label="Le tue risposte">${answers.map((a) => `<i class="${a ? 'ok' : 'no'}"></i>`).join('')}</div>
      <div class="pact"><button type="button" class="send" id="qshare">Condividi il risultato</button><button type="button" class="ghost" id="qagain">Rifai il quiz</button></div>
      <p class="shr">Oppure su <a href="https://wa.me/?text=${enc(text + ' ' + url)}" target="_blank" rel="noopener">WhatsApp</a> · <a href="https://t.me/share/url?url=${enc(url)}&text=${enc(text)}" target="_blank" rel="noopener">Telegram</a> · <a href="https://x.com/intent/post?text=${enc(text)}&url=${enc(url)}" target="_blank" rel="noopener">X</a></p>
      <p><a href="/">Vai alla board completa</a></p></div>`;
    document.getElementById('qshare').onclick = async () => {
      if (navigator.share) { try { await navigator.share({ title: 'Promesse Politiche · Quiz', text, url }); return; } catch (e) { if (e.name === 'AbortError') return; } }
      try { await navigator.clipboard.writeText(text + ' ' + url); toast('Testo copiato'); } catch { toast('Copia non riuscita'); }
    };
    document.getElementById('qagain').onclick = start;
  }
  qz.addEventListener('click', (e) => {
    const o = e.target.closest('.qo'); if (o && !o.disabled) return answer(o.dataset.k);
    if (e.target.id === 'qnext') { i++; if (i < round.length) show(); else end(); }
  });
  fetch('/data/promesse.json').then((r) => r.json()).then((d) => { P = d.promesse; start(); })
    .catch(() => { qz.innerHTML = '<p class="empty">Non è stato possibile caricare il quiz. Ricarica la pagina.</p>'; });
}


// ---------- newsletter: iscrizione e cancellazione ----------
const nf = document.querySelector('form.nlpage');
if (nf) {
  const q = new URLSearchParams(location.search), e = q.get('e'), t = q.get('t');
  if (e && t) {
    const box = document.getElementById('unsub'); box.hidden = false;
    box.innerHTML = `<b>Cancellazione</b><span>Vuoi smettere di ricevere la newsletter all'indirizzo ${esc(e)}?</span><button class="send" type="button" id="unsubgo">Cancellami</button><p class="msg" role="status"></p>`;
    document.getElementById('unsubgo').onclick = async () => {
      const m = box.querySelector('.msg');
      try { await post('/api/unsubscribe', { email: e, token: t }); m.textContent = 'Fatto: non riceverai più la newsletter.'; document.getElementById('unsubgo').disabled = true; }
      catch (err) { m.textContent = 'Non riuscito: ' + err.message; }
    };
  }
  nf.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const msg = nf.querySelector('.msg'), btn = nf.querySelector('button[type=submit]');
    if (!nf.elements.consent.checked) { msg.textContent = 'Serve il consenso per iscriverti.'; return; }
    btn.disabled = true; msg.textContent = 'Iscrizione…';
    try { await post('/api/subscribe', { email: val(nf, 'email'), consent: true, source: 'pagina', website: val(nf, 'website') }); nf.reset(); msg.textContent = 'Iscrizione registrata: riceverai la newsletter dalla prima uscita.'; }
    catch (err) { msg.textContent = 'Non riuscito: ' + err.message; }
    btn.disabled = false;
  });
}

// ---------- statistiche anonime ----------
const slug = (document.body.className.match(/pg-([a-z]+)/) || [])[1];
if (slug && navigator.doNotTrack !== '1') {
  let r = ''; try { r = document.referrer ? new URL(document.referrer).hostname : ''; } catch {}
  fetch('/api/hit', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ p: 'page:' + slug, r }), keepalive: true }).catch(() => {});
}
})();
