import { createHash } from "node:crypto";
import { sql, transaction } from "./db";
import { readCoa, type CoaReading, type MatchCustomer, type MatchProduct } from "./coa-match";
import { parseCoaDate } from "./coa-format";
import { coaWriteError, createCoa, type CoaWriteResult } from "./coas";

export const INBOX_MAX_FILES = 500;
const TEXT_LIMIT = 20000;

export type InboxItem = {
  id: string;
  file_name: string;
  source_path: string | null;
  byte_size: number;
  product_id: number | null;
  account_id: number | null;
  coa_date: string | null;
  lot: string | null;
  laboratory: string | null;
  reasons: string[];
  excerpt: string;
  created_at: string;
};

export function sha256(content: Uint8Array): string {
  return createHash("sha256").update(content).digest("hex");
}

/** Text of the PDF, or "" when it has none or cannot be read. Never throws. */
export async function extractPdfText(content: Uint8Array): Promise<string> {
  try {
    const { extractText, getDocumentProxy } = await import("unpdf");
    // pdf.js takes ownership of the buffer it is given, so hand it a copy.
    const pdf = await getDocumentProxy(new Uint8Array(content));
    const { text } = await extractText(pdf, { mergePages: true });
    return String(text ?? "").slice(0, TEXT_LIMIT);
  } catch {
    return "";
  }
}

async function matchData(stage: string): Promise<{ products: MatchProduct[]; customers: MatchCustomer[] }> {
  const products = await sql<{ id: string | number; name: string | null; sku: string | null; aliases: string[] | null }>(
    `select p.id, p.name, p.sku,
            array(select a.alias from product_coa_aliases a where a.product_id = p.id and a.app_stage = p.app_stage) as aliases
     from products p where p.app_stage = $1`,
    [stage],
  );
  const customers = await sql<{
    id: string | number;
    company: string | null;
    contact_name: string | null;
    viewer_name: string | null;
    aliases: string[] | null;
  }>(
    `select a.id, a.company, a.contact_name, a.viewer_name,
            array(select c.alias from customer_coa_aliases c where c.account_id = a.id and c.app_stage = a.app_stage) as aliases
     from access_accounts a where a.app_stage = $1 and a.status = 'approved'`,
    [stage],
  );
  return {
    products: products.map((p) => ({
      id: Number(p.id),
      name: p.name,
      sku: p.sku,
      // Labs write MT-1 and MT-2 where the catalog uses the Roman numerals MT-I and MT-II.
      aliases: [...(p.aliases ?? []), ...(p.name && /\bMT-I/i.test(p.name) ? [p.name.replace(/\bMT-II\b/i, "MT-2").replace(/\bMT-I\b/i, "MT-1")] : [])],
    })),
    customers: customers.map((c) => ({
      id: Number(c.id),
      names: [c.company ?? "", c.contact_name ?? "", c.viewer_name ?? "", ...(c.aliases ?? [])].filter(Boolean),
    })),
  };
}

export type IntakeResult =
  | { status: "filed"; coaId: string; productId: number; accountId: number | null }
  | { status: "held"; item: InboxItem }
  | { status: "duplicate"; where: string }
  | { status: "full" }
  | { status: "failed"; error: string };

function asDate(value: string | Date | null): string | null {
  if (value === null) return null;
  return value instanceof Date ? value.toISOString().slice(0, 10) : String(value).slice(0, 10);
}

function excerptOf(text: string): string {
  return text.replace(/\s+/g, " ").trim().slice(0, 300);
}

/**
 * Reads one dropped PDF and files it on its product for its customer when the product,
 * the customer and the date are all certain. Otherwise it waits in the inbox.
 */
export async function intakeCoa(input: {
  stage: string;
  fileName: string;
  sourcePath: string | null;
  content: Uint8Array;
}): Promise<IntakeResult> {
  const { stage, content } = input;
  const fingerprint = sha256(content);

  const filed = await sql<{ name: string | null }>(
    `select p.name from product_coas c join products p on p.id = c.product_id
     where c.app_stage = $1 and c.sha256 = $2 limit 1`,
    [stage, fingerprint],
  );
  if (filed[0]) return { status: "duplicate", where: `already on file for ${filed[0].name || "a product"}` };
  const waiting = await sql("select 1 from coa_inbox where app_stage = $1 and sha256 = $2 limit 1", [stage, fingerprint]);
  if (waiting[0]) return { status: "duplicate", where: "already waiting in the inbox" };

  const text = await extractPdfText(content);
  const { products, customers } = await matchData(stage);
  const reading = readCoa({ fileName: input.fileName, sourcePath: input.sourcePath, text, products, customers });

  if (reading.productId && reading.coaDate) {
    const saved = await fileReading(stage, input.fileName, content, fingerprint, reading);
    if (saved.status === "saved") {
      return { status: "filed", coaId: saved.id, productId: reading.productId, accountId: reading.accountId };
    }
    reading.reasons.push(coaWriteError(saved).error);
  }

  const count = await sql<{ n: string | number }>("select count(*) as n from coa_inbox where app_stage = $1", [stage]);
  if (Number(count[0]?.n ?? 0) >= INBOX_MAX_FILES) return { status: "full" };

  const rows = await sql<{ id: string | number; public_id: string; created_at: string | Date }>(
    `insert into coa_inbox (app_stage, file_name, source_path, byte_size, sha256, extracted_text,
                            product_id, account_id, coa_date, lot, laboratory, reasons)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
     returning id, public_id, created_at`,
    [
      stage,
      input.fileName.slice(0, 255),
      input.sourcePath?.slice(0, 500) ?? null,
      content.byteLength,
      fingerprint,
      text,
      reading.productId,
      reading.accountId,
      reading.coaDate,
      reading.lot,
      reading.laboratory,
      reading.reasons,
    ],
  );
  await sql("insert into coa_inbox_files (inbox_id, content) values ($1, $2)", [rows[0].id, content]);
  return {
    status: "held",
    item: {
      id: rows[0].public_id,
      file_name: input.fileName,
      source_path: input.sourcePath,
      byte_size: content.byteLength,
      product_id: reading.productId,
      account_id: reading.accountId,
      coa_date: reading.coaDate,
      lot: reading.lot,
      laboratory: reading.laboratory,
      reasons: reading.reasons,
      excerpt: excerptOf(text),
      created_at: new Date(rows[0].created_at).toISOString(),
    },
  };
}

async function fileReading(
  stage: string,
  fileName: string,
  content: Uint8Array,
  fingerprint: string,
  reading: Pick<CoaReading, "productId" | "accountId" | "coaDate" | "lot" | "laboratory">,
): Promise<CoaWriteResult> {
  const result = await createCoa({
    stage,
    productId: reading.productId as number,
    fileName,
    content,
    details: {
      coaDate: reading.coaDate as string,
      lot: reading.lot,
      laboratory: reading.laboratory,
      visibility: "selected",
      // No matched vendor means the COA waits on its product, shown to no one, until assigned.
      accountIds: reading.accountId ? [reading.accountId] : [],
    },
  });
  if (result.status === "saved") {
    await sql("update product_coas set sha256 = $2 where public_id = $1", [result.id, fingerprint]);
  }
  return result;
}

export async function listInbox(stage: string): Promise<InboxItem[]> {
  const rows = await sql<{
    public_id: string;
    file_name: string;
    source_path: string | null;
    byte_size: number;
    product_id: string | number | null;
    account_id: string | number | null;
    coa_date: string | Date | null;
    lot: string | null;
    laboratory: string | null;
    reasons: string[];
    extracted_text: string;
    created_at: string | Date;
  }>(
    `select public_id, file_name, source_path, byte_size, product_id, account_id, coa_date, lot, laboratory,
            reasons, left(extracted_text, 300) as extracted_text, created_at
     from coa_inbox where app_stage = $1 order by created_at desc, id desc`,
    [stage],
  );
  return rows.map((row) => ({
    id: row.public_id,
    file_name: row.file_name,
    source_path: row.source_path,
    byte_size: Number(row.byte_size),
    product_id: row.product_id === null ? null : Number(row.product_id),
    account_id: row.account_id === null ? null : Number(row.account_id),
    coa_date: asDate(row.coa_date),
    lot: row.lot,
    laboratory: row.laboratory,
    reasons: row.reasons ?? [],
    excerpt: excerptOf(row.extracted_text),
    created_at: new Date(row.created_at).toISOString(),
  }));
}

export async function inboxFile(stage: string, publicId: string): Promise<{ fileName: string; content: Uint8Array } | null> {
  const rows = await sql<{ file_name: string; content: Uint8Array }>(
    `select i.file_name, f.content from coa_inbox i join coa_inbox_files f on f.inbox_id = i.id
     where i.public_id = $1 and i.app_stage = $2`,
    [publicId, stage],
  );
  return rows[0] ? { fileName: rows[0].file_name, content: rows[0].content } : null;
}

export type FileChoice = {
  productId: number;
  accountId: number | null;
  coaDate: string;
  lot: string | null;
  laboratory: string | null;
};

/** Files an inbox item with the operator's choices, then removes it from the inbox. */
export async function fileInboxItem(
  stage: string,
  publicId: string,
  choice: FileChoice,
): Promise<{ status: "filed"; coaId: string } | { status: "missing" } | { status: "failed"; error: string; code: number }> {
  if (!parseCoaDate(choice.coaDate)) return { status: "failed", error: "Enter the COA date.", code: 400 };
  const rows = await sql<{ file_name: string; sha256: string; content: Uint8Array }>(
    `select i.file_name, i.sha256, f.content from coa_inbox i join coa_inbox_files f on f.inbox_id = i.id
     where i.public_id = $1 and i.app_stage = $2`,
    [publicId, stage],
  );
  if (!rows[0]) return { status: "missing" };
  const saved = await fileReading(stage, rows[0].file_name, rows[0].content, rows[0].sha256, {
    productId: choice.productId,
    accountId: choice.accountId,
    coaDate: choice.coaDate,
    lot: choice.lot,
    laboratory: choice.laboratory,
  });
  if (saved.status !== "saved") {
    const { error, status } = coaWriteError(saved);
    return { status: "failed", error, code: status };
  }
  await sql("delete from coa_inbox where public_id = $1 and app_stage = $2", [publicId, stage]);
  return { status: "filed", coaId: saved.id };
}

export async function discardInboxItem(stage: string, publicId: string): Promise<boolean> {
  const rows = await sql("delete from coa_inbox where public_id = $1 and app_stage = $2 returning id", [publicId, stage]);
  return rows.length > 0;
}

/**
 * Reads every waiting file again, for example after a match name was added. Files that
 * are now certain are filed; the rest keep their place with fresh suggestions.
 */
export async function rematchInbox(stage: string): Promise<{ filed: number; waiting: number }> {
  const items = await sql<{ id: string | number; public_id: string; file_name: string; source_path: string | null; sha256: string; extracted_text: string }>(
    "select id, public_id, file_name, source_path, sha256, extracted_text from coa_inbox where app_stage = $1 order by id",
    [stage],
  );
  const { products, customers } = await matchData(stage);
  let filed = 0;
  for (const item of items) {
    const reading = readCoa({
      fileName: item.file_name,
      sourcePath: item.source_path,
      text: item.extracted_text,
      products,
      customers,
    });
    if (reading.productId && reading.coaDate) {
      const file = await inboxFile(stage, item.public_id);
      if (file) {
        const saved = await fileReading(stage, item.file_name, file.content, item.sha256, reading);
        if (saved.status === "saved") {
          await sql("delete from coa_inbox where id = $1", [item.id]);
          filed += 1;
          continue;
        }
        reading.reasons.push(coaWriteError(saved).error);
      }
    }
    await sql(
      `update coa_inbox set product_id = $2, account_id = $3, coa_date = $4, lot = $5, laboratory = $6, reasons = $7
       where id = $1`,
      [item.id, reading.productId, reading.accountId, reading.coaDate, reading.lot, reading.laboratory, reading.reasons],
    );
  }
  return { filed, waiting: items.length - filed };
}

export type AliasLists = {
  products: { product_id: number; alias: string }[];
  customers: { account_id: number; alias: string }[];
};

export async function listAliases(stage: string): Promise<AliasLists> {
  const products = await sql<{ product_id: string | number; alias: string }>(
    "select product_id, alias from product_coa_aliases where app_stage = $1 order by lower(alias)",
    [stage],
  );
  const customers = await sql<{ account_id: string | number; alias: string }>(
    "select account_id, alias from customer_coa_aliases where app_stage = $1 order by lower(alias)",
    [stage],
  );
  return {
    products: products.map((r) => ({ product_id: Number(r.product_id), alias: r.alias })),
    customers: customers.map((r) => ({ account_id: Number(r.account_id), alias: r.alias })),
  };
}

/** Adds a match name. Returns an error to show, or null when saved. */
export async function addAlias(
  stage: string,
  target: { productId: number } | { accountId: number },
  alias: string,
): Promise<string | null> {
  const clean = alias.trim().replace(/\s+/g, " ");
  if (clean.length < 3 || clean.length > 100) return "A match name is 3 to 100 characters.";
  return transaction(async (query) => {
    if ("productId" in target) {
      const owner = await query("select 1 from products where id = $1 and app_stage = $2", [target.productId, stage]);
      if (!owner[0]) return "Unknown product.";
      await query(
        `insert into product_coa_aliases (app_stage, product_id, alias)
         select $1, $2, $3 where not exists (
           select 1 from product_coa_aliases where app_stage = $1 and product_id = $2 and lower(alias) = lower($3))`,
        [stage, target.productId, clean],
      );
    } else {
      const owner = await query("select 1 from access_accounts where id = $1 and app_stage = $2 and status = 'approved'", [
        target.accountId,
        stage,
      ]);
      if (!owner[0]) return "Choose an approved customer.";
      await query(
        `insert into customer_coa_aliases (app_stage, account_id, alias)
         select $1, $2, $3 where not exists (
           select 1 from customer_coa_aliases where app_stage = $1 and account_id = $2 and lower(alias) = lower($3))`,
        [stage, target.accountId, clean],
      );
    }
    return null;
  });
}

export async function removeAlias(
  stage: string,
  target: { productId: number } | { accountId: number },
  alias: string,
): Promise<void> {
  if ("productId" in target) {
    await sql("delete from product_coa_aliases where app_stage = $1 and product_id = $2 and alias = $3", [
      stage,
      target.productId,
      alias,
    ]);
  } else {
    await sql("delete from customer_coa_aliases where app_stage = $1 and account_id = $2 and alias = $3", [
      stage,
      target.accountId,
      alias,
    ]);
  }
}
