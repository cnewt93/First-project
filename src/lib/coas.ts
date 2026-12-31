import { sql, transaction, type Query } from "./db";
import { optionalText, parseId } from "./validate";
import {
  COA_MAX_BYTES,
  COA_MAX_PER_PRODUCT,
  parseCoaDate,
  type AdminCoa,
  type CatalogCoa,
  type CoaVisibility,
} from "./coa-format";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function parseCoaId(value: string): string | null {
  const id = value.toLowerCase();
  return UUID.test(id) ? id : null;
}

export function isPdf(bytes: Uint8Array): boolean {
  // "%PDF-"
  return (
    bytes.length >= 5 &&
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46 &&
    bytes[4] === 0x2d
  );
}

/** A file name that is safe inside a quoted content-disposition header. */
export function safePdfFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "";
  const stem = base
    .replace(/\.pdf$/i, "")
    .replace(/[^A-Za-z0-9._ -]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^[-. ]+|[-. ]+$/g, "")
    .slice(0, 100);
  return `${stem || "coa"}.pdf`;
}

function asDate(value: string | Date): string {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).slice(0, 10);
}

function asTime(value: string | Date): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

type CoaRow = {
  public_id: string;
  product_id: string | number;
  coa_date: string | Date;
  lot: string | null;
  laboratory: string | null;
};

export async function listCoasForAdmin(stage: string): Promise<AdminCoa[]> {
  const rows = await sql<
    CoaRow & {
      file_name: string;
      byte_size: string | number;
      visibility: string;
      account_ids: (string | number)[] | null;
      created_at: string | Date;
    }
  >(
    `select c.public_id, c.product_id, c.coa_date, c.lot, c.laboratory, c.file_name, c.byte_size,
            c.visibility, c.created_at,
            array(select v.account_id from product_coa_viewers v where v.coa_id = c.id order by v.account_id) as account_ids
     from product_coas c
     where c.app_stage = $1
     order by c.product_id, c.coa_date desc, c.id desc`,
    [stage],
  );
  return rows.map((row) => ({
    id: row.public_id,
    product_id: Number(row.product_id),
    coa_date: asDate(row.coa_date),
    lot: row.lot,
    laboratory: row.laboratory,
    file_name: row.file_name,
    byte_size: Number(row.byte_size),
    visibility: row.visibility === "selected" ? "selected" : "all",
    account_ids: (row.account_ids ?? []).map(Number),
    created_at: asTime(row.created_at),
  }));
}

/**
 * The certificates one catalog viewer may open, by product, newest first. Pass null for
 * the operator, who sees all of them. Anyone else must hold an approved account, and sees
 * none for a hidden product.
 */
export async function listCoasForViewer(stage: string, viewerSub: string | null): Promise<Record<number, CatalogCoa[]>> {
  const rows = await sql<CoaRow>(
    `select c.public_id, c.product_id, c.coa_date, c.lot, c.laboratory
     from product_coas c
     join products p on p.id = c.product_id
     where c.app_stage = $1
       and ($2::text is null or (not p.hidden and exists (
         select 1 from access_accounts a
         where a.app_stage = c.app_stage and a.viewer_sub = $2 and a.status = 'approved'
           and (c.visibility = 'all'
                or exists (select 1 from product_coa_viewers v where v.coa_id = c.id and v.account_id = a.id))
       )))
     order by c.product_id, c.coa_date desc, c.id desc`,
    [stage, viewerSub],
  );
  const byProduct: Record<number, CatalogCoa[]> = {};
  for (const row of rows) {
    const productId = Number(row.product_id);
    (byProduct[productId] ??= []).push({
      id: row.public_id,
      coa_date: asDate(row.coa_date),
      lot: row.lot,
      laboratory: row.laboratory,
    });
  }
  return byProduct;
}

/** The file, if this viewer may open it. viewerSub null is the operator. */
export async function coaFileForViewer(
  stage: string,
  publicId: string,
  viewerSub: string | null,
): Promise<{ fileName: string; content: Uint8Array } | null> {
  const rows = await sql<{ file_name: string; content: Uint8Array }>(
    `select c.file_name, f.content
     from product_coas c
     join product_coa_files f on f.coa_id = c.id
     join products p on p.id = c.product_id
     where c.public_id = $1 and c.app_stage = $2
       and ($3::text is null or (not p.hidden and exists (
         select 1 from access_accounts a
         where a.app_stage = c.app_stage and a.viewer_sub = $3 and a.status = 'approved'
           and (c.visibility = 'all'
                or exists (select 1 from product_coa_viewers v where v.coa_id = c.id and v.account_id = a.id))
       )))`,
    [publicId, stage, viewerSub],
  );
  return rows[0] ? { fileName: rows[0].file_name, content: rows[0].content } : null;
}

export type CoaDetails = {
  coaDate: string;
  lot: string | null;
  laboratory: string | null;
  visibility: CoaVisibility;
  accountIds: number[];
};

/** Reads the fields an upload or an edit sends. A string is an error to show the operator. */
export function parseCoaDetails(input: {
  coaDate: unknown;
  lot: unknown;
  laboratory: unknown;
  visibility: unknown;
  accountIds: unknown;
}): CoaDetails | string {
  const coaDate = parseCoaDate(input.coaDate);
  if (!coaDate) return "Enter the COA date as a real date, such as 2026-12-12.";
  if (input.visibility !== "all" && input.visibility !== "selected") {
    return "Choose who can see this COA: all approved customers, or specific customers.";
  }
  const rawIds = Array.isArray(input.accountIds)
    ? input.accountIds
    : typeof input.accountIds === "string" && input.accountIds.trim() !== ""
      ? input.accountIds.split(",")
      : [];
  const accountIds: number[] = [];
  for (const raw of rawIds) {
    const id = typeof raw === "number" ? (Number.isSafeInteger(raw) && raw > 0 ? raw : null) : parseId(String(raw).trim());
    if (!id) return "One of the chosen customers is not a valid account.";
    if (!accountIds.includes(id)) accountIds.push(id);
  }
  if (accountIds.length > 500) return "Choose at most 500 customers for one COA.";
  // "selected" with no customers is allowed: the COA is on file but shown to no one until
  // it is assigned, which is how vendor COAs wait before the vendor has an account.
  return {
    coaDate,
    lot: optionalText(input.lot, 100),
    laboratory: optionalText(input.laboratory, 200),
    visibility: input.visibility,
    accountIds: input.visibility === "selected" ? accountIds : [],
  };
}

export function coaWriteError(result: Exclude<CoaWriteResult, { status: "saved" }>): { error: string; status: number } {
  switch (result.status) {
    case "unknown-product":
      return { error: "Unknown product.", status: 404 };
    case "unknown-coa":
      return { error: "That COA no longer exists. Reload the page.", status: 404 };
    case "too-many":
      return { error: `This product already has ${COA_MAX_PER_PRODUCT} COAs. Delete an older one first.`, status: 409 };
    case "no-accounts":
      return { error: "Choose at least one customer, or show this COA to all approved customers.", status: 400 };
    case "unknown-accounts":
      return {
        error: "A chosen customer is no longer approved or no longer exists. Reload the page and choose again.",
        status: 409,
      };
  }
}

export type CoaWriteResult =
  | { status: "saved"; id: string }
  | { status: "unknown-product" }
  | { status: "unknown-coa" }
  | { status: "too-many" }
  | { status: "unknown-accounts"; accountIds: number[] }
  | { status: "no-accounts" };

async function checkAccounts(query: Query, stage: string, details: CoaDetails): Promise<CoaWriteResult | null> {
  if (details.visibility === "all") return null;
  if (details.accountIds.length === 0) return null;
  const rows = await query<{ id: string | number }>(
    `select id from access_accounts
     where app_stage = $1 and status = 'approved' and id = any($2::bigint[])
     for key share`,
    [stage, details.accountIds],
  );
  const found = new Set(rows.map((row) => Number(row.id)));
  const missing = details.accountIds.filter((id) => !found.has(id));
  return missing.length > 0 ? { status: "unknown-accounts", accountIds: missing } : null;
}

async function setViewers(query: Query, coaId: string | number, details: CoaDetails): Promise<void> {
  await query("delete from product_coa_viewers where coa_id = $1", [coaId]);
  if (details.visibility !== "selected") return;
  await query(
    `insert into product_coa_viewers (coa_id, account_id)
     select $1, unnest($2::bigint[])
     on conflict do nothing`,
    [coaId, details.accountIds],
  );
}

export async function createCoa(input: {
  stage: string;
  productId: number;
  fileName: string;
  content: Uint8Array;
  details: CoaDetails;
}): Promise<CoaWriteResult> {
  const { stage, productId, details, content } = input;
  if (content.byteLength > COA_MAX_BYTES || !isPdf(content)) throw new Error("createCoa needs a checked PDF");
  return transaction<CoaWriteResult>(async (query) => {
    // Locking the product queues uploads to it, so the count below stays true until commit.
    const product = await query("select id from products where id = $1 and app_stage = $2 for no key update", [
      productId,
      stage,
    ]);
    if (!product[0]) return { status: "unknown-product" };
    const count = await query<{ n: string | number }>(
      "select count(*) as n from product_coas where product_id = $1 and app_stage = $2",
      [productId, stage],
    );
    if (Number(count[0]?.n ?? 0) >= COA_MAX_PER_PRODUCT) return { status: "too-many" };
    const accounts = await checkAccounts(query, stage, details);
    if (accounts) return accounts;

    const inserted = await query<{ id: string | number; public_id: string }>(
      `insert into product_coas (app_stage, product_id, coa_date, lot, laboratory, file_name, byte_size, visibility)
       values ($1, $2, $3, $4, $5, $6, $7, $8)
       returning id, public_id`,
      [
        stage,
        productId,
        details.coaDate,
        details.lot,
        details.laboratory,
        safePdfFileName(input.fileName),
        content.byteLength,
        details.visibility,
      ],
    );
    const row = inserted[0];
    await query("insert into product_coa_files (coa_id, content) values ($1, $2)", [row.id, content]);
    await setViewers(query, row.id, details);
    return { status: "saved", id: row.public_id };
  });
}

export async function updateCoa(stage: string, publicId: string, details: CoaDetails): Promise<CoaWriteResult> {
  return transaction<CoaWriteResult>(async (query) => {
    const accounts = await checkAccounts(query, stage, details);
    if (accounts) return accounts;
    const updated = await query<{ id: string | number }>(
      `update product_coas
       set coa_date = $3, lot = $4, laboratory = $5, visibility = $6, updated_at = now()
       where public_id = $1 and app_stage = $2
       returning id`,
      [publicId, stage, details.coaDate, details.lot, details.laboratory, details.visibility],
    );
    if (!updated[0]) return { status: "unknown-coa" };
    await setViewers(query, updated[0].id, details);
    return { status: "saved", id: publicId };
  });
}

export async function deleteCoa(stage: string, publicId: string): Promise<boolean> {
  const rows = await sql("delete from product_coas where public_id = $1 and app_stage = $2 returning id", [
    publicId,
    stage,
  ]);
  return rows.length > 0;
}
