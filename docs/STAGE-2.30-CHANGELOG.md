# Stage 2.30 — Full-width booking and professional live recap

## Booking experience
- Expanded the public booking shell to use nearly the full desktop viewport width.
- Dedicated the service-selection step to a wider main workspace plus a redesigned live summary rail.
- Arranged service cards in three columns on standard desktop and four columns on extra-wide displays; tablet uses two columns and mobile remains single-column.
- Reorganized search and category filters into a clear shared toolbar.
- Kept service cards focused on service name, displayed price, and duration.
- Rebuilt the reservation summary with salon/stylist context, service count, estimated duration, itemized service pricing, a prominent total, and selected appointment time.
- Clarified that pre-stylist values are base tariffs and the final amount is confirmed after stylist selection.

## Technical
- Added `client/css/booking-wide-2.30.css`.
- Added a step-specific state class in the booking controller; booking logic and database APIs are unchanged.
- Updated service worker shell cache to v14.
- No database migration required.

## Verification
- Run `npm run check` and `npm test`.
- Render the actual booking flow at desktop, tablet and mobile viewport sizes.
- Live booking/API actions still require testing against the user's local database.
