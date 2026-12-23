# API integration map

All requests go through the gateway (`https://stockout.flowb.io`), path unchanged. Contracts with source citations:
`docs/contracts/*`. Service modules: `src/services/*`.

**Status legend** — **Integrated**: wired to the screen against the documented contract and covered by type
checks; **Tested**: also exercised by automated tests with mocked HTTP; **Live**: verified against the
running gateway. *No endpoint is marked Live: the gateway was not reachable from the build environment
(network policy), so live verification is still pending.*

| Module | Endpoint | Method | Auth / permission | Screen | Status |
|---|---|---|---|---|---|
| Auth | `/api/v1/auth/login` | POST | public | Login | Integrated, Tested |
| Auth | `/api/v1/auth/mfa/verify`, `/mfa/resend` | POST | public | Login → OTP step | Integrated, Tested (verify) |
| Auth | `/api/v1/auth/token/refresh` | POST | public (refresh token) | HTTP client / session restore | Integrated, Tested |
| Auth | `/api/v1/auth/sessions`, `/sessions/{sid}` | GET, DELETE | signed-in | Sign-out, Security → sessions | Integrated, Tested (restore) |
| Auth | `/api/v1/auth/logout-all` | POST | signed-in | Security | Integrated |
| Auth | `/api/v1/auth/password/forgot`, `/reset`, `/change` | POST | public / signed-in | Forgot, Reset, Security | Integrated |
| Auth | `/api/v1/auth/account/status`, `/account/activity` | GET | signed-in | Dashboard, Security | Integrated |
| Auth | `/api/v1/auth/mfa/status`, `/register`, `/confirm` | GET, POST | signed-in | Security → MFA | Integrated |
| Identity | `/api/v1/identity/me` | GET | signed-in | Session bootstrap | Integrated, Tested |
| Identity | `/api/v1/identity/admin/users/{id}/status` | PUT | signed-in (**no server check**) — UI gated by `platform-users.disable` | Team → user detail | Integrated |
| Platform | `/api/v1/platform/me/permissions`, `/me/roles` | GET | signed-in | Session bootstrap (menu gating) | Integrated, Tested |
| Platform | `/api/v1/users/me` | GET, PUT | signed-in | My profile | Integrated |
| Platform | `/api/v1/platform/users`, `/{id}`, `/{id}/roles`, `/{id}/disable`, `/{id}/enable` | GET, PUT, POST | platform-users.*, roles.assign | Team → Users | Integrated |
| Platform | `/api/v1/platform/users/invitations` (+ `/batch`, `/{id}`, `/{id}/resend`, `/{id}/revoke`) | GET, POST | platform-users.view/invite/update | Team → Invitations | Integrated |
| Platform | `/api/v1/platform/permissions` | GET | permissions.view | Team → Role detail | Integrated |
| Platform | `/api/v1/platform/roles` (+ `/assignable`, `/{id}`, `/{id}/permissions`, `/{id}/reactivate`) | GET, POST, PUT, DELETE | roles.* (reactivate: roles.activate or roles.update) | Team → Roles: Reactivate on inactive custom roles (list and detail); 409 SYSTEM_ROLE_PROTECTED explained | Integrated; reactivate (L14) added 28 Oct from source. Not called live (it would change a real role); 4 inactive custom roles exist to test with |
| Platform | `/api/v1/platform/admins`, `/{id}/roles`, `/{id}/roles/{code}` | GET, POST, DELETE | role PlatformSuperAdmin | Team → Platform admins | Integrated |
| Platform | `/api/v1/platform/settings` (+ `/{key}`, `/{key}/reset`) | GET, PUT, POST | settings.view/update | Settings | Integrated |
| Platform | `/api/v1/platform/feature-flags` (+ `/{key}`, `/{key}/reset`) | GET, PUT, POST | feature-flags.view/update | Settings | Integrated |
| Sellers | `/api/v1/admin/marketplace/sellers` | GET | sellers.view | Sellers, Approvals, Dashboard | Integrated, Tested |
| Sellers | `/api/v1/admin/marketplace/sellers/{id}/verify` | POST | sellers.verify / sellers.reject | Sellers | Integrated, Tested (approve) |
| Sellers | `/api/v1/admin/marketplace/sellers/{id}/suspend` | POST | sellers.suspend | Sellers | Integrated |
| Catalog | `/api/v1/admin/catalog/categories` (+ `/{id}`, deactivate, reactivate, attributes, brands, conditions, units) | GET, POST, PUT | catalog.categories.*, catalog.category-*.* | Catalog → Categories, Category detail | Integrated |
| Catalog | `/api/v1/admin/catalog/attributes` (+ options, deactivate, reactivate) | GET, POST, PUT | catalog.attributes.* | Catalog → Attributes | Integrated |
| Catalog | `/api/v1/admin/catalog/brands` (+ deactivate, reactivate) | GET, POST, PUT | catalog.brands.* | Catalog → Brands | Integrated |
| Catalog | `/api/v1/admin/catalog/units` (+ deactivate, reactivate) | GET, POST, PUT | catalog.units.* | Catalog → Units | Integrated |
| Catalog | `/api/v1/admin/catalog/conditions` (+ grades, deactivate, reactivate) | GET, POST, PUT | catalog.conditions.* | Catalog → Conditions | Integrated |
| Catalog | `/api/v1/admin/catalog/grades` (+ deactivate, reactivate) | GET, POST, PUT | catalog.grades.* | Catalog → Grades | Integrated |
| Catalog | `/api/v1/admin/catalog/inspection-templates` (+ `/{id}`, activate, deactivate, items) | GET, POST, PUT | inspections.templates.manage | Catalog → Inspection templates | Integrated |
| Moderation | `/api/v1/admin/catalog/listings/moderation/queue` | GET (paged) | catalog:listings:review | Listings, Approvals, Dashboard | Integrated |
| Moderation | `…/listings/{id}/versions/{vid}/moderation` (+ `/decide`) | GET, POST | catalog:listings:review / approve | Listing review | Integrated |
| Publication | `…/versions/{vid}/publication-eligibility`, `/publish` | GET, POST | catalog:listings:view / publish | Listing review | Integrated |
| Publication | `…/listings/{id}/suspend`, `/republish`, `/rollback`, `/publication-history` | POST, GET | catalog:listings:suspend / publish / view | Listing review | Integrated |
| Inspections | `/api/v1/admin/catalog/inspections/queue` | GET (paged) | inspections.view | Inspections, Approvals, Dashboard | Integrated |
| Moderation media (F2-E) | `…/listings/{id}/versions/{vid}/media/{listingMediaAssetId}/download-url`; `mediaAssets[].downloadUrl` in the moderation detail | GET | catalog:listings:review | Listing review photos (15-min URLs, refreshed on expiry or error) | Integrated, verified live 21 Oct |
| Seller detail (F2-I / L16) | `/api/v1/admin/marketplace/sellers/{id}` | GET (enveloped) | sellers.view | Seller review panel: legal name, registration no., country, currency | Integrated, verified live 22 Oct |
| Seller KYC documents (F2-E) | `/api/v1/admin/marketplace/sellers/{id}/documents` (+ `/{documentId}/download-url`) | GET (enveloped) | sellers.view | Seller review panel (Sellers, Approvals) | Integrated, verified live 21 Oct |
| Seller document review (PA-1B.1-R2) | `/api/v1/admin/marketplace/sellers/{id}/documents/{documentId}/review` — `{ action: VERIFY\|REJECT, reviewRemark, verifiedSignatoryId, verifiedSignatoryAuthorityProof, reclassifiedDocumentType }` | POST (enveloped) | sellers.verify (VERIFY) / sellers.reject (REJECT) | Seller review → KYC documents → Review: remark required to reject; reviewer confirms signatory ID / authority; generic VAT uploads must be reclassified | Integrated 26 Oct (UI verified live read-only; no decision submitted) |
| Seller verification history (PA-1B.1) | `/api/v1/admin/marketplace/sellers/{id}/history` | GET (enveloped) | sellers.view | Seller review → Verification history | Integrated, verified live 26 Oct |
| Seller KYC profile + approval checks (PA-1B.1) | `/api/v1/admin/marketplace/sellers/{id}` (licence dates, VAT/TRN, signatory, contact, address, bank, `missingDocumentCategories`, `pendingPolicies`) and `/verify` `{ action, expectedRowVersion, reason }` | GET / POST | sellers.view / verify / reject | Seller review: profile, "Approval checks" (licence expiry, verified categories, reviewer-confirmed signatory, VAT classification, policies); reject now asks for a reason | Integrated 26 Oct |
| Seller contact email (L16) | `MarketplaceSellerDto.email` on `/api/v1/admin/marketplace/sellers/{id}` = business contact email, else signatory email | GET | sellers.view | Seller review: "Contact email" row (shows "Not provided by the seller" when empty) | Integrated 28 Oct (live: empty for Sharaco because neither email is filled in) |
| Business changes (PA-1B.2) | `/api/v1/admin/organizations/business-changes` (`status`, `changeCategory`, `overdueOnly`, `pageNumber`, `pageSize`; paged `{items,totalCount,pageNumber,pageSize}`), `/{id}/approve {reviewNotes}`, `/{id}/reject {rejectionReason}` | GET, POST | organizations.business_changes.view / approve / reject | Business changes page: queue, detail, approve/reject, KYC re-check warning; deadlines in GST from the server. ORG-3 (28 Oct): `GET /{requestId}/documents/{documentId}/download-url` → `{documentId, requestId, mediaAssetId, documentType, downloadUrl, expiresAtUtc}`; each evidence file opens a fresh signed link (403/404/media errors explained, link never stored) | Integrated 27–28 Oct (queue verified live, empty, so no evidence file to open yet) |
| UAE calendar (PA-1B.2) | `/api/v1/admin/calendar/configuration` (GET/PUT `{weekendDays, maxApprovedYear, isActive, changeReason}`), `/holidays?year=`, `/holidays/{id}/confirm` (structured evidence + `attestationConfirmed`) | GET, PUT, POST | organizations.calendar.view / manage / holidays.confirm | UAE calendar page | Integrated 27 Oct (config + holidays verified live; no edits made) |
| Sign-out (B3) | `POST /api/v1/auth/logout {refreshToken}`, fallback `DELETE /api/v1/auth/sessions/{sid}` | POST, DELETE | signed in | Account menu → Sign out | Integrated; live logout still 400 (backend B3) |
| Policies (PA-1A) | `/api/v1/policies?lang=`, `/api/v1/policies/{code}?lang=`, `/api/v1/policies/admin/revisions`, `/api/v1/policies/admin/revisions/{revisionId}/publish` | GET (public), POST | policies.view / policies.manage (create draft) / policies.publish | Policies page: list + full text, "New revision" (start from published text, Markdown preview), draft/scheduled list from `GET /api/v1/policies/admin/revisions?status=&policyCode=` (POL-1, policies.manage) + Publish; the old browser-stored drafts list is removed | Integrated 26–28 Oct (revisions list verified live: 7 revisions, all PUBLISHED; no revision created) |
| Eligible inspectors (F2-H) | `/api/v1/platform/inspectors/eligible` (`search`, `page`, `pageSize` ≤ 100, `includeUserId`) | GET (enveloped) | inspections.assign / .override / .view or platform-users.view | Assign / Reassign inspector picker | Integrated, verified live 22 Oct |
| Inspection evidence (F2-E) | `/api/v1/admin/catalog/inspections/{id}/evidence/{evidenceId}/download-url` | GET | admin, or the assigned inspector | Inspection evidence "Open" + photo thumbnails | Integrated; live check pending (no evidence on server yet) |
| Inspections | `/api/v1/admin/catalog/inspections` (+ `/{id}`, assign, reassign, start, responses, evidence, complete, cancel, authorize-reinspection) | GET, POST, PUT, DELETE | inspections.view / assign / perform / override | Inspection detail | Integrated |
| Files | `/api/v1/files/upload-requests`, `/{id}/complete`, `/{id}`, `/{id}/download-url` | POST, GET | signed-in (owner-scoped) | Profile photo, inspection evidence | Integrated |
| Buyers (one-ID verification, Q1–Q15) | `/api/v1/admin/marketplace/buyers` (+ `/{id}`, `/{id}/documents`, `/{id}/documents/{docId}/download-url`, `/{id}/documents/{docId}/review`, `/{id}/verify`, `/{id}/reject`, `/{id}/suspend`, `/{id}/history`) | GET, POST | buyers.view / verify / reject / suspend | Buyers | Integrated (6 Nov 2026, backend 2239c6a; see contracts/buyer-verification.md) |
| Notifications | `/api/v1/admin/notification-templates` — all 19 operations of `STOCKOUT_EMAIL_MANAGEMENT_FRONTEND_HANDOFF_v1.0` (list, detail, versions, version, create, next draft, update, validate, preview, compare, audit, approve, activate, retire, revoke, restore, test-email, import, deliveries) | GET, POST, PUT | notification-templates.* | Notifications | Integrated (handoff v1.0, 30 Nov). Server flags `ActivationEnabled` / `TestEmailEnabled` default off |

## Routed by the gateway but not implemented by the backend (blockers)

| Gateway route | Service | Figma screens waiting on it |
|---|---|---|
| `/api/v1/deals/*` | bidding-deal | Bids & Deals |
| `/api/v1/payments/*` | subscription-payment | Payments & Payouts |
| `/api/v1/messages/*` | conversation-realtime | Support & Disputes |
| `/api/v1/workflows/*` | workflow-scheduler | Tasks & Workflows |
| `/api/v1/audit/*` | audit-reporting | Audit Log, Reports |
| `/api/v1/realtime/*` | realtime-gateway | Notifications bell, live activity |
| `/api/v1/public/*`, `/api/v1/portal/*` | BFFs | — |
| (none) | — | Orders, Delivery, Inspectors list, Price Guidance, Buyer Requests, Green Points, Content & Banners, Integrations |
| Orders (BE-09) | `/api/v1/admin/orders/escalations` (`page`, `pageSize` 1–100, `status`, `isOverdue`, `sellerId`) | GET | platform admin or `orders.escalations.view` | Order escalations queue | Integrated, Tested (mocked); bare array, no totals |
| Orders (BE-09) | `/api/v1/admin/orders/escalations/{id}`, `/{id}/audit` | GET | platform admin or `orders.escalations.view` | Escalation detail + audit trail | Integrated, Tested (mocked) |
| Orders (BE-09) | `/api/v1/admin/orders/escalations/{id}/decision` (`CANCEL` only, reason + expectedRowVersion) | POST | `orders.escalations.cancel` + `platform.admin`/`platform.superadmin` | Escalation detail → Cancel sub-order | Integrated, Tested (mocked); ⚠ permissions not seeded → cancel blocked (BE-14) |
| Payments (finance checks) | `/api/v1/admin/financial/orders/{id}/commission-breakdown`, `/capture-readiness`, `/evaluate-refund`, `/suborders/{id}/settlement-eligibility` | GET / POST (evaluation) | Platform Admin | Payments & Payouts | Integrated, Tested (mocked); capture/refund/settlement/transfer-reversal execution not built (needs approval) |
| Orders (delivery) | `/api/v1/admin/orders/suborders/{id}/fulfillment`, `/evidence` (GET, POST), `/api/v1/admin/orders/claims` | POST, GET | Platform Admin | Order detail: freight steps and delivery proof; Orders: Claims (read-only) | Integrated, Tested (mocked); claim resolution has no API (OJ-07) |
| Invoices | `/api/v1/admin/invoices` (list, summary, detail, pdf, retry-pdf, retry-notification) | GET, POST | admin session | Invoices | Integrated (INVOICE-01-FINAL, 5 Dec). Credit-note issuance not wired (owner approval) |
| Listings (Excel bulk update) | `/api/v1/admin/listings/{id}` (GET detail per row, PATCH changed fields + reason + rowVersion, `X-Idempotency-Key`) | GET, PATCH | catalog:listings:edit (shown when the list returns `BULK_EDIT`) | All listings → Excel update: download the selected listings as .xlsx, edit, upload, review changes, apply | Integrated, Tested (mocked). One PATCH per changed listing (3 in parallel); rows whose rowVersion changed since the download are skipped; 409 reported, not retried. Attributes, category and photos stay in the Edit dialog. Backend request: per-row bulk job endpoint (see backend handoff) |
| Registered users | `/api/v1/admin/users?search=&stage=&page=&pageSize=` | GET | platform-users.view, buyers.view or sellers.view | People → Registered users: every sign-up, finished or not, with stage, buyer and seller status | Integrated against the requested contract, Tested (mocked). Not on the backend yet (handoff 17 Dec item 5): the page says it is waiting for the backend until the endpoint answers |
| Email delivery log | `/api/v1/identity/admin/email-deliveries?status=&purpose=&templateCode=&page=&pageSize=`, `/{deliveryId}`, `POST /{deliveryId}/retry` (`{reason?}`) | GET, POST | View: identity.email-deliveries.view, notification-templates.view or platform-users.update. Retry: identity.email-deliveries.retry or notification-templates.approve | Growth → Email delivery log: masked recipient, status, attempts, sanitized error code, correlation reference; "Send again" only on RETRY / FAILED_PERMANENT | Integrated (backend 463374e1, live 23 Dec), Tested (mocked). Row → detail (GET by id). Filters: status, type, template code. "Send again" only on RETRY (handoff 23 Dec §4); 409/429 reloaded, never auto-retried. Template delivery history shows maskedRecipient, SMTP-accepted-only, last/next attempt and correlation ID when sent |
