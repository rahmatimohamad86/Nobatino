# Nobatino 2.31.0 — Manager and barber workflow

## Completed
- Salon managers can create a new barber user account from the employees area.
- The account and employee profile are created in one PostgreSQL transaction and immediately linked to the selected active branch.
- The barber's initial working hours are created (09:00–19:00, Friday off); managers can edit the hours later.
- Login identifier returned to the manager is the normalized mobile number.
- Duplicate phone/email registration returns a conflict response instead of an opaque server error.
- Optional display name can be left blank; the full name is used as the salon display name.
- Managers can create and edit salon services with editable suggested starting price ranges and durations.
- Managers can assign services to each barber and configure fixed, approximate-range, or consultation pricing for that barber.
- Barbers can independently update prices for services assigned to their own employee profile.
- Existing custom barber prices are preserved when the manager re-saves an assignment without explicitly changing its price mode.
- Barber dashboard now shows the associated salon, branch, province, city, address, phone, and salon type.
- Public customer directory continues to expose only published active salons, active branches, active assigned employees, and services with valid pricing configuration.

## Database
- No schema change in this stage; `db:init` is not required for upgrading from 2.30.0.
- Do not run `db:seed` during a normal upgrade; it resets demo credentials/data.

## Verification
- `npm run check`: passed.
- `npm test`: 91 tests passed.
- Live Windows PostgreSQL and browser flow must still be verified on the user's machine.
