import { noStore } from "@/lib/auth";
import { customerCookie, destroyCustomerSession, loginCustomer } from "@/lib/customer-session";
import { rejectCrossSite } from "@/lib/same-site";
import { clearLoginThrottle, throttleLogin } from "@/lib/throttle";
import { clip, PASSWORD_MAX } from "@/lib/validate";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const crossSite = rejectCrossSite(request);
  if (crossSite) return crossSite;

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const email = clip(body?.email, 200).toLowerCase();
  const password = typeof body?.password === "string" ? body.password : "";
  const throttled = await throttleLogin("customer", email, request.headers);
  if (throttled) return throttled;

  const token = password.length <= PASSWORD_MAX ? await loginCustomer(request.headers, email, password) : null;
  if (!token) {
    return Response.json({ error: "Email or password is incorrect." }, { status: 401, headers: noStore });
  }
  await clearLoginThrottle("customer", email, request.headers);
  await destroyCustomerSession(request.headers);
  return Response.json({ ok: true }, { headers: { ...noStore, "set-cookie": customerCookie(token) } });
}
