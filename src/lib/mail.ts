import nodemailer from "nodemailer";

const REVIEW_EMAIL = "cal.1@orbitrexpeptide.com";

export type ReviewOrder = {
  id: number;
  company: string;
  contactName: string;
  contactEmail: string | null;
  contactPhone: string | null;
  notes: string | null;
  shipTo: string[];
  lines: { quantity: number; name: string | null; sku: string | null; unitPriceCents: number | null }[];
};

function money(cents: number | null): string {
  return cents === null ? "price not set" : `$${(cents / 100).toFixed(2)}`;
}

type MailResult = "sent" | "skipped" | "failed";

async function sendReviewEmail(subject: string, text: string): Promise<MailResult> {
  const user = process.env.GMAIL_USER?.trim() ?? "";
  const pass = process.env.GMAIL_APP_PASSWORD?.trim() ?? "";
  if (user === "" || pass === "") return "skipped";
  try {
    const transport = nodemailer.createTransport({
      host: "smtp.gmail.com",
      port: 465,
      secure: true,
      auth: { user, pass },
    });
    await transport.sendMail({ from: user, to: REVIEW_EMAIL, subject, text });
    return "sent";
  } catch {
    return "failed";
  }
}

export async function sendOrderReviewEmail(order: ReviewOrder): Promise<MailResult> {
  const lines = order.lines
    .map((line) => `${line.quantity} x ${line.name || "Untitled product"}${line.sku ? ` (${line.sku})` : ""} · ${money(line.unitPriceCents)}`)
    .join("\n");

  const text = [
    `A wholesale order was submitted and needs review.`,
    ``,
    `Order: ${order.id}`,
    `Company: ${order.company}`,
    `Contact: ${order.contactName}`,
    order.contactEmail ? `Email: ${order.contactEmail}` : "",
    order.contactPhone ? `Phone: ${order.contactPhone}` : "",
    order.notes ? `Notes: ${order.notes}` : "",
    order.shipTo.length > 0 ? `\nShip to:\n${order.shipTo.join("\n")}` : "",
    ``,
    `Items:`,
    lines || "No line items.",
    ``,
    `Open Admin, then Orders, to review it.`,
  ]
    .filter((line) => line !== "")
    .join("\n");

  return sendReviewEmail(`Wholesale order ${order.id} needs review`, text);
}

export type ReviewRegistration = {
  company: string;
  contactName: string;
  contactEmail: string | null;
  contactPhone: string | null;
  note: string | null;
};

// The visitor wrote every value here. Keeping each on one line stops one from posing as another.
function oneLine(value: string | null): string {
  return (value ?? "").replace(/\s+/g, " ").trim();
}

export async function sendRegistrationReviewEmail(registration: ReviewRegistration): Promise<MailResult> {
  const text = [
    `A wholesale registration is waiting for approval.`,
    ``,
    `Company: ${oneLine(registration.company)}`,
    `Contact: ${oneLine(registration.contactName)}`,
    `Email (not verified): ${oneLine(registration.contactEmail) || "none"}`,
    `Phone: ${oneLine(registration.contactPhone) || "none"}`,
    `Note: ${oneLine(registration.note) || "none"}`,
    ``,
    `Open Admin, then Access, to approve or deny it.`,
  ].join("\n");
  return sendReviewEmail("Wholesale registration needs review", text);
}
