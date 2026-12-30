# Nobatino 2.34.0 — Public salon directory and city filters

- Published active salons with active branches are now listed even while the manager is still finishing staff/service assignments.
- Directory cards clearly distinguish salons ready for booking from salons whose employee/service setup is incomplete.
- The customer service catalogue falls back to the manager-entered suggested price range and labels it approximate when no barber-specific price is active yet. Such services remain non-bookable until at least one active barber assignment exists.
- Customer province and city filters now load the 31-province and local city JSON catalogues instead of deriving all options only from currently listed salons.
- A one-time `npm run locations:download` command fills the real-city catalogue (1,481 records, excluding 191 urban-zone records) from the 1404 dataset.
- Existing salon, branch, appointment and customer data are unchanged.
