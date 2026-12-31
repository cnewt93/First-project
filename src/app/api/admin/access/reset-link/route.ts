import { dataStage, noStore, requireAdmin } from "@/lib/auth";
import { createResetToken } from "@/lib/customer-session";
import { clip } from "@/lib/validate";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const viewer = await requireAdmin(request);
  if (viewer instanceof Response) return viewer;

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const reset = await createResetToken(dataStage(viewer), clip(body?.viewerSub, 200));
  if (!reset) {
    return Response.json({ error: "That account does not log in with a password." }, { status: 404, headers: noStore });
  }
  // A fragment never reaches the server, so the token stays out of request logs. The desk
  // adds the site address, because the published host hides it from the server.
  return Response.json(
    { path: `/reset-password#${reset.token}`, expiresAt: reset.expiresAt },
    { status: 201, headers: noStore },
  );
}
