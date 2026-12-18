# RescueBite course demonstration

Run `npm run demo` in the project directory. Open **http://127.0.0.1:3100**. The terminal prints a new password shared by four fictional accounts for this run. Each launch starts a fresh temporary single-node MongoDB replica set, even if the regular app has a configured database. Stop it with Ctrl+C. Run `npm run demo:check` to rehearse the database checks separately.

For a fuller walkthrough on the regular persistent database instead, run `npm run seed:showcase` once before starting the app normally. This adds linked synthetic records and prints a shared password for the showcase accounts. It includes a pending business applicant for the admin approval screen. It does not erase existing data and is safe to rerun. The smaller `npm run demo` fixture remains isolated and temporary.

| Presenter role | Account | Starting data |
|---|---|---|
| Buyer | buyer@demo.test | One paid lunch-box order at PKR 150 |
| Verified business | bakery@demo.test | Campus Bakery, three listings, two pending lunch pickups |
| Verified NGO | ngo@demo.test | Community Kitchen, two lunch boxes claimed, nearby alert area saved |
| Administrator | admin@demo.test | Platform reports, organization verification and moderation |

Use different browser profiles for simultaneous roles, or use the initials in the top bar to sign out between roles. Tabs in one profile share a login.

## Live walkthrough

1. **Show discovery as the buyer.** Open **Find food**, select **Filters**, enable **Search around a location**, enter latitude **33.77**, longitude **72.69** and radius **5 km**, then select **Find listings**. Choose **Map** to see the pickup points. Lunch boxes appear. Off-campus lunch boxes are outside the radius. Closing-time bread also appears to buyers during its first three minutes. The map uses OpenStreetMap tiles from the internet.
2. **Show one sale and one donation.** Open **My reservations** and get the code for the existing lunch order. Switch to the bakery and open **Pickup queue**. The lunch pickup window is already open. Enter the code for the buyer, then confirm the two-box Community Kitchen collection. Both can be completed during the first hour.
3. **Reconcile the dashboard.** Open **Pickup impact**. With only those two collections, expect **two pickups, three boxes, PKR 150 recovered**. The ledger has two data rows. The classroom factors give **three estimated meals and 1.5 kg estimated CO₂ avoided**. The CSV includes the fictional basis. A repeated pickup cannot add another row.
4. **Show automatic conversion.** Closing-time bread starts with three sale boxes and one donation box. Three minutes after launch, the unsold sale balance converts. With no bread reservations, refresh the NGO workspace to see **four donation boxes** and the nearby donation alert. Pickup starts ten minutes after launch. The timed batch can run while presenters demonstrate the lunch pickups.
5. **Show accountability.** As the buyer, refresh reservation history and review the collected lunch order. Open a pickup dispute. Switch to admin, resolve the dispute with a note, and download the moderation and dispute audit. The buyer can see the resolution.

## Database architecture

```mermaid
flowchart LR
    Browser["React web app and Leaflet map"] --> API["Express API"]
    API --> DB["MongoDB replica set"]
    Timer["Scheduled conversion and no-show jobs"] --> DB
    DB --> Stream["MongoDB change stream"]
    Stream --> SSE["Server-sent events"]
    SSE --> Browser
    DB --> Reports["Impact aggregation and pickup ledger"]
    Reports --> API
```

## Core collection relationships

```mermaid
erDiagram
    USERS ||--o| BUSINESSES : owns
    USERS ||--o| CHARITIES : owns
    BUSINESSES ||--o{ LISTINGS : publishes
    USERS ||--o{ ORDERS : reserves
    CHARITIES ||--o{ DONATION_CLAIMS : claims
    LISTINGS ||--o{ ORDERS : supplies
    LISTINGS ||--o{ DONATION_CLAIMS : supplies
    ORDERS ||--o| PICKUP_CODES : authenticates
    LISTINGS ||--o{ IMPACT_LOGS : contributes
    BUSINESSES ||--o{ REVIEWS : receives
    USERS ||--o{ NOTIFICATIONS : receives
```

Each impact record references exactly one collected order or claim through `sourceType` and `sourceId`. A unique compound index enforces that pairing. Each order or claim may also have one review and associated disputes. The diagram uses readable names for the MongoDB collections.

## Database evidence for the viva

| Topic | What to show | What to explain |
|---|---|---|
| Concurrency | Run `npm run demo:check`. Twelve requests compete for three sale boxes. | The stock decrement and order insert share a transaction. Three requests succeed, nine receive a conflict. |
| Time boundaries | The rehearsal runs conversion one millisecond before the cutoff and again at the cutoff. It checks the same boundary at pickup close. | Conversion transfers only unreserved stock. Repeating conversion preserves the balance. Missed pickups create no impact records. |
| Geospatial index | The rehearsal prints the winning stage, index name, and execution counters from MongoDB. | The same pipeline powers the app’s nearby search. Distances use GeoJSON longitude first and radius in meters. The small fixture demonstrates index selection, not a production performance benchmark. |
| Idempotency | Inspect the Phase 4 retry test and Phase 5 duplicate pickup test. | An owner/request ID identifies one reservation. The pickup status transition and unique impact-source index prevent double counting. |
| TTL and change streams | Show a pickup code and live NGO alert. | The API checks expiry at verification. MongoDB TTL handles eventual cleanup. Committed notification inserts trigger live refreshes and the inbox survives disconnection. |
| Aggregation | Compare the business dashboard, NGO dashboard and CSV. | The report filters by organization before grouping by source, unit and currency. Only collected paid sales contribute revenue. |

Use `npm test` for the complete suite and `npm run build` for the production frontend bundle.

## Frequently accessed queries and indexes

Run `npm run demo:check`. The buyer rehearsal signs in, searches at two radii, opens reservation history once and opens the inbox twice. The MongoDB driver counts matching commands during those requests. The rehearsal then runs `explain("executionStats")` on the last observed command of each kind and prints the winning index, blocking sort, returned documents, keys examined and documents examined. The counts describe this scripted session.

| Screen | Collection and access pattern | Executions | Supporting index |
|---|---|---:|---|
| Sign in | Find one active user by normalized email | 1 | Unique emailNormalized |
| Find listings | Search open, visible stock within a radius, nearest first | 2 | pickupLocation 2dsphere |
| My reservations | Match consumerUserId and sort newest first | 1 | consumerUserId ascending, createdAt descending |
| Alerts | Match recipient and read up to 100 newest first | 2 | recipient ascending, createdAt descending |

Before the history index, the rehearsal selected the owner/request ID index and performed a separate sort. The owner/date index serves both the filter and ordering. NGO history uses the equivalent charity/date index. The unique owner/request ID indexes still protect reservation retries.

## Collection inventory and design

| MongoDB collection | Representative fields | Purpose and relationships |
|---|---|---|
| users | emailNormalized, role, accountStatus | Identity for every role |
| sessions | tokenHash, userId, expiresAt | Login session for one user, with TTL cleanup |
| businesses | ownerUserId, verificationStatus, recentReviews | Verified seller and its bounded review preview |
| charities | ownerUserId, verificationStatus | NGO that claims donations |
| listings | businessId, pickupLocation, saleAvailable, donationAvailable | Business batch with a shared stock balance |
| orders | consumerUserId, listingId, quantity, unitPriceMinor | Buyer reservation with the price captured at booking |
| donationClaims | charityId, listingId, quantity, scheduledPickupAt | NGO reservation and pickup appointment |
| pickupCodes | orderId, digest, expiresAt | Expiring proof for a buyer pickup |
| impactLogs | sourceType, sourceId, businessId, quantity, revenueMinor | One ledger entry per completed order or claim |
| notifications | recipient, eventKey, readAt | Personal inbox and deduplication of events |
| alertareas | userId, location, radiusKm | Saved geographic area for listing alerts |
| reviews | sourceId, sourceType, businessId, rating, comment | Full review history linked to completed pickups |
| disputes | sourceId, sourceType, author, status | Pickup issues and resolutions |
| categories | name | Suggested food categories |
| adminactions | actor, kind, target, reason | Audit trail for moderation and dispute decisions |

**Follow the records.** In the live demo, the Campus Bakery lunch listing starts with four boxes for sale and four for donation. Its seeded order references the buyer and listing and stores quantity 1 and unitPriceMinor 15000 (PKR 150). Its donation claim references the same listing and Community Kitchen and stores quantity 2 and a pickup time. The order price remains available for accounting after a listing changes. Separate reservation documents let multiple participants book one listing. Completing the two pickups creates two impact records with different source IDs.

**Demonstrate the schema subset pattern.** Run the four-review rehearsal in `npm run demo:check`. It posts four reviews concurrently for historical collected orders. A listing reads its business's three newest visible summaries (ID, rating, comment and date). The business preview uses creation time and then ID for a stable order. Hiding the newest review brings the fourth into view. Restoring it brings it back to the top. All four remain in the reviews collection. The test also removes the preview field and runs the same backfill used at startup for older business documents. In the UI, expand **Recent reviews** on a listing to see its business's preview.
