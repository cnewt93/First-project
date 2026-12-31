export type ProductTest = {
  id: number;
  product_id: number;
  name: string | null;
  laboratory: string | null;
  result: string | null;
  tested_on: string | null;
  notes: string | null;
};

export type Product = {
  id: number;
  name: string | null;
  sku: string | null;
  unit: string | null;
  description: string | null;
  price_cents: number | null;
  tests: ProductTest[];
};

export type OrderLine = {
  id: number;
  product_id: number | null;
  product_name: string | null;
  sku: string | null;
  unit: string | null;
  quantity: number;
  unit_price_cents: number | null;
};

export type Order = {
  id: number;
  company: string;
  contact_name: string;
  contact_email: string | null;
  contact_phone: string | null;
  notes: string | null;
  status: string;
  created_at: string;
  lines: OrderLine[];
};

export type Customer = {
  id: number;
  company: string;
  contact_name: string;
  contact_email: string | null;
  contact_phone: string | null;
  updated_at: string;
};
