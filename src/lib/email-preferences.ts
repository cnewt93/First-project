// Whether a customer gets order status emails. The subject is a customer account
// ('customer:<uuid>') or, for an order placed without one, 'email:<address>'.
import { sql, type Query } from "./db";
import { hashToken, newToken } from "./session-token";

export async function statusEmailsOn(stage: string, subject: string, query: Query = sql): Promise<boolean> {
  const rows = await query("select 1 from order_email_opt_outs where app_stage = $1 and subject = $2", [stage, subject]);
  return rows.length === 0;
}

export async function setStatusEmails(stage: string, subject: string, on: boolean): Promise<void> {
  if (on) {
    await sql("delete from order_email_opt_outs where app_stage = $1 and subject = $2", [stage, subject]);
  } else {
    await sql(
      `insert into order_email_opt_outs (app_stage, subject) values ($1, $2)
       on conflict (app_stage, subject) do nothing`,
      [stage, subject],
    );
  }
}

export async function createUnsubscribeToken(query: Query, stage: string, subject: string, recipient: string): Promise<string> {
  const token = newToken();
  await query(
    "insert into order_email_unsubscribe_tokens (token_hash, app_stage, subject, recipient) values ($1, $2, $3, $4)",
    [hashToken(token), stage, subject, recipient],
  );
  return token;
}

export type UnsubscribeTarget = { stage: string; subject: string; recipient: string };

export async function unsubscribeTarget(token: unknown): Promise<UnsubscribeTarget | null> {
  if (typeof token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const rows = await sql<{ app_stage: string; subject: string; recipient: string }>(
    "select app_stage, subject, recipient from order_email_unsubscribe_tokens where token_hash = $1",
    [hashToken(token)],
  );
  const row = rows[0];
  return row ? { stage: row.app_stage, subject: row.subject, recipient: row.recipient } : null;
}

// Enough to recognize the address on the confirmation page, if the link was forwarded.
export function maskEmail(email: string): string {
  const at = email.lastIndexOf("@");
  if (at < 1) return "your address";
  return `${email[0]}${"•".repeat(Math.min(6, Math.max(2, at - 1)))}${email.slice(at)}`;
}
