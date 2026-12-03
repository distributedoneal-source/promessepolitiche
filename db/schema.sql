-- Promesse Politiche — schema Postgres (idempotente: si può rieseguire)

CREATE TABLE IF NOT EXISTS auth_nonces (
  nonce       TEXT PRIMARY KEY,
  wallet      TEXT NOT NULL,
  message     TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  used        BOOLEAN NOT NULL DEFAULT false
);

-- 1 wallet = 1 sostegno per promessa o proposta
CREATE TABLE IF NOT EXISTS supports (
  wallet      TEXT NOT NULL,
  target_type TEXT NOT NULL CHECK (target_type IN ('promise', 'proposal')),
  target_id   TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (wallet, target_type, target_id)
);

CREATE TABLE IF NOT EXISTS proposals (
  id             TEXT PRIMARY KEY,
  wallet         TEXT NOT NULL,
  title          TEXT NOT NULL,
  problem        TEXT NOT NULL,
  proposal       TEXT NOT NULL,
  theme          TEXT NOT NULL,
  level          TEXT NOT NULL,
  instrument     TEXT NOT NULL,
  source_url     TEXT,
  signature_name TEXT,
  status         TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'published', 'rejected')),
  stage          TEXT NOT NULL DEFAULT 'pubblicata' CHECK (stage IN ('pubblicata', 'adottata', 'depositata', 'approvata')),
  reject_reason  TEXT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  published_at   TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS proposals_status_idx ON proposals (status);
CREATE INDEX IF NOT EXISTS proposals_wallet_idx ON proposals (wallet);

-- Registro delle azioni di moderazione (chi ha fatto cosa e quando)
CREATE TABLE IF NOT EXISTS audit_log (
  id      BIGSERIAL PRIMARY KEY,
  at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  actor   TEXT NOT NULL,
  action  TEXT NOT NULL,
  target  TEXT NOT NULL,
  data    JSONB
);

-- Segnalazioni di errori o fonti (anche senza wallet). L'IP non viene salvato: solo un'impronta giornaliera per limitare lo spam.
CREATE TABLE IF NOT EXISTS reports (
  id          TEXT PRIMARY KEY,
  promise_id  TEXT NOT NULL,
  kind        TEXT NOT NULL CHECK (kind IN ('errore', 'fonte', 'aggiornamento', 'altro')),
  body        TEXT NOT NULL,
  source_url  TEXT,
  wallet      TEXT,
  ip_day_hash TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved', 'dismissed')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS reports_status_idx ON reports (status);

-- Statistiche aggregate: solo contatori per giorno, nessun dato sulla persona, nessun cookie.
CREATE TABLE IF NOT EXISTS page_views (
  day  TEXT NOT NULL, -- YYYY-MM-DD, ora di Roma
  path TEXT NOT NULL,
  n    INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, path)
);
CREATE TABLE IF NOT EXISTS referrers (
  day    TEXT NOT NULL,
  domain TEXT NOT NULL,
  n      INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, domain)
);

-- Diritto di replica: politici e uffici stampa possono rispondere a una scheda.
-- Il contatto serve solo alla redazione per verificare l'identità e non viene mai pubblicato.
CREATE TABLE IF NOT EXISTS replies (
  id           TEXT PRIMARY KEY,
  promise_id   TEXT NOT NULL,
  author_name  TEXT NOT NULL,
  author_role  TEXT NOT NULL,
  body         TEXT NOT NULL,
  source_url   TEXT,
  contact      TEXT NOT NULL,
  ip_day_hash  TEXT NOT NULL,
  status       TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'published', 'rejected')),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  published_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS replies_status_idx ON replies (status);

-- Richieste di contatto da redazioni, organizzazioni e scuole.
CREATE TABLE IF NOT EXISTS contacts (
  id          TEXT PRIMARY KEY,
  kind        TEXT NOT NULL CHECK (kind IN ('redazione', 'organizzazione', 'scuola', 'politica', 'altro')),
  name        TEXT NOT NULL,
  org         TEXT,
  email       TEXT NOT NULL,
  message     TEXT NOT NULL,
  ip_day_hash TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'done')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Newsletter settimanale: solo email e data del consenso. Ci si cancella con il link in ogni email.
CREATE TABLE IF NOT EXISTS subscribers (
  email       TEXT PRIMARY KEY,
  source      TEXT,
  ip_day_hash TEXT NOT NULL,
  consent_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- "Dalla stampa": titoli e link di testate affidabili collegati alle promesse (solo titolo, mai il testo).
CREATE TABLE IF NOT EXISTS news (
  url          TEXT PRIMARY KEY,
  title        TEXT NOT NULL,
  source       TEXT NOT NULL,
  published_at TIMESTAMPTZ NOT NULL,
  fetched_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  promises     TEXT NOT NULL DEFAULT '',
  hidden       BOOLEAN NOT NULL DEFAULT false
);
CREATE INDEX IF NOT EXISTS news_pub_idx ON news (published_at DESC);
