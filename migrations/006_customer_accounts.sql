-- Password accounts for wholesale customers. Approval, prices and orders stay in
-- the existing tables, keyed by viewer_sub ('customer:<uuid>').
create table if not exists customer_accounts (
  viewer_sub text primary key,
  app_stage text not null,
  email text not null,
  password_hash text not null,
  session_epoch integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint customer_accounts_sub_check check (viewer_sub like 'customer:%'),
  constraint customer_accounts_email_check check (email = lower(btrim(email)) and length(email) between 3 and 200)
);

create unique index if not exists customer_accounts_stage_email_idx
  on customer_accounts (app_stage, email);

create table if not exists customer_sessions (
  token_hash text primary key,
  viewer_sub text not null references customer_accounts (viewer_sub) on delete cascade,
  session_epoch integer not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);

create index if not exists customer_sessions_viewer_idx on customer_sessions (viewer_sub);
create index if not exists customer_sessions_expires_at_idx on customer_sessions (expires_at);

create table if not exists customer_password_resets (
  token_hash text primary key,
  viewer_sub text not null references customer_accounts (viewer_sub) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);

create index if not exists customer_password_resets_viewer_idx on customer_password_resets (viewer_sub);

create table if not exists auth_throttle (
  bucket text primary key,
  attempts integer not null,
  expires_at timestamptz not null
);

create index if not exists auth_throttle_expires_at_idx on auth_throttle (expires_at);
