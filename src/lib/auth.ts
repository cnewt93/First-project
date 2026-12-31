import { getIdentity, requireIdentity } from "../../cursor/identity.js";
import { rejectCrossSite } from "./same-site";

export type VerifiedViewer = {
  verified: true;
  sub: string;
  kind: "person" | "key";
  userId: number;
  name: string;
  email: string;
  simulated: boolean;
  stage: "production" | "preview";
  appVisibility: "private" | "team" | "public";
  teamId?: number;
  teamRole?: "admin" | "member" | "service";
};

// A customer signed in with an email and password. The kind is what keeps this viewer
// out of every operator check.
export type CustomerViewer = {
  kind: "customer";
  sub: string;
  name: string;
  email: string;
  simulated: false;
  stage: "production" | "preview";
};

export type SiteViewer = VerifiedViewer | CustomerViewer;

// The private app owner is the wholesale operator. Other signed-in viewers can
// use the catalog and order form, and cannot open admin.
const OPERATOR_USER_ID = 641343162;

export const noStore = { "cache-control": "private, no-store" };

export function dataStage(viewer: { stage?: string }): "production" | "preview" {
  return viewer.stage === "preview" ? "preview" : "production";
}

export function isAdmin(viewer: SiteViewer): boolean {
  if (viewer.kind !== "person") return false;
  if (viewer.appVisibility === "team") return viewer.teamRole === "admin";
  if (viewer.appVisibility === "private") return viewer.userId === OPERATOR_USER_ID;
  return false;
}

export async function viewerFromHeaders(headerList: Headers): Promise<VerifiedViewer | null> {
  const identity = await getIdentity(headerList);
  if (!identity.verified) return null;
  return identity as VerifiedViewer;
}

// Password logins carry no stage of their own. Customer and operator logins both take it
// from here, so the desk always reads the rows that registration wrote. Only a platform
// identity can mark a request as preview; without one there is nothing to tell a preview
// build from the live site, and the answer is production.
export async function requestStage(headerList: Headers): Promise<"production" | "preview"> {
  const viewer = await viewerFromHeaders(headerList);
  return viewer ? dataStage(viewer) : "production";
}

export async function requireViewer(request: Request): Promise<VerifiedViewer | Response> {
  const identity = await requireIdentity(request);
  if (identity instanceof Response) return identity;
  return identity as VerifiedViewer;
}

export async function requirePerson(request: Request): Promise<VerifiedViewer | Response> {
  const viewer = await requireViewer(request);
  if (viewer instanceof Response) return viewer;
  if (viewer.kind !== "person") {
    return Response.json({ error: "forbidden" }, { status: 403, headers: noStore });
  }
  return viewer;
}

export async function requireAdmin(request: Request): Promise<import("./admin-session").AdminActor | Response> {
  if (request.method !== "GET" && request.method !== "HEAD") {
    const crossSite = rejectCrossSite(request);
    if (crossSite) return crossSite;
  }
  const { adminFromRequest } = await import("./admin-session");
  const admin = await adminFromRequest(request);
  if (!admin) {
    return Response.json({ error: "forbidden" }, { status: 403, headers: noStore });
  }
  return admin;
}
