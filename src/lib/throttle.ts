import { createHash } from "node:crypto";
import { noStore } from "./auth";
import { sql } from "./db";

type Limit = { scope: string; key: string; max: number; seconds: number };

const QUARTER_HOUR = 15 * 60;
const HOUR = 60 * 60;

// The last X-Forwarded-For entry is the one the nearest proxy wrote, so a visitor cannot
// choose it. If the host reports its own gateway there, every visitor shares one address,
// which is why the address limits are much looser than the account limits.
export function clientAddress(headerList: Headers): string {
  const forwarded = headerList.get("x-forwarded-for")?.split(",").pop()?.trim();
  const address = (forwarded || headerList.get("x-real-ip")?.trim() || "unknown").replace(/^::ffff:/i, "");
  if (!address.includes(":")) return address.slice(0, 100);
  // One IPv6 customer usually controls a whole /64.
  const groups = address.split("::")[0].split(":");
  return [0, 1, 2, 3].map((index) => groups[index] || "0").join(":").slice(0, 100);
}

function bucket(limit: Limit): string {
  return createHash("sha256").update(JSON.stringify([limit.scope, limit.key]), "utf8").digest("hex");
}

// Limits are taken in order and stop at the first one that is full, so an address that is
// already blocked cannot keep using up someone else's account limit. A blocked attempt
// never extends the window, so every block ends by itself.
async function take(limits: Limit[]): Promise<Response | null> {
  await sql("delete from auth_throttle where expires_at <= now()");
  for (const limit of limits) {
    const rows = await sql<{ attempts: number; wait: string | number }>(
      `insert into auth_throttle as t (bucket, attempts, expires_at)
       values ($1, 1, now() + make_interval(secs => $2))
       on conflict (bucket) do update set
         attempts = case when t.expires_at <= now() then 1 else least(t.attempts + 1, 1000000) end,
         expires_at = case when t.expires_at <= now() then excluded.expires_at else t.expires_at end
       returning attempts, ceil(extract(epoch from expires_at - now())) as wait`,
      [bucket(limit), limit.seconds],
    );
    if (Number(rows[0].attempts) > limit.max) {
      const wait = Math.max(1, Number(rows[0].wait));
      const minutes = Math.ceil(wait / 60);
      return Response.json(
        { error: `Too many attempts. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.` },
        { status: 429, headers: { ...noStore, "retry-after": String(wait) } },
      );
    }
  }
  return null;
}

function loginLimits(area: "customer" | "admin", email: string, address: string): Limit[] {
  return [
    { scope: `${area}-login-address`, key: address, max: 100, seconds: QUARTER_HOUR },
    { scope: `${area}-login-account-address`, key: `${email} ${address}`, max: 8, seconds: QUARTER_HOUR },
    { scope: `${area}-login-account`, key: email, max: 30, seconds: QUARTER_HOUR },
  ];
}

export async function throttleLogin(area: "customer" | "admin", email: string, headerList: Headers): Promise<Response | null> {
  return take(loginLimits(area, email, clientAddress(headerList)));
}

export async function clearLoginThrottle(area: "customer" | "admin", email: string, headerList: Headers): Promise<void> {
  const [address, ...account] = loginLimits(area, email, clientAddress(headerList)).map(bucket);
  await sql("delete from auth_throttle where bucket = any($1::text[])", [account]);
  await sql("update auth_throttle set attempts = greatest(attempts - 1, 0) where bucket = $1", [address]);
}

export async function throttleRegistration(email: string, headerList: Headers): Promise<Response | null> {
  return take([
    { scope: "register-address", key: clientAddress(headerList), max: 20, seconds: HOUR },
    { scope: "register-account", key: email, max: 5, seconds: HOUR },
  ]);
}

// Profile and address changes: generous for a person, but a script cannot churn rows.
export async function throttleAccountChange(viewerSub: string): Promise<Response | null> {
  return take([{ scope: "account-change", key: viewerSub, max: 120, seconds: QUARTER_HOUR }]);
}

export async function throttlePasswordReset(headerList: Headers): Promise<Response | null> {
  return take([{ scope: "reset-address", key: clientAddress(headerList), max: 30, seconds: QUARTER_HOUR }]);
}

// Unsubscribe links need no login, so each address gets a bounded number of tries at them.
export async function throttleUnsubscribe(headerList: Headers): Promise<Response | null> {
  return take([{ scope: "unsubscribe-address", key: clientAddress(headerList), max: 60, seconds: QUARTER_HOUR }]);
}
