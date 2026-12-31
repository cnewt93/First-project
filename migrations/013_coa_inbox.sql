-- COA inbox: PDFs dropped in bulk are read, matched to a product and a customer, and
-- filed automatically when the match is certain. Anything less certain waits here for
-- the operator. The file bytes live in their own table, as with product_coa_files.
create table if not exists coa_inbox (
  id bigint generated always as identity primary key,
  public_id uuid not null default gen_random_uuid(),
  app_stage text not null,
  file_name text not null,
  -- Folder path when a whole folder was dropped, e.g. "Acme/BPC-157.pdf".
  source_path text,
  byte_size integer not null,
  sha256 text not null,
  -- Text read from the PDF, capped; empty for a scanned PDF with no text layer.
  extracted_text text not null default '',
  product_id bigint references products (id) on delete set null,
  account_id bigint references access_accounts (id) on delete set null,
  coa_date date,
  lot text,
  laboratory text,
  -- Plain-language reasons the file was not filed automatically.
  reasons text[] not null default '{}',
  created_at timestamptz not null default now(),
  constraint coa_inbox_public_id_key unique (public_id),
  constraint coa_inbox_byte_size_check check (byte_size between 1 and 10485760)
);

create index if not exists coa_inbox_stage_idx on coa_inbox (app_stage, created_at desc);
create index if not exists coa_inbox_stage_sha_idx on coa_inbox (app_stage, sha256);

create table if not exists coa_inbox_files (
  inbox_id bigint primary key references coa_inbox (id) on delete cascade,
  content bytea not null
);

-- Other names a COA may use for a product, such as a supplier's own code or spelling.
create table if not exists product_coa_aliases (
  id bigint generated always as identity primary key,
  app_stage text not null,
  product_id bigint not null references products (id) on delete cascade,
  alias text not null,
  created_at timestamptz not null default now()
);

create unique index if not exists product_coa_aliases_unique_idx
  on product_coa_aliases (app_stage, product_id, lower(alias));

-- Other names a COA may use for a customer, such as a shortened company name.
create table if not exists customer_coa_aliases (
  id bigint generated always as identity primary key,
  app_stage text not null,
  account_id bigint not null references access_accounts (id) on delete cascade,
  alias text not null,
  created_at timestamptz not null default now()
);

create unique index if not exists customer_coa_aliases_unique_idx
  on customer_coa_aliases (app_stage, account_id, lower(alias));

-- Fingerprint of each stored COA file, so the same PDF dropped twice is not filed twice.
alter table product_coas add column if not exists sha256 text;

create index if not exists product_coas_stage_sha_idx on product_coas (app_stage, sha256);
