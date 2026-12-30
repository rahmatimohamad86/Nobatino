# Stage 2.32.0 — Customer account payment dashboard

## Customer dashboard
- Reorganized the customer account into a payment-aware dashboard with a compact profile header, booking CTA, financial summary cards, search, and payment filters.
- Separated fully settled appointments, unpaid appointments, partially paid appointments, and payments awaiting ZarinPal verification.
- Appointment cards now show salon, branch, employee, date/time, services, appointment status, payment status, successful amount, pending gateway amount, remaining balance, and payment progress.
- Preserved invoice viewing/printing, payment retry/reuse, remaining-balance payment, cancellation, login, registration, and role-based redirection.
- Added a clearer, print-optimized invoice layout with customer, salon, branch, employee, service lines, payment history, and remaining amount.

## Payment classification
- Added a server-side payment summary classifier. It treats a payment as settled only when successful payments cover the appointment total; pending gateway transfers remain unconfirmed and are not counted as successful payments.
- Exposes `paymentState`, `outstandingToman`, and `paidPercent` in `/api/appointments/mine`, while preserving the existing `remainingToman` behavior used by payment requests.
- Added focused tests for fully paid, pending, partial, unpaid, and defensive amount handling.

## Database
- No database migration required.
