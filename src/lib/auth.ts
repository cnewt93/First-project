import { getIdentity, requireIdentity, requireTeamRole } from "../../cursor/identity.js";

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

// The private app owner is the wholesale operator. Other signed-in viewers can
// use the catalog and order form, and cannot open admin.
const OPERATOR_USER_ID = 641343162;

export const noStore = { "cache-control": "private, no-store" };

export function dataStage(viewer: { stage?: string }): "production" | "preview" {
  return viewer.stage === "preview" ? "preview" : "production";
}

export function isAdmin(viewer: VerifiedViewer): boolean {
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

export async function requireAdmin(request: Request): Promise<VerifiedViewer | Response> {
  const viewer = await requirePerson(request);
  if (viewer instanceof Response) return viewer;
  if (viewer.appVisibility === "team") {
    const admin = requireTeamRole(viewer, ["admin"]);
    if (admin instanceof Response) return admin;
    return viewer;
  }
  if (!isAdmin(viewer)) {
    return Response.json({ error: "forbidden" }, { status: 403, headers: noStore });
  }
  return viewer;
}
