import { noStore } from "@/lib/auth";
import { clearSessionCookie, destroyAdminSession, sessionTokenFromHeaders } from "@/lib/admin-session";
import { rejectCrossSite } from "@/lib/same-site";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const crossSite = rejectCrossSite(request);
  if (crossSite) return crossSite;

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
