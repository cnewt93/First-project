import { dataStage, noStore, requireAdmin } from "@/lib/auth";
import { COA_FOLDERS, dropboxConfigured } from "@/lib/dropbox";
import { dropboxSyncStatus, syncDropboxCoas } from "@/lib/dropbox-sync";
import { listInbox } from "@/lib/coa-inbox";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  const viewer = await requireAdmin(request);
  if (viewer instanceof Response) return viewer;
  return Response.json(
    { configured: dropboxConfigured(), folders: COA_FOLDERS, status: await dropboxSyncStatus(dataStage(viewer)) },
    { headers: noStore },
  );
}

/** Reads the next few new COA files from the vendor folders in Dropbox. */
export async function POST(request: Request) {
  const viewer = await requireAdmin(request);
  if (viewer instanceof Response) return viewer;
  const stage = dataStage(viewer);
  const result = await syncDropboxCoas(stage);
  if ("error" in result) return Response.json(result, { status: 409, headers: noStore });
  return Response.json({ ...result, items: await listInbox(stage) }, { headers: noStore });
}
