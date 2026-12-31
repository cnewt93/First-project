import { sql } from "./db";

export async function getPaymentDetails(stage: string): Promise<string> {
  const rows = await sql<{ payment_details: string | null }>(
    `select payment_details from payment_settings where app_stage = $1`,
    [stage],
  );
  return rows[0]?.payment_details?.trim() ?? "";
}

export async function savePaymentDetails(stage: string, paymentDetails: string | null): Promise<void> {
  await sql(
    `insert into payment_settings (app_stage, payment_details, updated_at)
     values ($1, $2, now())
     on conflict (app_stage)
     do update set payment_details = excluded.payment_details, updated_at = now()`,
    [stage, paymentDetails],
  );
}
