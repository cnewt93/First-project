import { parseAddress } from "@/lib/address-format";
import { deleteAddress, updateAddress } from "@/lib/addresses";
import { noStore } from "@/lib/auth";
import { requireCustomer } from "@/lib/customer-account";
import { throttleAccountChange } from "@/lib/throttle";
import { parseId } from "@/lib/validate";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

function unknownAddress(): Response {
  return Response.json({ error: "That address was not found." }, { status: 404, headers: noStore });
}

export async function PUT(request: Request, context: Context) {
  const viewer = await requireCustomer(request);
  if (viewer instanceof Response) return viewer;
  const id = parseId((await context.params).id);
  if (!id) return unknownAddress();

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return Response.json({ error: "Send the address as JSON." }, { status: 400, headers: noStore });
  const parsed = parseAddress(body);
  if ("error" in parsed) return Response.json({ error: parsed.error }, { status: 400, headers: noStore });

  const throttled = await throttleAccountChange(viewer.sub);
  if (throttled) return throttled;
  const address = await updateAddress(viewer.stage, viewer.sub, id, parsed.address);
  if (!address) return unknownAddress();
  return Response.json({ address }, { headers: noStore });
}

export async function DELETE(request: Request, context: Context) {
  const viewer = await requireCustomer(request);
  if (viewer instanceof Response) return viewer;
  const id = parseId((await context.params).id);
  if (!id) return unknownAddress();

  const throttled = await throttleAccountChange(viewer.sub);
  if (throttled) return throttled;
  if (!(await deleteAddress(viewer.stage, viewer.sub, id))) return unknownAddress();
  return Response.json({ ok: true }, { headers: noStore });
}
