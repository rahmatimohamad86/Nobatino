# Nobatino 2.34.0

## Visual experience
- Added a warm luxury design layer inspired by the supplied Nobatino visual reference: ivory, deep teal, jade and gold.
- Reworked the booking journey as an editorial step-by-step flow with a clear live summary, refined selection cards, and responsive layout.
- Expanded the customer account into a fuller dashboard with the next appointment spotlight, financial summary, recent payment activity, shortcuts, and appointment sections.
- Expanded the salon manager overview with six live operational metrics, today's schedule, monthly collection performance, and quick management shortcuts.
- Added a softly blurred salon-interior background asset for the booking and account hero panels.

## Manager overview API
- Added `GET /api/management/salons/:salonId/overview`, protected by the existing salon ownership/manager permission guard.
- Returns appointment counts, upcoming-week counts, completed-month counts, confirmed booking totals, paid amounts for the current month, and today's appointment details. Monthly totals are bounded to the current Tehran calendar month.

## Compatibility
- No database migration required.
- Existing `.env` and user data remain untouched.
- Service-worker cache bumped to v19 to refresh updated styles and assets.
