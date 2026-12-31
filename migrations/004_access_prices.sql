create table if not exists access_accounts (
  id bigserial primary key,
  app_stage text not null,
  viewer_sub text not null,
  viewer_name text,
  viewer_email text,
  company text,
  contact_name text,
  contact_email text,
  contact_phone text,
  note text,
  status text not null default 'pending',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint access_accounts_status_check check (status in ('pending', 'approved', 'denied'))
);

create unique index if not exists access_accounts_stage_viewer_idx
  on access_accounts (app_stage, viewer_sub);

create index if not exists access_accounts_stage_status_idx
  on access_accounts (app_stage, status, updated_at desc);

create table if not exists customer_prices (
  app_stage text not null,
  viewer_sub text not null,
  product_id bigint not null references products (id) on delete cascade,
  price_cents integer not null,
  updated_at timestamptz not null default now(),
  primary key (app_stage, viewer_sub, product_id),
  constraint customer_prices_price_check check (price_cents >= 0)
);

-- People who already placed an order keep catalog access.
insert into access_accounts (
  app_stage, viewer_sub, company, contact_name, contact_email, contact_phone, status
)
select distinct on (app_stage, submitted_by)
  app_stage,
  submitted_by,
  company,
  contact_name,
  contact_email,
  contact_phone,
  'approved'
from orders
where submitted_by is not null and submitted_by <> ''
order by app_stage, submitted_by, created_at desc
on conflict (app_stage, viewer_sub) do nothing;
