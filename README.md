# Wholesale orders

Wholesale catalog and order desk. Products, SKUs, and prices come from the catalog. Test fields stay empty until they are added in admin.

## What is ready

- Counterparty catalog and order form (company, contact, quantities)
- Admin screens to add or edit products, prices, and tests
- Order review, invoice generation, and PDF fulfillment export
- Payment methods on every invoice, its PDF, and the order confirmation: wire details edited in admin, and cryptocurrency with a 5% saving
- Catalog and orders stored in the app database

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
