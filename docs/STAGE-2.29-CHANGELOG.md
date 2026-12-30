# Stage 2.29 — Reservation Showcase

## Visual experience
- Rebuilt the booking landing hero as a premium, two-column carbon-blue and jade glass showcase with floating glass controls, luminous orbital rings, and clearer reservation value cues.
- Enhanced salon and branch selection cards with layered glass, depth, and stronger selected states.
- Elevated the five-step reservation navigation and booking workspace with more distinct visual hierarchy.
- Made service cards the visual focal point while keeping each service card limited to service name, price, and duration.
- Refined stylist selection, Jalali calendar, available time slots, booking recap, and primary action with tactile glass surfaces and luminous selected states.
- Upgraded the customer dashboard booking call-to-action to match the storefront.

## Technical
- No booking or database behavior changed; only the landing markup and presentation layer were updated.
- Added `client/css/booking-showcase-2.29.css` and linked it from the booking page and customer account page.
- Updated service-worker shell cache to v13 so the new visual layer is available after refresh.
- Updated package version to 2.29.0.

## Verification
- Run `npm run check` and `npm test`.
- Verify rendering at desktop and mobile widths. Live booking and database actions require verification against the user's environment.
