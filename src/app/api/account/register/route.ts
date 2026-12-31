import { after } from "next/server";
import { noStore } from "@/lib/auth";
import { customerCookie, registerCustomer } from "@/lib/customer-session";
import { sendRegistrationReviewEmail } from "@/lib/mail";
import { rejectCrossSite } from "@/lib/same-site";
import { throttleRegistration } from "@/lib/throttle";
import { loginEmail, optionalText, passwordProblem, requiredText } from "@/lib/validate";

export const dynamic = "force-dynamic";

function refuse(error: string, status = 400): Response {
  return Response.json({ error }, { status, headers: noStore });
}

export async function POST(request: Request) {
  const crossSite = rejectCrossSite(request);
  if (crossSite) return crossSite;

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return refuse("Send the registration as JSON.");

  const company = requiredText(body.company, 200);
  const contactName = requiredText(body.contactName, 200);
  const contactPhone = requiredText(body.contactPhone, 40);
  const note = optionalText(body.note, 2000);
  if (!company || !contactName || !contactPhone) return refuse("Company, contact and phone are required.");
  const email = loginEmail(body.email);
  if (!email) return refuse("Enter a valid email.");
  const problem = passwordProblem(body.password);
  if (problem) return refuse(problem);

  const throttled = await throttleRegistration(email, request.headers);
  if (throttled) return throttled;

  const created = await registerCustomer({
    headerList: request.headers,
    email,
    password: body.password as string,
    company,
    contactName,
    contactPhone,
    note,
  });
  if (created === "duplicate") {
    return refuse("This email already has an account. Log in instead, or ask us for a password reset link.", 409);
  }

  // The registration is already saved, and the visitor does not wait for the mail server.
  if (created.stage === "production") {
    after(async () => {
      const result = await sendRegistrationReviewEmail({ company, contactName, contactEmail: email, contactPhone, note });
      if (result === "failed") console.error(`Review email failed for registration ${created.accountId}`);
    });
  }
  return Response.json(
    { status: "pending" },
    { status: 201, headers: { ...noStore, "set-cookie": customerCookie(created.token) } },
  );
}
