import { dataStage, noStore, requireAdmin } from "@/lib/auth";
import { addAlias, listAliases, removeAlias } from "@/lib/coa-inbox";
import { parseId } from "@/lib/validate";

export const dynamic = "force-dynamic";

function fail(error: string, status: number) {
  return Response.json({ error }, { status, headers: noStore });
}

function target(body: Record<string, unknown>) {
  const productId = parseId(String(body.productId ?? ""));
  const accountId = parseId(String(body.accountId ?? ""));
  if (productId && !accountId) return { productId };
  if (accountId && !productId) return { accountId };
  return null;
}

async function read(request: Request) {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body.alias !== "string") return null;
  const to = target(body);
  return to ? { to, alias: body.alias } : null;
}

export async function POST(request: Request) {
  const viewer = await requireAdmin(request);
  if (viewer instanceof Response) return viewer;
  const input = await read(request);
  if (!input) return fail("Send a match name and one product or customer.", 400);
  const stage = dataStage(viewer);
  const error = await addAlias(stage, input.to, input.alias);
  if (error) return fail(error, 400);
  return Response.json(await listAliases(stage), { status: 201, headers: noStore });
}

export async function DELETE(request: Request) {
  const viewer = await requireAdmin(request);
  if (viewer instanceof Response) return viewer;
  const input = await read(request);
  if (!input) return fail("Send a match name and one product or customer.", 400);
  const stage = dataStage(viewer);
  await removeAlias(stage, input.to, input.alias);
  return Response.json(await listAliases(stage), { headers: noStore });
}
