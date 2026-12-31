import { noStore } from "@/lib/auth";
import { clearSessionCookie, destroyAdminSession, sessionTokenFromHeaders } from "@/lib/admin-session";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  await destroyAdminSession(sessionTokenFromHeaders(request.headers));
  return Response.json(
    { ok: true },
    {
      headers: {
        ...noStore,
        "set-cookie": clearSessionCookie(),
      },
    },
  );
}
