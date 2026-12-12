BEGIN;

CREATE TABLE IF NOT EXISTS fvsb_workspaces (
  id text PRIMARY KEY CHECK (id = 'bualuang'),
  revision uuid NOT NULL,
  state jsonb NOT NULL CHECK (jsonb_typeof(state) = 'object'),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS fvsb_grants (
  login text PRIMARY KEY,
  role text NOT NULL CHECK (role IN ('viewer', 'coordinator')),
  personal boolean NOT NULL DEFAULT false,
  medical boolean NOT NULL DEFAULT false,
  finance boolean NOT NULL DEFAULT false
);

CREATE TABLE IF NOT EXISTS fvsb_events (
  id uuid PRIMARY KEY,
  actor text NOT NULL,
  action text NOT NULL,
  category text NOT NULL CHECK (category IN ('general','personal','medical','finance')),
  entity_id text,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS fvsb_events_time ON fvsb_events (created_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS fvsb_document_files (
  document_id uuid PRIMARY KEY,
  mime text NOT NULL CHECK (mime IN ('application/pdf','image/png','image/jpeg')),
  filename text NOT NULL,
  sealed text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

COMMIT;
