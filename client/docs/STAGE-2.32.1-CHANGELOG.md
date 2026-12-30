# Nobatino 2.32.1 — Session role refresh

## Fix

- JWT is used as an account identifier; role and active status are reloaded from PostgreSQL for each API request.
- Prevents stale session role claims from incorrectly denying an active `salon_manager`.
- Auth middleware is scoped to `/api` requests; health check remains public and static assets do not trigger database lookups.

## Database

- No schema changes. No `db:init` or `db:seed` required.
- Existing sessions should work after the server restarts, without changing passwords or resetting seed data.
