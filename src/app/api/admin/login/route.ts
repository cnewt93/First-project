import { noStore } from "@/lib/auth";
import {
  createAdminSession,
  credentialsMatch,
  sessionCookie,
} from "@/lib/admin-session";
import { rejectCrossSite } from "@/lib/same-site";
import { clearLoginThrottle, throttleLogin } from "@/lib/throttle";
import { clip } from "@/lib/validate";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const crossSite = rejectCrossSite(request);
  if (crossSite) return crossSite;

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const email = typeof body?.email === "string" ? body.email : "";
  const password = typeof body?.password === "string" ? body.password : "";
  const throttleKey = clip(email, 200).toLowerCase();
  const throttled = await throttleLogin("admin", throttleKey, request.headers);
  if (throttled) return throttled;

  const ok = await credentialsMatch(email, password);
  if (!ok) {
    return Response.json({ error: "Email or password is incorrect." }, { status: 401, headers: noStore });
  }
  await clearLoginThrottle("admin", throttleKey, request.headers);
  const token = await createAdminSession();
  return Response.json(
    { ok: true },
    {
      headers: {
        ...noStore,
        "set-cookie": sessionCookie(token),
      },
    },
  );
}
