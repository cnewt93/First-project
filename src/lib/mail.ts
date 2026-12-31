import { mkdir, writeFile } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import nodemailer from "nodemailer";

const REVIEW_EMAIL = "cal.1@orbitrexpeptide.com";
export const SENDER_NAME = "Orbitrex Peptides Wholesale";
export const MAIL_CAPTURE_DIR = ".mail-capture";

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

export type MailResult = "sent" | "skipped" | "failed";

export type Mail = {
  to: string;
  subject: string;
  text: string;
  html?: string;
  headers?: Record<string, string>;
  // Shown before the address in From. Review emails to the operator have none.
  fromName?: string;
};

function message(address: string, { fromName, ...mail }: Mail) {
  return { from: fromName ? { name: fromName, address } : address, ...mail };
}

type Sender = { send: (mail: Mail) => Promise<void> };

// Local testing only: "capture" writes each message to .mail-capture/ instead of sending it,
// and "fail" points at a closed port so every send fails. Next replaces NODE_ENV in
// production builds, so a published server cannot turn either on.
function testSender(): Sender | null {
  if (process.env.NODE_ENV === "production") return null;
  const mode = process.env.MAIL_TEST_TRANSPORT?.trim();
  const address = "wholesale@localhost.test";
  if (mode === "capture") {
    const transport = nodemailer.createTransport({ streamTransport: true, buffer: true, newline: "unix" });
    return {
      async send(mail) {
        const info = await transport.sendMail(message(address, mail));
        await mkdir(MAIL_CAPTURE_DIR, { recursive: true });
        const name = `${Date.now()}-${randomBytes(3).toString("hex")}.eml`;
        await writeFile(`${MAIL_CAPTURE_DIR}/${name}`, info.message as Buffer);
      },
    };
  }
  if (mode === "fail") {
    const transport = nodemailer.createTransport({ host: "127.0.0.1", port: 9, secure: false, connectionTimeout: 2000 });
    return { send: async (mail) => void (await transport.sendMail(message(address, mail))) };
  }
  return null;
}

function gmailSender(): Sender | null {
  const user = process.env.GMAIL_USER?.trim() ?? "";
  const pass = process.env.GMAIL_APP_PASSWORD?.trim() ?? "";
  if (user === "" || pass === "") return null;
  const transport = nodemailer.createTransport({
    host: "smtp.gmail.com",
    port: 465,
    secure: true,
    auth: { user, pass },
  });
  return { send: async (mail) => void (await transport.sendMail(message(user, mail))) };
}

export function mailConfigured(): boolean {
  return (testSender() ?? gmailSender()) !== null;
}

export async function sendMail(mail: Mail): Promise<MailResult> {
  const sender = testSender() ?? gmailSender();
  if (!sender) return "skipped";
  try {
    await sender.send(mail);
    return "sent";
  } catch {
    return "failed";
  }
}

async function sendReviewEmail(subject: string, text: string): Promise<MailResult> {
  return sendMail({ to: REVIEW_EMAIL, subject, text });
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
export function oneLine(value: string | null): string {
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
