-- Text columns, so routing and account numbers keep their leading zeros.
alter table payment_settings add column if not exists wire_beneficiary_name text;
alter table payment_settings add column if not exists wire_beneficiary_address text;
alter table payment_settings add column if not exists wire_bank_name text;
alter table payment_settings add column if not exists wire_bank_address text;
alter table payment_settings add column if not exists wire_routing_number text;
alter table payment_settings add column if not exists wire_account_number text;
alter table payment_settings add column if not exists wire_swift_bic text;
alter table payment_settings add column if not exists wire_reference text;
