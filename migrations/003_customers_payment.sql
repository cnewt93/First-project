create table if not exists customers (
  id bigserial primary key,
  app_stage text not null,
  viewer_sub text not null,
  company text not null,
  contact_name text not null,
  contact_email text,
  contact_phone text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists customers_stage_viewer_company_idx
  on customers (app_stage, viewer_sub, company);

create table if not exists payment_settings (
  app_stage text primary key,
  payment_details text,
  updated_at timestamptz not null default now()
);

insert into customers (app_stage, viewer_sub, company, contact_name, contact_email, contact_phone)
select distinct on (app_stage, submitted_by, company)
  app_stage,
  submitted_by,
  company,
  contact_name,
  contact_email,
  contact_phone
from orders
where submitted_by is not null
order by app_stage, submitted_by, company, created_at desc
on conflict (app_stage, viewer_sub, company) do nothing;
