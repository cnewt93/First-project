import nodemailer from "nodemailer";

const REVIEW_EMAIL = "cal.1@orbitrexpeptide.com";

export type ReviewOrder = {
  id: number;
  company: string;
  contactName: string;
  contactEmail: string | null;
  contactPhone: string | null;
  notes: string | null;
  lines: { quantity: number; name: string | null; sku: string | null; unitPriceCents: number | null }[];
};

function money(cents: number | null): string {
  return cents === null ? "price not set" : `$${(cents / 100).toFixed(2)}`;
}

export async function sendOrderReviewEmail(order: ReviewOrder): Promise<"sent" | "skipped" | "failed"> {
  const user = process.env.GMAIL_USER?.trim() ?? "";
  const pass = process.env.GMAIL_APP_PASSWORD?.trim() ?? "";
  if (user === "" || pass === "") return "skipped";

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
    ``,
    `Items:`,
    lines || "No line items.",
    ``,
    `Open Admin, then Orders, to review it.`,
  ]
    .filter((line) => line !== "")
    .join("\n");

  try {
    const transport = nodemailer.createTransport({
      host: "smtp.gmail.com",
      port: 465,
      secure: true,
      auth: { user, pass },
    });
    await transport.sendMail({
      from: user,
      to: REVIEW_EMAIL,
      subject: `Wholesale order ${order.id} needs review`,
      text,
    });
    return "sent";
  } catch {
    return "failed";
  }
}
