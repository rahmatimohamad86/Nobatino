
## 2.27.0 — Service catalogue and editable pricing modes

- Added an editable starter catalogue for male barbershops and female beauty salons, grouped by service category.
- Suggested price ranges are illustrative Toman estimates, not guaranteed market prices. Salon managers can import the catalogue into their own salon.
- Salon managers maintain service names, categories, assignment and default duration. Barber accounts own the final pricing mode and amount.
- Barber pricing supports: fixed price, approximate `from/to` range, and price after consultation.
- Newly assigned catalogue services inherit the suggested range as an approximate starting point. Existing barber-specific prices are not overwritten when the manager edits assignments or duration.
- Public customer catalogue labels approximate prices with “قیمت‌ها تقریبی هستند”; services priced by consultation are shown as “قیمت پس از مشاوره اعلام می‌شود”.
- After an approximate/consultation booking is confirmed, the barber can submit the final quote. The customer must confirm or reject it before the final price is used for payment/completion.
- Public catalogue no longer counts employees whose branch is inactive. Aggregate pricing distinguishes approximate ranges from differences between barber prices.
- Updated automated tests to reflect the three pricing modes and service assignment policy.

## Verification
- `npm run check`: pass.
- `npm test`: 69 tests pass.
- PostgreSQL integration and real-browser verification must still be performed in the user's Windows environment.
