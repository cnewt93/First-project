import { dataStage, noStore, requireAdmin } from "@/lib/auth";
import { discardInboxItem, fileInboxItem, inboxFile } from "@/lib/coa-inbox";
import { parseCoaId, safePdfFileName } from "@/lib/coas";
import { optionalText, parseId } from "@/lib/validate";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function fail(error: string, status: number) {
  return Response.json({ error }, { status, headers: noStore });
}

/** The waiting PDF, for the operator to check before filing. */
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const viewer = await requireAdmin(request);
  if (viewer instanceof Response) return viewer;
  const id = parseCoaId((await context.params).id);
  const file = id ? await inboxFile(dataStage(viewer), id) : null;
  if (!file) return fail("Unknown COA.", 404);
  return new Response(Buffer.from(file.content), {
    headers: {
      ...noStore,
      "content-type": "application/pdf",
      "content-disposition": `inline; filename="${safePdfFileName(file.fileName)}"`,
      "x-content-type-options": "nosniff",
    },
  });
}

/** Files the waiting COA on the chosen product for the chosen customer. */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const viewer = await requireAdmin(request);
  if (viewer instanceof Response) return viewer;
  const id = parseCoaId((await context.params).id);
  if (!id) return fail("Unknown COA.", 404);
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return fail("Send the COA details as JSON.", 400);
  const productId = parseId(String(body.productId ?? ""));
  // The customer is optional: without one the COA is filed on its product and shown to no one.
  const wantsAccount = body.accountId !== undefined && body.accountId !== null && String(body.accountId) !== "";
  const accountId = wantsAccount ? parseId(String(body.accountId)) : null;
  if (!productId) return fail("Choose the product.", 400);
  if (wantsAccount && !accountId) return fail("That customer is not valid.", 400);
  const result = await fileInboxItem(dataStage(viewer), id, {
    productId,
    accountId,
    coaDate: typeof body.coaDate === "string" ? body.coaDate : "",
    lot: optionalText(body.lot, 100),
    laboratory: optionalText(body.laboratory, 200),
  });
  if (result.status === "missing") return fail("That COA is no longer in the inbox. Reload the page.", 404);
  if (result.status === "failed") return fail(result.error, result.code);
  return Response.json({ id: result.coaId }, { status: 201, headers: noStore });
}

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  const viewer = await requireAdmin(request);
  if (viewer instanceof Response) return viewer;
  const id = parseCoaId((await context.params).id);
  if (!id || !(await discardInboxItem(dataStage(viewer), id))) return fail("Unknown COA.", 404);
  return Response.json({ id }, { headers: noStore });
}
