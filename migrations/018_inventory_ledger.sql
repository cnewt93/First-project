-- A rough warehouse ledger. Every change to stock is one row, and a product's on-hand count
-- is the sum of its rows. Corrections are new rows, never edits.
--   receive      stock received (positive)
--   adjust       a count or a manual correction (either sign)
--   shipped      written when an order is marked shipped, reversed when it is not anymore
--   damaged      damaged, lost or used as a sample (negative)
--   shipstation  a correction so on hand matches ShipStation (either sign)
create table if not exists inventory_movements (
  id bigint generated always as identity primary key,
  app_stage text not null,
  product_id bigint not null references products (id),
  batch_id bigint references batches (id),
  quantity integer not null,
  kind text not null,
  note text,
  -- Set on shipped rows only: the order line they belong to, so marking an order shipped
  -- twice, or undoing it, nets out per line instead of adding more rows.
  order_line_id bigint references order_lines (id),
  created_by text not null,
  created_at timestamptz not null default now(),
  constraint inventory_movements_kind_check check (kind in ('receive', 'adjust', 'shipped', 'damaged', 'shipstation')),
  constraint inventory_movements_quantity_check check (quantity <> 0 and quantity between -1000000 and 1000000),
  constraint inventory_movements_sign_check check (
    (kind <> 'receive' or quantity > 0) and (kind <> 'damaged' or quantity < 0)
  ),
  constraint inventory_movements_line_check check ((kind = 'shipped') = (order_line_id is not null)),
  constraint inventory_movements_note_check check (length(note) <= 500),
  constraint inventory_movements_by_check check (length(created_by) between 1 and 200)
);

create index if not exists inventory_movements_product_idx on inventory_movements (app_stage, product_id, id);
create index if not exists inventory_movements_line_idx on inventory_movements (order_line_id) where order_line_id is not null;

create or replace function inventory_movements_is_append_only() returns trigger language plpgsql as $$
begin
  raise exception 'inventory_movements rows cannot be changed or removed';
end
$$;

drop trigger if exists inventory_movements_append_only on inventory_movements;
create trigger inventory_movements_append_only
  before update or delete on inventory_movements
  for each row execute function inventory_movements_is_append_only();

-- Per product settings. No row means no low-stock threshold.
create table if not exists inventory_settings (
  app_stage text not null,
  product_id bigint not null references products (id),
  low_stock_threshold integer,
  updated_at timestamptz not null default now(),
  primary key (app_stage, product_id),
  constraint inventory_settings_threshold_check check (low_stock_threshold between 0 and 1000000)
);
