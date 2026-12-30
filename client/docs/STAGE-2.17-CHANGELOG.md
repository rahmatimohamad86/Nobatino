# Stage 2.17 — Customer payment UI and receipts

## Delivered
- Customer appointment list now displays total, successfully paid amount, pending amount, and remaining balance.
- Customer can start an online appointment payment for any positive amount up to the remaining balance (deposit or full payment).
- Payment initiation redirects to the verified payment URL returned by the server; gateway secrets and amount verification remain server-side.
- Customer can inspect payment history, gateway reference numbers, and print a receipt summary.
- `GET /api/appointments/mine` now includes payment aggregates and payment records for the authenticated customer's appointments.
- Appointment payment records remain separate from salon subscription payments.

## Validation
- `npm run check` passed.
- `npm test` passed: 10 tests.
- PostgreSQL integration, browser end-to-end, and live Zarinpal gateway tests were not run.

## Notes
- The payment amount input is in toman; the server converts it to rial for Zarinpal.
- The appointment's salon approval workflow is unchanged; successful payment does not automatically confirm an appointment.
