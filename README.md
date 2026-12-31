# Wholesale orders

Shell for a wholesale catalog and order desk. The catalog starts empty. Products, prices, and tests are added later in the admin screens.

## What is ready

- Counterparty catalog and order form (company, contact, quantities)
- Admin screens to add or edit products, prices, and tests
- Order review, invoice generation, and PDF fulfillment export
- Catalog and orders stored in the app database

## What is left to fill in

- Product names, SKUs, units, and descriptions
- Wholesale prices
- Test records
- Orders from counterparties

## Local run

```bash
npm install
env -u DATABASE_URL npm run dev
```

The local server stores data in `.pglite/`. The published app uses its own Postgres database.
