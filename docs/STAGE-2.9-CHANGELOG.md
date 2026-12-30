# Stage 2.9 — Subscription management API

## Implemented
- Added `/api/subscriptions/plans` public catalogue with active plans, active 3/6/9/12-month prices, and global percentage increase.
- Added salon-scoped subscription status and payment history endpoint.
- Added one-time trial activation using the configured `subscription_trial_days` setting (defaults to 7); the salon row is locked to prevent duplicate trial activation.
- Added subscription checkout order creation. It creates a `pending` subscription and a separate `subscription_payments` row; it never marks a payment paid without gateway verification.
- Added owner-only configuration endpoints to inspect plan prices and update term prices/activation and global percentage increase.
- Added audit log entries for trial activation, checkout creation, and price configuration changes.
- Registered the route and added it to syntax checks.

## API
- `GET /api/subscriptions/plans`
- `GET /api/subscriptions/salons/:salonId`
- `POST /api/subscriptions/salons/:salonId/trial`
- `POST /api/subscriptions/salons/:salonId/checkout` — `{ "planId": "UUID", "termMonths": 3|6|9|12 }`
- `GET /api/subscriptions/owner/config` — owner only
- `PATCH /api/subscriptions/owner/config` — owner only; accepts `increasePercent` and/or `prices[]`

## Not included yet
- ZarinPal request/verify/callback and payment settlement.
- Owner dashboard and salon subscription UI.
- Automatic expiry job, renewal reminders, refunds, and subscription enforcement middleware on employee/branch creation.
- Live PostgreSQL integration tests.

## Validation
- `npm run check` passed.
- `npm test` passed (7/7).
- ZIP integrity check passed after packaging.

## Stage 2.10 — ZarinPal subscription gateway
- Added authenticated `POST /api/subscriptions/payments/:paymentId/request` to create a ZarinPal payment request for an existing pending subscription payment.
- Added public `GET /api/subscriptions/zarinpal/callback` to handle the return URL and verify the exact stored Rial amount with ZarinPal before marking the payment paid.
- Activates the related subscription only after successful gateway verification; paid callback retries are idempotent.
- Stores gateway request/verification payloads, authority, reference ID, failure details, and an audit event.
- Supports sandbox/live API endpoints through `ZARINPAL_SANDBOX` and `ZARINPAL_MERCHANT_ID` environment variables. No merchant secret is embedded in source.
- Subscription payments remain separate from appointment payments.

### Gateway configuration
Set `ZARINPAL_MERCHANT_ID` to the merchant ID from the ZarinPal account and `ZARINPAL_SANDBOX=true` for sandbox testing (`false` for live). `APP_ORIGIN` must be the public HTTPS origin registered/accepted for the callback in a deployed environment.

### Not included yet
- Salon-facing UI for selecting a plan, starting checkout, and displaying payment status.
- Owner dashboard UI for subscription plans and pricing.
- Scheduled expiry processing, renewal reminders, refunds, and subscription feature enforcement.
- Live end-to-end gateway and PostgreSQL integration tests. A successful syntax/unit test does not mean a live merchant payment has been exercised.
