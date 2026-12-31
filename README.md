# Wholesale orders

Wholesale catalog and order desk. Products, SKUs, and prices come from the catalog. Test fields stay empty until they are added in admin.

## What is ready

- Counterparty catalog and order form (company, contact, quantities)
- Admin screens to add or edit products, prices, and tests
- Hide or show a product from Admin, then Products or Prices (filter All, Visible or Hidden). A hidden product leaves the catalog, the order form and customers' COAs, and new orders for it are refused. Past orders, invoices and batches still show it. Products added from the retail site (migration 017) start hidden with no price until they are priced and shown.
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

## Order status emails

- When the operator marks an order paid (in full or in part), shipped, cancelled or restored, the customer is emailed. Password customers get it at their login email; an order with no account uses the email typed on the order. Undo, edits and batch numbers send nothing, except new tracking numbers on a shipment the customer was already told about.
- Each order in Admin, then Orders, lists the customer emails and whether each was sent. Mark paid, Mark shipped and Cancel have a "Don't email the customer" box.
- Customers turn the emails off on the account page, or with the link in any email (no login needed).
- Links in emails use `APP_BASE_URL`, or `https://wholesale-orders-4a71.apps.grok.bot` when it is unset.
- Local testing only: `MAIL_TEST_TRANSPORT=capture` writes every email to `.mail-capture/` instead of sending it, and `MAIL_TEST_TRANSPORT=fail` makes every send fail. Production builds ignore both.

## Certificates of analysis

- Admin, then COAs: drag PDFs onto a product (or choose them), give each a COA date, an optional lot and laboratory, and show it to all approved customers or to chosen ones.
- Approved customers see the COAs shown to them on each catalog row, labelled "COA · <date>", and open the PDF in a new tab from `/api/coas/<id>`, which checks access on every request.
- Files are stored in Postgres (`product_coa_files`), apart from their details (`product_coas`), so lists never read them. Each file is a PDF of at most 10 MB, checked by its `%PDF-` header, and a product holds at most 50.
- COA inbox (top of the COAs tab): drop many PDFs, or a whole folder. The site reads each PDF's text, file name and folder, and matches the product (by name, SKU or a match name) and the customer (by company, contact name or a match name). When the product and the COA date are certain, the COA is filed on that product. If its customer is recognised it is shown only to that customer; otherwise it waits on the product, shown to no one, until the operator assigns it. Otherwise it waits in the inbox with the reasons and the site's best guesses, and the operator picks the product, customer and date. The same PDF is never filed twice.
- Match names: other names a COA may use for a product or a customer. After adding one, "Read waiting COAs again" re-checks the inbox.
- Customers see a "COA on file" mark on catalog rows they have certificates for, can filter to those products, and find every certificate shared with them in the COA library on their account page.
- Direct Dropbox sync is planned; for now, download the Dropbox folder and drop it into the inbox.
- Email import (COAs tab): "Check email for COAs" reads PDFs attached to emails under one Gmail label, "COAs" by default (set `COA_EMAIL_LABEL` to use another). It signs in to `imap.gmail.com` with the same `GMAIL_USER` and `GMAIL_APP_PASSWORD` that send mail, opens only that label, and never moves or deletes mail. Each PDF goes through the COA inbox; the vendor comes from the sender's name or domain, the subject or the PDF text, and anything that does not match waits in the inbox. Every email is recorded by its Message-ID (`email_coa_messages`, with each PDF's hash in `email_coa_attachments`), so it is read once, and an email with a COA on it gets the Gmail label "COA filed". Emails without a PDF are recorded and left alone. One check reads at most 50 emails. Create the label in Gmail and add a filter per vendor address that applies it; IMAP must be allowed for the account (on Google Workspace, an admin setting). Local testing only: `COA_EMAIL_TEST_DIR=<folder>` serves that folder's `.eml` files as the "COAs" label instead of Gmail; production builds ignore it.

## Inventory

- Admin, then Inventory: a wholesale order overview (outstanding, not paid, paid but not shipped, shipped this week and month, units committed per product) that links into the Orders tab, and a rough warehouse ledger.
- The ledger (`inventory_movements`) is append-only. On hand is the sum of a product's movements: received, adjust/count, shipped order, damaged/sample and ShipStation sync. Each product shows on hand, committed (on orders not cancelled and not shipped), available, an editable low-stock threshold and its last movement, with a history and a CSV export.
- Marking an order shipped writes its shipped movements in the same transaction, once per order line (and batch). Undo shipped or cancelling the order reverses them; restoring an order that is still shipped writes them again.
- "Sync from ShipStation" reads `GET /v2/inventory` with `SHIPSTATION_API_KEY` (a V2 key from ShipStation Settings > Account > API Settings), matches SKUs, and shows a preview. Apply writes "ShipStation sync" adjustments to the ledger only; nothing is ever written to ShipStation. ShipStation only returns counts for products that use its own inventory feature.
- Local testing only: `SHIPSTATION_MOCK=1` makes the sync read canned data instead of the API. Production builds ignore it.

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
- Dropbox pull (COAs tab): "Pull new COAs from Dropbox" reads new PDFs from the vendor folders /Synthesis Peptide COAs, /Cellora Labs COAs, /Aurakems and /G3 COAs (set in `src/lib/dropbox.ts`). Each folder is that vendor's, files that are not certificates are skipped, and each file revision is read once. Vendors without an account yet still get their COAs filed, unassigned. It needs `DROPBOX_APP_KEY`, `DROPBOX_APP_SECRET` and `DROPBOX_REFRESH_TOKEN` with the `files.metadata.read` and `files.content.read` scopes.
