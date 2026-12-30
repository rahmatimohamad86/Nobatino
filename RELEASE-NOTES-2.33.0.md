# Nobatino 2.33.0

## Branding and invoices
- Replaced the previous placeholder icon with a new custom vector Nobatino mark in the shared `/assets/logo.svg` asset.
- Reused the logo in the main site, customer, manager, barber and owner headers, the post-payment result pages, and printable customer receipts.
- Added a branded live pro-forma to the booking summary, including selected services, duration, final amount/adjustment, and a print action. The estimate is explicitly labelled as non-final.
- Upgraded the customer receipt heading and print layout.

## Subscription payment authorization
- Fixed a permissions mismatch: the subscription routes previously allowed `salon_manager` at the role layer but only checked `salons.owner_user_id`, which blocked delegated managers from viewing subscriptions, starting a trial, creating checkout orders, or requesting the ZarinPal payment.
- Subscription billing now permits the salon owner, the platform owner, or a delegated salon manager with the explicit `finance.manage` permission. The same check is applied to payment requests.
- Added targeted unit tests for owner access, delegated billing permission, denial without permission, platform owner access, and transaction row locking.

## Notes
- No database migration is required.
- Keep the existing `.env` file and merchant settings.
- ZarinPal callbacks still require the appropriate public HTTPS domain in production; sandbox/local development remains separate.
