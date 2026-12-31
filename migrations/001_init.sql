create table if not exists products (
  id bigserial primary key,
  app_stage text not null,
  name text,
  sku text,
  unit text,
  description text,
  price_cents integer,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists product_tests (
  id bigserial primary key,
  product_id bigint not null references products (id),
  app_stage text not null,
  name text,
  laboratory text,
  result text,
  tested_on date,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists orders (
  id bigserial primary key,
  app_stage text not null,
  company text not null,
  contact_name text not null,
  contact_email text,
  contact_phone text,
  notes text,
  submitted_by text,
  status text not null default 'submitted',
  created_at timestamptz not null default now()
);

create table if not exists order_lines (
  id bigserial primary key,
  order_id bigint not null references orders (id),
  product_id bigint,
  product_name text,
  sku text,
  unit text,
  quantity integer not null,
  unit_price_cents integer
);

create index if not exists products_stage_idx on products (app_stage, id);
create index if not exists product_tests_product_idx on product_tests (product_id, id);
create index if not exists orders_stage_idx on orders (app_stage, created_at desc);
create index if not exists order_lines_order_idx on order_lines (order_id, id);
