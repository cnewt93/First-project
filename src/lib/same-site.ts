// Refuses state-changing requests that another site started. Origin is never compared
// with Host: the published host rewrites Host, so that check would refuse our own pages.
export function rejectCrossSite(request: Request): Response | null {
  const site = request.headers.get("sec-fetch-site");
  const origin = request.headers.get("origin");
  const allowed = site ? site === "same-origin" || site === "none" : Boolean(origin) && origin !== "null";
  if (allowed) return null;
  return Response.json(
    { error: "This request did not come from the wholesale site." },
    { status: 403, headers: { "cache-control": "private, no-store" } },
  );
}
