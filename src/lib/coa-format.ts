// Shared by server code and the browser, so nothing here may import the database.

export const COA_MAX_BYTES = 10 * 1024 * 1024;
export const COA_MAX_PER_PRODUCT = 50;

export type CoaVisibility = "all" | "selected";

export type CatalogCoa = {
  id: string;
  coa_date: string;
  lot: string | null;
  laboratory: string | null;
};

export type AdminCoa = CatalogCoa & {
  product_id: number;
  file_name: string;
  byte_size: number;
  visibility: CoaVisibility;
  account_ids: number[];
  created_at: string;
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-12-12" becomes "Dec 12, 2026". A COA date is a calendar date, so no time zone applies. */
export function formatCoaDate(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return value;
  const month = MONTHS[Number(match[2]) - 1];
  return month ? `${month} ${Number(match[3])}, ${match[1]}` : value;
}

export function coaLabel(coa: { coa_date: string }): string {
  return `COA · ${formatCoaDate(coa.coa_date)}`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** A real calendar date as YYYY-MM-DD, or null. */
export function parseCoaDate(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  const date = new Date(`${text}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== text) return null;
  const year = date.getUTCFullYear();
  return year >= 1990 && year <= 2100 ? text : null;
}

export function sortCoasNewestFirst<T extends { coa_date: string; created_at?: string }>(coas: T[]): T[] {
  return [...coas].sort(
    (a, b) => b.coa_date.localeCompare(a.coa_date) || (b.created_at ?? "").localeCompare(a.created_at ?? ""),
  );
}
