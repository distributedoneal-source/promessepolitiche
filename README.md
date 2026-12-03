# Promesse Politiche

Le promesse dei politici italiani seguite come una pipeline di vendita: dalla parola alla legge, fase per fase, con fonti, tempi ed effetti. E le proposte di riforma dei cittadini.

**Versione 0.5** — 28 promesse (13 del governo, 3 per ciascun leader di FdI, Lega, FI, PD, M5S), backend con Postgres, accesso con wallet Solana.

Novità 0.5: tema per ogni promessa (filtro e pagella per tema), "Gli effetti, in numeri", newsletter con iscrizione e cancellazione, pagine Manifesto, Correzioni (`data/correzioni.json`) e Newsletter.

Novità 0.4: 8 nuove promesse verificate; pagine per ogni pubblico (`/guida/`, `/quiz/`, `/stampa/`, `/politici/`, `/organizzazioni/`, `/privacy/`); dati aperti in CSV e JSON (`/dati/`); un feed RSS per ogni promessa (`/feed/<id>.xml`); diritto di replica per politici e uffici stampa; modulo contatti per redazioni, scuole e organizzazioni; materiali di marketing pronti in `marketing/` (da non pubblicare senza via libera).

Novità 0.3: "Cosa è cambiato" con feed RSS, segnalazioni di errori senza wallet, widget da incorporare (`/embed/<id>/`), pannello per i moderatori con statistiche anonime, sitemap e robots.

## Cosa c'è

| Parte | Dove |
|---|---|
| Dati delle promesse (unica fonte di verità) | `data/promesse.json` |
| Sito (HTML, CSS, JS senza dipendenze) | `public/` |
| API (Netlify Functions) | `netlify/functions/api.mjs` → logica in `netlify/lib/core.mjs` |
| Schema del database | `db/schema.sql` (creato in automatico alla prima chiamata) |
| Build: validazione dati, pagine di condivisione, immagini di anteprima | `scripts/build.mjs` |
| Test | `tests/api.test.mjs` |
| Pagine editoriali (impaginate dalla build) | `pages/*.html` → `public/<nome>/` |
| Materiali di marketing | `marketing/` (`npm run marketing` rigenera immagini e calendario) |

### Funzioni del sito
- **Board** a sei fasi con ricerca (tasto `/`), filtri per corsia, partito e promesse ferme, ordinamento. I filtri finiscono nell'indirizzo, quindi una vista filtrata si può condividere.
- **Macchina del tempo**: uno slider (e il tasto ▶) mostra la board a qualsiasi data della legislatura.
- **Pagella per corsia**: governo e partiti, con la distribuzione per fase. Una riga filtra la board.
- **Scheda** di ogni promessa: frecce ‹ › (anche da tastiera), sostegno, condivisione. Ogni promessa ha una pagina `/p/<id>/` con anteprima per WhatsApp, Telegram e X.
- **Proposte dei cittadini**: invio con wallet, moderazione, fasi (pubblicata → adottata → depositata → approvata), sostegni.

### Wallet
- Phantom, Solflare, Backpack o qualsiasi wallet Solana nel browser. Da telefono, il sito si apre nel browser interno di Phantom o Solflare.
- L'accesso è la firma di un messaggio (gratis, nessuna transazione). Il server verifica la firma ed25519 e crea un cookie di sessione firmato (30 giorni, HttpOnly).
- Un wallet vale un sostegno per promessa o proposta. L'API pubblica solo i totali.
- Nessun dato on-chain e nessun SOL necessario.

## Mettere online su Netlify

1. **GitHub**: crea un repository vuoto e carica questa cartella.
   ```
   git init -b main && git add . && git commit -m "Promesse Politiche 0.2"
   git remote add origin https://github.com/<utente>/promesse-politiche.git
   git push -u origin main
   ```
2. **Netlify**: *Add new site → Import an existing project →* scegli il repository. Le impostazioni di build sono già in `netlify.toml`.
3. **Database Postgres**: una qualsiasi delle due strade.
   - Netlify DB (Neon) dal pannello del sito: crea la variabile `NETLIFY_DATABASE_URL` da sola.
   - Oppure un database su [Neon](https://neon.tech) o Supabase: copia la stringa di connessione nella variabile `DATABASE_URL`.
4. **Variabili d'ambiente** (*Site configuration → Environment variables*):
   - `SESSION_SECRET`: almeno 32 caratteri casuali (`openssl rand -hex 32`).
   - `ADMIN_WALLETS`: indirizzi Solana dei moderatori, separati da virgola.
5. Rilancia il deploy e apri `https://<sito>/api/health`: deve rispondere `{"ok":true}`.

Il sito si legge anche se il database non è configurato: sostegni e proposte restano nascosti finché l'API non risponde.

## Sviluppo in locale

```
npm install
npm run build          # valida i dati e genera pagine e immagini
npm run dev            # http://localhost:8888, database in memoria
DATABASE_URL=postgres://... ADMIN_WALLETS=<tuo indirizzo> npm run dev   # con Postgres vero
npm test               # build + test dell'API
```

## Aggiungere o aggiornare una promessa

Modifica `data/promesse.json` e lancia `npm run validate`. Regole:
- ogni evento ha una fonte (`ev: [data, testo, indice fonte, fase?]`); gli eventi con fase spostano la promessa sulla board;
- l'ultimo evento con fase deve coincidere con `stage`;
- `act` è la data dell'ultimo atto formale: oltre 180 giorni senza atti, la promessa è segnata come ferma;
- le fonti sono `A` (primaria) o `B` (giornalistica); i link devono essere `https://`.

## API

| Metodo | Percorso | Note |
|---|---|---|
| GET | `/api/health` | |
| GET | `/api/auth/nonce?wallet=` | messaggio da firmare, valido 10 minuti, monouso |
| POST | `/api/auth/verify` | `{wallet, message, signature}` (firma in base58) |
| POST | `/api/auth/logout` | |
| GET | `/api/me` | `{wallet, isAdmin}` |
| GET / POST | `/api/supports` | totali e i tuoi; `{type:'promise'\|'proposal', id, on}` |
| GET / POST | `/api/proposals` | pubblicate; invio (max 3 al giorno per wallet) |
| GET | `/api/proposals/mine` | |
| POST | `/api/reports` | segnalazione di errore o fonte, wallet facoltativo, max 5 al giorno per connessione |
| GET / POST | `/api/replies` | repliche pubblicate; invio di una replica (email per la verifica, mai pubblicata) |
| POST | `/api/contact` | richiesta di contatto con consenso |
| POST | `/api/subscribe`, `/api/unsubscribe` | newsletter: iscrizione con consenso, cancellazione con link firmato |
| POST | `/api/hit` | contatore di visite aggregato (pagina e giorno), nessun dato personale |
| GET / POST | `/api/admin/queue`, `/moderate`, `/stage`, `/reports`, `/report`, `/replies`, `/reply`, `/contacts`, `/contact`, `/subscribers.csv`, `/stats` | solo `ADMIN_WALLETS` |

Le richieste che modificano dati devono arrivare dal sito stesso (controllo dell'origine + cookie SameSite).
