# Nobatino 2.35.0 — Subscription customer limits

## Plan limits
- پایه: 20 unique customers per salon
- حرفه‌ای: 50 unique customers per salon
- سازمانی: unlimited (`max_customers = NULL`)

Customers are counted per salon, not globally. A platform customer is added to a salon's count on their first booking request for that salon. Existing customers can book again without consuming another slot. Cancelled/rejected booking history does not release the relationship.

## Upgrade
1. Stop the currently running Nobatino server.
2. Extract this ZIP over the existing project. Preserve `.env`.
3. Run `npm run db:init` once to add the quota column and `salon_customers` table and backfill earlier booking history.
4. Run `npm run check` and `npm test`.
5. Start the app with `$env:PORT="3001"; npm run dev` (or your desired port).

Do not run `npm run db:seed` for this upgrade; it is not required and can reset demo-account credentials.

## Behavior
- The booking API enforces the cap inside a transaction and locks the salon row to prevent concurrent first-time bookings from exceeding it.
- The manager subscription page shows current customers, plan limit and remaining slots.
- The platform owner can edit per-plan customer limits in Owner → Plan Configuration. Empty limit means unlimited.

Automated validation: `npm run check` and `npm test` (125 tests). Live verification on the user's Windows/PostgreSQL instance is still required.
