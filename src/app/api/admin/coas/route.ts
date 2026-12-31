import { dataStage, noStore, requireAdmin } from "@/lib/auth";
import { COA_MAX_BYTES } from "@/lib/coa-format";
import { sql } from "@/lib/db";
import { sha256 } from "@/lib/coa-inbox";
import { coaWriteError, createCoa, isPdf, parseCoaDetails } from "@/lib/coas";
import { parseId } from "@/lib/validate";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Room for the form fields and multipart framing around one file.
const MAX_BODY_BYTES = COA_MAX_BYTES + 256 * 1024;
const TOO_LARGE = "Each COA must be a PDF of 10 MB or less.";

function fail(error: string, status: number) {
  return Response.json({ error }, { status, headers: noStore });
}

/** Reads the body, but stops as soon as it passes the limit instead of holding all of it. */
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

/** One PDF per request, as multipart form data with a "file" field. */
export async function POST(request: Request) {
  const viewer = await requireAdmin(request);
  if (viewer instanceof Response) return viewer;

  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().startsWith("multipart/form-data")) {
    return fail("Send the COA as a file upload.", 400);
  }
  const body = await readCapped(request);
  if (body === "too-large") return fail(TOO_LARGE, 413);
  if (!body) return fail("Send the COA as a file upload.", 400);

  let form: FormData;
  try {
    form = await new Response(body as Uint8Array<ArrayBuffer>, { headers: { "content-type": contentType } }).formData();
  } catch {
    return fail("The upload could not be read. Try again.", 400);
  }

  const file = form.get("file");
  if (!(file instanceof File)) return fail("Choose a PDF to upload.", 400);
  if (file.size === 0) return fail("That file is empty.", 400);
  if (file.size > COA_MAX_BYTES) return fail(TOO_LARGE, 413);
  const content = Buffer.from(await file.arrayBuffer());
  if (!isPdf(content)) {
    return fail(`"${file.name.slice(0, 120)}" is not a PDF. Only PDF files can be uploaded as a COA.`, 415);
  }

  const productId = parseId(String(form.get("productId") ?? ""));
  if (!productId) return fail("Choose a product for this COA.", 400);
  const details = parseCoaDetails({
    coaDate: form.get("coaDate"),
    lot: form.get("lot"),
    laboratory: form.get("laboratory"),
    visibility: form.get("visibility"),
    accountIds: form.get("accountIds"),
  });
  if (typeof details === "string") return fail(details, 400);

  const result = await createCoa({ stage: dataStage(viewer), productId, fileName: file.name, content, details });
  if (result.status !== "saved") {
    const { error, status } = coaWriteError(result);
    return fail(error, status);
  }
  // The fingerprint lets the inbox recognise this PDF if it is dropped again later.
  await sql("update product_coas set sha256 = $2 where public_id = $1", [result.id, sha256(content)]);
  return Response.json({ id: result.id }, { status: 201, headers: noStore });
}
