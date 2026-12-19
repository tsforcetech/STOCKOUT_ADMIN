# FE16 / FE18 task register — Admin portal

Source: STOCKOUT-FE18-FE16-FRONTEND-HANDOFF-2026-12-19 rev 1.0. Backend baseline `fdb3043a` (main `5459a6b9`).
Repo: STOCKOUT_ADMIN, branch `feature/admin-frontend`. Start `0bbfa53`, see commits below.

Statuses: NOT_STARTED, IMPLEMENTED, TESTED_PASS, TESTED_FAIL, BLOCKED_RUNTIME, NOT_APPLICABLE.
TESTED_PASS is used only with live evidence; source inspection and unit tests are not a pass. No live mutation was made
(tax settings, listings, moderation, orders and KYC were not changed). Read-only admin GETs on 19 Dec are noted as evidence.

## Commits

| Commit | Scope |
|---|---|
| d58c206 | Tax settings card, VAT switch from the public tax API |
| 2f21727 | Search index health, admin part-acceptance for the seller |
| b9b3c2e | Bulk moderation, Excel update via export + bulk-edit-rows, publish-failure state, precision check, reinstate codes |
| (this commit) | Grouped notifications in the inbox, this register |

## Register

| ID | Screen / route | API | Status | Notes |
|---|---|---|---|---|
| TX01 | Settings → Tax (VAT) | GET /api/v1/platform/tax-settings (public), GET …/tax-settings/admin, PUT /api/v1/platform/tax-settings | IMPLEMENTED | Live read 19 Dec: public 200 `vatEnabled:false, rate 5`; admin 200 `version 1, TRN ""`. PUT not exercised live (no live settings changes). Gateway: PUT matches `platform-route` catch-all (authenticated). The runbook's `/api/v1/admin/platform/tax-settings` does not exist in the controller; the frontend uses the controller route. |
| TX02 | Order detail, invoices, payments | server VAT amounts | IMPLEMENTED | VAT rows hidden unless `vatEnabled` or a non-zero VAT amount was recorded. |
| TX03 | Invoices | document metadata | IMPLEMENTED | Historical 5% amounts stay visible (showVat on recorded amount). |
| TX04 | — | — | BLOCKED_RUNTIME | Needs isolated test env with VAT on; not done on shared env. |
| TX05 | Settings → Tax | PUT | IMPLEMENTED | Edit hidden without settings.update; server 403 shown. |
| TX06–TX07 | Invoices | — | NOT_STARTED | Runtime document checks. |
| SR04 | Settings → Search index | GET /api/v1/admin/search/health | IMPLEMENTED | Live 19 Dec 200: indexed 378, **pendingInbox 399, oldest 2026-10-20**, failures 0. The panel flags this backlog — backend should investigate (SR05). |
| SR05 | Settings → Search index | same | IMPLEMENTED | Missing timestamps show "Unknown", never healthy. |
| SR01–SR03, SR06 | Buyer site | /api/v1/search/category-stats, recommendations | NOT_APPLICABLE | Buyer repo. Live 19 Dec: both return 500 MARKETPLACE_SEARCH_INTERNAL_ERROR (backend defect). |
| LC07 | All listings → Edit | PATCH /api/v1/admin/listings/{id} | IMPLEMENTED | Shows resulting state. |
| LC08 | All listings → Edit | PATCH response editCommitted/publish* | IMPLEMENTED | "Saved, but not published" + reason; publish again from the listing, no repeat edit. |
| LC09 | Edit / Excel update | rowVersion | IMPLEMENTED | 409 reloads; stale Excel rows are skipped. |
| LC10 | Listings queue / All listings → bulk approve/reject | POST /api/v1/admin/listings/moderation/bulk-decide | IMPLEMENTED | One call per 1000 with X-Idempotency-Key (kept per dialog), per-row outcome. Publish-only bulk still uses single publish calls (no bulk publish endpoint). |
| LC11 | All listings → Excel update | POST …/export, POST …/bulk-edit-rows | IMPLEMENTED | Export replaces per-listing reads (fallback to single reads if export fails). Save = dryRun preview → confirm identical rows with previewToken + key. XLSX cells are written as text (not formulas); CSV export escapes `= + - @`. |
| LC12 | All listings → Unit precision check | GET …/precision-corrections/preview | IMPLEMENTED | Live 19 Dec 200: 0 inspected, 0 affected. Read-only. |
| LC01–LC06 | Seller portal | seller bulk actions / import | NOT_APPLICABLE | Buyer/seller repo. |
| BC01–BC02 | Buyer cart | batch add | NOT_APPLICABLE | Buyer repo. |
| US01–US06 | Registered users | GET /api/v1/admin/users | IMPLEMENTED | Live 19 Dec 200: 1918 identities (SIGNED_UP 541, NO_PROFILE 1360, PROFILE_IN_PROGRESS 3, UNDER_REVIEW 1, APPROVED 11, REJECTED 1, SUSPENDED 1). The high unfinished count should be checked by the owner (bot sign-ups?). |
| KY04 | Sellers → Reinstate | POST reinstate | IMPLEMENTED | SELLER_NOT_SUSPENDED / SELLER_VERIFICATION_REQUIRED_BEFORE_REINSTATEMENT messages. |
| KY01–KY03, KY05–KY08 | Seller portal / KYC review | — | NOT_STARTED | Runtime checks with a suspended UAT seller. |
| NT01 | Inbox | GET /api/v1/notifications | IMPLEMENTED | One entry per group with item count and last update; unread badge from the API count. |
| NT02 | Inbox | navigationTarget / documentType | IMPLEMENTED | Existing safe relative-route mapping; documentType carried in the type. |
| NT03–NT08 | Backend digest | — | BLOCKED_RUNTIME | Worker/flag dependent; no frontend jobs. |
| PY08 (admin) | Order detail → Accept for seller | POST /api/v1/admin/orders/suborders/{id}/confirm with lines[] | IMPLEMENTED | Part-acceptance offered only for unpaid `STK-POL-BSP-001_R02`; validates max/whole-lot/minimum/reason like the server; 409 PARTIAL_CONFIRMATION_NOT_ALLOWED message. Live: newest order SO-10000016 is R01, so the Rev02 flag appears OFF → BLOCKED_RUNTIME for live test. Line fields orderedQuantity etc. are present live. |
| PY01–PY07, PY09–PY12 | Buyer / seller / finance | — | NOT_APPLICABLE / BLOCKED_RUNTIME | Buyer repo or need Rev02 flag in a test env. |
| DF08 | Order detail → delivery proof | existing verify | IMPLEMENTED | Earlier release. |
| DF01–DF07, DF09–DF10 | Documents / settlement | — | NOT_STARTED | Runtime document checks. |

## Backend defects / questions raised

1. `GET /api/v1/search/category-stats` and `/recommendations` return 500 MARKETPLACE_SEARCH_INTERNAL_ERROR (19 Dec, anonymous).
2. Search inbox backlog: 399 pending since 2026-10-20 with 0 failures — the indexer is not draining.
3. Runbook names `PUT /api/v1/admin/platform/tax-settings`; the controller is `PUT /api/v1/platform/tax-settings`. Frontend uses the controller route.
4. Rev02 confirm-before-payment appears disabled on the shared env (new orders are R01), so part-acceptance cannot be UAT-tested there.
