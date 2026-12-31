import { dataStage, noStore, requireAdmin } from "@/lib/auth";
import { FILED_LABEL, MESSAGES_PER_CHECK, MESSAGES_PER_RUN, emailImportSettings, emailSyncStatus, syncEmailCoas } from "@/lib/coa-email";
import { listInbox } from "@/lib/coa-inbox";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  const viewer = await requireAdmin(request);
  if (viewer instanceof Response) return viewer;
  return Response.json(
    {
      ...emailImportSettings(),
      filedLabel: FILED_LABEL,
      perRun: MESSAGES_PER_RUN,
      perCheck: MESSAGES_PER_CHECK,
      status: await emailSyncStatus(dataStage(viewer)),
    },
    { headers: noStore },
  );
}

/** Reads the next few unprocessed COA emails under the Gmail label. */
export async function POST(request: Request) {
  const viewer = await requireAdmin(request);
  if (viewer instanceof Response) return viewer;
  const stage = dataStage(viewer);
  const result = await syncEmailCoas(stage);
  if ("error" in result) return Response.json(result, { status: 409, headers: noStore });
  return Response.json({ ...result, items: await listInbox(stage) }, { headers: noStore });
}
