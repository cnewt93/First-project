import { after } from "next/server";
import { dataStage, isAdmin, noStore } from "@/lib/auth";
import { getAccessAccount, requestAccess } from "@/lib/access";
import { requireSiteViewer } from "@/lib/customer-session";
import { sendRegistrationReviewEmail } from "@/lib/mail";
import { optionalEmail, optionalText, requiredText } from "@/lib/validate";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const viewer = await requireSiteViewer(request);
  if (viewer instanceof Response) return viewer;
  if (isAdmin(viewer)) {
    return Response.json({ error: "The operator already has access." }, { status: 400, headers: noStore });
  }

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) {
    return Response.json({ error: "Send the access request as JSON." }, { status: 400, headers: noStore });
  }

  const company = requiredText(body.company, 200);
  const contactName = requiredText(body.contactName, 200);
  // The login email is the one the operator sees for a password account.
  const contactEmail = viewer.kind === "customer" ? viewer.email : optionalEmail(body.contactEmail);
  const contactPhone = optionalText(body.contactPhone, 40);
  const note = optionalText(body.note, 2000);
  if (!company || !contactName) {
    return Response.json({ error: "Company and contact are required." }, { status: 400, headers: noStore });
  }
  if (contactEmail === "invalid") {
    return Response.json({ error: "Enter a valid email, or leave it blank." }, { status: 400, headers: noStore });
  }

  const stage = dataStage(viewer);
  const previous = await getAccessAccount(stage, viewer.sub);
  const account = await requestAccess({
    stage,
    viewerSub: viewer.sub,
    viewerName: viewer.name,
    viewerEmail: viewer.email,
    company,
    contactName,
    contactEmail,
    contactPhone,
    note,
  });
  if (stage === "production" && (!previous || previous.status === "denied")) {
    after(() => sendRegistrationReviewEmail({ company, contactName, contactEmail, contactPhone, note }));
  }
  return Response.json({ status: account.status }, { headers: noStore });
}
