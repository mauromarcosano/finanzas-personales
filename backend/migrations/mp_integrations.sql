-- Migración idempotente: Integración Mercado Pago OAuth 2.0
-- Compatible con PostgreSQL (Neon / Supabase) y esquema multi-usuario por user_id

CREATE TABLE IF NOT EXISTS mp_integrations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id INTEGER UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  mp_user_id BIGINT NOT NULL,
  mp_nickname TEXT,
  mp_email TEXT,
  access_token TEXT NOT NULL,
  refresh_token TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  last_sync_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS mp_oauth_states (
  state VARCHAR(64) PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_verifier TEXT,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE gastos ADD COLUMN IF NOT EXISTS external_id TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_gastos_external_id ON gastos(external_id);
ALTER TABLE gastos ADD COLUMN IF NOT EXISTS origen VARCHAR(30) DEFAULT 'manual';
