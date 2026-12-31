import { noStore } from "@/lib/auth";
import { requireCustomer } from "@/lib/customer-account";
import { setStatusEmails } from "@/lib/email-preferences";
import { throttleAccountChange } from "@/lib/throttle";

export const dynamic = "force-dynamic";

// Always the logged-in customer's own setting: the body names no account.
export async function PUT(request: Request) {
  const viewer = await requireCustomer(request);
  if (viewer instanceof Response) return viewer;

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (typeof body?.orderStatusEmails !== "boolean") {
    return Response.json({ error: "Choose whether to get order status emails." }, { status: 400, headers: noStore });
  }
  const throttled = await throttleAccountChange(viewer.sub);
  if (throttled) return throttled;
  await setStatusEmails(viewer.stage, viewer.sub, body.orderStatusEmails);
  return Response.json({ ok: true, orderStatusEmails: body.orderStatusEmails }, { headers: noStore });
}
