import { dataStage, noStore, requireAdmin } from "@/lib/auth";
import { savePaymentSettings } from "@/lib/payment";
import { parsePaymentChanges } from "@/lib/payment-methods";

export const dynamic = "force-dynamic";

export async function PUT(request: Request) {
  const viewer = await requireAdmin(request);
  if (viewer instanceof Response) return viewer;

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object") {
    return Response.json({ error: "Send the payment details as JSON." }, { status: 400, headers: noStore });
  }

  const changes = parsePaymentChanges(body);
  if ("error" in changes) {
    return Response.json({ error: changes.error }, { status: 400, headers: noStore });
  }
  await savePaymentSettings(dataStage(viewer), changes);
  return Response.json({ ok: true }, { headers: noStore });
}
