import { setDefaultAddress } from "@/lib/addresses";
import { noStore } from "@/lib/auth";
import { requireCustomer } from "@/lib/customer-account";
import { throttleAccountChange } from "@/lib/throttle";
import { parseId } from "@/lib/validate";

export const dynamic = "force-dynamic";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const viewer = await requireCustomer(request);
  if (viewer instanceof Response) return viewer;
  const id = parseId((await context.params).id);

  const throttled = await throttleAccountChange(viewer.sub);
  if (throttled) return throttled;
  if (!id || !(await setDefaultAddress(viewer.stage, viewer.sub, id))) {
    return Response.json({ error: "That address was not found." }, { status: 404, headers: noStore });
  }
  return Response.json({ ok: true }, { headers: noStore });
}
