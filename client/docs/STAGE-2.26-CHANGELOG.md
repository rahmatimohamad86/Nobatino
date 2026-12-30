# Stage 2.26.0 — Luxe dashboard redesign

## Scope
- Added a larger, clearer design system for customer, salon manager, barber, and platform owner dashboards.
- Expanded dashboard canvas, welcome panels, navigation controls, metrics, forms, lists, and tables.
- Added responsive tablet/mobile layouts and reduced-motion support.
- Enlarged the public booking landing experience.
- Fixed the one-gender-card layout used when a signed-in customer's profile filters out the other salon category. The remaining category now takes the full card row instead of occupying half of a two-column grid.

## Files
- `client/css/dashboard-luxe.css`
- `client/css/landing-luxe.css`
- Dashboard HTML files load the shared dashboard layer last.
- `client/index.html` loads the landing layer after the base app styles.

## Scope limitations
- This stage changes presentation only. No booking, account, payment, or database behavior is changed.
- Visual browser QA should be repeated in the local Windows environment after replacing files and hard-refreshing.
