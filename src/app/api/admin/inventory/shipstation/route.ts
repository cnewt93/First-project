import { dataStage, noStore, requireAdmin } from "@/lib/auth";
import { listStock } from "@/lib/inventory";
import { planSync } from "@/lib/inventory-rules";
import { fetchShipStationInventory, SHIPSTATION_KEY_HELP, ShipStationError } from "@/lib/shipstation";
import { shipStationSource } from "@/lib/shipstation-source";

export const dynamic = "force-dynamic";

// Reads ShipStation and compares it with the ledger. Changes nothing, here or in ShipStation.
export async function POST(request: Request) {
  const viewer = await requireAdmin(request);
  if (viewer instanceof Response) return viewer;

  const source = shipStationSource();
  if (!source) {
    return Response.json(
      { error: `ShipStation not connected. ${SHIPSTATION_KEY_HELP}`, notConnected: true },
      { status: 409, headers: noStore },
    );
  }
  let inventory;
  try {
    inventory = await fetchShipStationInventory(source.key, source.fetchImpl);
  } catch (error) {
    if (!(error instanceof ShipStationError)) {
      return Response.json({ error: "The ShipStation sync failed. Nothing was changed." }, { status: 502, headers: noStore });
    }
    return Response.json(
      { error: error.message, kind: error.kind },
      { status: error.kind === "rate_limited" ? 429 : 502, headers: noStore },
    );
  }
  const stock = await listStock(dataStage(viewer));
  return Response.json({ plan: planSync(stock, inventory), mock: source.mock }, { headers: noStore });
}
