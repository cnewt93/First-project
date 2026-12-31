import { sql } from "./db";
import {
  WIRE_FIELDS,
  buildPaymentMethods,
  type PaymentChanges,
  type PaymentMethods,
  type PaymentSettings,
  type WireDetails,
} from "./payment-methods";

const wireColumns = WIRE_FIELDS.map((field) => `wire_${field.key}`);

// Holds bank details: pass the result only to the operator, or to an approved viewer
// whose order has just been placed.
export async function getPaymentSettings(stage: string): Promise<PaymentSettings> {
  const rows = await sql<Record<string, string | null>>(
    `select payment_details, ${wireColumns.join(", ")} from payment_settings where app_stage = $1`,
    [stage],
  );
  const row = rows[0];
  return {
    wire: Object.fromEntries(
      WIRE_FIELDS.map((field) => [field.key, row?.[`wire_${field.key}`]?.trim() ?? ""]),
    ) as WireDetails,
    additionalInstructions: row?.payment_details?.trim() ?? "",
  };
}

export async function getPaymentMethods(stage: string, totalCents: number | null): Promise<PaymentMethods> {
  return buildPaymentMethods(await getPaymentSettings(stage), totalCents);
}

export async function savePaymentSettings(stage: string, changes: PaymentChanges): Promise<void> {
  const columns: string[] = [];
  const values: (string | null)[] = [];
  for (const field of WIRE_FIELDS) {
    const value = changes.wire[field.key];
    if (value === undefined) continue;
    columns.push(`wire_${field.key}`);
    values.push(value);
  }
  if (changes.additionalInstructions !== undefined) {
    columns.push("payment_details");
    values.push(changes.additionalInstructions);
  }
  if (columns.length === 0) return;

  await sql(
    `insert into payment_settings (app_stage, ${columns.join(", ")}, updated_at)
     values ($1, ${columns.map((_, index) => `$${index + 2}`).join(", ")}, now())
     on conflict (app_stage)
     do update set ${columns.map((column) => `${column} = excluded.${column}`).join(", ")}, updated_at = now()`,
    [stage, ...values],
  );
}
