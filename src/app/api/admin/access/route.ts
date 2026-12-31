import { setAccessStatus, type AccessStatus } from "@/lib/access";
import { dataStage, noStore, requireAdmin } from "@/lib/auth";
import { clip } from "@/lib/validate";

export const dynamic = "force-dynamic";

export async function PUT(request: Request) {
  const viewer = await requireAdmin(request);
  if (viewer instanceof Response) return viewer;

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) {
    return Response.json({ error: "Send the access change as JSON." }, { status: 400, headers: noStore });
  }

  const viewerSub = clip(body.viewerSub, 200);
  const status = body.status;
  if (!viewerSub || (status !== "approved" && status !== "denied" && status !== "pending")) {
    return Response.json({ error: "Choose an account and a status." }, { status: 400, headers: noStore });
  }

  const account = await setAccessStatus(dataStage(viewer), viewerSub, status as AccessStatus);
  if (!account) {
    return Response.json({ error: "That account was not found." }, { status: 404, headers: noStore });
  }
  return Response.json({ ok: true, status: account.status }, { headers: noStore });
}
