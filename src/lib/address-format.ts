import { clip } from "./validate";

// Safe to import from client components: no database access here.

export type ShipTo = {
  label: string | null;
  recipient: string;
  company: string | null;
  line1: string;
  line2: string | null;
  city: string;
  region: string | null;
  postal_code: string | null;
  country: string;
  phone: string | null;
  delivery_notes: string | null;
};

export type SavedAddress = ShipTo & { id: number; is_default: boolean };

export const MAX_ADDRESSES = 10;

type Field = { key: keyof ShipTo; body: string; label: string; max: number; required: boolean };

export const ADDRESS_FIELDS: Field[] = [
  { key: "label", body: "label", label: "Label", max: 60, required: false },
  { key: "recipient", body: "recipient", label: "Recipient", max: 200, required: true },
  { key: "company", body: "company", label: "Company", max: 200, required: false },
  { key: "line1", body: "line1", label: "Street address", max: 200, required: true },
  { key: "line2", body: "line2", label: "Address line 2", max: 200, required: false },
  { key: "city", body: "city", label: "City", max: 100, required: true },
  { key: "region", body: "region", label: "State or region", max: 100, required: false },
  { key: "postal_code", body: "postalCode", label: "Postal code", max: 20, required: false },
  { key: "country", body: "country", label: "Country", max: 100, required: true },
  { key: "phone", body: "phone", label: "Phone", max: 40, required: false },
  { key: "delivery_notes", body: "deliveryNotes", label: "Delivery notes", max: 500, required: false },
];

const UNITED_STATES = new Set(["us", "usa", "u.s.", "u.s.a.", "united states", "united states of america"]);

export function parseAddress(body: Record<string, unknown>): { address: ShipTo } | { error: string } {
  const values: Record<string, string | null> = {};
  for (const field of ADDRESS_FIELDS) {
    const raw = body[field.body];
    if (raw !== undefined && raw !== null && typeof raw !== "string") return { error: `${field.label} must be text.` };
    if (typeof raw === "string" && raw.trim().length > field.max) {
      return { error: `${field.label} can be at most ${field.max} characters.` };
    }
    const text = clip(raw, field.max);
    if (field.required && text === "") return { error: `${field.label} is required.` };
    values[field.key] = text === "" ? null : text;
  }
  if (UNITED_STATES.has((values.country ?? "").toLowerCase()) && (!values.region || !values.postal_code)) {
    return { error: "A United States address needs a state and ZIP code." };
  }
  return { address: values as ShipTo };
}

export function shipToLines(address: ShipTo): string[] {
  const place = [address.city, [address.region, address.postal_code].filter(Boolean).join(" ")]
    .filter(Boolean)
    .join(", ");
  return [address.recipient, address.company, address.line1, address.line2, place, address.country, address.phone].filter(
    (line): line is string => Boolean(line),
  );
}

export function addressSummary(address: ShipTo): string {
  return [address.line1, address.city, address.region, address.country].filter(Boolean).join(", ");
}
