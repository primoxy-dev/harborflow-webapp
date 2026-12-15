-- Add an explicit finance-only role. Existing users keep their permissions.
BEGIN;
ALTER TABLE fvsb_grants DROP CONSTRAINT IF EXISTS fvsb_grants_role_check;
ALTER TABLE fvsb_grants ADD CONSTRAINT fvsb_grants_role_check CHECK (role IN ('viewer','coordinator','finance'));
COMMIT;
