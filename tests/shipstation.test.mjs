import assert from "node:assert/strict";
import { test } from "node:test";

// Every request below goes to a fake fetch; nothing reaches ShipStation.
const { fetchShipStationInventory, ShipStationError, SHIPSTATION_ORIGIN } = await import("../src/lib/shipstation.ts");
const { planSync } = await import("../src/lib/inventory-rules.ts");

const KEY = "ss-test-key-DO-NOT-ECHO";

function fakeFetch(routes) {
  const calls = [];
  const impl = async (url, init) => {
    calls.push({ url, init });
    const parsed = new URL(url);
    const route = routes(parsed, calls.length);
    if (route instanceof Error) throw route;
    return route;
  };
  return { impl, calls };
}

const warehouses = () => Response.json({ inventory_warehouses: [{ inventory_warehouse_id: "se-1", name: "Main" }], page: 1, pages: 1 });

test("reads every page, follows links.next, and adds up locations", async () => {
  const { impl, calls } = fakeFetch((url) => {
    if (url.pathname === "/v2/inventory_warehouses") return warehouses();
    if (!url.searchParams.has("page")) {
      return Response.json({
        inventory: [
          { sku: "BPC-10", on_hand: 10, allocated: 2, available: 8, inventory_warehouse_id: "se-1", inventory_location_id: "a" },
          { sku: "GHK-50", on_hand: 4, allocated: 0, available: 4, inventory_warehouse_id: "se-1", inventory_location_id: "a" },
        ],
        total: 3,
        page: 1,
        pages: 2,
        links: { next: { href: "/v2/inventory?page=2&page_size=100" } },
      });
    }
    return Response.json({
      inventory: [{ sku: "bpc-10", on_hand: 5, allocated: 1, available: 4, inventory_warehouse_id: "se-2", inventory_location_id: "b" }],
      total: 3,
      page: 2,
      pages: 2,
      links: {},
    });
  });
  const inventory = await fetchShipStationInventory(KEY, impl);
  assert.deepEqual(inventory, [
    { sku: "BPC-10", on_hand: 15, allocated: 3, available: 12, warehouses: ["Main", "se-2"] },
    { sku: "GHK-50", on_hand: 4, allocated: 0, available: 4, warehouses: ["Main"] },
  ]);
  assert.deepEqual(
    calls.map((call) => new URL(call.url).pathname + new URL(call.url).search),
    ["/v2/inventory?page_size=100", "/v2/inventory?page=2&page_size=100", "/v2/inventory_warehouses?page_size=100"],
  );
  for (const call of calls) {
    assert.ok(call.url.startsWith(`${SHIPSTATION_ORIGIN}/v2/`));
    assert.equal(call.init.method, "GET", "read-only");
    assert.equal(call.init.headers["API-Key"], KEY);
  }
});

test("pages by page and pages when there is no next link", async () => {
  const { impl, calls } = fakeFetch((url) => {
    if (url.pathname === "/v2/inventory_warehouses") return warehouses();
    const page = Number(url.searchParams.get("page") ?? "1");
    return Response.json({ inventory: [{ sku: `S-${page}`, on_hand: page }], page, pages: 3 });
  });
  const inventory = await fetchShipStationInventory(KEY, impl);
  assert.deepEqual(inventory.map((item) => item.sku), ["S-1", "S-2", "S-3"]);
  assert.equal(calls.filter((call) => call.url.includes("/v2/inventory?")).length, 3);
});

test("unmatched SKUs from ShipStation are listed in the plan", async () => {
  const { impl } = fakeFetch((url) =>
    url.pathname === "/v2/inventory_warehouses"
      ? warehouses()
      : Response.json({ inventory: [{ sku: "BPC-10", on_hand: 7 }, { sku: "NOT-OURS", on_hand: 3 }], page: 1, pages: 1 }),
  );
  const plan = planSync([{ product_id: 1, name: "BPC", sku: "BPC-10", on_hand: 2 }], await fetchShipStationInventory(KEY, impl));
  assert.deepEqual(plan.rows.map((row) => row.difference), [5]);
  assert.deepEqual(plan.unmatched.map((row) => row.sku), ["NOT-OURS"]);
});

async function failure(response) {
  const { impl } = fakeFetch(() => response);
  try {
    await fetchShipStationInventory(KEY, impl);
  } catch (error) {
    assert.ok(error instanceof ShipStationError);
    assert.ok(!error.message.includes(KEY), "the key is never echoed");
    return error;
  }
  assert.fail("expected an error");
}

test("401 says the key is bad or a V1 key", async () => {
  const error = await failure(new Response(JSON.stringify({ errors: [{ message: "unauthorized" }] }), { status: 401 }));
  assert.equal(error.kind, "unauthorized");
  assert.match(error.message, /V2 API key/);
  assert.match(error.message, /V1/);
});

test("403 says the account or key has no V2 inventory access", async () => {
  const error = await failure(new Response("{}", { status: 403 }));
  assert.equal(error.kind, "forbidden");
  assert.match(error.message, /ShipStation Inventory/);
  assert.match(error.message, /V1 key/);
});

test("429 reports the wait from Retry-After", async () => {
  const error = await failure(new Response("{}", { status: 429, headers: { "retry-after": "17" } }));
  assert.equal(error.kind, "rate_limited");
  assert.match(error.message, /about 17 seconds/);
});

test("network failures, server errors and bad replies are reported plainly", async () => {
  assert.equal((await failure(new TypeError(`fetch failed for ${KEY}`))).kind, "network");
  assert.equal((await failure(new Response("oops", { status: 503 }))).kind, "server");
  assert.equal((await failure(new Response("not json", { status: 200 }))).kind, "bad_response");
  assert.equal((await failure(Response.json({ nothing: [] }))).kind, "bad_response");
});

test("never follows a next link off ShipStation, and stops a paging loop", async () => {
  const offHost = await failure(Response.json({ inventory: [], page: 1, pages: 2, links: { next: { href: "https://evil.example/v2/inventory" } } }));
  assert.equal(offHost.kind, "bad_response");
  const looping = await failure(Response.json({ inventory: [], page: 1, pages: 2, links: { next: { href: "/v2/inventory?page_size=100" } } }));
  assert.match(looping.message, /kept sending more pages/);
});

test("warehouse names are optional", async () => {
  const { impl } = fakeFetch((url) =>
    url.pathname === "/v2/inventory_warehouses"
      ? new Response("{}", { status: 404 })
      : Response.json({ inventory: [{ sku: "A", on_hand: 1, inventory_warehouse_id: "se-9" }], page: 1, pages: 1 }),
  );
  assert.deepEqual((await fetchShipStationInventory(KEY, impl))[0].warehouses, ["se-9"]);
});

test("the dev mock is off in production builds", async () => {
  process.env.NODE_ENV = "production";
  process.env.SHIPSTATION_MOCK = "1";
  delete process.env.SHIPSTATION_API_KEY;
  const { shipStationSource } = await import("../src/lib/shipstation-source.ts");
  assert.equal(shipStationSource(), null);
  process.env.NODE_ENV = "development";
  assert.equal(shipStationSource().mock, true);
  process.env.NODE_ENV = "production";
  process.env.SHIPSTATION_API_KEY = "  ";
  assert.equal(shipStationSource(), null, "a blank key is not connected");
});
