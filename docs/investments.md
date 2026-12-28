# Investments

The dashboard derives two section subtotals without changing the annual report or accountant export schema. KAP contains non-fund capital income after permitted current-year loss offsets; excess stock losses do not reduce dividends. KAP-INV aggregates distributions, fund disposals after previously taxed deemed distributions, and deemed distributions received in the selected year, all before partial exemption. The general saver allowance is not applied. Prior-year loss baskets and cross-section netting are disclosed separately, rather than arbitrarily assigned to either headline. Missing components or unresolved income classification make the complete amount unknown; a clearly labelled known portion remains visible. Each headline opens its actual component rows, formulas, permitted deductions, exclusions and source references.

Private investment accounting is an independent dataset; no investment operation is inserted into the business ledger. The existing MSAL session supplies a transport pinned to its account and privately configured location. The module derives a sibling Investments folder; no owner's folder path or residency date is in public source.

## Data and synchronization

`manifest.json` points to an immutable snapshot and immutable originals. New originals and snapshot bytes are verified before the manifest is updated with `If-Match`. Prior manifests remain in the private recovery folder. A stale base or HTTP 412 stops the operation. IndexedDB retains pending state and source bytes, separate from the business ledger's localStorage. Conflicting local state can be exported before explicitly reloading the cloud copy. The initial import can also be provisioned by creating verified, immutable files and a new manifest with server-enforced conflict failure.

Schema version 1 includes settings, imports, events, instruments, FX rates, currency tax profiles, fund profiles and annual inputs, declared prior fund accruals, loss carryforwards, documented adjustments, assumptions, reviews and immutable closed reports. Decimal values are strings. Sources retain account, CSV section and physical line number. No user dataset or real brokerage fixture belongs in this repository.

## Supported calculations and review gates

The Activity Statement parser supports multiple section headers, fractional stocks and funds, dividends, withholding, interest, fees, capital movements, Forex, stock awards and split descriptions. Unknown sections, changed report overlaps, mismatched splits and missing history are explicit review items. Corrected statements require explicit replacement, retain originals and refuse to discard linked manual adjustments.

The financial engine restores long/short FIFO positions, cash movements, grant quantities and split continuity. It computes EUR from daily sourced rates. Cash borrowing, original cost of externally transferred currency, equity awards, short-sale tax treatment and the actual debit currency of displayed FX commissions require documented inputs. Broker P/L and end-period converted cost are controls, not German tax instructions.

Tax rules are versioned for supported years. Fund exemption depends on a dated, sourced classification. Fund prepayments distinguish performance year and receipt year, and declared historical amounts from merely calculated previews. Stock and general capital-loss baskets remain separate; calculated carryforwards are not labeled official tax assessments. Annual output includes numbered mappings for verified standard KAP/KAP-INV components and semantic schedules for other items, with a year-specific source and review gate. It is not an ELSTER submission or a complete personal tax-liability calculation. Unresolved data prevent closing.

## Offline ownership

One default Export / Backup action creates a ZIP containing every original, complete JSON, CSV tables, one Excel workbook, current and historic methodology in Markdown/PDF, yearly calculations, closed snapshots, an offline HTML reader and file inventory/checksums. Missing or changed originals fail export. Restore verifies inventory, all included checksums, source relationships and closed snapshot hashes. Selected-year exports retain the history needed by their snapshot. Decimal strings avoid spreadsheet precision loss.

`investments/methodology.js` is the guide source used in the UI and export. The PDF embeds a font with Ukrainian glyphs and uses no online font service. See [independent review cases](investments-independent-review.uk.md).

## Validation

Run `npm ci --ignore-scripts` then `node --test tests/*.test.cjs tests/investments/*.test.mjs`. Investment tests use synthetic examples only and cover partial FIFO, split continuity, shorts, missing FX/history, residency boundaries, fund calculations, loss baskets, deduplication/corrections, immutable closing, archive/Excel restoration, corrupt archives, independent DOM navigation and cloud conflicts. Existing business tests remain mandatory. Mocked Graph/DOM tests do not establish owner-verified Microsoft sign-in or live browser compatibility.
