import { noStore } from "@/lib/auth";
import { maskEmail, setStatusEmails, unsubscribeTarget } from "@/lib/email-preferences";
import { rejectCrossSite } from "@/lib/same-site";
import { throttleUnsubscribe } from "@/lib/throttle";

export const dynamic = "force-dynamic";

function refuse(error: string, status: number): Response {
  return Response.json({ error }, { status, headers: noStore });
}

// A mail app that opens the List-Unsubscribe address in a browser gets the confirm page.
// Changing nothing on GET keeps link scanners from unsubscribing anyone.
export async function GET(request: Request) {
  const token = new URL(request.url).searchParams.get("token") ?? "";
  const target = /^[A-Za-z0-9_-]{43}$/.test(token) ? `/unsubscribe#${token}` : "/unsubscribe";
  return new Response(null, { status: 303, headers: { ...noStore, location: target, "referrer-policy": "no-referrer" } });
}

// Two callers. The confirm page sends JSON from this site and can turn emails off or on.
// A mail provider's one-click unsubscribe (RFC 8058) is a form post from its own servers, so
// it cannot pass the same-site check; it can only turn emails off, with the token from the email.
export async function POST(request: Request) {
  const contentType = request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() ?? "";
  let token: unknown;
  let on: boolean;
  if (contentType === "application/json") {
    const crossSite = rejectCrossSite(request);
    if (crossSite) return crossSite;
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (typeof body?.orderStatusEmails !== "boolean") return refuse("Choose whether to get order status emails.", 400);
    token = body.token;
    on = body.orderStatusEmails;
  } else if (contentType === "application/x-www-form-urlencoded") {
    const form = new URLSearchParams((await request.text()).slice(0, 1000));
    if (form.get("List-Unsubscribe") !== "One-Click") return refuse("This request is not a one-click unsubscribe.", 400);
    token = new URL(request.url).searchParams.get("token");
    on = false;
  } else {
    return refuse("Send the choice as JSON.", 415);
  }

  const throttled = await throttleUnsubscribe(request.headers);
  if (throttled) return throttled;
  const target = await unsubscribeTarget(token);
  if (!target) return refuse("This unsubscribe link is not valid. Log in to your account to change your email settings.", 404);
  await setStatusEmails(target.stage, target.subject, on);
  return Response.json({ ok: true, orderStatusEmails: on, recipient: maskEmail(target.recipient) }, { headers: noStore });
}
