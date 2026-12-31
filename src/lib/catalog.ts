import { sql } from "./db";
import type { Product, ProductTest } from "./types";

export type { Product, ProductTest };

type ProductRow = Omit<Product, "tests" | "id" | "price_cents"> & {
  id: string | number;
  price_cents: string | number | null;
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

export async function listProducts(stage: string): Promise<Product[]> {
  const products = await sql<ProductRow>(
    `select id, name, sku, unit, description, price_cents
     from products
     where app_stage = $1
     order by id asc`,
    [stage],
  );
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
    tests: testsByProduct.get(asId(product.id)) ?? [],
  }));
}

export async function getProduct(stage: string, id: number): Promise<Product | null> {
  const products = await listProducts(stage);
  return products.find((product) => product.id === id) ?? null;
}
