# Local Fullstack Setup Plan

## Summary
Remove all AI Studio artifacts and auto-seeding logic, then configure a production-ready local development environment with explicit SQLite migrations, verified API contract alignment, and end-to-end integration tests.

## Key Changes

### 1. Remove AI Studio Artifacts & Seed Data
- Delete `.aistudio/` directory completely
- Remove `seedInitialData()` function and all related seeding logic from `server.ts` (lines 199–379)
- Remove `metadata.json` (AI Studio config file)

### 2. Clean Backend Startup & Configuration
- Modify `server.ts` to skip auto-seeding: remove call to `seedInitialData()` at line 2003
- Add explicit DB initialization check: if `foliovault.db` doesn't exist, create it with schema only (no data)
- Standardize port configuration: use `process.env.PORT || 3000`
- Update `package.json` scripts:
  - `dev`: `tsx server.ts` → `node server.js` (for faster cold starts)
  - `build`: add `tsc --build` to compile TypeScript
  - `start`: `node server.js` (production entry point)

### 3. Add SQLite Migration Tooling
- Create `migrations/` directory with `001-initial-schema.ts` containing the exact DDL from `server.ts` lines 24–119
- Add `migrate.ts` script to apply pending migrations using `better-sqlite3`
- Update `server.ts` to run migrations on startup before Express app initialization

### 4. Verify & Align API Contract
- Confirm all 28 frontend API endpoints in `src/lib/api.ts` are correctly implemented in `server.ts`
- Add validation middleware to ensure request bodies match expected shapes
- Add consistent error handling: all endpoints return `{ error: string }` on failure

### 5. Integration Test Suite
- Create `tests/integration/` directory
- Implement `test-api-contract.test.ts` using Jest + Supertest to verify:
  - All GET endpoints return 200 with correct response shape
  - All POST/PATCH/DELETE endpoints handle valid/invalid payloads correctly
  - Database state changes persist and reflect in subsequent GETs
- Add `test-frontend-communication.test.ts` using Playwright to launch local server and test actual browser ↔ API flow

## Test Plan
1. Run `npm run migrate` to initialize empty DB
2. Start server with `npm run dev`
3. Verify frontend loads with no errors and empty data grids
4. Run `npm test` to execute integration suite
5. Confirm all tests pass and coverage ≥95% for critical paths

## Assumptions
- User has Node.js 20+ and Bun installed
- No existing production data needs preservation — this is a clean local setup
- Frontend API client (`api.ts`) is the single source of truth for backend contract