# Nobatino 2.36.0 — Recipient-aware bookings and Ice Blue × Coffee Brown glass UI

## Booking recipient
- The final booking step clearly identifies the appointment recipient and includes their name and phone number on the confirmation receipt.
- Signed-in customers get their own account name and phone prefilled. For a self-booking, the API also reads the canonical name and phone from the authenticated account before creating the appointment.
- Customers can choose “رزرو برای شخص دیگری” and enter the actual recipient's details. Such a booking keeps the recipient's name and phone on the appointment record but is deliberately not attached to the booker's account.
- Booking notifications are sent to the persisted recipient's phone number. Third-party recipient details are not saved as the device's default contact for future reservations.

## Visual system
- Added a shared Glassmorphism palette using ice blue, frosted white and coffee brown.
- Applied the theme to the public booking flow, customer account, salon manager, barber and platform owner pages.
- Updated the PWA shell cache to v20 so installed clients load the new stylesheet.

## Database and validation
- No database migration is required. This update uses the existing `customer_name`, `customer_phone` and `customer_user_id` appointment fields.
- JavaScript syntax checks and the automated test suite should be run after extracting the update.
- Live booking and visual verification still require the user's configured PostgreSQL environment.
