# Stage 2.28 — Readable Carbon/Jade Dashboards & Booking Experience

## Visual updates
- Increased dashboard typography by one readable step across manager, barber, owner, and customer roles.
- Recolored management metric cards and action surfaces with coordinated carbon-blue, jade, and cyan glass surfaces.
- Rebuilt the customer account dashboard with a distinct illuminated hero, color-coded summary cards, richer booking cards, clearer profile identity, and high-contrast controls.
- Redesigned the booking storefront and journey: gender selection, progress stepper, salon/branch cards, service selection, barber selection, calendar, time slots, final customer form, and booking summary.
- Preserved existing labels, fields, selectors, data attributes, scripts, and booking logic.
- Increased responsive typography and maintained one-column layouts for narrow screens.

## Assets and cache
- Added `client/css/nobatino-2.28-polish.css` as the final visual layer for the booking page and all dashboards.
- Updated HTML cache-busting references, package version, and service-worker shell cache to v12.

## Verification
- Run `npm run check` and `npm test` before release.
- Confirm live booking, authentication, and PostgreSQL operations in the deployment environment.
