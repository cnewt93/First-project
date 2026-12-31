-- Emails that tell a customer their order was paid, shipped, cancelled or restored. One row
-- per change, written in the same transaction as the change, so a retried or doubled
-- request finds the row instead of adding a second email. The message itself is not kept.
create table if not exists order_status_emails (
  id bigint generated always as identity primary key,
  app_stage text not null,
  order_id bigint not null references orders (id) on delete cascade,
  event text not null,
  recipient text,
  -- 'pending' until the send after the change finishes.
  status text not null default 'pending',
  -- Why a 'skipped' email was not sent.
  reason text,
  -- What this email told the customer, so later edits only email what is new.
  amount_cents bigint,
  tracking_numbers text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint order_status_emails_event_check check (
    event in ('paid', 'partly_paid', 'shipped', 'tracking_updated', 'cancelled', 'restored')
  ),
  constraint order_status_emails_status_check check (status in ('pending', 'sent', 'skipped', 'failed', 'opted_out')),
  constraint order_status_emails_reason_check check (reason in ('not_configured', 'operator', 'no_recipient', 'preview')),
  constraint order_status_emails_recipient_check check (length(recipient) <= 200),
  constraint order_status_emails_tracking_check check (cardinality(tracking_numbers) <= 20)
);

create index if not exists order_status_emails_order_idx on order_status_emails (order_id, id);
create index if not exists order_status_emails_stage_idx on order_status_emails (app_stage, order_id);

-- Who turned order status emails off. The subject is a customer account ('customer:<uuid>')
-- or, for an order placed without an account, its contact email ('email:<address>').
-- No row means the emails are on.
create table if not exists order_email_opt_outs (
  app_stage text not null,
  subject text not null,
  created_at timestamptz not null default now(),
  primary key (app_stage, subject),
  constraint order_email_opt_outs_subject_check check (
    (subject like 'customer:%' or subject like 'email:%') and length(subject) <= 220
  )
);

-- The unsubscribe link in each email. Only the SHA-256 of the token is kept.
create table if not exists order_email_unsubscribe_tokens (
  token_hash text primary key,
  app_stage text not null,
  subject text not null,
  recipient text not null,
  created_at timestamptz not null default now(),
  constraint order_email_unsubscribe_tokens_subject_check check (
    (subject like 'customer:%' or subject like 'email:%') and length(subject) <= 220
  ),
  constraint order_email_unsubscribe_tokens_recipient_check check (length(recipient) <= 200)
);
