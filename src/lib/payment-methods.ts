// The one source for payment method labels and amounts. The invoice page, the invoice
// PDF and the order confirmation all render what buildPaymentMethods returns.
// Safe to import in client components: it holds no settings and reads no database.
import { formatMoney } from "./validate";

export const WIRE_FIELDS = [
  { key: "beneficiary_name", label: "Beneficiary name", maxLength: 140, multiline: false },
  { key: "beneficiary_address", label: "Beneficiary address", maxLength: 300, multiline: true },
  { key: "bank_name", label: "Bank name", maxLength: 140, multiline: false },
  { key: "bank_address", label: "Bank address", maxLength: 300, multiline: true },
  { key: "routing_number", label: "Routing number (ABA)", maxLength: 20, multiline: false },
  { key: "account_number", label: "Account number", maxLength: 50, multiline: false },
  { key: "swift_bic", label: "SWIFT/BIC", maxLength: 20, multiline: false },
  { key: "reference", label: "Reference or instructions", maxLength: 500, multiline: true },
] as const;

export type WireFieldKey = (typeof WIRE_FIELDS)[number]["key"];
export type WireDetails = Record<WireFieldKey, string>;

export type PaymentSettings = {
  wire: WireDetails;
  additionalInstructions: string;
};

export const ADDITIONAL_INSTRUCTIONS_LABEL = "Additional payment instructions";
export const ADDITIONAL_INSTRUCTIONS_MAX = 4000;

const CRYPTO_DISCOUNT_PERCENT = 5;

export type PaymentMethods = {
  title: string;
  wire: { title: string; rows: { label: string; value: string }[] } | null;
  crypto: {
    title: string;
    currencies: string[];
    walletNote: string;
    savings: { rows: { label: string; amount: string }[]; note: string } | null;
  };
  additional: { title: string; text: string } | null;
};

export function cryptoAmounts(totalCents: number): { discountCents: number; cryptoTotalCents: number } {
  if (!Number.isSafeInteger(totalCents * CRYPTO_DISCOUNT_PERCENT) || totalCents < 0) {
    throw new RangeError("The order total must be a whole number of cents, zero or more.");
  }
  // Adding 50 before the whole-number division by 100 rounds half a cent up.
  const discountCents = Math.floor((totalCents * CRYPTO_DISCOUNT_PERCENT + 50) / 100);
  return { discountCents, cryptoTotalCents: totalCents - discountCents };
}

export function hasWireDetails(wire: WireDetails): boolean {
  return WIRE_FIELDS.some((field) => wire[field.key].trim() !== "");
}

export function buildPaymentMethods(settings: PaymentSettings, totalCents: number | null): PaymentMethods {
  const rows = WIRE_FIELDS.map((field) => ({
    label: field.label,
    value: settings.wire[field.key].trim(),
  })).filter((row) => row.value !== "");
  const amounts = totalCents === null ? null : cryptoAmounts(totalCents);
  const additional = settings.additionalInstructions.trim();

  return {
    title: "Payment methods",
    wire: rows.length > 0 ? { title: "Wire transfer", rows } : null,
    crypto: {
      title: `Cryptocurrency (save ${CRYPTO_DISCOUNT_PERCENT}%)`,
      currencies: ["USDC (ERC-20)", "USDT (ERC-20)", "BTC"],
      walletNote: "Wallet address provided upon request.",
      savings: amounts
        ? {
            rows: [
              { label: "Invoice total", amount: `$${formatMoney(totalCents)}` },
              {
                label: `Crypto saving (${CRYPTO_DISCOUNT_PERCENT}%)`,
                amount: `-$${formatMoney(amounts.discountCents)}`,
              },
              { label: "Total if paid by crypto", amount: `$${formatMoney(amounts.cryptoTotalCents)}` },
            ],
            note: "Not applied to the invoice total. The saving counts only if you pay by crypto.",
          }
        : null,
    },
    additional: additional ? { title: ADDITIONAL_INSTRUCTIONS_LABEL, text: additional } : null,
  };
}

export type PaymentChanges = {
  wire: Partial<Record<WireFieldKey, string | null>>;
  additionalInstructions?: string | null;
};

// Control characters other than tab and newline cannot be stored or printed.
function cleanText(value: string): string {
  return value
    .replace(/\r\n?/g, "\n")
    .replace(/[^\P{Cc}\n\t]+/gu, " ")
    .trim();
}

function wireFormatError(key: WireFieldKey, label: string, value: string): string | null {
  if (/[^\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]/u.test(value)) {
    return `${label} can use Latin letters only. The invoice PDF cannot print other alphabets.`;
  }
  const compact = value.replace(/[\s-]/g, "");
  if (key === "routing_number" && !/^\d{9}$/.test(compact)) {
    return "Routing number (ABA) must have 9 digits, or be left blank.";
  }
  if (key === "swift_bic" && !/^[A-Za-z0-9]{8}([A-Za-z0-9]{3})?$/.test(compact)) {
    return "SWIFT/BIC must have 8 or 11 letters and digits, or be left blank.";
  }
  return null;
}

// Over-long values are refused, never cut: a shortened account number would misdirect a
// payment. Numbers sent as JSON numbers are refused because they have lost leading zeros.
// Only the fields present in the request change.
export function parsePaymentChanges(body: Record<string, unknown>): PaymentChanges | { error: string } {
  const changes: PaymentChanges = { wire: {} };

  if (body.wire !== undefined) {
    if (typeof body.wire !== "object" || body.wire === null || Array.isArray(body.wire)) {
      return { error: "Send the wire details as an object." };
    }
    const wire = body.wire as Record<string, unknown>;
    for (const field of WIRE_FIELDS) {
      const raw = wire[field.key];
      if (raw === undefined) continue;
      if (raw !== null && typeof raw !== "string") return { error: `${field.label} must be text.` };
      const text = cleanText(field.multiline ? (raw ?? "") : (raw ?? "").replace(/\s+/g, " "));
      if (text.length > field.maxLength) {
        return { error: `${field.label} can have at most ${field.maxLength} characters.` };
      }
      const formatError = text === "" ? null : wireFormatError(field.key, field.label, text);
      if (formatError) return { error: formatError };
      changes.wire[field.key] = text === "" ? null : text;
    }
  }

  const additional = body.paymentDetails;
  if (additional !== undefined) {
    if (additional !== null && typeof additional !== "string") {
      return { error: `${ADDITIONAL_INSTRUCTIONS_LABEL} must be text.` };
    }
    const text = cleanText(additional ?? "");
    if (text.length > ADDITIONAL_INSTRUCTIONS_MAX) {
      return {
        error: `${ADDITIONAL_INSTRUCTIONS_LABEL} can have at most ${ADDITIONAL_INSTRUCTIONS_MAX} characters.`,
      };
    }
    changes.additionalInstructions = text === "" ? null : text;
  }

  return changes;
}
