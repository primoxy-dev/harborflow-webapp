-- Keep appointment details only in the existing access-controlled workspace.
CREATE TABLE IF NOT EXISTS fvsb_medical_sheet_queue (
  year text PRIMARY KEY CHECK (year ~ '^20[0-9]{2}$'),
  revision uuid NOT NULL,
  lease_until timestamptz
);
