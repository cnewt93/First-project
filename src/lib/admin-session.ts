import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { cookies, headers } from "next/headers";
import { dataStage, isAdmin, viewerFromHeaders, type VerifiedViewer } from "./auth";
import { sql } from "./db";

export const ADMIN_EMAIL = "cal.1@orbitrexpeptide.com";
export const ADMIN_SESSION_COOKIE = "orbitrex_admin_session";

const SESSION_TTL_SECONDS = 60 * 60 * 12;
const SIGNING_KEY_NAME = "admin_session_signing_key";

export type AdminActor = {
  stage: "production" | "preview";
  name: string;
  email: string;
  simulated: boolean;
};

const cache = globalThis as unknown as { adminSigningKey?: Promise<string> };

function configuredPassword(): string | null {
  const fromEnv = process.env.ADMIN_PASSWORD ?? "";
  if (fromEnv !== "") return fromEnv;
  return null;
}

function digest(key: string, value: string): Buffer {
  return createHmac("sha256", key).update(value, "utf8").digest();
}

function timingSafeTextEqual(key: string, left: string, right: string): boolean {
  return timingSafeEqual(digest(key, left), digest(key, right));
}

function hashToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

function cookieValue(headerList: Headers, name: string): string | null {
  const raw = headerList.get("cookie");
  if (!raw) return null;
  for (const part of raw.split(";")) {
    const trimmed = part.trim();
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    if (trimmed.slice(0, eq) === name) {
      try {
        return decodeURIComponent(trimmed.slice(eq + 1));
      } catch {
        return trimmed.slice(eq + 1);
      }
    }
  }
  return null;
}

export function sessionCookie(token: string, maxAge = SESSION_TTL_SECONDS): string {
  return `${ADMIN_SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}

export function clearSessionCookie(): string {
  return `${ADMIN_SESSION_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
}

async function loadSigningKey(): Promise<string> {
  cache.adminSigningKey ??= (async () => {
    const existing = await sql<{ value: string }>("select value from app_secrets where name = $1", [SIGNING_KEY_NAME]);
    if (existing[0]?.value) return existing[0].value;
    const generated = randomBytes(32).toString("hex");
    await sql(
      `insert into app_secrets (name, value)
       values ($1, $2)
       on conflict (name) do nothing`,
      [SIGNING_KEY_NAME, generated],
    );
    const stored = await sql<{ value: string }>("select value from app_secrets where name = $1", [SIGNING_KEY_NAME]);
    if (!stored[0]?.value) throw new Error("admin signing key missing");
    return stored[0].value;
  })().catch((error: unknown) => {
    cache.adminSigningKey = undefined;
    throw error;
  });
  return cache.adminSigningKey;
}

function actorFromViewer(viewer: VerifiedViewer): AdminActor {
  return {
    stage: dataStage(viewer),
    name: viewer.name,
    email: viewer.email,
    simulated: viewer.simulated,
  };
}

function sessionActor(): AdminActor {
  return {
    stage: "production",
    name: ADMIN_EMAIL,
    email: ADMIN_EMAIL,
    simulated: false,
  };
}

export async function credentialsMatch(email: string, password: string): Promise<boolean> {
  const expectedPassword = configuredPassword();
  const key = await loadSigningKey();
  const emailOk = timingSafeTextEqual(key, email.trim().toLowerCase(), ADMIN_EMAIL);
  const passwordOk = timingSafeTextEqual(key, password, expectedPassword ?? "");
  if (expectedPassword === null) return false;
  return emailOk && passwordOk;
}

export async function createAdminSession(): Promise<string> {
  await sql("delete from admin_sessions where expires_at <= now()");
  const token = randomBytes(32).toString("base64url");
  await sql(
    `insert into admin_sessions (token_hash, expires_at)
     values ($1, now() + make_interval(secs => $2))`,
    [hashToken(token), SESSION_TTL_SECONDS],
  );
  return token;
}

export async function destroyAdminSession(token: string | null): Promise<void> {
  if (!token) return;
  await sql("delete from admin_sessions where token_hash = $1", [hashToken(token)]);
}

export async function sessionIsValid(token: string | null): Promise<boolean> {
  if (!token) return false;
  const rows = await sql<{ token_hash: string }>(
    `select token_hash
     from admin_sessions
     where token_hash = $1 and expires_at > now()`,
    [hashToken(token)],
  );
  return Boolean(rows[0]);
}

export function sessionTokenFromHeaders(headerList: Headers): string | null {
  return cookieValue(headerList, ADMIN_SESSION_COOKIE);
}

export async function adminFromHeaders(headerList: Headers): Promise<AdminActor | null> {
  if (await sessionIsValid(sessionTokenFromHeaders(headerList))) return sessionActor();
  const viewer = await viewerFromHeaders(headerList);
  if (viewer && isAdmin(viewer)) return actorFromViewer(viewer);
  return null;
}

export async function adminFromRequest(request: Request): Promise<AdminActor | null> {
  return adminFromHeaders(request.headers);
}

export async function adminFromPage(): Promise<AdminActor | null> {
  const headerList = await headers();
  const cookieStore = await cookies();
  const token = cookieStore.get(ADMIN_SESSION_COOKIE)?.value ?? sessionTokenFromHeaders(headerList);
  if (await sessionIsValid(token ?? null)) return sessionActor();
  const viewer = await viewerFromHeaders(headerList);
  if (viewer && isAdmin(viewer)) return actorFromViewer(viewer);
  return null;
}
