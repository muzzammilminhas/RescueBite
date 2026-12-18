# RescueBite explained

## 1. Start with the bakery

A bakery has 20 bread boxes left before closing. It wants to sell some at a discount and give the rest to a trusted NGO. If a customer reserves three boxes just as the bakery's sale period ends, which boxes may the NGO claim? If the customer later cancels, where should those three boxes go? If someone reserves a box and never collects it, should the bakery report a meal saved?

RescueBite answers those questions with three distinct records. A **listing** describes one batch and the stock still available. An **order or donation claim** says who reserved part of that batch. An **impact log** records a verified handover. Following one box through these records explains most of the project.

## 2. How we built it

| Phase | What we decided or built | Why it came at this point |
|---|---|---|
| 1. Workflow | Defined publication, sale, donation, cancellation, collection and no-show rules. Only verified NGOs claim donations. | We needed a shared definition of “available” and “rescued” before designing collections. |
| 2. Data design | Kept both available balances on one listing. Gave consumer orders and NGO claims separate collections. Set cancellation to close at pickup start. | These decisions determine which updates must happen together and which records need independent histories. |
| 3. Application foundation | Connected React, Express and a MongoDB replica set. Added registration, session cookies, roles and organization verification. | Every stock-changing request needs an identifiable, authorized actor. |
| 4. Inventory | Added split listings, simulated payment, stock transfers, reservations, claims, cancellations and automatic conversion. | We could now test whether simultaneous users could reserve the same last box. |
| 5. Discovery and pickup | Added nearby search, map filters, scheduled NGO pickups, buyer codes and no-show handling. | A reservation could now end in a verifiable collection or a missed pickup. |
| 6. Reporting and oversight | Added live alerts, impact dashboards, CSV exports, reviews, disputes and moderation. | These features use the records produced by the operational workflow. |
| 7. Rehearsal | Built an isolated demo dataset, exercised deadline boundaries and concurrent requests, and inspected MongoDB's nearby-search plan. | The team can demonstrate database behavior and reproduce the results. |

## 3. What we used

| Technology | Its job in RescueBite |
|---|---|
| JavaScript, JSX, HTML and CSS | JavaScript runs in the browser and on the server. JSX describes React screens. HTML supplies the entry page and CSS styles the interface. |
| React 19 and React DOM | Render forms, listings, maps, pickup queues and reports. Component state holds values such as search filters or a newly generated pickup code. |
| Vite 7 | Serves and transforms the frontend during development. The production build produces static files in `dist/`. |
| Node.js and Express 5 | Run the HTTP server, validate requests, check identity and permissions, and coordinate database operations. Express serves the API and frontend from the same origin. |
| MongoDB and Mongoose 9 | MongoDB stores documents and executes transactions, indexes, queries, aggregations and change streams. Mongoose defines models and gives the server a JavaScript interface to those operations. |
| mongodb-memory-server | Launches a real local MongoDB process as a single-node replica set. Normal local use stores data on disk in `.data/`. The course demo creates a fresh temporary replica set. |
| Leaflet and OpenStreetMap | Leaflet draws the interactive map and markers. OpenStreetMap supplies background tiles. MongoDB calculates which listings are nearby. |
| Node crypto and browser cookies | Salted scrypt hashes protect passwords. Random tokens identify sessions, and random pickup codes prove possession at collection. |
| Change streams, server-sent events and EventSource | MongoDB signals a committed event, Express sends a refresh message, and the browser reloads authorized activity. |
| Node test runner, assertions and fetch | Integration tests make real HTTP requests against the app and inspect results in an isolated MongoDB replica set. npm runs the project commands. |

The dependency ranges are in [package.json](package.json). The exact resolved packages are recorded in [package-lock.json](package-lock.json).

## 4. Architecture and code map

The project is a **modular monolith**. One Node process serves related modules that share one database. A button click travels from React through an HTTP route to MongoDB. For example, selecting **Reserve boxes** sends the quantity, simulated payment status and request ID to Express. The stock route reads the signed-in account, executes a transaction and returns the reservation. React then refreshes the stock balance and the buyer's history.

| Start here | What to look for |
|---|---|
| [server.mjs](server.mjs) | Startup order, demo mode, frontend hosting and the five-second maintenance timer. |
| [db.mjs](db.mjs) | Replica-set startup, model initialization, account and session schemas. |
| [app.mjs](app.mjs) | Registration, login, session middleware, organization approval and router mounting. |
| [stock-models.mjs](stock-models.mjs) and [stock.mjs](stock.mjs) | Listing and reservation models, stock transactions, nearby search, pickup verification and closing jobs. |
| [community-models.mjs](community-models.mjs) and [community.mjs](community.mjs) | Notifications, saved search areas, impact aggregation, reviews, disputes, moderation and CSV generation. |
| [client.jsx](client.jsx) | Login and registration screens, account state, role-specific workspaces and admin verification. |
| [stock.jsx](stock.jsx) and [discovery.jsx](discovery.jsx) | Publish, reserve, claim, cancel and collect controls. Search filters, coordinates and Leaflet markers. |
| [community.jsx](community.jsx) | Activity stream, dashboard, review forms, disputes, alert settings and admin controls. |
| [demo.mjs](demo.mjs) | Creates fictional accounts, obtains real sessions, verifies organizations and seeds listings and reservations through the application. |

For a visual reference, see the architecture and collection diagrams in the [course demo guide](COURSE-DEMO.md).

## 5. What lives in the database

A **document** represents one record. A **collection** groups records of the same kind. An **ObjectId reference** connects documents. For example, an order's `listingId` points to the batch the buyer selected.

| Collection | One document represents |
|---|---|
| `users` | A person's login identity, role, normalized email and password hash. |
| `businesses`, `charities` | A business or NGO profile with an owner and verification history. The interface says **NGO** and the database collection is named **charities**. |
| `sessions` | A hashed session token, its user and expiry. |
| `listings` | One batch with the original total, both available balances, unit, sale price, GeoJSON pickup point and deadlines. |
| `orders` | A buyer's reservation with quantity, agreed price, payment state and pickup state. |
| `donationClaims` | An NGO's reservation with quantity, scheduled pickup time and pickup state. |
| `pickupCodes` | The digest of the current code for one order and its expiry deadline. |
| `impactLogs` | One verified pickup with actual quantity, unit, recovered revenue, collection time and any documented estimates. |
| `notifications`, `alertareas` | An individual recipient's alert, and a user's saved center and radius for nearby alerts. |
| `reviews`, `disputes` | A participant's rating for a collected reservation, or an issue and its resolution history. |
| `categories`, `adminactions` | Suggested category names and an audit trail for moderation and dispute resolutions. |

**Why embed some data and reference other data?** The sale and donation balances belong to one batch. Keeping them together lets conversion update both on the same document. Many people can reserve from one listing, each with a different status and history, so each order or claim gets its own document. The order also stores the agreed unit price. Historical revenue can then be calculated using the price the buyer accepted.

**Schema subset pattern.** Expand **Recent reviews** on a listing. The preview comes from the business document's `recentReviews` array, which holds its three newest visible review summaries. The `reviews` collection keeps the full history. Creating, hiding or restoring a review updates the preview in the same transaction. If an admin hides the newest of four reviews, the fourth takes its place. Startup fills in missing previews for existing businesses.

## 6. Trace the 20 boxes

Suppose the bakery sets conversion to **6:00 PM**, pickup to **6:30–7:00 PM**, and food expiry to **7:30 PM**.

| Event | Available for sale | Available for donation | Reserved | Collected | Closed uncollected |
|---|---:|---:|---:|---:|---:|
| Publish 15 for sale and 5 for donation | 15 | 5 | 0 | 0 | 0 |
| Buyer reserves 3 | 12 | 5 | 3 | 0 | 0 |
| NGO claims 2 | 12 | 3 | 5 | 0 | 0 |
| 6:00 — convert remaining sale stock | 0 | 15 | 5 | 0 | 0 |
| 6:20 — buyer cancels | 0 | 18 | 2 | 0 | 0 |
| 6:40 — bakery confirms NGO pickup | 0 | 18 | 0 | 2 | 0 |
| 7:00 — listing closes | 0 | 0 | 0 | 2 | 18 |

The table describes **what users can still claim**. Closing a listing changes its status and removes it from eligible searches. Its document can retain the final unclaimed balance for history. The app records the various reserved and collected quantities on orders and claims rather than maintaining every column above as a listing field.

**The four clocks have different jobs.** At conversion, new sales stop and free sale units move to donation. At pickup start, cancellation closes and collection opens. At pickup end, outstanding reservations become no-shows. Food expiry is the outer safety deadline and the application requires pickup to end by that time. A buyer who cancels before conversion returns stock to sale. After conversion and before pickup start, the same cancellation returns stock to donation. An NGO cancellation always returns eligible stock to donation.

## 7. The advanced database concepts in the code

### Transactions and competing buyers

Imagine two buyers see “1 box available” at the same time. The displayed number can already be stale. On the server, the reservation update requires an open listing, a valid sale deadline and `saleAvailable >= requestedQuantity`. MongoDB checks that condition as it applies the decrement. The transaction also inserts the order and writes its reservation alerts. If the transaction cannot complete, its writes roll back together.

**Atomicity** means the operation succeeds as a unit. **Concurrency control** makes competing operations re-evaluate whether stock is still available. **Idempotency** addresses a different problem: a customer may retry the same request after the server has already committed it. The owner and request ID form a unique key. A matching retry returns the existing reservation. Reusing that key with different reservation details produces a conflict.

Conversion uses a conditional update inside a transaction. It adds the current sale balance to the donation balance, sets sale availability to zero and marks `convertedAt`. The marker prevents a repeated job from transferring stock twice. The five-second timer and startup catch-up perform the work. The sale route independently checks the deadline, so a delayed timer cannot extend the sale.

### Indexes and location search

The buyer rehearsal counts four frequently accessed queries and prints MongoDB's execution statistics. These frequencies describe one scripted walkthrough.

| Action | Executions | Winning index |
|---|---:|---|
| Sign in by email | 1 | `emailNormalized_1` |
| Search nearby listings at two radii | 2 | `pickupLocation_2dsphere` |
| Open buyer reservation history, newest first | 1 | `consumerUserId_1_createdAt_-1` |
| Open the notification inbox twice, newest first | 2 | `recipient_1_createdAt_-1` |

The earlier history query could locate the buyer's records using the owner/request ID index, then had to sort them. The owner/date index supplies the requested order directly.

| Index example | What it contributes |
|---|---|
| Unique normalized email | Gives one login identity per email and handles duplicate registration attempts. |
| `pickupLocation: 2dsphere` | Supports spherical distance queries on GeoJSON points. Coordinates are stored as **longitude, latitude**. |
| `convertedAt, convertAt` | Helps find due listings that have not yet been converted. |
| `listingId, pickupStatus` | Supports finding pending reservations for a batch. |
| Unique `sourceType, sourceId` on impact logs | Enforces one impact entry per collected order or donation claim. |
| TTL indexes | Eventually remove expired sessions, pickup codes and notifications without deleting historical orders and impact records. |

The map search starts with **$geoNear**. It takes the search point and maximum distance in meters, applies the role's availability and time filters, and returns distances. Category and dietary tag filters match whole values case-insensitively. Leaflet plots the returned points. In the rehearsal, MongoDB's execution plan reported **GEO_NEAR_2DSPHERE** using **pickupLocation_2dsphere**. That is evidence of index selection on the fixture. A larger dataset would be needed to measure production performance.

### Pickup verification and TTL

A buyer requests a 12-character code for an active order. The browser receives the code and MongoDB stores its hash. Generating a replacement invalidates the previous code. During the pickup window, only the verified business that owns the listing can submit it. The server checks the code and deadline, consumes the code, marks the order collected and writes an impact record in one transaction. An NGO pickup uses the business's confirmation against the identified claim and scheduled time.

**Why explicitly check time if MongoDB has TTL?** TTL cleanup runs in the background. A code document can still exist briefly after its deadline. Checking expiry on the verification request gives the correct answer at that instant.

### Change streams and live alerts

A verified NGO can save an alert area. When eligible donation stock becomes available, a geospatial query finds subscribers whose saved radius contains the pickup point. Notification documents are written with a unique recipient/event key. The browser opens an authenticated **EventSource** connection. Express watches MongoDB inserts using a **change stream** and sends a server-sent event when relevant data changes. React then reloads the authorized activity. The stored inbox lets a returning user read recent alerts even after closing the browser.

The local database runs as a **replica set** because this implementation uses multi-document transactions and change streams. A single member supports the classroom demonstration. High availability would require additional members and an appropriate deployment.

## 8. Security, roles and administration

Registration creates an account and, where applicable, its organization profile in a transaction. Business and NGO profiles start pending. An admin approves them before they can publish listings or claim food. Consumers can reserve paid-sale stock. The server checks the session, role, ownership and verification status on protected operations.

Login verifies a salted scrypt password hash and issues a random session token in an HTTP-only cookie. The database keeps the token's hash and an eight-hour expiry. Logout removes the session. The cookie uses same-site restrictions and the application enables its secure flag in production mode.

After a verified pickup, the participant can leave one review. A participant can also raise a dispute about their own reservation. Admins can resolve disputes, manage suggested categories and hide or restore listings and reviews with a reason. Hiding a listing removes it from discovery and blocks new reservations while allowing existing commitments to be fulfilled.

## 9. How the dashboard gets its numbers

The reporting route starts with `impactLogs`. **$match** selects the requesting organization's records and optional dates. Admins can use platform-wide scope. **$group** groups by sale or donation, unit and currency, then sums quantities, revenue and available estimates. Grouping by unit avoids adding kilograms and boxes into one misleading total. The CSV export returns individual pickup rows for the same scope and date range.

In the course demo, a buyer collects **one box at PKR 150** and an NGO collects **two boxes**. The ledger contains two rows. Together they show three collected boxes and PKR 150 recovered. Monetary amounts in storage and in the CSV use minor currency units, so PKR 150 appears as **15000**. Revenue is credited only when a collected sale has a simulated paid status.

Meal and CO₂ figures are estimates. A business can supply per-unit factors and a description of their source or method. Collection snapshots those figures. The demo uses fictional factors of one meal and 0.5 kg CO₂ per box, giving three estimated meals and 1.5 kg estimated CO₂ avoided. Without supplied factors, quantity still counts and the report shows estimate coverage.

## 10. Run and verify it yourself

Use Node.js 22.12+ or 24 and npm. Run these commands from the project folder. The first installation needs the packages and the local MongoDB binary.

In Windows PowerShell, if the terminal says `npm.ps1` is blocked, use `npm.cmd` wherever the table says `npm`. For example, run `npm.cmd run demo` to open the classroom version. Command Prompt accepts plain `npm`.

| Command | When to use it |
|---|---|
| `npm install` | Install the dependencies. |
| `npm run demo` | Start fresh fictional accounts and batches at http://127.0.0.1:3100. The terminal prints the password for that run. |
| `npm run dev -- --create-admin admin@example.org` | Create the first administrator and launch the persistent local app. Use your own admin email. |
| `npm run dev` | Restart the regular app at http://127.0.0.1:3000. |
| `npm run demo:check` | Measure the four common queries, inspect their indexes, verify the four-review subset example, and rehearse concurrency, cutoff boundaries and pickup-to-ledger reconciliation. |
| `npm test` | Run the complete integration suite against isolated MongoDB replica sets. |
| `npm run build`, then `npm start` | Build the frontend and serve the built bundle with the API. |

**Try the sample data.** Each demo launch creates four accounts, three listings, one paid buyer reservation and one NGO claim. Sign in as `buyer@demo.test` with the password printed for that launch. Open **Find food** to see the listings and **My reservations** to find the seeded lunch order. The regular app keeps its own accounts and listings across restarts. Regular and demo mode use separate session cookies. The other demo logins and the 15-collection inventory are in the [course walkthrough](COURSE-DEMO.md).

**Try a new account.** From **Sign in**, choose **Create an account** and select what you want to do. Buyers land on **Find food**. Businesses and NGOs see **Verification** while their organization is pending. An administrator opens **Organization reviews** and approves the organization. Choosing **Refresh** then opens **My listings** for the business or **Available donations** for the NGO.

**Reading the test evidence.** Phase 3 checks identity and permissions. Phase 4 checks stock races, retries, conversion and cancellation. Phase 5 tests discovery, buyer and NGO pickup, no-shows, live alerts, scope, exports, disputes and moderation, including the Phase 6 features. Phase 7 seeds the course scenario and sends twelve requests for three boxes. The expected outcome is three successful reservations and nine conflicts. It also checks one millisecond before each tested deadline and at the deadline itself. A separate Chrome walkthrough verified buyer signup, reservation persistence after refresh and sign-in, organization approvals, and navigation at a 375-pixel mobile width.

**Scope to describe accurately in a viva.** Payments are simulated. Organization verification is a manual admin decision. Map background tiles need internet access. The implemented scheduler uses Node's timer. Discovery supports geographic and structured filters. The proposal mentioned node-cron and text indexes, but the shipped scheduler and search routes use the implementations described above. The coursework demo demonstrates correctness on a single-node replica set and a small dataset.

## 11. A short viva rehearsal

| If the examiner asks… | Walk them through… |
|---|---|
| Why keep two balances on one listing? | Both describe the same batch. Conversion can transfer the entire unreserved sale balance with one document update. |
| Why do we still need a transaction? | A reservation changes a listing and creates a separate order or claim. Those writes must commit together. |
| What happens if the buyer clicks twice? | The owner/request ID identifies the original request. A matching retry returns that reservation without another deduction. |
| Can a late scheduled job cause an oversale after cutoff? | The reservation query checks time directly. The job moves the remaining balance, while the query determines whether a new sale is permitted. |
| How do you prove nearby search uses an index? | Run the rehearsal and show the winning stage and index name from MongoDB's execution plan. |
| Why count a pickup instead of a reservation? | The user may cancel or miss collection. Verified pickup gives an auditable event and a unique source for each impact row. |
| How can someone check the dashboard? | Export the same time period, count pickup rows and sum quantities by unit and revenue by currency. Compare the grouped totals. |

For a live presentation, follow the timed steps and role logins in [COURSE-DEMO.md](COURSE-DEMO.md).
