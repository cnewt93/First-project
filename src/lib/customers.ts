import { sql } from "./db";
import type { Customer } from "./types";

type CustomerRow = {
  id: string | number;
  company: string;
  contact_name: string;
  contact_email: string | null;
  contact_phone: string | null;
  updated_at: string | Date;
};

export async function listCustomers(stage: string): Promise<Customer[]> {
  const rows = await sql<CustomerRow>(
    `select id, company, contact_name, contact_email, contact_phone, updated_at
     from customers
     where app_stage = $1
     order by updated_at desc, id desc`,
    [stage],
  );
  return rows.map((row) => ({
    id: Number(row.id),
    company: row.company,
    contact_name: row.contact_name,
    contact_email: row.contact_email,
    contact_phone: row.contact_phone,
    updated_at: row.updated_at instanceof Date ? row.updated_at.toISOString() : String(row.updated_at),
  }));
}

export async function saveCustomer(input: {
  stage: string;
  viewerSub: string;
  company: string;
  contactName: string;
  contactEmail: string | null;
  contactPhone: string | null;
}): Promise<void> {
  await sql(
    `insert into customers (app_stage, viewer_sub, company, contact_name, contact_email, contact_phone)
     values ($1, $2, $3, $4, $5, $6)
     on conflict (app_stage, viewer_sub, company)
     do update set
       contact_name = excluded.contact_name,
       contact_email = excluded.contact_email,
       contact_phone = excluded.contact_phone,
       updated_at = now()`,
    [input.stage, input.viewerSub, input.company, input.contactName, input.contactEmail, input.contactPhone],
  );
}
