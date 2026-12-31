import { sql } from "./db";
import type { Product, ProductTest } from "./types";

export type { Product, ProductTest };

type ProductRow = Omit<Product, "tests" | "id" | "price_cents" | "hidden"> & {
  id: string | number;
  price_cents: string | number | null;
  hidden: boolean | null;
};

type TestRow = Omit<ProductTest, "id" | "product_id"> & {
  id: string | number;
  product_id: string | number;
  tested_on: string | Date | null;
};

function asId(value: string | number): number {
  return Number(value);
}

function asCents(value: string | number | null): number | null {
  if (value === null || value === undefined || value === "") return null;
  return Number(value);
}

function asDate(value: string | Date | null): string | null {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).slice(0, 10);
}

const SHEET_SKU_ORDER = [
  "SAM-10",
  "SAM-50",
  "AOD-9604",
  "ARA-290",
  "BPC-10",
  "BPC-TB-20",
  "CAG-10",
  "CJC-1295",
  "DSIP-10",
  "EPIT-10",
  "EPIT-50",
  "GHK-50",
  "GLOW-70",
  "GLUT-1500",
  "IPA-10",
  "KISS",
  "KLOW",
  "KPV-10",
  "LL-37",
  "MOTS-10",
  "MOTSC-40",
  "MT-1",
  "MT-2",
  "NAD-500",
  "OXYT-2",
  "PHOS-100",
  "PT141-10",
  "RETA-10",
  "RETA-20",
  "RETA-36",
  "SELA-10",
  "SELA-30",
  "SEMA-10",
  "SEMA-20",
  "SERM-10",
  "SS-10",
  "SS-50",
  "SX-10",
  "SX-30",
  "TA1-10",
  "TB500-10",
  "TESA-10",
  "TRZ-10",
  "TRZ-15",
  "TRZ-30",
  "TRZ-60",
  "VIP-10",
];

/** Every product, hidden ones included, for admin. Customers get listVisibleProducts. */
export async function listProducts(stage: string): Promise<Product[]> {
  const products = await sql<ProductRow>(
    `select id, name, sku, unit, description, price_cents, hidden
     from products
     where app_stage = $1
     order by id asc`,
    [stage],
  );
  const rank = new Map(SHEET_SKU_ORDER.map((sku, index) => [sku, index]));
  products.sort((left, right) => {
    const leftRank = left.sku ? rank.get(left.sku) : undefined;
    const rightRank = right.sku ? rank.get(right.sku) : undefined;
    if (leftRank !== undefined && rightRank !== undefined && leftRank !== rightRank) {
      return leftRank - rightRank;
    }
    if (leftRank !== undefined && rightRank === undefined) return -1;
    if (leftRank === undefined && rightRank !== undefined) return 1;
    return asId(left.id) - asId(right.id);
  });
  const tests = await sql<TestRow>(
    `select id, product_id, name, laboratory, result, tested_on, notes
     from product_tests
     where app_stage = $1
     order by id asc`,
    [stage],
  );
  const testsByProduct = new Map<number, ProductTest[]>();
  for (const test of tests) {
    const productId = asId(test.product_id);
    const list = testsByProduct.get(productId) ?? [];
    list.push({
      id: asId(test.id),
      product_id: productId,
      name: test.name,
      laboratory: test.laboratory,
      result: test.result,
      tested_on: asDate(test.tested_on),
      notes: test.notes,
    });
    testsByProduct.set(productId, list);
  }
  return products.map((product) => ({
    id: asId(product.id),
    name: product.name,
    sku: product.sku,
    unit: product.unit,
    description: product.description,
    price_cents: asCents(product.price_cents),
    hidden: product.hidden === true,
    tests: testsByProduct.get(asId(product.id)) ?? [],
  }));
}

export async function listVisibleProducts(stage: string): Promise<Product[]> {
  return (await listProducts(stage)).filter((product) => !product.hidden);
}

/** Hides or shows one product. False when the product does not exist in this stage. */
export async function setProductHidden(stage: string, id: number, hidden: boolean): Promise<boolean> {
  const rows = await sql(
    "update products set hidden = $1, updated_at = now() where id = $2 and app_stage = $3 returning id",
    [hidden, id, stage],
  );
  return rows.length > 0;
}

export async function getProduct(stage: string, id: number): Promise<Product | null> {
  const products = await listProducts(stage);
  return products.find((product) => product.id === id) ?? null;
}
