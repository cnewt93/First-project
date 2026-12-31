import { noStore } from "@/lib/auth";
import { resetPassword } from "@/lib/customer-session";
import { rejectCrossSite } from "@/lib/same-site";
import { throttlePasswordReset } from "@/lib/throttle";
import { clip, passwordProblem } from "@/lib/validate";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const crossSite = rejectCrossSite(request);
  if (crossSite) return crossSite;

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const problem = passwordProblem(body?.password);
  if (problem) return Response.json({ error: problem }, { status: 400, headers: noStore });

  const throttled = await throttlePasswordReset(request.headers);
  if (throttled) return throttled;

  if (!(await resetPassword(clip(body?.token, 100), body?.password as string))) {
    return Response.json(
      { error: "This reset link has expired or was already used. Ask for a new one." },
      { status: 400, headers: noStore },
    );
  }
  return Response.json({ ok: true }, { headers: noStore });
}
