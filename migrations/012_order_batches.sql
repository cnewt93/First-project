-- One row per product and batch (lot) number. The lid/crimp color belongs to the batch, so
-- every order that received the batch shows the same, current color.
create table if not exists batches (
  id bigint generated always as identity primary key,
  app_stage text not null,
  product_id bigint not null references products (id),
  batch_number text not null,
  lid_crimp_color text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint batches_number_check check (batch_number ~ '^[A-Z0-9][A-Z0-9 ./-]{0,39}$'),
  constraint batches_color_check check (length(lid_crimp_color) between 1 and 40),
  constraint batches_stage_product_number_key unique (app_stage, product_id, batch_number)
);

create index if not exists batches_product_idx on batches (product_id);

-- Which batches filled an order line, and how many units came from each.
create table if not exists order_line_batches (
  order_line_id bigint not null references order_lines (id),
  batch_id bigint not null references batches (id),
  quantity integer not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (order_line_id, batch_id),
  constraint order_line_batches_quantity_check check (quantity > 0)
);

create index if not exists order_line_batches_batch_idx on order_line_batches (batch_id);

-- Every change to a line's batches (order_line_id) or to a batch's color (batch_id). The
-- values are full copies from before and after, so they stay readable whatever changes later.
create table if not exists batch_history (
  id bigint generated always as identity primary key,
  app_stage text not null,
  order_line_id bigint references order_lines (id),
  batch_id bigint references batches (id),
  old_value jsonb not null,
  new_value jsonb not null,
  changed_by text not null,
  changed_at timestamptz not null default now(),
  constraint batch_history_subject_check check (num_nonnulls(order_line_id, batch_id) = 1)
);

create index if not exists batch_history_line_idx on batch_history (order_line_id, id);
create index if not exists batch_history_batch_idx on batch_history (batch_id, id);

-- History is a reference record: rows can be added, never changed or removed.
create or replace function batch_history_is_append_only() returns trigger language plpgsql as $$
begin
  raise exception 'batch_history rows cannot be changed or removed';
end
$$;

drop trigger if exists batch_history_append_only on batch_history;
create trigger batch_history_append_only
  before update or delete on batch_history
  for each row execute function batch_history_is_append_only();
