// Reads inventory from ShipStation API v2. Read-only: it only ever sends GET requests.
// The key is sent in the API-Key header and never logged, returned or put in an error.
import type { ShipStationSku } from "./inventory-rules";
import { normalizeSku } from "./inventory-rules";

export const SHIPSTATION_ORIGIN = "https://api.shipstation.com";
const PAGE_SIZE = 100;
// 50 pages of 100 is far more SKUs than this catalog has; more means a paging loop.
const MAX_PAGES = 50;
const TIMEOUT_MS = 20_000;

export const SHIPSTATION_KEY_HELP =
  "In ShipStation, open Settings > Account > API Settings and generate a V2 API key. Add it to the app as the SHIPSTATION_API_KEY secret.";

export type ShipStationErrorKind = "unauthorized" | "forbidden" | "rate_limited" | "network" | "server" | "bad_response";

export class ShipStationError extends Error {
  kind: ShipStationErrorKind;
  status: number | null;

  constructor(kind: ShipStationErrorKind, message: string, status: number | null = null) {
    super(message);
    this.kind = kind;
    this.status = status;
  }
}

export type FetchLike = (url: string, init: { method: "GET"; headers: Record<string, string>; signal?: AbortSignal }) => Promise<Response>;

export function shipStationKey(): string | null {
  const key = process.env.SHIPSTATION_API_KEY?.trim() ?? "";
  return key === "" ? null : key;
}

function errorFor(response: Response): ShipStationError {
  const status = response.status;
  if (status === 401) {
    return new ShipStationError(
      "unauthorized",
      "ShipStation refused the API key (401). Check that SHIPSTATION_API_KEY is a current ShipStation V2 API key. " +
        "A V1 (legacy) API key or secret does not work with the V2 API.",
      status,
    );
  }
  if (status === 403) {
    return new ShipStationError(
      "forbidden",
      "ShipStation refused access to inventory (403). This needs a V2 API key on an account that uses ShipStation " +
        "Inventory (Standard plan or above). A V1 key, or an account without V2 inventory access, cannot read it.",
      status,
    );
  }
  if (status === 429) {
    const wait = Number(response.headers.get("retry-after"));
    const when = Number.isFinite(wait) && wait > 0 ? `in about ${Math.ceil(wait)} seconds` : "in a minute";
    return new ShipStationError(
      "rate_limited",
      `ShipStation's rate limit was reached (200 requests a minute). Try again ${when}.`,
      status,
    );
  }
  if (status >= 500) {
    return new ShipStationError("server", `ShipStation had a problem (HTTP ${status}). Try again shortly.`, status);
  }
  return new ShipStationError("bad_response", `ShipStation answered HTTP ${status}. Nothing was changed.`, status);
}

async function getJson(fetchImpl: FetchLike, url: string, key: string): Promise<Record<string, unknown>> {
  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: "GET",
      headers: { "API-Key": key, accept: "application/json" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new ShipStationError("network", "Could not reach ShipStation. Check the connection and try again.");
  }
  if (!response.ok) throw errorFor(response);
  const body = (await response.json().catch(() => null)) as unknown;
  if (!body || typeof body !== "object") {
    throw new ShipStationError("bad_response", "ShipStation sent a reply that is not JSON. Nothing was changed.", response.status);
  }
  return body as Record<string, unknown>;
}

// Follows links.next, or page + 1 while page < pages, and refuses to leave ShipStation's
// own host or path, so the key is never sent anywhere else.
function nextUrl(body: Record<string, unknown>, current: URL, path: string): URL | null {
  const links = body.links as { next?: { href?: unknown } } | undefined;
  const href = links?.next?.href;
  if (typeof href === "string" && href !== "") {
    const next = new URL(href, SHIPSTATION_ORIGIN);
    if (next.origin !== SHIPSTATION_ORIGIN || next.pathname !== path) {
      throw new ShipStationError("bad_response", "ShipStation's next page link points somewhere else. Nothing was changed.");
    }
    return next;
  }
  const page = Number(body.page);
  const pages = Number(body.pages);
  if (Number.isInteger(page) && Number.isInteger(pages) && page < pages) {
    const next = new URL(current);
    next.searchParams.set("page", String(page + 1));
    return next;
  }
  return null;
}

async function listAll<T>(fetchImpl: FetchLike, key: string, path: string, field: string): Promise<T[]> {
  const items: T[] = [];
  const seen = new Set<string>();
  let url: URL | null = new URL(`${path}?page_size=${PAGE_SIZE}`, SHIPSTATION_ORIGIN);
  while (url) {
    if (seen.has(url.href) || seen.size >= MAX_PAGES) {
      throw new ShipStationError("bad_response", "ShipStation kept sending more pages. Nothing was changed.");
    }
    seen.add(url.href);
    const body = await getJson(fetchImpl, url.href, key);
    const list = body[field];
    if (!Array.isArray(list)) {
      throw new ShipStationError("bad_response", `ShipStation's reply had no ${field} list. Nothing was changed.`);
    }
    items.push(...(list as T[]));
    url = nextUrl(body, url, path);
  }
  return items;
}

type InventoryRow = {
  sku?: unknown;
  on_hand?: unknown;
  allocated?: unknown;
  available?: unknown;
  inventory_warehouse_id?: unknown;
};

function count(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.trunc(value) : 0;
}

/** Every SKU's counts, added up across warehouses and locations. */
export async function fetchShipStationInventory(key: string, fetchImpl: FetchLike = fetch): Promise<ShipStationSku[]> {
  const rows = await listAll<InventoryRow>(fetchImpl, key, "/v2/inventory", "inventory");
  // Warehouse names are only for display; inventory still loads if they cannot be read.
  const names = new Map<string, string>();
  try {
    const warehouses = await listAll<{ inventory_warehouse_id?: unknown; name?: unknown }>(
      fetchImpl,
      key,
      "/v2/inventory_warehouses",
      "inventory_warehouses",
    );
    for (const warehouse of warehouses) {
      if (typeof warehouse.inventory_warehouse_id === "string" && typeof warehouse.name === "string") {
        names.set(warehouse.inventory_warehouse_id, warehouse.name);
      }
    }
  } catch (error) {
    if (error instanceof ShipStationError && error.kind === "rate_limited") throw error;
  }
  const bySku = new Map<string, ShipStationSku>();
  for (const row of rows) {
    if (typeof row.sku !== "string" || row.sku.trim() === "") continue;
    const key = normalizeSku(row.sku);
    const entry = bySku.get(key) ?? { sku: row.sku.trim(), on_hand: 0, allocated: 0, available: 0, warehouses: [] };
    entry.on_hand += count(row.on_hand);
    entry.allocated += count(row.allocated);
    entry.available += count(row.available);
    if (typeof row.inventory_warehouse_id === "string") {
      const name = names.get(row.inventory_warehouse_id) ?? row.inventory_warehouse_id;
      if (!entry.warehouses.includes(name)) entry.warehouses.push(name);
    }
    bySku.set(key, entry);
  }
  return [...bySku.values()].sort((a, b) => a.sku.localeCompare(b.sku));
}
