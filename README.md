# Wholesale orders

Wholesale catalog and order desk. Products, SKUs, and prices come from the catalog. Test fields stay empty until they are added in admin.

## What is ready

- Counterparty catalog and order form (company, contact, quantities)
- Admin screens to add or edit products, prices, and tests
- Order review, invoice generation, and PDF fulfillment export
- Orders desk showing what is outstanding, unpaid, paid and shipped, with payments, carriers and tracking numbers recorded by the operator
- Batch numbers with lid/crimp colors on order lines, with an edit history, batch search, and a record of batches per product
- Payment methods on every invoice, its PDF, and the order confirmation: wire details edited in admin, and cryptocurrency with a 5% saving
- Catalog and orders stored in the app database

## Customer accounts

- Visitors register on the homepage with an email and password. The account starts as pending, and Admin, then Access, approves or denies it.
- A login is a row in `customer_accounts` whose `viewer_sub` is `customer:<uuid>`. `access_accounts`, `customer_prices` and `orders` use that same value, next to the platform identities they already held.
- Emails are not verified. A registration never joins an existing account because the email matches.
- For a forgotten password, the operator creates a reset link in Admin, then Access. It works once and expires after 24 hours.
- Registration and order emails need `GMAIL_USER` and `GMAIL_APP_PASSWORD`. Without them nothing is sent, and the registration still appears in Admin.

## What is left to fill in

- Test records
- Orders from counterparties

## Local run

```bash
npm install
env -u DATABASE_URL npm run dev
```

Run the tests with `npm test` (Node 22.15 or newer).

The local server stores data in `.pglite/`. The published app uses its own Postgres database.
