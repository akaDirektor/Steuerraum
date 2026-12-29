# Annual Investments overview

The overview is a read-only projection of the investment ledger and the selected
annual report. It neither imports transactions nor modifies business registers,
closed reports, tax profiles, synchronization state, or accountant report columns.

Two visible tables separate sales from investment income. Stocks, funds, other
instruments, currency disposals, private debt, and own capital have explicit groups.
Intermediate rows and tax adjustments stay visible. Form labels are conditional on
an independently confirmed `form-mapping` assumption for the selected year; no form
line numbers are introduced.

Each amount opens the exact signed contributions used by that row. Detail preserves
native amounts, independent fee currencies, historical rate direction and date,
source references, FIFO allocations, fund profiles, and receipt-year pauschalen.
Verified originals are loaded through the existing OneDrive transport and checked
against the import hash. Source rows refer to physical CSV record starts, including
multiline fields. The original CSV can be downloaded or opened through its actual
OneDrive metadata URL. Research archives expose their referenced catalog and remain
downloadable as verified originals.

Purchase commissions already belong to engine FIFO basis. The presentation splits
the basis into cost excluding fees and allocated purchase fees. It does not deduct
those fees twice. Short positions distinguish opening selling fees from covering
purchase fees. Split-adjusted quantities determine allocation fractions. Prior
Vorabpauschalen are allocated to sold shares before Teilfreistellung; a reconstructed
reporting package is identified as such and does not assert an earlier tax filing.

Coverage is calculated for every account from active report periods. Missing,
unclassified, unsupported, or unknown amounts remain unavailable, with known
contributions and unverified volume shown separately. Zero requires full coverage
and either no corresponding operations or an explicitly confirmed zero input.
Unknown prior official losses never become zero.

Decimal arithmetic is preserved. The overview rounds the final row to cents with
HALF_UP. Detail shows the exact sum, the sum of rounded contributions, and their
rounding difference. Any insignificant difference from rearranging finite-precision
FIFO arithmetic is shown explicitly rather than hiding a discrepancy.

## Separate calculation correction: FIFO workbook fee sign

The old FIFO export subtracted the signed selling commission even though a charge
is negative. This increased workbook lot profits by twice that charge. The engine's
annual realized results were already correct. The export now adds the signed fee
before distributing net proceeds across matched lots. The workbook layout is unchanged.

Synthetic example: two purchases of two shares each cost 20 EUR and 30 EUR, with
2 EUR fees on each purchase. Selling three shares for 60 EUR incurs a 3 EUR fee.
Matched price cost is 35 EUR; allocated purchase fees are 3 EUR. Correct result:
60 − 35 − 3 − 3 = 19 EUR. Export matches are 16 EUR and 3 EUR, totaling 19 EUR;
the old sign produced 25 EUR. Regression tests check the component sum against the
engine, including multiple matched lots and partial sales.

## Validation

Synthetic tests cover fees, independent commission currencies, partial FIFO matches,
splits, shorts, residency exclusions, funds and prior pauschalen, receipt years,
withholding/refunds, unsupported and missing data, account coverage gaps, exact
rounding, safe original-record rendering, and read-only source access. The isolated
DOM test opens every visible row and checks its exact total, original record, and
year changes. Real Microsoft sign-in and the owner's browser are not simulated as
successful by these tests.
