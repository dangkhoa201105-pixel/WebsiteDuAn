# Backend operations

## Scheduled library worker

Run the worker as a separate process from the Next.js web server:

```powershell
npm run worker:library
```

It checks reservation expirations, expires online rentals, forfeits overdue physical-rental deposits, and creates due-soon/overdue notifications immediately at startup and then every 60 seconds. When explicitly enabled and fully configured, it also reconciles expired PayOS links, cancels them at PayOS before releasing reserved stock, and records successful payments missed by the webhook. In development, when `PAYOS_SANDBOX_ENABLED=true`, it also expires unpaid sandbox purchase and rental QR requests. Configure `LIBRARY_WORKER_INTERVAL_SECONDS` to an integer from 10 to 3600. Keep one worker instance active; state changes and notification upserts are stored in PostgreSQL, so restarting the worker is safe. The online reader checks the due time directly, so access is denied at expiry even if the worker is not running. The worker is required to persist the online `EXPIRED` state and offline deposit forfeiture in the background. Stop it with Ctrl+C or the process manager's graceful `SIGTERM`.

Worker output is newline-delimited JSON and never includes credentials, tokens, or notification contents.

## Integration tests

Run unit tests and the optional PostgreSQL integration tests:

```powershell
npm test
```

Catalog validation tests run without a database. The reservation-expiry, reservation-transaction, and concurrent-copy-claim tests require `TEST_DATABASE_URL` to point to a separate disposable PostgreSQL database with the current migrations applied.

For this project, the local PostgreSQL test database can be prepared and tested with PowerShell:

```powershell
npm run test:integration:local
```

This command verifies `DATABASE_URL` points to local `booknest`, checks that the PostgreSQL role has `CREATEDB`, creates a uniquely named disposable database, applies migrations, runs the test suite, terminates only connections to that generated database, and drops it. It refuses remote hosts or a database with another name. Never point `.env` at production for this command. The suite also leaves fixture cleanup in `finally` blocks in case the process is interrupted before database cleanup.

## Postman API verification

Import [BookNest.postman_collection.json](../postman/BookNest.postman_collection.json) into Postman. Set the collection variables `customerPassword` and `adminPassword` to the seeded demo passwords or to dedicated test-account passwords. Run the requests in collection order with the local application available at `baseUrl`. Postman's cookie jar carries the HttpOnly session cookie between requests; the collection does not store or manually expose JWTs.

The collection exercises health checks, catalog filtering, customer/admin authentication, session listing, loan and return, reservation creation and cancellation, reading profiles, security alerts, and inventory history. Loan, reservation, and return requests create demo records; use a disposable demo database if you want a clean repeatable presentation.

## Service-layer example

The reservation HTTP route now delegates its business transaction to `src/lib/services/reservation-service.ts`. That service owns the book/loan eligibility checks, FIFO promotion, stock synchronization, notification, and audit log; the route remains responsible for authentication, input parsing, HTTP status codes, and error mapping. A PostgreSQL integration test checks that these related writes commit together and that the database's active-reservation constraint rejects a duplicate.

## Online reading access

Renting has separate online ebook and offline physical-book modes. Both are fixed seven-day demo rentals:

- Online rental charges 70% of the book's configured sale price. It does not consume a physical copy. Reading API access is denied as soon as the due date is reached; the worker then marks the rental `EXPIRED`.
- Offline rental charges a net 60% of the configured sale price and collects 100% up front as a simulated deposit. Staff record the physical return at `/staff/loans`; an on-time return records a simulated 40% refund. An overdue return forfeits the deposit, and the worker persists forfeiture once the due date passes. A lost book forfeits the full deposit; existing damage fees may still apply.
- No extension is offered for new fixed-term rental packages.
- A purchase grants permanent reading access only after the order is confirmed and marked paid. Pending cash/PayOS orders do not grant access.
- Online renters and buyers can find entitled books in `/account/library` and open `/books/{bookId}/read`. Offline rentals do not grant online reading access. The server rechecks entitlement whenever the private reading API is requested; the page also refreshes access periodically while open.
- Admins add authorized plain-text ebook content on `/admin/books/{bookId}`. Seed books do not include full text. The content is not returned by the public catalog or loan/reservation APIs.

The browser must receive text to display it, so this is access control, not DRM: an authorized reader can still copy content while access is active. Only upload or enter text that BookNest is licensed to distribute.

## PayOS payment integration

PayOS currently does **not** provide a separate sandbox. Creating a checkout link and paying it uses the live payment service and can move real money. The application never enables PayOS by default, and automated tests do not call the PayOS API.

#### BookNest local sandbox (no real payment)

BookNest includes a separate local payment-flow simulator because PayOS does not provide a provider sandbox for this integration. Set `PAYOS_SANDBOX_ENABLED=true` only in a local development environment and restart Next.js. The purchase and online-rental pages then offer **PayOS sandbox**: it creates a QR containing a `booknest-sandbox://` test payload, and a clearly labeled button can simulate confirmation. This QR is **not a bank transfer QR**, is not accepted by banking apps, does not contact PayOS, and does not move money. Sandbox orders are stored as `PAYOS_SANDBOX` so they cannot be confused with real PayOS transactions. The server disables sandbox routes when `NODE_ENV=production`, and the sandbox payment simulation checks the signed-in order owner and expiry. To test automatic expiry, run the library worker.

This simulator tests BookNest's pending/paid/expired states, ownership, idempotency, purchase fulfillment, and rental entitlement. It does **not** test PayOS credentials, the actual Vietcombank transfer, PayOS QR rendering, or PayOS webhook delivery. Do not present it to customers as a real payment option.

Only set these values in a local ignored environment file such as `.env.local` after you are ready to use live payments. Never paste credentials into chat or commit them:

```dotenv
PAYOS_CLIENT_ID=
PAYOS_API_KEY=
PAYOS_CHECKSUM_KEY=
PAYOS_RETURN_URL=http://localhost:3000/account/history?payment=success
PAYOS_CANCEL_URL=http://localhost:3000/account/history?payment=cancel
PAYOS_MAX_PAYMENT_AMOUNT_VND=
PAYOS_REAL_PAYMENTS_ENABLED=false
PAYOS_REAL_PAYMENTS_CONFIRMATION=
```

To intentionally enable live payments, set `PAYOS_REAL_PAYMENTS_ENABLED=true`, set `PAYOS_REAL_PAYMENTS_CONFIRMATION=I_UNDERSTAND_REAL_PAYMENTS`, and choose an appropriate `PAYOS_MAX_PAYMENT_AMOUNT_VND` cap. The cap must be at least the total of the order you intend to pay; it limits real payments and is not a sandbox amount. Production return/cancel URLs must use HTTPS. Restart the application after changing environment settings. Disabling new checkout requests does not revoke links already issued by PayOS; those links expire after 30 minutes.

### Automatic demo payment (no real money)

1. Sign in, choose **Mua sách · quyền đọc vô thời hạn (mô phỏng)** on an in-stock sale item, and confirm.
2. The normal order transaction decrements sale stock, records the inventory movement, and marks the simulated payment paid. No provider, merchant secret, or transfer is involved.
3. Open `/account/history` to see the order with payment method **Mô phỏng** and status **Đã thanh toán**. Open `/account/library` for its permanent reading entitlement; a reader opens only after an admin adds ebook content.

### Optional live PayOS flow

Live PayOS is a separate opt-in API flow, not the automatic demo flow. When explicitly enabled and configured, send `POST /api/orders` with `paymentMethod: "PAYOS"`, a list of `bookId`/`quantity` items, and an `Idempotency-Key`; after the shipping fee is quoted, the customer can open the PayOS QR from `/account/history`. `POST /api/orders/{id}/checkout` creates or retrieves that QR. Online rentals can also use PayOS: send `POST /api/loans` with `rentalMode: "ONLINE"`, `paymentMethod: "PAYOS"`, rental items, and an `Idempotency-Key`; the response contains the QR and a payment deadline. `POST /api/loans/{loanRequestId}/checkout` retries or retrieves the QR, and `GET` on that route reports payment status. Online access and the seven-day rental period begin only after the signed webhook confirms the full amount. Physical rentals continue to be paid at staff handover and are not changed by this flow.

Register `https://<your-public-https-domain>/api/payments/payos/webhook` in the PayOS channel settings. Do not treat the browser return URL as proof of payment; only the signed webhook or server-side PayOS reconciliation marks an order or rental as paid. Start `npm run worker:library` so expired unpaid links are canceled and pending online rentals are expired safely.

Example online rental request:

```json
{
  "rentalMode": "ONLINE",
  "paymentMethod": "PAYOS",
  "items": [{ "bookId": "<book-id>", "days": 7 }]
}
```

The PayOS rental QR charges the configured online rental fee (70% of the book's sale price) and no physical-book deposit. A full, verified payment activates reading access and starts the seven-day period. A payment received after expiry is recorded for manual reconciliation and does not activate access or automatically refund money.

`GET /api/payments/payos/status` reports whether real PayOS is ready and whether the local sandbox is enabled; it never returns secret values. Real and sandbox methods are separate; simulated demo checkout remains available separately and never contacts PayOS.

Example request body:

```json
{
  "paymentMethod": "PAYOS",
  "items": [{ "bookId": "<book-id>", "quantity": 1 }]
}
```

Test the disabled-by-default behavior first: without the explicit enable and confirmation settings, the API returns `503` and does not create an order or contact PayOS. Do not describe this integration as sandbox-tested; a live end-to-end payment requires a real transaction.

## SePay bank-transfer payments

SePay payments use a locally generated VietQR payload with the exact VND amount and a unique `BN` reference. The QR is rendered in the browser; BookNest does not send the receiving account number or payment code to an external QR-image service. A purchase can be paid after staff quote shipping. An online rental is activated, and its seven-day period starts, only after the webhook confirms the exact full amount. Physical rentals continue to use the existing handover flow.

The webhook matches only incoming transfers to the configured receiving account and an exact pending payment reference and amount. SePay transaction IDs are recorded with a mode-specific unique key so retries are idempotent. Wrong-account, unmatched, wrong-amount, duplicate, and late payments do not grant access or prepare an order; exceptions are recorded for staff reconciliation. Late or mismatched transfers require manual review/refund. Run `npm run worker:library` to expire unpaid SePay QR codes and release reserved stock safely.

#### Test mode (no real money)

Use SePay's isolated Test mode first. Configure its test account, bank BIN, and webhook HMAC secret only in a local ignored `.env.local`:

```dotenv
SEPAY_TEST_ENABLED=true
SEPAY_TEST_BANK_ACCOUNT=
SEPAY_TEST_BANK_BIN=970436
SEPAY_TEST_WEBHOOK_SECRET=
SEPAY_TEST_MAX_PAYMENT_AMOUNT_VND=5000
```

In the SePay Test dashboard, set the notification URL to `https://<your-public-test-tunnel>/api/payments/sepay/test-webhook` and configure payment-code extraction with prefix `BN`. The local test route is disabled when `NODE_ENV=production`; expose a local development server through an HTTPS tunnel to receive SePay's simulated events. The test QR is for reference only: confirm transfers using SePay Test mode's simulator, not by sending money to it. Never use live bank details or a live webhook secret in this test configuration.

#### Live mode (real transfers)

Keep live checkout disabled until the receiving account and webhook are verified. Put these values into `.env.local` or your deployment's encrypted environment settings; never paste credentials or HMAC secrets into chat or commit them:

```dotenv
SEPAY_BANK_ACCOUNT=
SEPAY_BANK_BIN=970436
SEPAY_WEBHOOK_SECRET=
SEPAY_MAX_PAYMENT_AMOUNT_VND=5000
SEPAY_REAL_PAYMENTS_ENABLED=false
SEPAY_REAL_PAYMENTS_CONFIRMATION=
```

Use the six-digit BIN for the bank that owns the receiving account (`970436` is Vietcombank). The account number must be the account linked to SePay. Copy the webhook HMAC secret from the SePay webhook configuration; it is not an API key. Set the payment-code extraction prefix to `BN` in SePay so it returns the same transfer reference embedded in each QR.

After confirming the configuration and the maximum amount you intend to accept, explicitly set `SEPAY_REAL_PAYMENTS_ENABLED=true` and `SEPAY_REAL_PAYMENTS_CONFIRMATION=I_UNDERSTAND_REAL_PAYMENTS`. `SEPAY_MAX_PAYMENT_AMOUNT_VND` is a hard per-payment limit and cannot exceed 2,000,000,000 VND in this application. Keep it low during initial live testing. The UI only offers real SePay checkout when every required setting is present and the explicit live enablement is active.

Register this public HTTPS webhook URL in SePay Live:

```text
https://<your-domain>/api/payments/sepay/webhook
```

SePay signs the timestamp and exact raw request body with HMAC-SHA256. BookNest rejects invalid signatures and timestamps outside a five-minute replay window, and responds `{"success":true}` for successfully recorded events. Do not rely on the browser return page or QR scan as payment proof; only this signed webhook can mark the order paid. For online rentals it also activates access; for purchases it advances the paid order to preparation.

`GET /api/payments/sepay/status` returns only `liveReady` and `testReady` booleans. Restart the application after changing settings. Confirm configuration, QR amount/reference, webhook delivery, duplicate delivery, amount mismatch, and expiry in SePay Test mode before enabling live checkout. An actual live transfer is still required to prove the bank connection end to end.

## BookNest Xu (MVP)

The MVP adds a user coin wallet and a server-written transaction ledger. A coin is worth 10 VND (100 coins = 1,000 VND). Customers can redeem coins only on purchase orders, never on rentals or shipping, and coin discounts can use at most the remaining portion of a 30% combined product-discount limit after a voucher. Coin balances cannot be transferred, withdrawn, or expired.

The server reserves redeemed coins in the same transaction that creates the order. It refunds those coins if the unpaid order is cancelled or expires. Coins are earned only when staff records an order as delivered and it is paid (including cash-on-delivery collected at handover): 1 coin per 1,000 VND of product subtotal remaining after voucher and coin discounts. The order transition and coin credit share one database transaction; unique ledger idempotency keys prevent duplicate credits. Existing orders are not backfilled. Account holders can view their balance and the latest 100 ledger entries at `/account/coins`.

Lucky Spin grants one free play per user per Vietnam calendar day. Its server-side odds are 35%/25%/18%/12%/6%/3%/0.5% for 5/10/25/50/100/200/500 coins, 0.4% for a 10% voucher, and 0.1% for a 20% voucher. Coin prizes are recorded in the same wallet ledger as other coin changes. Spin vouchers are private to the winning user, valid for 30 days, require a 100,000 VND product subtotal, and cap the discount at 50,000 VND. The purchase-return/refund workflow is not part of the current application; if one is introduced, it must reverse/reconcile coin rewards before being used for orders that have already earned coins.

The additive migration is `prisma/migrations/20261207120000_booknest_coins_mvp`. This change only creates coin tables and adds non-null defaulted columns to `Order`; it does not migrate or rewrite existing book, order, or voucher records. Do not manually run `prisma migrate deploy` against production during development. The existing production build script applies pending migrations, so validate the SQL on a disposable migrated test database and review the intended production target before deploying.

## OpenAPI

The generated API contract is available from the running application at:

```text
GET /api/openapi
```

Import that JSON URL into Postman or Swagger Editor. The specification derives its server URL from the incoming request.

Catalog query filters:

| Parameter | Meaning |
| --- | --- |
| `q` | Search title and author |
| `category` | Exact category name |
| `page`, `limit` | Page number and page size (maximum 50) |
| `minPrice`, `maxPrice` | Inclusive daily rental price bounds |
| `availableOnly` | Only books with at least one copy available |
| `sort` | `featured`, `newest`, `price_asc`, `price_desc`, or `title` |

## Request diagnostics

API requests receive an `x-request-id` response header. When a critical transaction fails, the API response includes that identifier and structured server logs record the request ID, method, path, and safe error code/name. Do not add credentials, tokens, or raw request bodies to logs.

## Importing the BookNest catalog

The catalog import reads the existing 56-book dataset from `src/lib/books.ts`; it does not replace that file or run migrations. After confirming `DATABASE_URL` points to the intended database, run:

```powershell
npx prisma generate
npm run db:seed:catalog
```

The import creates missing categories and books only. Existing categories are matched by name and left unchanged; existing books are skipped. For newly inserted books, it also creates physical-copy inventory and intake movements matching the catalog's total and available counts. The writes are idempotent and can be safely resumed if interrupted; running the command again does not add duplicate books or reset completed inventory. Review the printed inserted and total counts after it completes.

## PostgreSQL backup and restore

Install PostgreSQL client tools (`pg_dump` and `pg_restore`) on the machine performing backups. Store backups outside the web root and restrict access because they contain account and transaction data.

Create a timestamped custom-format backup in PowerShell:

```powershell
New-Item -ItemType Directory -Force .\backup | Out-Null
$file = ".\backup\booknest-$(Get-Date -Format 'yyyyMMdd-HHmmss').dump"
pg_dump --format=custom --no-owner --file=$file $env:DATABASE_URL
```

Restore into a **separate empty staging database** first:

```powershell
pg_restore --no-owner --dbname=$env:RESTORE_DATABASE_URL .\backup\booknest-YYYYMMDD-HHMMSS.dump
```

Check the restored database with `npx prisma migrate status` and the application's database health endpoint before considering the backup usable. Do not use `--clean` against a shared or production database. Schedule backups and retention in the database host or deployment platform; the application does not currently run database backups itself.
