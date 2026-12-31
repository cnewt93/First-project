import { dataStage, noStore, requireAdmin } from "@/lib/auth";
import { COA_MAX_BYTES } from "@/lib/coa-format";
import { intakeCoa, listInbox, rematchInbox } from "@/lib/coa-inbox";
import { isPdf } from "@/lib/coas";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_BODY_BYTES = COA_MAX_BYTES + 256 * 1024;

function fail(error: string, status: number) {
  return Response.json({ error }, { status, headers: noStore });
}

async function readCapped(request: Request): Promise<Buffer | "too-large" | null> {
  const declared = Number(request.headers.get("content-length") ?? "");
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return "too-large";
  if (!request.body) return null;
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BODY_BYTES) {
      await reader.cancel().catch(() => undefined);
      return "too-large";
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

export async function GET(request: Request) {
  const viewer = await requireAdmin(request);
  if (viewer instanceof Response) return viewer;
  return Response.json({ items: await listInbox(dataStage(viewer)) }, { headers: noStore });
}

/** One dropped PDF per request, with an optional "path" field naming its folder. */
export async function POST(request: Request) {
  const viewer = await requireAdmin(request);
  if (viewer instanceof Response) return viewer;

  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().startsWith("multipart/form-data")) return fail("Send the COA as a file upload.", 400);
  const body = await readCapped(request);
  if (body === "too-large") return fail("Each COA must be a PDF of 10 MB or less.", 413);
  if (!body) return fail("Send the COA as a file upload.", 400);

  let form: FormData;
  try {
    form = await new Response(body as Uint8Array<ArrayBuffer>, { headers: { "content-type": contentType } }).formData();
  } catch {
    return fail("The upload could not be read. Try again.", 400);
  }
  const file = form.get("file");
  if (!(file instanceof File)) return fail("Choose a PDF to upload.", 400);
  if (file.size === 0) return fail(`"${file.name.slice(0, 120)}" is empty.`, 400);
  if (file.size > COA_MAX_BYTES) return fail(`"${file.name.slice(0, 120)}" is over 10 MB.`, 413);
  const content = Buffer.from(await file.arrayBuffer());
  if (!isPdf(content)) return fail(`"${file.name.slice(0, 120)}" is not a PDF.`, 415);

  const rawPath = form.get("path");
  const sourcePath = typeof rawPath === "string" && rawPath.trim() !== "" ? rawPath.trim().slice(0, 500) : null;

  const result = await intakeCoa({ stage: dataStage(viewer), fileName: file.name, sourcePath, content });
  switch (result.status) {
    case "filed":
      return Response.json(result, { status: 201, headers: noStore });
    case "held":
      return Response.json(result, { status: 202, headers: noStore });
    case "duplicate":
      return fail(`"${file.name.slice(0, 120)}" was skipped: it is ${result.where}.`, 409);
    case "full":
      return fail("The inbox is full. File or discard some waiting COAs first.", 409);
    case "failed":
      return fail(result.error, 400);
  }
}

/** Reads every waiting file again, after match names change. */
export async function PATCH(request: Request) {
  const viewer = await requireAdmin(request);
  if (viewer instanceof Response) return viewer;
  const result = await rematchInbox(dataStage(viewer));
  return Response.json({ ...result, items: await listInbox(dataStage(viewer)) }, { headers: noStore });
}
