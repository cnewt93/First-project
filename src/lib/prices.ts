import { isAdmin, type VerifiedViewer } from "./auth";
import { listProducts } from "./catalog";
import { sql } from "./db";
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

export async function saveCustomerPrice(input: {
  stage: string;
  viewerSub: string;
  productId: number;
  priceCents: number | null;
}): Promise<void> {
  if (input.priceCents === null) {
    await sql(
      `delete from customer_prices
       where app_stage = $1 and viewer_sub = $2 and product_id = $3`,
      [input.stage, input.viewerSub, input.productId],
    );
    return;
  }
  await sql(
    `insert into customer_prices (app_stage, viewer_sub, product_id, price_cents, updated_at)
     values ($1, $2, $3, $4, now())
     on conflict (app_stage, viewer_sub, product_id)
     do update set price_cents = excluded.price_cents, updated_at = now()`,
    [input.stage, input.viewerSub, input.productId, input.priceCents],
  );
}

export async function listProductsForViewer(viewer: VerifiedViewer, stage: string): Promise<Product[]> {
  const products = await listProducts(stage);
  if (isAdmin(viewer)) return products;
  const overrides = await listCustomerPrices(stage, viewer.sub);
  if (overrides.size === 0) return products;
  return products.map((product) => {
    const custom = overrides.get(product.id);
    return custom === undefined ? product : { ...product, price_cents: custom };
  });
}
