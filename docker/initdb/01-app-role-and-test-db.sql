-- Local development only (runs once, when the Docker volume is first created).
-- Production (Supabase) sets the app role's password by hand: docs/runbooks/migrations.md.

-- Runtime role used by the app (DATABASE_URL). Not a superuser, not a table owner,
-- cannot bypass RLS. The tenancy_hardening migration grants its table privileges.
CREATE ROLE cashflow_app LOGIN PASSWORD 'cashflow_app_dev_only';

-- Separate database for `npm run test:integration`, so tests never touch dev data.
CREATE DATABASE cashflow_test OWNER cashflow;
