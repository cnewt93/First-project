import { viewerCanUseCatalog } from "@/lib/access";
import { adminFromRequest } from "@/lib/admin-session";
import { dataStage, noStore } from "@/lib/auth";
import { coaFileForViewer, parseCoaId, safePdfFileName } from "@/lib/coas";
import { siteViewer } from "@/lib/customer-session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function fail(error: string, status: number) {
  return Response.json({ error }, { status, headers: { ...noStore, "x-content-type-options": "nosniff" } });
}

// Checked on every request: the operator sees every COA, an approved customer only those
// shown to all approved customers or to them. Anyone else learns nothing about the file.
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const admin = await adminFromRequest(request);
  let stage: "production" | "preview";
  let viewerSub: string | null = null;
  if (admin) {
    stage = admin.stage;
  } else {
    const viewer = await siteViewer(request.headers);
    if (!viewer || !(await viewerCanUseCatalog(viewer))) return fail("forbidden", 403);
    stage = dataStage(viewer);
    viewerSub = viewer.sub;
  }

  const id = parseCoaId((await context.params).id);
  const file = id ? await coaFileForViewer(stage, id, viewerSub) : null;
  if (!file) return fail("Unknown COA.", 404);

  return new Response(Buffer.from(file.content), {
    headers: {
      ...noStore,
      "content-type": "application/pdf",
      "content-disposition": `inline; filename="${safePdfFileName(file.fileName)}"`,
      "content-length": String(file.content.byteLength),
      "x-content-type-options": "nosniff",
    },
  });
}
