import { isAdmin, type SiteViewer } from "./auth";
import { listVisibleProducts } from "./catalog";
import { sql, transaction } from "./db";
import type { Product } from "./types";

type PriceRow = {
  product_id: string | number;
  price_cents: string | number;
};

export async function listCustomerPrices(
  stage: string,
  viewerSub: string,
): Promise<Map<number, number>> {
  const rows = await sql<PriceRow>(
    `select product_id, price_cents
     from customer_prices
     where app_stage = $1 and viewer_sub = $2`,
    [stage, viewerSub],
  );
  return new Map(rows.map((row) => [Number(row.product_id), Number(row.price_cents)]));
}

export async function listAllCustomerPrices(
  stage: string,
): Promise<{ viewer_sub: string; product_id: number; price_cents: number }[]> {
  const rows = await sql<PriceRow & { viewer_sub: string }>(
    `select viewer_sub, product_id, price_cents
     from customer_prices
     where app_stage = $1
     order by viewer_sub, product_id`,
    [stage],
  );
  return rows.map((row) => ({
    viewer_sub: row.viewer_sub,
    product_id: Number(row.product_id),
    price_cents: Number(row.price_cents),
  }));
}

export type PriceChange = {
  productId: number;
  priceCents: number | null;
  // The price the operator was looking at when they made the change.
  expectedCents: number | null;
};

export type SavePricesResult =
  | { status: "saved" }
  | { status: "conflict"; conflicts: { productId: number; currentCents: number | null }[] }
  | { status: "unknown-products"; productIds: number[] }
  | { status: "unknown-account" };

/**
 * Saves every change or none. With a viewerSub it sets that account's own prices, where null
 * goes back to the catalog price. Without one it sets catalog prices.
 */
export async function savePrices(input: {
  stage: string;
  viewerSub: string | null;
  changes: PriceChange[];
}): Promise<SavePricesResult> {
  const { stage, viewerSub, changes } = input;
  const productIds = changes.map((change) => change.productId);
  const cents = changes.map((change) => change.priceCents);

  return transaction<SavePricesResult>(async (query) => {
    if (viewerSub !== null) {
      // A price that does not exist yet has no row to lock, so saves for one account queue on the account.
      const accounts = await query(
        `select id from access_accounts
         where app_stage = $1 and viewer_sub = $2 and status = 'approved'
         for update`,
        [stage, viewerSub],
      );
      if (accounts.length === 0) return { status: "unknown-account" };
    }

    const products = await query<{ id: string | number; price_cents: string | number | null }>(
      `select id, price_cents from products
       where app_stage = $1 and id = any($2::bigint[])
       order by id
       ${viewerSub === null ? "for no key update" : ""}`,
      [stage, productIds],
    );
    const catalog = new Map(
      products.map((row) => [Number(row.id), row.price_cents === null ? null : Number(row.price_cents)]),
    );
    const unknown = productIds.filter((id) => !catalog.has(id));
    if (unknown.length > 0) return { status: "unknown-products", productIds: unknown };

    let current = catalog;
    if (viewerSub !== null) {
      const overrides = await query<PriceRow>(
        `select product_id, price_cents from customer_prices
         where app_stage = $1 and viewer_sub = $2 and product_id = any($3::bigint[])`,
        [stage, viewerSub, productIds],
      );
      current = new Map(overrides.map((row) => [Number(row.product_id), Number(row.price_cents)]));
    }

    const conflicts = changes
      .map((change) => ({ change, currentCents: current.get(change.productId) ?? null }))
      // A row already at the requested price is a repeat of a save whose reply was lost, not a conflict.
      .filter(({ change, currentCents }) => currentCents !== change.expectedCents && currentCents !== change.priceCents)
      .map(({ change, currentCents }) => ({ productId: change.productId, currentCents }));
    if (conflicts.length > 0) return { status: "conflict", conflicts };

    if (viewerSub === null) {
      await query(
        `update products
         set price_cents = change.price_cents, updated_at = now()
         from unnest($2::bigint[], $3::integer[]) as change (product_id, price_cents)
         where products.app_stage = $1 and products.id = change.product_id`,
        [stage, productIds, cents],
      );
      return { status: "saved" };
    }
    await query(
      `delete from customer_prices
       using unnest($3::bigint[], $4::integer[]) as change (product_id, price_cents)
       where customer_prices.app_stage = $1
         and customer_prices.viewer_sub = $2
         and customer_prices.product_id = change.product_id
         and change.price_cents is null`,
      [stage, viewerSub, productIds, cents],
    );
    await query(
      `insert into customer_prices (app_stage, viewer_sub, product_id, price_cents, updated_at)
       select $1, $2, change.product_id, change.price_cents, now()
       from unnest($3::bigint[], $4::integer[]) as change (product_id, price_cents)
       where change.price_cents is not null
       on conflict (app_stage, viewer_sub, product_id)
       do update set price_cents = excluded.price_cents, updated_at = now()`,
      [stage, viewerSub, productIds, cents],
    );
    return { status: "saved" };
  });
}

// The catalog and order form. Hidden products are left out for the operator too, so the
// catalog shows what customers see and nobody can order a hidden product.
export async function listProductsForViewer(viewer: SiteViewer, stage: string): Promise<Product[]> {
  const products = await listVisibleProducts(stage);
  if (isAdmin(viewer)) return products;
  const overrides = await listCustomerPrices(stage, viewer.sub);
  if (overrides.size === 0) return products;
  return products.map((product) => {
    const custom = overrides.get(product.id);
    return custom === undefined ? product : { ...product, price_cents: custom };
  });
}
