import { noStore } from "@/lib/auth";
import { requireCustomer, updateContact } from "@/lib/customer-account";
import { throttleAccountChange } from "@/lib/throttle";
import { requiredText } from "@/lib/validate";

export const dynamic = "force-dynamic";

// Company stays with the operator: it is what approval and custom prices were granted to.
export async function PUT(request: Request) {
  const viewer = await requireCustomer(request);
  if (viewer instanceof Response) return viewer;

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return Response.json({ error: "Send the profile as JSON." }, { status: 400, headers: noStore });
  const contactName = requiredText(body.contactName, 200);
  const contactPhone = requiredText(body.contactPhone, 40);
  if (!contactName || !contactPhone) {
    return Response.json({ error: "Contact name and phone are required." }, { status: 400, headers: noStore });
  }

  const throttled = await throttleAccountChange(viewer.sub);
  if (throttled) return throttled;
  if (!(await updateContact(viewer, contactName, contactPhone))) {
    return Response.json({ error: "This account was not found." }, { status: 404, headers: noStore });
  }
  return Response.json({ ok: true, contactName, contactPhone }, { headers: noStore });
}
