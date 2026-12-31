-- COA files pulled from Dropbox. One row per Dropbox file revision, so a sync skips files
-- it has already read and picks up a file again when its content changes in Dropbox.
create table if not exists dropbox_coa_files (
  id bigint generated always as identity primary key,
  app_stage text not null,
  path text not null,
  rev text not null,
  -- filed, held, duplicate, skipped or failed, with a short note for the operator.
  outcome text not null,
  detail text,
  synced_at timestamptz not null default now(),
  constraint dropbox_coa_files_outcome_check check (outcome in ('filed', 'held', 'duplicate', 'skipped', 'failed'))
);

create unique index if not exists dropbox_coa_files_rev_idx on dropbox_coa_files (app_stage, path, rev);
