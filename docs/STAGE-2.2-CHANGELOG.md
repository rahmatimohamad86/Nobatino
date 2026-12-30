# Stage 2.2 — Salon and Branch Management API

## Implemented
- Added authenticated management API under `/api/management`.
- Added salon listing and creation for the authenticated salon owner.
- Added salon profile editing and activation/deactivation.
- Added branch listing, creation, editing, and activation/deactivation.
- Enforced ownership checks on every salon and branch operation; branch operations are scoped to the requested salon.
- Added Zod request validation and audit-log entries for management mutations.
- Preserved soft deactivation rather than deleting business records.

## Routes
- `GET /api/management/salons`
- `POST /api/management/salons`
- `PATCH /api/management/salons/:salonId`
- `PATCH /api/management/salons/:salonId/status`
- `GET /api/management/salons/:salonId/branches`
- `POST /api/management/salons/:salonId/branches`
- `PATCH /api/management/salons/:salonId/branches/:branchId`
- `PATCH /api/management/salons/:salonId/branches/:branchId/status`

## Verification
- `npm run check`: passed.
- `npm test`: 7 tests passed.
- Live PostgreSQL integration and browser-level management UI tests remain pending.

## Scope note
This stage adds the backend API. A dedicated salon-manager membership/invitation workflow and management dashboard UI are not yet implemented. Access is currently limited to salons whose `owner_user_id` matches the authenticated account.
