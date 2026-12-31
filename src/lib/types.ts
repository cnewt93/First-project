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
  // Hidden products stay in admin but are left out of every customer view and order.
  hidden: boolean;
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
  batches: LineBatch[];
};

import type { ShipTo } from "./address-format";

// How much of an order line came from one batch. The color is the batch's current one.
export type LineBatch = {
  batch_id: number;
  batch_number: string;
  lid_crimp_color: string | null;
  quantity: number;
};

export type Batch = {
  id: number;
  product_id: number;
  product_name: string | null;
  sku: string | null;
  batch_number: string;
  lid_crimp_color: string | null;
};

// One edit. A line change holds the line's batches before and after. A color change holds
// the batch's color before and after.
export type BatchHistoryEntry = {
  id: number;
  changed_at: string;
  changed_by: string;
  order_id: number | null;
  product_name: string | null;
} & (
  | { kind: "line"; old_value: LineBatch[]; new_value: LineBatch[] }
  | { kind: "color"; batch_number: string; old_value: string | null; new_value: string | null }
);

export type PaymentMethodId = "wire" | "usdc" | "usdt" | "btc" | "other";
export type CarrierId = "usps" | "ups" | "fedex" | "dhl" | "other";

// Dates are calendar days, YYYY-MM-DD.
export type OrderPayment = {
  method: PaymentMethodId;
  paid_on: string;
  amount_cents: number;
  due_cents: number | null;
  reference: string | null;
};

export type OrderShipment = {
  carrier: CarrierId;
  shipped_on: string;
  tracking_numbers: string[];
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
  payment: OrderPayment | null;
  shipment: OrderShipment | null;
  // The address copied onto the order when it was placed. Null for orders placed
  // without one, including every order from before saved addresses.
  ship_to: ShipTo | null;
};

export type Customer = {
  id: number;
  company: string;
  contact_name: string;
  contact_email: string | null;
  contact_phone: string | null;
  updated_at: string;
};
