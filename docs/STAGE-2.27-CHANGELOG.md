# Stage 2.27 — Carbon Blue & Jade Glass / Integrated Barber Registration

## Employee registration
- Salon managers can now create a barber login and employee profile in one form.
- User and employee records are inserted in one PostgreSQL transaction; a partial account cannot be left behind.
- The form collects full name, username, phone, optional email, initial password, branch, display name, and optional bio.
- Phone normalization supports Persian and Arabic numerals.
- Duplicate username, email, and phone constraints return actionable Persian messages.
- The previous `userId` attach flow remains supported for pre-existing barber accounts.
- Employee management authorization now supports salon managers with the complete employee permission set, not just the salon owner.

## Visual system
- Introduced a shared Carbon Blue × Jade Green dark-glass visual system for manager, barber, customer, and owner dashboards.
- Reworked dashboard glass surfaces, metric cards, navigation, buttons, forms, tables, appointment cards, and hover/focus states.
- Added a dedicated team registration and roster layout.
- Updated browser theme color and service-worker cache version.

## Verification
- Syntax checks and existing automated tests are run at release time.
- Live PostgreSQL integration and real-browser account login require verification in the deployment environment.
