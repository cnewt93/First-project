import { randomUUID } from "node:crypto";
import { cache } from "react";
import { headers } from "next/headers";
import { noStore, requestStage, requirePerson, viewerFromHeaders, type CustomerViewer, type SiteViewer } from "./auth";
import { sql } from "./db";
import { hashPassword, verifyPassword } from "./password";
import { rejectCrossSite } from "./same-site";
import { cookieValue, hashToken, newToken, serializeCookie } from "./session-token";

const CUSTOMER_SESSION_COOKIE = "orbitrex_customer_session";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 14;
const RESET_TTL_SECONDS = 60 * 60 * 24;

export function customerCookie(token: string): string {
  return serializeCookie(CUSTOMER_SESSION_COOKIE, token, SESSION_TTL_SECONDS);
}

export function clearCustomerCookie(): string {
  return serializeCookie(CUSTOMER_SESSION_COOKIE, "", 0);
}

// Creates the login, its pending access request and a session in one statement, so a
// failure leaves none of them. Always a new subject: emails are unverified, so a match
// with an existing account must not share that account's access.
export async function registerCustomer(input: {
  headerList: Headers;
  email: string;
  password: string;
  company: string;
  contactName: string;
  contactPhone: string;
  note: string | null;
}): Promise<{ token: string; accountId: number; stage: "production" | "preview" } | "duplicate"> {
  const stage = await requestStage(input.headerList);
  const passwordHash = await hashPassword(input.password);
  const token = newToken();
  const rows = await sql<{ id: string | number }>(
    `with account as (
       insert into customer_accounts (viewer_sub, app_stage, email, password_hash)
       values ($1, $2, $3, $4)
       on conflict (app_stage, email) do nothing
       returning viewer_sub, app_stage, email, session_epoch
     ), session as (
       insert into customer_sessions (token_hash, viewer_sub, session_epoch, expires_at)
       select $5, viewer_sub, session_epoch, now() + make_interval(secs => $6) from account
     )
     insert into access_accounts (
       app_stage, viewer_sub, viewer_name, viewer_email, company, contact_name, contact_email, contact_phone, note, status
     )
     select app_stage, viewer_sub, $7, email, $8, $7, email, $9, $10, 'pending' from account
     returning id`,
    [
      `customer:${randomUUID()}`,
      stage,
      input.email,
      passwordHash,
      hashToken(token),
      SESSION_TTL_SECONDS,
      input.contactName,
      input.company,
      input.contactPhone,
      input.note,
    ],
  );
  if (!rows[0]) return "duplicate";
  return { token, accountId: Number(rows[0].id), stage };
}

export async function loginCustomer(headerList: Headers, email: string, password: string): Promise<string | null> {
  const stage = await requestStage(headerList);
  const rows = await sql<{ viewer_sub: string; password_hash: string; session_epoch: number }>(
    "select viewer_sub, password_hash, session_epoch from customer_accounts where app_stage = $1 and email = $2",
    [stage, email],
  );
  const account = rows[0];
  if (!(await verifyPassword(password, account?.password_hash ?? null)) || !account) return null;

  await sql("delete from customer_sessions where expires_at <= now()");
  const token = newToken();
  // The epoch read with the hash goes into the session, so a password reset that lands
  // during this login still ends the session made here.
  await sql(
    `insert into customer_sessions (token_hash, viewer_sub, session_epoch, expires_at)
     values ($1, $2, $3, now() + make_interval(secs => $4))`,
    [hashToken(token), account.viewer_sub, account.session_epoch, SESSION_TTL_SECONDS],
  );
  return token;
}

export async function destroyCustomerSession(headerList: Headers): Promise<void> {
  const token = cookieValue(headerList, CUSTOMER_SESSION_COOKIE);
  if (token) await sql("delete from customer_sessions where token_hash = $1", [hashToken(token)]);
}

async function customerFromHeaders(headerList: Headers): Promise<CustomerViewer | null> {
  const token = cookieValue(headerList, CUSTOMER_SESSION_COOKIE);
  if (!token) return null;
  const rows = await sql<{ viewer_sub: string; app_stage: string; email: string; contact_name: string | null }>(
    `select a.viewer_sub, a.app_stage, a.email, x.contact_name
     from customer_sessions s
     join customer_accounts a on a.viewer_sub = s.viewer_sub and a.session_epoch = s.session_epoch
     left join access_accounts x on x.app_stage = a.app_stage and x.viewer_sub = a.viewer_sub
     where s.token_hash = $1 and s.expires_at > now()`,
    [hashToken(token)],
  );
  const row = rows[0];
  if (!row) return null;
  return {
    kind: "customer",
    sub: row.viewer_sub,
    name: row.contact_name || row.email,
    email: row.email,
    simulated: false,
    stage: row.app_stage === "preview" ? "preview" : "production",
  };
}

// A customer login wins over a platform identity, because the visitor chose it.
export async function siteViewer(headerList: Headers): Promise<SiteViewer | null> {
  return (await customerFromHeaders(headerList)) ?? (await viewerFromHeaders(headerList));
}

export const siteViewerForPage = cache(async (): Promise<SiteViewer | null> => siteViewer(await headers()));

export async function requireSiteViewer(request: Request): Promise<SiteViewer | Response> {
  const crossSite = rejectCrossSite(request);
  if (crossSite) return crossSite;
  const customer = await customerFromHeaders(request.headers);
  if (customer) return customer;
  const person = await requirePerson(request);
  if (person instanceof Response && person.status === 401) {
    return Response.json({ error: "Log in to continue." }, { status: 401, headers: noStore });
  }
  return person;
}

export async function createResetToken(stage: string, viewerSub: string): Promise<{ token: string; expiresAt: string } | null> {
  const token = newToken();
  const rows = await sql<{ expires_at: string | Date }>(
    `insert into customer_password_resets (token_hash, viewer_sub, expires_at)
     select $1, viewer_sub, now() + make_interval(secs => $2)
     from customer_accounts
     where app_stage = $3 and viewer_sub = $4
     returning expires_at`,
    [hashToken(token), RESET_TTL_SECONDS, stage, viewerSub],
  );
  if (!rows[0]) return null;
  // Only the newest link works.
  await sql(
    "delete from customer_password_resets where (viewer_sub = $1 and token_hash <> $2) or expires_at <= now()",
    [viewerSub, hashToken(token)],
  );
  return { token, expiresAt: new Date(rows[0].expires_at).toISOString() };
}

export async function resetPassword(token: string, password: string): Promise<boolean> {
  const tokenHash = hashToken(token);
  const usable = await sql(
    "select 1 from customer_password_resets where token_hash = $1 and expires_at > now()",
    [tokenHash],
  );
  if (!usable[0]) return false;
  const passwordHash = await hashPassword(password);
  // Deleting the token row is what claims it, so two requests cannot both use one link.
  const rows = await sql(
    `with claimed as (
       delete from customer_password_resets
       where token_hash = $1 and expires_at > now()
       returning viewer_sub
     ), ended as (
       delete from customer_sessions where viewer_sub in (select viewer_sub from claimed)
     )
     update customer_accounts
     set password_hash = $2, session_epoch = session_epoch + 1, updated_at = now()
     where viewer_sub in (select viewer_sub from claimed)
     returning viewer_sub`,
    [tokenHash, passwordHash],
  );
  return Boolean(rows[0]);
}
