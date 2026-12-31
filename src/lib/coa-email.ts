// Server-only: reads vendor COA emails from one Gmail label over IMAP, with the same
// GMAIL_USER and GMAIL_APP_PASSWORD that send mail. Only the label is ever opened, and mail
// is never moved or deleted; a read message gets the "COA filed" label.
import { readdir, readFile } from "node:fs/promises";
import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";
import { sql } from "./db";
import { COA_MAX_BYTES } from "./coa-format";
import { extractPdfText, intakeCoa, sha256 } from "./coa-inbox";
import { isPdf } from "./coas";
import { COA_FOLDERS } from "./dropbox";

export const DEFAULT_COA_LABEL = "COAs";
export const FILED_LABEL = "COA filed";
const IMAP_HOST = "imap.gmail.com";
// Each request reads a few messages so it finishes well within the host's time limit; the
// admin page calls again, up to MESSAGES_PER_CHECK in one check.
export const MESSAGES_PER_RUN = 10;
export const MESSAGES_PER_CHECK = 50;
const MESSAGE_MAX_BYTES = 40 * 1024 * 1024;

type Outcome = "filed" | "held" | "duplicate" | "skipped" | "failed";

export type MailboxEntry = { path: string; name: string; specialUse?: string };
export type MessageMeta = {
  uid: number;
  size?: number;
  envelope?: {
    messageId?: string;
    subject?: string;
    date?: Date;
    from?: { name?: string; address?: string }[];
  };
};

/** The part of ImapFlow this file uses, so tests and local runs can stand in for Gmail. */
export interface CoaMailClient {
  capabilities: Map<string, boolean | number>;
  connect(): Promise<void>;
  list(): Promise<MailboxEntry[]>;
  mailboxOpen(path: string): Promise<{ exists: number; uidValidity?: bigint | number }>;
  fetchAll(range: string, query: { uid: true; envelope: true; size: true }): Promise<MessageMeta[]>;
  fetchOne(uid: string, query: { source: true }, options: { uid: true }): Promise<{ source?: Buffer } | false>;
  messageFlagsAdd(uid: string, flags: string[], options: { uid: true; useLabels?: boolean }): Promise<boolean>;
  logout(): Promise<void>;
}

export type EmailImportSettings = { configured: boolean; account: string | null; label: string };

// Local testing only: COA_EMAIL_TEST_DIR serves the .eml files in that folder as the label,
// so the check can run without Gmail. Next replaces NODE_ENV in production builds.
function testDir(): string | null {
  if (process.env.NODE_ENV === "production") return null;
  return process.env.COA_EMAIL_TEST_DIR?.trim() || null;
}

export function emailImportSettings(): EmailImportSettings {
  const label = process.env.COA_EMAIL_LABEL?.trim() || DEFAULT_COA_LABEL;
  if (testDir()) return { configured: true, account: "test mailbox (COA_EMAIL_TEST_DIR)", label };
  const user = process.env.GMAIL_USER?.trim() ?? "";
  const pass = process.env.GMAIL_APP_PASSWORD?.trim() ?? "";
  return { configured: user !== "" && pass !== "", account: user || null, label };
}

function gmailClient(): CoaMailClient {
  const client = new ImapFlow({
    host: IMAP_HOST,
    port: 993,
    secure: true,
    auth: { user: process.env.GMAIL_USER!.trim(), pass: process.env.GMAIL_APP_PASSWORD!.trim() },
    logger: false,
    connectionTimeout: 15_000,
    greetingTimeout: 10_000,
    socketTimeout: 60_000,
  });
  // A dropped connection is reported through the command that was waiting on it; an
  // unhandled 'error' event would instead stop the whole server.
  client.on("error", () => undefined);
  return client as unknown as CoaMailClient;
}

/** The folder's .eml files, under the label "COAs". */
function testMailbox(dir: string): CoaMailClient {
  let files: string[] = [];
  return {
    capabilities: new Map([["X-GM-EXT-1", true]]),
    async connect() {
      files = (await readdir(dir).catch(() => [])).filter((name) => name.endsWith(".eml")).sort();
    },
    list: async () => [
      { path: "INBOX", name: "INBOX", specialUse: "\\Inbox" },
      { path: DEFAULT_COA_LABEL, name: DEFAULT_COA_LABEL },
    ],
    mailboxOpen: async () => ({ exists: files.length, uidValidity: 1 }),
    async fetchAll() {
      return Promise.all(
        files.map(async (name, index) => {
          const source = await readFile(`${dir}/${name}`);
          const mail = await simpleParser(source);
          const from = mail.from?.value ?? [];
          return { uid: index + 1, size: source.byteLength, envelope: { messageId: mail.messageId, subject: mail.subject, date: mail.date, from } };
        }),
      );
    },
    fetchOne: async (uid) => ({ source: await readFile(`${dir}/${files[Number(uid) - 1]}`) }),
    messageFlagsAdd: async () => true,
    logout: async () => undefined,
  };
}

/** Gmail's own wording, made safe to show: never the password, nothing token-like, kept short. */
function safeDetail(text: unknown): string {
  if (typeof text !== "string") return "";
  let detail = text;
  const pass = process.env.GMAIL_APP_PASSWORD?.trim() ?? "";
  if (pass !== "") {
    detail = detail.split(pass).join("[hidden]").split(pass.replace(/\s+/g, "")).join("[hidden]");
  }
  detail = detail
    .replace(/[A-Za-z0-9_\-.~+/=]{16,}/g, (run) => (/[0-9A-Z]/.test(run) ? "[hidden]" : run))
    .replace(/\s+/g, " ")
    .trim();
  return detail.length > 120 ? `${detail.slice(0, 117)}...` : detail;
}

/** A sentence for the operator naming what to fix. Never includes the password. */
export function describeImapError(error: unknown, account: string | null): string {
  const err = (error ?? {}) as {
    code?: string;
    authenticationFailed?: boolean;
    serverResponseCode?: string;
    responseText?: string;
    response?: unknown;
    message?: string;
    tlsFailed?: boolean;
  };
  const who = account ?? "the Gmail account";
  const text = [err.responseText, typeof err.response === "string" ? err.response : "", err.message].filter(Boolean).join(" ");
  if (/not enabled for IMAP|IMAP (?:access )?(?:is )?disabled/i.test(text)) {
    return `IMAP is turned off for ${who}. Turn it on in Gmail settings, under Forwarding and POP/IMAP. On Google Workspace, an admin may also need to allow IMAP for the account.`;
  }
  if (err.authenticationFailed || err.serverResponseCode === "AUTHENTICATIONFAILED" || /AUTHENTICATIONFAILED|Invalid credentials|Application-specific password/i.test(text)) {
    return `Gmail refused the sign-in for ${who}. Check that GMAIL_APP_PASSWORD is a current app password for this account (2-Step Verification must be on), and that GMAIL_USER is the same account.`;
  }
  if (err.tlsFailed || ["ENOTFOUND", "ECONNREFUSED", "ECONNRESET", "ETIMEDOUT", "EAI_AGAIN", "ConnectionTimeout", "GreetingTimeout", "NoConnection"].includes(err.code ?? "")) {
    return `Could not reach ${IMAP_HOST}${err.code ? ` (${err.code})` : ""}. Try again in a minute.`;
  }
  const detail = safeDetail(err.responseText || err.message);
  return `Gmail could not be read${detail ? ` (${detail})` : ""}.`;
}

export class LabelError extends Error {}

/** The label's mailbox. Only a label of its own is accepted, never the inbox or All Mail. */
export function findLabel(mailboxes: MailboxEntry[], label: string, account: string | null): MailboxEntry {
  const wanted = label.toLowerCase();
  const found = mailboxes.find((box) => box.path.toLowerCase() === wanted) ?? mailboxes.find((box) => box.name.toLowerCase() === wanted);
  if (!found) {
    throw new LabelError(
      `The Gmail label "${label}" was not found in ${account ?? "the Gmail account"}. Create it in Gmail and put the vendor COA emails under it, or set COA_EMAIL_LABEL to the label's exact name.`,
    );
  }
  if (found.specialUse || found.path.toUpperCase() === "INBOX") {
    throw new LabelError(`"${label}" is a Gmail system folder. COA_EMAIL_LABEL must name a label of its own, such as "${DEFAULT_COA_LABEL}".`);
  }
  return found;
}

const compact = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, "");

/**
 * Who sent the COA, as a folder name would say it: a known vendor when the sender's name or
 * domain names one, otherwise the sender's display name or domain. Mail from the account
 * itself (a forward) says nothing about the vendor.
 */
export function senderHint(from: { name?: string; address?: string } | undefined, ownAddress: string | null): string | null {
  const address = from?.address?.trim().toLowerCase() ?? "";
  if (address === "" || (ownAddress && address === ownAddress.toLowerCase())) return null;
  const domain = address.split("@")[1] ?? "";
  const domainName = domain.split(".").slice(0, -1).join(" ");
  const sender = compact(`${from?.name ?? ""} ${domainName}`);
  const vendor = COA_FOLDERS.find(({ vendor }) => sender.includes(compact(vendor)));
  if (vendor) return vendor.vendor;
  const name = from?.name?.replace(/[\\/]/g, " ").trim();
  return name || domainName || null;
}

export type EmailFileResult = { message: string; file: string; outcome: Outcome; detail: string };

export type EmailSyncSummary = {
  filed: number;
  held: number;
  duplicate: number;
  skipped: number;
  failed: number;
  // Emails under the label with no PDF attached; they are recorded and left alone.
  ignored: number;
  messages: number;
  remaining: number;
  files: EmailFileResult[];
  notes: string[];
};

const RANK: Outcome[] = ["filed", "held", "duplicate", "failed", "skipped"];

function messageKey(meta: MessageMeta, uidValidity: string): string {
  const id = meta.envelope?.messageId?.trim();
  return (id || `uid:${uidValidity}:${meta.uid}`).slice(0, 500);
}

/**
 * Reads the next few unprocessed emails under the label and passes each PDF through the COA
 * inbox. A message is recorded by its Message-ID once read, so it is never imported twice.
 */
export async function syncEmailCoas(
  stage: string,
  options: { client?: CoaMailClient; limit?: number } = {},
): Promise<EmailSyncSummary | { error: string }> {
  const settings = emailImportSettings();
  if (!options.client && !settings.configured) {
    return { error: "Email import is off. GMAIL_USER and GMAIL_APP_PASSWORD need to be set first." };
  }
  const dir = testDir();
  const client = options.client ?? (dir ? testMailbox(dir) : gmailClient());
  const limit = Math.max(1, Math.min(options.limit ?? MESSAGES_PER_RUN, MESSAGES_PER_CHECK));
  const ownAddress = process.env.GMAIL_USER?.trim() || null;
  const summary: EmailSyncSummary = { filed: 0, held: 0, duplicate: 0, skipped: 0, failed: 0, ignored: 0, messages: 0, remaining: 0, files: [], notes: [] };

  let connected = false;
  try {
    await client.connect();
    connected = true;
    const box = findLabel(await client.list(), settings.label, settings.account);
    const opened = await client.mailboxOpen(box.path);
    if (opened.exists === 0) return summary;
    const uidValidity = String(opened.uidValidity ?? "0");

    const metas = (await client.fetchAll("1:*", { uid: true, envelope: true, size: true })).sort((a, b) => a.uid - b.uid);
    const keys = metas.map((meta) => messageKey(meta, uidValidity));
    const done = new Set(
      (
        await sql<{ message_id: string }>("select message_id from email_coa_messages where app_stage = $1 and message_id = any($2)", [
          stage,
          keys,
        ])
      ).map((row) => row.message_id),
    );
    const seen = new Set<string>();
    const pending: { meta: MessageMeta; key: string }[] = [];
    metas.forEach((meta, index) => {
      const key = keys[index];
      if (done.has(key) || seen.has(key)) return;
      seen.add(key);
      pending.push({ meta, key });
    });

    const gmail = client.capabilities.has("X-GM-EXT-1");
    let processed = 0;
    for (const { meta, key } of pending.slice(0, limit)) {
      const result = await readMessage(client, stage, meta, ownAddress, summary);
      if (result === "full") break;
      processed += 1;
      summary.messages += 1;
      const inserted = await sql<{ id: string | number }>(
        `insert into email_coa_messages (app_stage, message_id, sender, subject, received_at, outcome, detail)
         values ($1, $2, $3, $4, $5, $6, $7)
         on conflict (app_stage, message_id) do nothing returning id`,
        [
          stage,
          key,
          meta.envelope?.from?.[0]?.address?.slice(0, 320) ?? null,
          meta.envelope?.subject?.slice(0, 500) ?? null,
          meta.envelope?.date ?? null,
          result.outcome,
          result.detail,
        ],
      );
      if (inserted[0]) {
        for (const file of result.attachments) {
          await sql(
            `insert into email_coa_attachments (message_row_id, file_name, sha256, outcome, detail) values ($1, $2, $3, $4, $5)
             on conflict (message_row_id, sha256) do nothing`,
            [inserted[0].id, file.name.slice(0, 255), file.sha256, file.outcome, file.detail],
          );
        }
      }
      if (result.outcome === "filed" || result.outcome === "held" || result.outcome === "duplicate") {
        try {
          await client.messageFlagsAdd(String(meta.uid), gmail ? [FILED_LABEL] : ["\\Seen"], { uid: true, useLabels: gmail });
        } catch {
          summary.notes.push(`"${meta.envelope?.subject || "(no subject)"}": read, but the "${FILED_LABEL}" label could not be added.`);
        }
      }
    }
    summary.remaining = Math.max(0, pending.length - processed);
    return summary;
  } catch (error) {
    if (error instanceof LabelError) return { error: error.message };
    return { error: describeImapError(error, settings.account) };
  } finally {
    if (connected) await client.logout().catch(() => undefined);
  }
}

type AttachmentRecord = { name: string; sha256: string; outcome: Outcome; detail: string | null };

async function readMessage(
  client: CoaMailClient,
  stage: string,
  meta: MessageMeta,
  ownAddress: string | null,
  summary: EmailSyncSummary,
): Promise<"full" | { outcome: Outcome; detail: string | null; attachments: AttachmentRecord[] }> {
  const subject = meta.envelope?.subject?.trim() || "(no subject)";
  const label = subject.length > 80 ? `${subject.slice(0, 77)}...` : subject;
  const report = (file: string, outcome: Outcome, detail: string) => {
    summary[outcome] += 1;
    summary.files.push({ message: label, file, outcome, detail });
  };

  if ((meta.size ?? 0) > MESSAGE_MAX_BYTES) {
    report("(whole email)", "skipped", "over 40 MB");
    return { outcome: "skipped", detail: "over 40 MB", attachments: [] };
  }
  let mail;
  try {
    const fetched = await client.fetchOne(String(meta.uid), { source: true }, { uid: true });
    if (!fetched || !fetched.source) throw new Error("the message could not be downloaded");
    mail = await simpleParser(fetched.source);
  } catch (error) {
    // A lost connection ends the check; it is not this message's fault.
    if ((error as { code?: string })?.code === "NoConnection") throw error;
    const detail = error instanceof Error ? error.message : "the message could not be read";
    report("(whole email)", "failed", detail);
    return { outcome: "failed", detail, attachments: [] };
  }

  const pdfs = mail.attachments.filter(
    (part) => /pdf/i.test(part.contentType) || /\.pdf$/i.test(part.filename ?? ""),
  );
  if (pdfs.length === 0) {
    summary.ignored += 1;
    return { outcome: "skipped", detail: "no PDF attached", attachments: [] };
  }

  const hint = senderHint(mail.from?.value?.[0] ?? meta.envelope?.from?.[0], ownAddress);
  const folder = [hint, subject.replace(/[\\/]/g, " ").slice(0, 150)].filter(Boolean).join("/");
  const attachments: AttachmentRecord[] = [];
  for (const [index, part] of pdfs.entries()) {
    const fileName = (part.filename || `attachment-${index + 1}.pdf`).replace(/[\\/]/g, " ");
    const content = new Uint8Array(part.content);
    const fingerprint = sha256(content);
    const record = (outcome: Outcome, detail: string | null) => attachments.push({ name: fileName, sha256: fingerprint, outcome, detail });
    try {
      if (content.byteLength > COA_MAX_BYTES) {
        record("skipped", "over 10 MB");
        report(fileName, "skipped", "over 10 MB");
        continue;
      }
      if (!isPdf(content)) {
        record("skipped", "not a PDF");
        report(fileName, "skipped", "not a PDF");
        continue;
      }
      const text = await extractPdfText(content);
      // Vendors attach invoices and packing slips too; only certificates are COAs.
      if (text.trim() !== "" && !/certificate of analysis/i.test(text)) {
        record("skipped", "not a certificate of analysis");
        report(fileName, "skipped", "not a certificate of analysis");
        continue;
      }
      const result = await intakeCoa({ stage, fileName, sourcePath: `${folder}/${fileName}`, content });
      if (result.status === "full") {
        summary.notes.push("The COA inbox is full. File or discard the waiting COAs, then check email again.");
        return "full";
      }
      if (result.status === "failed") {
        record("failed", result.error);
        report(fileName, "failed", result.error);
      } else if (result.status === "duplicate") {
        record("duplicate", result.where);
        report(fileName, "duplicate", result.where);
      } else if (result.status === "held") {
        record("held", null);
        report(fileName, "held", "waiting in the inbox");
      } else {
        record("filed", null);
        report(fileName, "filed", result.accountId ? "filed for its vendor" : "filed, not assigned to a customer yet");
      }
    } catch (error) {
      const detail = error instanceof Error ? error.message : "could not be read";
      record("failed", detail);
      report(fileName, "failed", detail);
    }
  }
  const outcome = RANK.find((rank) => attachments.some((file) => file.outcome === rank)) ?? "skipped";
  const detail = attachments.map((file) => `${file.name}: ${file.outcome}${file.detail ? ` (${file.detail})` : ""}`).join("; ");
  return { outcome, detail: detail.slice(0, 2000), attachments };
}

export async function emailSyncStatus(stage: string): Promise<{ counts: Record<string, number>; lastChecked: string | null }> {
  const rows = await sql<{ outcome: string; n: string | number; last: string | Date | null }>(
    "select outcome, count(*) as n, max(processed_at) as last from email_coa_messages where app_stage = $1 group by outcome",
    [stage],
  );
  const last = rows.map((row) => (row.last ? new Date(row.last).getTime() : 0)).reduce((a, b) => Math.max(a, b), 0);
  return {
    counts: Object.fromEntries(rows.map((row) => [row.outcome, Number(row.n)])),
    lastChecked: last ? new Date(last).toISOString() : null,
  };
}
