# Dividend table

The production Investments entry point now displays only the supplied dividend
prototype: eight columns, issuer summaries, inline payment groups, clickable
figures, the evidence pane, original CSV viewer with a highlighted physical row
and field, links to daily exchange-rate publications, and two year totals.
The previous sales/overview tables are no longer part of the production entry.

## Sources and import

Activity Statement provides the canonical calendar payment list, dates, native
amounts and withholding cash entries. Dividend Report imports are private source
metadata, never a second set of cash events. Only DividendDetail Summary rows
provide ready EUR values; RevenueComponent and Total rows are not added again.
The importer retains original bytes and record references, validates account and
numeric fields, and skips an identical source hash.

Matching requires account, instrument identity, currency, native gross and payment
date. A different ReportDate is accepted only with an explicit Ex Date bridge in
Activity Statement dividend accrual records, including the same pay date and gross.
Ambiguous matches do not choose an arbitrary EUR value. A report's next-year
payments never enter the selected year solely because their Ex Date is earlier.

When a matching ready EUR amount is absent, the table uses the existing confirmed
ECB daily rate: native amount divided by units per EUR, with the original amount,
rate date, quote direction and publication link exposed. There is no annual-rate
allocation to issuers. Native section totals are reconciled to Activity Statement.
The evidence pane separately exposes the EUR control total and any difference
caused by the explicitly selected source/conversion method.

## Credit

Credit is computed per payment, at most the actual net withholding and the verified
rate ceiling. The ordinary US portfolio dividend treaty limit is Article 10(2)(b)
of the Germany-US treaty; US investment funds also require Article 10(4) and a
confirmed fund profile. Section 32d(5) limits credit to the German taxable-income
ceiling; for funds the confirmed Teilfreistellung affects that ceiling. The
withholding itself is not multiplied by the exemption again. Special distributions,
unverified classifications, missing rates and unresolved cash matching remain
unknown. Domestic German tax is not foreign tax credit. The table shows potential
payment-level credit before final annual loss/allowance and German liability limits.

Rules are versioned for the supported 2021–2026 period. Primary references are
linked from each rule explanation, not copied from the prototype's example values.

Exact Decimal values are summed before HALF_UP cent display. Clicking either year
total shows the exact sum, displayed rounded components and any rounding difference.

## Storage and validation

Imports preserve the existing account-scoped IndexedDB recovery, original hashes,
OneDrive snapshot backups and manifest compare-and-swap. A private dividend-input
queue applies once through those same safeguards; it does not rewrite cash events,
closed reports or the business register. Original documents and financial values
never enter public source or test fixtures. Full backup and empty-ledger restore
remain available through the table's actions menu.

Synthetic tests cover Summary versus component double counting, calendar boundaries,
proven date bridges, direct EUR and ECB fallback, withholding caps, fund ceilings,
missing data, duplicate and wrong-account imports, queued import integrity and
idempotence, actual production UI interactions, row/field highlighting and XSS.
