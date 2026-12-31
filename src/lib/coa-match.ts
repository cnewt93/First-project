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

/** Lower case, accents removed, and every run of punctuation turned into one space. */
export function normalizeForMatch(value: string): string {
  return ` ${value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()} `;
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
  /(report|issue|issued|coa|certificate|analysis|analyzed|analysed|tested|test|release|released|date)\s*(date|on)?\s*[:\-]?/gi;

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

export function readLaboratory(text: string): string | null {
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

  const productCandidates = findCandidates(
    haystack,
    input.products.map((p) => ({ id: p.id, terms: [p.sku ?? "", p.name ?? "", ...p.aliases] })),
  );
  // A name found in the folder or file name wins over names found only in the text.
  const named = normalizeForMatch(where);
  const namedProducts = findCandidates(
    named,
    input.products.map((p) => ({ id: p.id, terms: [p.sku ?? "", p.name ?? "", ...p.aliases] })),
  );
  const products = namedProducts.length === 1 ? namedProducts : productCandidates;
  let productId: number | null = null;
  if (products.length === 1) productId = products[0];
  else if (products.length === 0) reasons.push("No product name or SKU was found.");
  else reasons.push("More than one product is named.");

  const customerEntries = input.customers.map((c) => ({ id: c.id, terms: c.names }));
  const namedCustomers = findCandidates(named, customerEntries);
  const customers = namedCustomers.length === 1 ? namedCustomers : findCandidates(haystack, customerEntries);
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
