-- Certificates of analysis uploaded as PDFs. The file bytes live in their own table so
-- that listing certificates never reads them. public_id is the only id that leaves the
-- server; every read of a file still checks who is asking.
create table if not exists product_coas (
  id bigint generated always as identity primary key,
  public_id uuid not null default gen_random_uuid(),
  app_stage text not null,
  product_id bigint not null references products (id) on delete cascade,
  coa_date date not null,
  lot text,
  laboratory text,
  file_name text not null,
  byte_size integer not null,
  visibility text not null default 'all',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint product_coas_public_id_key unique (public_id),
  constraint product_coas_visibility_check check (visibility in ('all', 'selected')),
  constraint product_coas_byte_size_check check (byte_size between 1 and 10485760)
);

create index if not exists product_coas_stage_product_idx
  on product_coas (app_stage, product_id, coa_date desc, id desc);

create index if not exists product_coas_product_idx on product_coas (product_id);

create table if not exists product_coa_files (
  coa_id bigint primary key references product_coas (id) on delete cascade,
  content bytea not null
);

-- Who may see a certificate whose visibility is 'selected'. Removing the access account
-- or the certificate removes the row.
create table if not exists product_coa_viewers (
  coa_id bigint not null references product_coas (id) on delete cascade,
  account_id bigint not null references access_accounts (id) on delete cascade,
  primary key (coa_id, account_id)
);

create index if not exists product_coa_viewers_account_idx on product_coa_viewers (account_id);
