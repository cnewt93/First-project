// Where the ShipStation sync reads from: the real API with SHIPSTATION_API_KEY, or, on a
// local dev server started with SHIPSTATION_MOCK=1, canned data that never leaves the machine.
// Production builds ignore SHIPSTATION_MOCK.
import { shipStationKey, type FetchLike } from "./shipstation";

export type ShipStationSource = { key: string; fetchImpl: FetchLike; mock: boolean };

function mockEnabled(): boolean {
  return process.env.NODE_ENV !== "production" && process.env.SHIPSTATION_MOCK === "1";
}

const MOCK_PAGES = [
  [
    { sku: "BPC-10", on_hand: 140, allocated: 20, available: 120, inventory_warehouse_id: "wh-1", inventory_location_id: "loc-1" },
    { sku: "GHK-50", on_hand: 64, allocated: 0, available: 64, inventory_warehouse_id: "wh-1", inventory_location_id: "loc-1" },
    { sku: "IPA-10", on_hand: 30, allocated: 5, available: 25, inventory_warehouse_id: "wh-1", inventory_location_id: "loc-2" },
  ],
  [
    { sku: "bpc-10", on_hand: 10, allocated: 0, available: 10, inventory_warehouse_id: "wh-2", inventory_location_id: "loc-9" },
    { sku: "EPIT-10", on_hand: 0, allocated: 0, available: 0, inventory_warehouse_id: "wh-1", inventory_location_id: "loc-1" },
    { sku: "RETAIL-KIT-1", on_hand: 12, allocated: 0, available: 12, inventory_warehouse_id: "wh-1", inventory_location_id: "loc-3" },
  ],
];

const mockFetch: FetchLike = async (url) => {
  const parsed = new URL(url);
  if (parsed.pathname === "/v2/inventory_warehouses") {
    return Response.json({
      inventory_warehouses: [
        { inventory_warehouse_id: "wh-1", name: "Main warehouse (mock)" },
        { inventory_warehouse_id: "wh-2", name: "Overflow (mock)" },
      ],
      total: 2,
      page: 1,
      pages: 1,
    });
  }
  const page = Number(parsed.searchParams.get("page") ?? "1");
  return Response.json({
    inventory: MOCK_PAGES[page - 1] ?? [],
    total: MOCK_PAGES.flat().length,
    page,
    pages: MOCK_PAGES.length,
  });
};

export function shipStationSource(): ShipStationSource | null {
  if (mockEnabled()) return { key: "mock", fetchImpl: mockFetch, mock: true };
  const key = shipStationKey();
  return key ? { key, fetchImpl: fetch, mock: false } : null;
}
