import { MAX_ADDRESSES, parseAddress } from "@/lib/address-format";
import { createAddress } from "@/lib/addresses";
import { noStore } from "@/lib/auth";
import { requireCustomer } from "@/lib/customer-account";
import { throttleAccountChange } from "@/lib/throttle";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const viewer = await requireCustomer(request);
  if (viewer instanceof Response) return viewer;

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return Response.json({ error: "Send the address as JSON." }, { status: 400, headers: noStore });
  const parsed = parseAddress(body);
  if ("error" in parsed) return Response.json({ error: parsed.error }, { status: 400, headers: noStore });

  const throttled = await throttleAccountChange(viewer.sub);
  if (throttled) return throttled;
  const created = await createAddress(viewer.stage, viewer.sub, parsed.address, body.isDefault === true);
  if (created === "full") {
    return Response.json(
      { error: `You can save up to ${MAX_ADDRESSES} addresses. Delete one to add another.` },
      { status: 409, headers: noStore },
    );
  }
  return Response.json({ address: created }, { status: 201, headers: noStore });
}
