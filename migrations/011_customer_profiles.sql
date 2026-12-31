-- Saved shipping addresses for password customers, and the ship-to address copied onto
-- each order. The copy is what invoices and packing slips print, so later edits or
-- deletes of a saved address never change a placed order.
create table if not exists customer_addresses (
  id bigserial primary key,
  app_stage text not null,
  viewer_sub text not null references customer_accounts (viewer_sub) on delete cascade,
  label text,
  recipient text not null,
  company text,
  line1 text not null,
  line2 text,
  city text not null,
  region text,
  postal_code text,
  country text not null,
  phone text,
  delivery_notes text,
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint customer_addresses_length_check check (
    char_length(coalesce(label, '')) <= 60
    and char_length(recipient) between 1 and 200
    and char_length(coalesce(company, '')) <= 200
    and char_length(line1) between 1 and 200
    and char_length(coalesce(line2, '')) <= 200
    and char_length(city) between 1 and 100
    and char_length(coalesce(region, '')) <= 100
    and char_length(coalesce(postal_code, '')) <= 20
    and char_length(country) between 1 and 100
    and char_length(coalesce(phone, '')) <= 40
    and char_length(coalesce(delivery_notes, '')) <= 500
  )
);

create index if not exists customer_addresses_owner_idx
  on customer_addresses (viewer_sub, app_stage, id);

create unique index if not exists customer_addresses_one_default_idx
  on customer_addresses (viewer_sub, app_stage)
  where is_default;

create table if not exists order_ship_to (
  order_id bigint primary key references orders (id) on delete cascade,
  label text,
  recipient text not null,
  company text,
  line1 text not null,
  line2 text,
  city text not null,
  region text,
  postal_code text,
  country text not null,
  phone text,
  delivery_notes text,
  created_at timestamptz not null default now()
);

-- Order history reads one customer's orders, newest first.
create index if not exists orders_stage_submitter_idx
  on orders (app_stage, submitted_by, created_at desc);
