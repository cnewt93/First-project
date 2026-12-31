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

import type { ShipTo } from "./address-format";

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
