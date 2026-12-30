# Stage 2.18 — Notification foundation

- Added a PostgreSQL notification outbox for SMS events with queued/sent/failed/cancelled states, attempt count, schedule, provider reference and error tracking.
- Added per-salon notification template settings for booking received/confirmed/cancelled, reminders and payment received.
- New booking requests enqueue a `booking_received` SMS record in the same database transaction as the appointment, so a failed booking cannot leave an orphan notification.
- Added authenticated API to inspect the salon outbox and update event templates; changes are audit logged.
- Added template rendering and Persian/Arabic digit phone normalization utilities with automated tests.

## Important delivery limitation
This stage creates and tracks notifications but does not send SMS. No SMS provider credentials or provider-specific API contract were supplied. The API explicitly reports whether provider environment variables are present; a real provider adapter, delivery worker, webhook/status reconciliation, and live SMS test remain required. Do not mark queued records as sent without provider confirmation.

## Verification
Run `npm run check` and `npm test`. PostgreSQL integration and live provider delivery are not verified in this environment.
