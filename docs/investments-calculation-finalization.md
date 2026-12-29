# Calculation methodology update

The interface and accountant workbook schema remain unchanged. Financial data and downloaded research evidence stay in the private store.

Currency FIFO consumes owned positive balances only. An outflow crossing zero is split between disposal and borrowing; receipts repay borrowing before opening a new owned lot. Actual currency purchases use the paid consideration and attributable commission. The actual commission currency can be corrected with documented evidence; reconciliation never inserts balancing transactions. The private-loan treatment follows BFH VIII R 58/07; unrelated speculative currency arrangements need separate review.

Confirmed currency profiles select §20 or §23. Payment-account exclusion from §20 does not eliminate the §23 holding-period check. An explicitly authorised estimated basis retains its source, quote, date and estimate label through FIFO and tax traces. Estimated basis prevents closing the year. Unknown cost remains null unless an explicit documented estimate exists.

Vorabpauschale uses first/last published NAV, date-specific ECB conversions, yearly Basiszins, acquisition-month proration and the following year's deemed receipt. Fund-level distribution offsets use the WM Datenservice ex-date convention; actual cash income retains its receipt date. Gross amounts are rounded per fund/account/year after multiplying the year-end holdings, with auditable allocation of cents to lots. Unknown prices block calculation. Prior computed pauschalen can be reconstructed as one reporting package without asserting that prior returns were filed; recorded declarations take precedence and prevent duplicate deductions.

Unknown official opening losses leave final carryforwards and cross-year tax bases unknown. Current-year section subtotals are separately identifiable. Unknown grant cost and treatment remain unresolved.

Additive research packages can be stored in the private folder. Loading applies verified source bytes through the existing manifest ETag compare-and-swap and recovery backup. Existing owner choices, transactions, closed reports and the business register cannot be overwritten by this path. Replaying a package is idempotent; conflicting facts and changed package contents stop the update.

Validation uses synthetic cases for currency debt, actual FX cost, estimated-basis provenance, holding periods, prior pauschale deductions, rounding, unknown opening losses, package replay and manifest conflicts. Owner Microsoft sign-in is not simulated as a successful live save.
