const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function clip(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, max);
}

export function optionalText(value: unknown, max: number): string | null {
  const text = clip(value, max);
  return text === "" ? null : text;
}

export function requiredText(value: unknown, max: number): string | null {
  const text = clip(value, max);
  return text === "" ? null : text;
}

export function optionalEmail(value: unknown): string | null | "invalid" {
  const text = clip(value, 200);
  if (text === "") return null;
  if (!EMAIL.test(text)) return "invalid";
  return text;
}

export function parseId(value: string): number | null {
  if (!/^[1-9][0-9]{0,15}$/.test(value)) return null;
  const id = Number(value);
  return Number.isSafeInteger(id) ? id : null;
}

export function parsePriceCents(value: unknown): number | null | "invalid" {
  if (value === null || value === undefined) return null;
  if (typeof value === "number") {
    if (!Number.isFinite(value) || value < 0) return "invalid";
    return Math.round(value * 100);
  }
  if (typeof value !== "string") return "invalid";
  const text = value.trim();
  if (text === "") return null;
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return "invalid";
  const cents = Math.round(Number(text) * 100);
  if (!Number.isSafeInteger(cents) || cents < 0 || cents > 100_000_000) return "invalid";
  return cents;
}

export const PRICE_HELP = "Enter a price like 12.50, without $ or commas, up to 1000000.";

export function parseQuantity(value: unknown): number | null {
  const quantity = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100_000) return null;
  return quantity;
}

export function parseDate(value: unknown): string | null | "invalid" {
  const text = clip(value, 10);
  if (text === "") return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return "invalid";
  return text;
}

export function formatMoney(cents: number | null): string {
  if (cents === null) return "";
  return (cents / 100).toFixed(2);
}

export function formatInvoiceDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const formatted = new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "America/Chicago",
  }).format(date);
  return `${formatted} CT`;
}
