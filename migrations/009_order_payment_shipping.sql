-- One row per order that has a recorded payment or shipment. An order with no row here is
-- not paid and not shipped, so orders placed before this migration start that way.
create table if not exists order_payments (
  order_id bigint primary key references orders (id) on delete cascade,
  method text not null,
  paid_on date not null,
  amount_cents bigint not null,
  -- What settled the order when the payment was recorded, after any crypto discount.
  -- Null when a line had no price, so the amount due was unknown.
  due_cents bigint,
  reference text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint order_payments_method_check check (method in ('wire', 'usdc', 'usdt', 'btc', 'other')),
  constraint order_payments_amount_check check (amount_cents >= 0),
  constraint order_payments_due_check check (due_cents >= 0),
  constraint order_payments_reference_check check (length(reference) <= 200)
);

create table if not exists order_shipments (
  order_id bigint primary key references orders (id) on delete cascade,
  carrier text not null,
  shipped_on date not null,
  tracking_numbers text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint order_shipments_carrier_check check (carrier in ('usps', 'ups', 'fedex', 'dhl', 'other')),
  constraint order_shipments_tracking_check check (cardinality(tracking_numbers) <= 20)
);
