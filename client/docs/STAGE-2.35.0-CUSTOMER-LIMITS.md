# Stage 2.35.0 — Subscription customer limits

- Base plan: up to 20 unique customer accounts per salon.
- Professional plan: up to 50 unique customer accounts per salon.
- Organizational plan: unlimited customers (`max_customers = NULL`).
- A customer is counted once per salon after their first successful booking request.
- Cancelled or rejected appointments do not release a customer slot; historical customer relationships remain.
- Existing appointment customer relationships are backfilled into `salon_customers` during `npm run db:init`.
- The booking API locks the salon row and enforces quota in the same transaction to prevent concurrent overbooking of the customer allowance.
- Managers can see current usage under Subscription and Renewal. Platform owners can adjust plan limits under Owner → Plan Configuration.
- Customer registration stays global; the quota is applied when a registered customer first requests an appointment at a specific salon, because one customer account may use multiple salons.

Migration is idempotent. No demo seed is needed.
