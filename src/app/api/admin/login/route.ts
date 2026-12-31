import { noStore } from "@/lib/auth";
import {
  createAdminSession,
  credentialsMatch,
  sessionCookie,
} from "@/lib/admin-session";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const email = typeof body?.email === "string" ? body.email : "";
  const password = typeof body?.password === "string" ? body.password : "";
  const ok = await credentialsMatch(email, password);
  if (!ok) {
    return Response.json({ error: "Email or password is incorrect." }, { status: 401, headers: noStore });
  }
  const token = await createAdminSession();
  return Response.json(
    { ok: true },
    {
      headers: {
        ...noStore,
        "set-cookie": sessionCookie(token),
      },
    },
  );
}
