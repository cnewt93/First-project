-- COA emails read from the Gmail label. One row per message, keyed by its Message-ID, so a
-- check never imports the same email twice, and one row per PDF attachment with its hash.
create table if not exists email_coa_messages (
  id bigint generated always as identity primary key,
  app_stage text not null,
  message_id text not null,
  sender text,
  subject text,
  received_at timestamptz,
  -- filed, held, duplicate, skipped or failed: the best result among the message's PDFs,
  -- or skipped when it had none.
  outcome text not null,
  detail text,
  processed_at timestamptz not null default now(),
  constraint email_coa_messages_outcome_check check (outcome in ('filed', 'held', 'duplicate', 'skipped', 'failed'))
);

create unique index if not exists email_coa_messages_id_idx on email_coa_messages (app_stage, message_id);

create table if not exists email_coa_attachments (
  id bigint generated always as identity primary key,
  message_row_id bigint not null references email_coa_messages (id) on delete cascade,
  file_name text not null,
  sha256 text not null,
  outcome text not null,
  detail text,
  constraint email_coa_attachments_outcome_check check (outcome in ('filed', 'held', 'duplicate', 'skipped', 'failed'))
);

create unique index if not exists email_coa_attachments_file_idx on email_coa_attachments (message_row_id, sha256);
