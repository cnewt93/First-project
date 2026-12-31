import { dataStage, noStore, requireAdmin } from "@/lib/auth";
import { savePaymentDetails } from "@/lib/payment";
import { optionalText } from "@/lib/validate";

export const dynamic = "force-dynamic";

export async function PUT(request: Request) {
  const viewer = await requireAdmin(request);
  if (viewer instanceof Response) return viewer;

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) {
    return Response.json({ error: "Send the payment details as JSON." }, { status: 400, headers: noStore });
  }

  await savePaymentDetails(dataStage(viewer), optionalText(body.paymentDetails, 4000));
  return Response.json({ ok: true }, { headers: noStore });
}
