// Reads a COA's file name, folder and text, and works out which product, customer, date,
// lot and laboratory it belongs to. Pure functions, so the rules are easy to test.

export type MatchProduct = { id: number; name: string | null; sku: string | null; aliases: string[] };
export type MatchCustomer = { id: number; names: string[] };

export type CoaReading = {
  productId: number | null;
  productCandidates: number[];
  accountId: number | null;
  accountCandidates: number[];
  coaDate: string | null;
  lot: string | null;
  laboratory: string | null;
  reasons: string[];
};

/**
 * Vendors title the ORB-R line "Retatrutide", "3G-RT" or "ORB-R", so all three read as
 * "retatrutide", with a following strength joined to its unit: "ORB R10" is "retatrutide 10"
 * and "3GRT 10 mg" is "retatrutide 10mg".
 */
const RETATRUTIDE = / (?:retatrutide|3g ?rt|orb ?r)(?: ?(\d+)(?: ?(mg|mcg|g|ml|iu))?)?(?= )/g;

/** Lower case, accents removed, every run of punctuation turned into one space, and synonyms made one name. */
export function normalizeForMatch(value: string): string {
  const plain = ` ${value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()} `;
  return plain.replace(RETATRUTIDE, (_, amount?: string, unit?: string) =>
    amount ? ` retatrutide ${amount}${unit ?? ""}` : " retatrutide",
  );
}

/** The milligrams of an ORB-R / Retatrutide product, or null when it is not one or states none. */
function retatrutideStrength(product: MatchProduct): number | null {
  const name = product.name ?? "";
  const inLine =
    /^reta-\d/i.test(product.sku ?? "") ||
    /^\s*(?:orb-?\s?)?r\d+(?:\s*mg)?\s*$/i.test(name) ||
    normalizeForMatch(name).includes(" retatrutide");
  if (!inLine) return null;
  const stated = /(\d+)\s*mg\b/i.exec(name) ?? /^reta-(\d+)\b/i.exec(product.sku ?? "");
  return stated ? Number(stated[1]) : null;
}

/**
 * Match names every ORB-R product gets for the synonyms: "retatrutide 36mg" for its stated
 * strength, plus the bare catalog number ("ORB-R10") only when it equals that strength, so
 * "ORB-R40" on a COA for the 36mg R40 stays in the inbox rather than being guessed.
 */
export function synonymAliases(product: MatchProduct): string[] {
  const mg = retatrutideStrength(product);
  if (mg === null) return [];
  const code = /r(\d+)/i.exec(product.name ?? "")?.[1];
  return [`Retatrutide ${mg}mg`, ...(code && Number(code) === mg ? [`Retatrutide ${mg}`] : [])];
}

function containsTerm(haystack: string, term: string): boolean {
  const needle = normalizeForMatch(term);
  // One- or two-character names match too easily to be trusted.
  return needle.trim().length >= 3 && haystack.includes(needle);
}

/**
 * Ids whose terms appear in the text. A term that sits inside a longer matched term of
 * another candidate does not count, so "BPC-157" alone does not also pick "BPC-157 10mg"
 * when only the longer name is written.
 */
function findCandidates(haystack: string, entries: { id: number; terms: string[] }[]): number[] {
  const hits: { id: number; term: string }[] = [];
  for (const entry of entries) {
    for (const term of entry.terms) {
      if (term && containsTerm(haystack, term)) hits.push({ id: entry.id, term: normalizeForMatch(term) });
    }
  }
  const ids = new Set<number>();
  for (const hit of hits) {
    const covered = hits.some(
      (other) => other.id !== hit.id && other.term.length > hit.term.length && other.term.includes(hit.term),
    );
    if (!covered) ids.add(hit.id);
  }
  return [...ids];
}

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
  january: 1, february: 2, march: 3, april: 4, june: 6, july: 7, august: 8, september: 9, october: 10,
  november: 11, december: 12,
};

function isoDate(year: number, month: number, day: number): string | null {
  if (year < 1990 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return date.toISOString().slice(0, 10);
}

/** Every date written in the text, in the order found, as YYYY-MM-DD with where it was found. */
export function findDates(text: string): { date: string; index: number }[] {
  const found: { date: string; index: number }[] = [];
  const add = (date: string | null, index: number) => {
    if (date) found.push({ date, index });
  };
  for (const m of text.matchAll(/\b(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/g)) {
    add(isoDate(Number(m[1]), Number(m[2]), Number(m[3])), m.index);
  }
  // Month names: "Dec 12, 2026", "12 December 2026", "December 2026" (taken as the 1st).
  for (const m of text.matchAll(/\b([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(20\d{2})\b/g)) {
    const month = MONTHS[m[1].toLowerCase()];
    if (month) add(isoDate(Number(m[3]), month, Number(m[2])), m.index);
  }
  for (const m of text.matchAll(/\b(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3,9})\.?,?\s+(20\d{2})\b/g)) {
    const month = MONTHS[m[2].toLowerCase()];
    if (month) add(isoDate(Number(m[3]), month, Number(m[1])), m.index);
  }
  // US-style numbers: month first.
  for (const m of text.matchAll(/\b(\d{1,2})[-/.](\d{1,2})[-/.](20\d{2})\b/g)) {
    add(isoDate(Number(m[3]), Number(m[1]), Number(m[2])), m.index);
  }
  for (const m of text.matchAll(/\b(20\d{2})(\d{2})(\d{2})\b/g)) {
    add(isoDate(Number(m[1]), Number(m[2]), Number(m[3])), m.index);
  }
  return found.sort((a, b) => a.index - b.index);
}

const DATE_LABEL =
  /(reported|report|issued|issue|analys[ie]s|analy[sz]ed|tested|released|release|date)\s*(date|on)?\s*[:\-]?/gi;

/**
 * The COA date: the date written just after a label such as "Report date" or "Tested".
 * With no labelled date, a single date in the text is used; several unlabelled dates
 * are left for the operator.
 */
export function readCoaDate(text: string): string | null {
  const dates = findDates(text);
  if (dates.length === 0) return null;
  for (const label of text.matchAll(DATE_LABEL)) {
    const start = label.index + label[0].length;
    const near = dates.find((d) => d.index >= start - 1 && d.index - start <= 25);
    if (near) return near.date;
  }
  const distinct = [...new Set(dates.map((d) => d.date))];
  return distinct.length === 1 ? distinct[0] : null;
}

export function readLot(text: string): string | null {
  const m = /\b(?:lot|batch)\s*(?:no\.?|number|num\.?|#|id)?\s*[:#\-]?\s*([A-Za-z0-9][A-Za-z0-9\-_/.]{1,40})/i.exec(text);
  if (!m) return null;
  const value = m[1].replace(/[.\-/]+$/, "");
  // "Lot number" followed by a word such as "Date" is a heading, not a lot.
  if (/^(number|date|no|of|size|and)$/i.test(value)) return null;
  return value;
}

/** The laboratories whose COAs arrive in the vendor folders, recognised by their own names. */
const KNOWN_LABS: [RegExp, string][] = [
  [/freedom\s*diagnostics/i, "Freedom Diagnostics"],
  [/ILS Laboratories/i, "ILS Laboratories"],
  [/Vanguard Laboratory/i, "Vanguard Laboratory"],
];

export function readLaboratory(text: string): string | null {
  for (const [pattern, name] of KNOWN_LABS) if (pattern.test(text)) return name;
  const labelled = /\b(?:laboratory|lab|tested\s+by|analy[sz]ed\s+by)\s*[:\-]\s*([^\n\r]{2,80})/i.exec(text);
  if (labelled) return labelled[1].trim().replace(/\s{2,}.*$/, "") || null;
  // Otherwise the first line that names a laboratory or testing company.
  for (const line of text.split(/\r?\n/).slice(0, 15)) {
    const clean = line.trim();
    if (clean.length >= 3 && clean.length <= 80 && /\b(laborator(y|ies)|labs?|analytics|testing)\b/i.test(clean)) {
      if (!/certificate|analysis|report|results?/i.test(clean)) return clean;
    }
  }
  return null;
}

/**
 * The product a lab COA names in its own field, for the three layouts in the vendor folders:
 * "Product: BPC-157 10mg" (Freedom Diagnostics), the title line "NAD+ - 500mg PASS" (ILS), and
 * "Compound: Selank" with "Amount: 40 mg/30 mL" (Vanguard). Null when none is present.
 */
export function readProductField(text: string): string | null {
  const labelled = /\bProduct:\s*([^\n]+)/i.exec(text);
  if (labelled) return labelled[1].replace(/\s*Purity:.*$/i, "").trim() || null;
  const compound = /\bCompound:\s*([^\n]+)/i.exec(text);
  if (compound) {
    const amount = /\bAmount:\s*([^\n]+)/i.exec(text)?.[1]?.trim();
    const name = compound[1].trim();
    return amount && !/^n\/?a$/i.test(amount) ? `${name} ${amount}` : name;
  }
  const lines = text.split(/\r?\n/).map((line) => line.trim());
  const heading = lines.findIndex((line) => /^certificate of analysis$/i.test(line));
  if (heading >= 0) {
    const title = lines.slice(heading + 1).find((line) => line !== "");
    if (title && /\bPASS$/i.test(title)) return title.replace(/\s*PASS$/i, "").trim();
  }
  return null;
}

/** "10 mg" and "10mg" name the same strength. */
function closeUnits(value: string): string {
  return value.replace(/(\d)\s+(mg|mcg|g|ml|iu)\b/gi, "$1$2");
}

/** "KLOW 80mg", "NAD+ - 500mg" and "Selank 40 mg/30 mL" all lose their strength, leaving the compound. */
function withoutStrength(value: string): string {
  // A separator is required so a name that starts with digits, such as "3G-RT", keeps them.
  return value.replace(/[\s\-–]+\d+(?:\.\d+)?\s*(?:mg|mcg|g|ml|iu)\b.*$/i, "").trim();
}

export function readClientField(text: string): string | null {
  const labelled = /\b(?:Client|Tested for):\s*([^\n]+)/i.exec(text);
  if (labelled) return labelled[1].trim() || null;
  const lines = text.split(/\r?\n/).map((line) => line.trim());
  const reportTo = lines.findIndex((line) => /^Report To:/i.test(line));
  if (reportTo >= 0) {
    const inline = lines[reportTo].replace(/^Report To:\s*/i, "").replace(/\bCompound:.*$/i, "").trim();
    const next = lines.slice(reportTo + 1).find((line) => line !== "") ?? "";
    const value = inline || next.replace(/\s*Amount:.*$/i, "");
    return value.trim() || null;
  }
  return null;
}

export function readCoa(input: {
  fileName: string;
  sourcePath: string | null;
  text: string;
  products: MatchProduct[];
  customers: MatchCustomer[];
}): CoaReading {
  const reasons: string[] = [];
  // The folder and file name are the operator's own labels, so they count as much as the text.
  const where = `${input.sourcePath ?? ""} ${input.fileName.replace(/\.pdf$/i, "")}`;
  const haystack = normalizeForMatch(`${where} ${input.text}`);
  const productEntries = input.products.map((p) => ({ id: p.id, terms: [p.sku ?? "", p.name ?? "", ...p.aliases, ...synonymAliases(p)] }));

  // A name found in the folder or file name wins over names found only in the text.
  const named = normalizeForMatch(where);
  const namedProducts = findCandidates(named, productEntries);
  // Then the product field the lab printed, which keeps a blend's ingredients from counting as
  // separate products. Only when the COA has no such field is the whole text searched.
  const field = readProductField(input.text);
  let products: number[];
  let strengthDiffers = false;
  if (namedProducts.length === 1) {
    products = namedProducts;
  } else if (field) {
    products = findCandidates(normalizeForMatch(closeUnits(field)), productEntries);
    if (products.length === 0) {
      const compound = withoutStrength(field);
      const sameCompound =
        compound.length >= 3
          ? input.products.filter(
              (p) =>
                (retatrutideStrength(p) !== null ? "retatrutide" : normalizeForMatch(closeUnits(withoutStrength(p.name ?? ""))).trim()) ===
                normalizeForMatch(closeUnits(compound)).trim(),
            )
          : [];
      if (sameCompound.length > 0) {
        products = sameCompound.map((p) => p.id);
        strengthDiffers = true;
      }
    }
  } else {
    products = findCandidates(haystack, productEntries);
  }
  let productId: number | null = null;
  if (products.length === 1 && !strengthDiffers) productId = products[0];
  else if (strengthDiffers) {
    reasons.push(`The COA is for "${field}", and no catalog product has that strength. Confirm the product.`);
  } else if (products.length === 0) {
    reasons.push(field ? `No catalog product matches "${field}".` : "No product name or SKU was found.");
  } else reasons.push("More than one product is named.");

  const customerEntries = input.customers.map((c) => ({ id: c.id, terms: c.names }));
  const namedCustomers = findCandidates(named, customerEntries);
  // The client the lab printed ("Client:", "Tested for:", or "Report To:" on the next line).
  const client = readClientField(input.text);
  const clientCustomers = client ? findCandidates(normalizeForMatch(client), customerEntries) : [];
  const customers =
    namedCustomers.length === 1
      ? namedCustomers
      : clientCustomers.length > 0
        ? clientCustomers
        : findCandidates(haystack, customerEntries);
  let accountId: number | null = null;
  if (customers.length === 1) accountId = customers[0];
  else if (customers.length === 0) reasons.push("No customer name was found.");
  else reasons.push("More than one customer is named.");

  const coaDate = readCoaDate(`${input.fileName} ${input.text}`);
  if (!coaDate) reasons.push("No COA date was found.");
  if (input.text.trim() === "") reasons.push("The PDF has no readable text, so only its name and folder were used.");

  return {
    productId,
    productCandidates: products,
    accountId,
    accountCandidates: customers,
    coaDate,
    lot: readLot(input.text) ?? readLot(input.fileName.replace(/\.pdf$/i, "")),
    laboratory: readLaboratory(input.text),
    reasons,
  };
}
