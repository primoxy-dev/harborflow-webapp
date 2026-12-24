CREATE TABLE IF NOT EXISTS fvsb_kantary_queue (
  seq bigserial PRIMARY KEY,
  revision uuid UNIQUE NOT NULL,
  payload jsonb NOT NULL,
  lease_until timestamptz,
  created_at timestamptz DEFAULT now() NOT NULL
);
