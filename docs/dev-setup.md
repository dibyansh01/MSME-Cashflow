# Development Setup & Local Credentials

> **Notice:** This document is strictly for local development and CI testing environments. Never reuse these credentials in staging or production.

---

## 1. Local Environment Setup

1. **Start PostgreSQL via Docker:**
   ```bash
   docker compose up -d
   ```
   On first start (empty volume) `docker/initdb/` creates the app role `cashflow_app` (password `cashflow_app_dev_only`) and the `cashflow_test` database.

   **Already had a volume before P1-T4b?** The init script won't run again. Either recreate it (`docker compose down -v && docker compose up -d`, which erases local data), or run once, after step 4:
   ```bash
   docker compose exec db psql -U cashflow -d cashflow_dev \
     -c "ALTER ROLE cashflow_app LOGIN PASSWORD 'cashflow_app_dev_only';" \
     -c "CREATE DATABASE cashflow_test OWNER cashflow;"
   ```

2. **Configure Environment:**
   Copy the provided `.env.example` to `.env`:
   ```bash
   cp .env.example .env
   ```
   `DATABASE_URL` connects as `cashflow_app` (Row-Level Security applies); `MIGRATION_DATABASE_URL` connects as the owner `cashflow` and is used only by migrations and the seed.

3. **Install Dependencies & Generate Prisma Client:**
   ```bash
   npm install
   npx prisma generate
   ```

4. **Apply Migrations:**
   ```bash
   npx prisma migrate dev
   ```

5. **Seed Sample Data (Local Dev Only):**
   ```bash
   npm run db:seed
   ```

---

## 2. Seeded Local Demo Accounts

When seeded in a local development environment, the database creates the `Default Organization` (`org_default_001`) and associates the following test accounts with their respective organization memberships (Password: `password123` for all):

| Role | Email | Password | Organization | Purpose |
| :--- | :--- | :--- | :--- | :--- |
| **OWNER (Admin)** | `test@email.com` | `password123` | Default Org (`org_default_001`) | Full access to Executive Dashboard, Cash Flow Forecasting, and GST Leakage Audit |
| **ACCOUNTS** | `accounts@msme.com` | `password123` | Default Org (`org_default_001`) | Operational access to Billing, Payables Queue, and Vendor settlements |
| **SALES** | `sales@msme.com` | `password123` | Default Org (`org_default_001`) | Customer onboarding, invoice creation, and Collections Queue follow-ups |
| **COLLECTOR** | `collector@msme.com` | `password123` | Default Org (`org_default_001`) | Follow-up queue only (lands on `/followups`) |
| **VIEWER** | `viewer@msme.com` | `password123` | Default Org (`org_default_001`) | Read-only, e.g. the company's CA: sees and exports everything, changes nothing |

What each role can do: [docs/user-guide/roles.md](user-guide/roles.md).

---

## 3. Running Verification Suite

```bash
# Run unit and calculation test suite
npm test

# Run integration tests against the local cashflow_test database (real PostgreSQL + RLS).
# They apply migrations themselves and refuse any database whose name doesn't end in _test.
INTEGRATION_OWNER_URL="postgresql://cashflow:cashflow_dev_only@localhost:5432/cashflow_test?schema=public" \
INTEGRATION_APP_URL="postgresql://cashflow_app:cashflow_app_dev_only@localhost:5432/cashflow_test?schema=public" \
npm run test:integration

# Run TypeScript compilation check
npm run typecheck

# Run linter
npm run lint

# Check code formatting
npm run format:check

# Production build test
npm run build
```
