# RescueBite

RescueBite manages discounted surplus-food sales, NGO donation claims, verified pickups, and impact reporting. Requires Node.js 22.12+ or 24 and npm.

Read the [RescueBite explanation guide](PROJECT-GUIDE.md) for the seven build phases, technology choices, database design, worked inventory example and viva questions.

For the course presentation, run `npm run demo` after installing dependencies. The [course demo guide](COURSE-DEMO.md) includes the role logins, timed walkthrough, database diagrams and query-plan rehearsal.

To add a larger, persistent set of fictional presentation data to the regular local database, run `npm run seed:showcase`. It adds 60 listings and linked pickup, impact, review, alert and moderation records without deleting existing data. The command prints the shared password for its showcase accounts; save it for later sign-in. Running it again is safe and makes no additional changes.

## Run locally

From this folder, run `npm install` on first setup. To create the first administrator and start the app, run:

```powershell
npm run dev -- --create-admin admin@example.org
```

Replace the email with your administrator's address. Save the generated password printed in the terminal. Open http://127.0.0.1:3000. For subsequent starts, run `npm run dev`. Use Ctrl+C to stop.

By default the app starts a real single-node MongoDB replica set on loopback and persists accounts in `.data/`. First setup downloads the MongoDB binary. Run one app instance per data directory. To use an existing replica set, set `MONGODB_URI` to its connection string including the intended database name before starting.

## Try the verification workflow

Open the app address printed in the terminal. The first screen is **Sign in**. For a new account, select **Create an account**, enter your email and choose your account type. Buyers go straight to **Find food**. Businesses and NGOs see **Verification** until an administrator approves them. After approval, choose **Refresh**. Navigation includes the destinations for your role.

Regular local accounts persist across restarts. The classroom demo runs at port 3100 with fresh accounts and a new password each launch. Its sign-in screen identifies the temporary session. Demo and regular mode use separate session cookies.

1. Register a business in the app. Its verification status starts as pending.
2. Open a private browser window and sign in as the administrator. Approve the business in Organization reviews.
3. In the business window, select Refresh. Listing management is now accessible. A verified NGO similarly gains access to Donation claims.
4. Register a consumer. The business and NGO API endpoints return HTTP 403 for this account.

## Try the Phase 4 stock workflow

1. With a verified business account, choose **Publish a batch**. Enter one box for sale and two for donation, a sale price, pickup details and the food-safety confirmation. For a quick demo set conversion two minutes ahead, pickup start ten minutes ahead, pickup end twenty minutes ahead, and expiry thirty minutes ahead.
2. Sign in as a consumer and reserve the sale box. Choose a simulated payment status. The reservation appears under **Your reservations**.
3. After conversion and before pickup starts, cancel the order. Refresh the verified NGO account. All three boxes are now available to claim.
4. Claim two boxes and choose a pickup time within the window. Refresh the business account to see one donation box remaining.

The server checks for due conversions at startup and every five seconds. Sale reservations enforce the cutoff on every request. Reservations, claims, and cancellations use MongoDB transactions. Use **Refresh** to reload a workspace after another account changes stock.

## Discovery and pickup

To try discovery, sign in as a consumer or verified NGO. Open **Filters** and enable **Search around a location**. Then enter coordinates or use your device location, set a radius and select **Find listings**. Choose **Map** to view pickup locations. Map tiles come from OpenStreetMap. Category and dietary filters match whole values regardless of case.

For a buyer pickup, reserve a box and select **Get pickup code**. During the pickup window the verified business enters that code in its **Pickup queue**. Generating another code replaces the previous one. For an NGO claim, the queue shows the organization and scheduled time, and the business confirms collection directly. Refresh to see updated statuses. Closing the pickup window marks outstanding reservations as no-shows. Only completed pickups create an impact record.

## Alerts, reports and administration

Select the **Alerts** bell, then **Set alert area** to save a nearby search area as a buyer or verified NGO. New listings and converted donations generate alerts within the saved radius. Reservations, cancellations and collections create alerts for the participant and business. MongoDB change streams deliver live updates while the browser is open. The inbox keeps the latest 100 alerts for up to 30 days.

Under **Pickup impact**, verified organizations see their own pickups and admins see platform totals. Set a date range and download the pickup ledger to reconcile quantities and recovered revenue. Revenue in the CSV uses minor currency units. Units and currencies are grouped separately. A business may enter optional meal and CO₂ factors with a source and calculation method when publishing a batch. Reports show how many pickups have an estimate. Older pickups without factors still count toward the measured totals.

Buyers and NGOs can review a business after collection or report an issue from their reservation history. Admins can resolve disputes, hide or restore listings and reviews with a reason, maintain suggested food categories, and export the moderation and resolution history. Hiding a listing stops new reservations while existing pickups remain accessible.

## Frontend

Food photos are illustrative. Saved listings are kept per account in this browser. The optional remember-email setting stores only the email address. Use the profile initials to sign out. On narrow screens, open the menu to access the workspace pages.

## Checks

`npm test` runs the HTTP integration tests against isolated replica sets, including change-stream delivery and dashboard reconciliation. `npm run build` produces the React bundle. Use `npm start` to serve the built bundle and API together.

## Deploy for free

The included [`render.yaml`](render.yaml) configures a free Render web service. This app needs a MongoDB replica set because it uses transactions and change streams. In Atlas, create a database user with only read/write access to the `rescuebite` database. Render free services have no fixed outbound IP, so Atlas must allow `0.0.0.0/0`; use a strong unique password.

Use `rescuebite` as the database name in the Atlas connection string and URL-encode special characters in its password. Connect the GitHub repository and select the `deployment/render-free` branch in Render using **New > Blueprint**. Supply the connection string as the `MONGODB_URI` secret when prompted. The blueprint configures Node 24, the production build and start commands, and a health check. Do not configure a disk; Render free filesystems are ephemeral.

Create the first administrator once from your computer, using the same private Atlas connection string in PowerShell:

```powershell
$env:MONGODB_URI = "your-private-atlas-connection-string"
npm start -- --create-admin admin@example.org
```

Keep the generated password private. Do not run `--seed-demo` against production. The free Render service may sleep when idle and take a short time to wake up.
