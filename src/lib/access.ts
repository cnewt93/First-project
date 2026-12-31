import { dataStage, isAdmin, noStore, type VerifiedViewer } from "./auth";
import { sql } from "./db";

export type AccessStatus = "pending" | "approved" | "denied";

export type AccessAccount = {
  id: number;
  viewer_sub: string;
  viewer_name: string | null;
  viewer_email: string | null;
  company: string | null;
  contact_name: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  note: string | null;
  status: AccessStatus;
  updated_at: string;
};

type AccessRow = {
  id: string | number;
  viewer_sub: string;
  viewer_name: string | null;
  viewer_email: string | null;
  company: string | null;
  contact_name: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  note: string | null;
  status: string;
  updated_at: string | Date;
};

function asStatus(value: string): AccessStatus {
  if (value === "approved" || value === "denied") return value;
  return "pending";
}

function mapAccount(row: AccessRow): AccessAccount {
  return {
    id: Number(row.id),
    viewer_sub: row.viewer_sub,
    viewer_name: row.viewer_name,
    viewer_email: row.viewer_email,
    company: row.company,
    contact_name: row.contact_name,
    contact_email: row.contact_email,
    contact_phone: row.contact_phone,
    note: row.note,
    status: asStatus(row.status),
    updated_at: row.updated_at instanceof Date ? row.updated_at.toISOString() : String(row.updated_at),
  };
}

export async function getAccessAccount(stage: string, viewerSub: string): Promise<AccessAccount | null> {
  const rows = await sql<AccessRow>(
    `select id, viewer_sub, viewer_name, viewer_email, company, contact_name, contact_email, contact_phone, note, status, updated_at
     from access_accounts
     where app_stage = $1 and viewer_sub = $2`,
    [stage, viewerSub],
  );
  return rows[0] ? mapAccount(rows[0]) : null;
}

export async function listAccessAccounts(stage: string): Promise<AccessAccount[]> {
  const rows = await sql<AccessRow>(
    `select id, viewer_sub, viewer_name, viewer_email, company, contact_name, contact_email, contact_phone, note, status, updated_at
     from access_accounts
     where app_stage = $1
     order by updated_at desc, id desc`,
    [stage],
  );
  return rows.map(mapAccount);
}

export async function requestAccess(input: {
  stage: string;
  viewerSub: string;
  viewerName: string;
  viewerEmail: string;
  company: string;
  contactName: string;
  contactEmail: string | null;
  contactPhone: string | null;
  note: string | null;
}): Promise<AccessAccount> {
  const rows = await sql<AccessRow>(
    `insert into access_accounts (
       app_stage, viewer_sub, viewer_name, viewer_email, company, contact_name, contact_email, contact_phone, note, status
     )
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'pending')
     on conflict (app_stage, viewer_sub)
     do update set
       viewer_name = excluded.viewer_name,
       viewer_email = excluded.viewer_email,
       company = excluded.company,
       contact_name = excluded.contact_name,
       contact_email = excluded.contact_email,
       contact_phone = excluded.contact_phone,
       note = excluded.note,
       status = case
         when access_accounts.status = 'approved' then access_accounts.status
         else 'pending'
       end,
       updated_at = now()
     returning id, viewer_sub, viewer_name, viewer_email, company, contact_name, contact_email, contact_phone, note, status, updated_at`,
    [
      input.stage,
      input.viewerSub,
      input.viewerName,
      input.viewerEmail,
      input.company,
      input.contactName,
      input.contactEmail,
      input.contactPhone,
      input.note,
    ],
  );
  return mapAccount(rows[0]);
}

export async function setAccessStatus(
  stage: string,
  viewerSub: string,
  status: AccessStatus,
): Promise<AccessAccount | null> {
  const rows = await sql<AccessRow>(
    `update access_accounts
     set status = $3, updated_at = now()
     where app_stage = $1 and viewer_sub = $2
     returning id, viewer_sub, viewer_name, viewer_email, company, contact_name, contact_email, contact_phone, note, status, updated_at`,
    [stage, viewerSub, status],
  );
  return rows[0] ? mapAccount(rows[0]) : null;
}

export async function viewerCanUseCatalog(viewer: VerifiedViewer): Promise<boolean> {
  if (isAdmin(viewer)) return true;
  const account = await getAccessAccount(dataStage(viewer), viewer.sub);
  return account?.status === "approved";
}

export async function requireCatalogAccess(viewer: VerifiedViewer): Promise<Response | null> {
  if (await viewerCanUseCatalog(viewer)) return null;
  return Response.json(
    { error: "Catalog access needs approval." },
    { status: 403, headers: noStore },
  );
}
