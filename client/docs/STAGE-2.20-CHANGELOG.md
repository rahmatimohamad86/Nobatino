# Stage 2.20 — Notification scheduling and delivery

- Added a separate notification worker (`npm run notifications:worker`) so SMS delivery does not block booking APIs.
- Added reminder scheduling for confirmed appointments within `BOOKING_REMINDER_HOURS` (default 24), with a per-appointment marker to prevent duplicate reminder creation.
- Added outbox claim/lock behavior using PostgreSQL `FOR UPDATE SKIP LOCKED`, delivery state transitions, provider reference capture, bounded retries and recovery of stale processing rows.
- Added event notifications for appointment confirmation, customer cancellation, and verified appointment payment.
- Added a generic HTTP SMS adapter: POST JSON `{ "to": "...", "message": "..." }` with `Authorization: Bearer <token>`. Provider response may return `messageId`, `id`, or `reference`.
- Provider configuration is optional. Without both `SMS_PROVIDER_URL` and `SMS_PROVIDER_TOKEN`, reminders can be queued but no SMS is sent.
- Run `npm run db:init` after updating to apply the outbox status and appointment reminder schema changes. Start the worker as a separate supervised process.

## Operational notes

The HTTP contract is generic and must be checked against the selected SMS vendor before production use. Configure HTTPS in production. The worker retries failed requests up to `SMS_MAX_ATTEMPTS` (default 5), with exponential backoff capped at six hours. A provider timeout after it has accepted a message can still lead to a duplicate on retry; exactly-once SMS delivery cannot be guaranteed by this generic adapter.
