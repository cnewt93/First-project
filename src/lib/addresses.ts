import { MAX_ADDRESSES, type SavedAddress, type ShipTo } from "./address-format";
import { sql, transaction, type Query } from "./db";

export type { SavedAddress, ShipTo };

const COLUMNS = "label, recipient, company, line1, line2, city, region, postal_code, country, phone, delivery_notes";

type AddressRow = ShipTo & { id: string | number; is_default: boolean };

function mapShipTo(row: ShipTo): ShipTo {
  return {
    label: row.label,
    recipient: row.recipient,
    company: row.company,
    line1: row.line1,
    line2: row.line2,
    city: row.city,
    region: row.region,
    postal_code: row.postal_code,
    country: row.country,
    phone: row.phone,
    delivery_notes: row.delivery_notes,
  };
}

function mapAddress(row: AddressRow): SavedAddress {
  return { id: Number(row.id), is_default: Boolean(row.is_default), ...mapShipTo(row) };
}

function values(address: ShipTo): (string | null)[] {
  return [
    address.label,
    address.recipient,
    address.company,
    address.line1,
    address.line2,
    address.city,
    address.region,
    address.postal_code,
    address.country,
    address.phone,
    address.delivery_notes,
  ];
}

// Every change for one customer runs behind a lock on their login row, so two requests
// cannot both pass the address cap or both become the default.
async function lockCustomer(query: Query, viewerSub: string): Promise<void> {
  await query("select 1 from customer_accounts where viewer_sub = $1 for update", [viewerSub]);
}

export async function listAddresses(stage: string, viewerSub: string): Promise<SavedAddress[]> {
  const rows = await sql<AddressRow>(
    `select id, is_default, ${COLUMNS}
     from customer_addresses
     where viewer_sub = $1 and app_stage = $2
     order by is_default desc, id asc`,
    [viewerSub, stage],
  );
  return rows.map(mapAddress);
}

export async function getAddress(stage: string, viewerSub: string, id: number): Promise<SavedAddress | null> {
  const rows = await sql<AddressRow>(
    `select id, is_default, ${COLUMNS}
     from customer_addresses
     where viewer_sub = $1 and app_stage = $2 and id = $3`,
    [viewerSub, stage, id],
  );
  return rows[0] ? mapAddress(rows[0]) : null;
}

export async function createAddress(
  stage: string,
  viewerSub: string,
  address: ShipTo,
  makeDefault: boolean,
): Promise<SavedAddress | "full"> {
  return transaction(async (query) => {
    await lockCustomer(query, viewerSub);
    const counted = await query<{ count: string | number }>(
      "select count(*) as count from customer_addresses where viewer_sub = $1 and app_stage = $2",
      [viewerSub, stage],
    );
    const count = Number(counted[0]?.count ?? 0);
    if (count >= MAX_ADDRESSES) return "full";
    const isDefault = makeDefault || count === 0;
    if (isDefault) {
      await query(
        "update customer_addresses set is_default = false, updated_at = now() where viewer_sub = $1 and app_stage = $2 and is_default",
        [viewerSub, stage],
      );
    }
    const rows = await query<AddressRow>(
      `insert into customer_addresses (app_stage, viewer_sub, is_default, ${COLUMNS})
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
       returning id, is_default, ${COLUMNS}`,
      [stage, viewerSub, isDefault, ...values(address)],
    );
    return mapAddress(rows[0]);
  });
}

export async function updateAddress(
  stage: string,
  viewerSub: string,
  id: number,
  address: ShipTo,
): Promise<SavedAddress | null> {
  const rows = await sql<AddressRow>(
    `update customer_addresses
     set label = $4, recipient = $5, company = $6, line1 = $7, line2 = $8, city = $9, region = $10,
       postal_code = $11, country = $12, phone = $13, delivery_notes = $14, updated_at = now()
     where viewer_sub = $1 and app_stage = $2 and id = $3
     returning id, is_default, ${COLUMNS}`,
    [viewerSub, stage, id, ...values(address)],
  );
  return rows[0] ? mapAddress(rows[0]) : null;
}

export async function setDefaultAddress(stage: string, viewerSub: string, id: number): Promise<boolean> {
  return transaction(async (query) => {
    await lockCustomer(query, viewerSub);
    const found = await query(
      "select 1 from customer_addresses where viewer_sub = $1 and app_stage = $2 and id = $3",
      [viewerSub, stage, id],
    );
    if (!found[0]) return false;
    await query(
      "update customer_addresses set is_default = false, updated_at = now() where viewer_sub = $1 and app_stage = $2 and is_default and id <> $3",
      [viewerSub, stage, id],
    );
    await query(
      "update customer_addresses set is_default = true, updated_at = now() where viewer_sub = $1 and app_stage = $2 and id = $3",
      [viewerSub, stage, id],
    );
    return true;
  });
}

// Deleting the default makes the oldest remaining address the default.
export async function deleteAddress(stage: string, viewerSub: string, id: number): Promise<boolean> {
  return transaction(async (query) => {
    await lockCustomer(query, viewerSub);
    const deleted = await query<{ is_default: boolean }>(
      "delete from customer_addresses where viewer_sub = $1 and app_stage = $2 and id = $3 returning is_default",
      [viewerSub, stage, id],
    );
    if (!deleted[0]) return false;
    if (deleted[0].is_default) {
      await query(
        `update customer_addresses set is_default = true, updated_at = now()
         where id = (
           select id from customer_addresses where viewer_sub = $1 and app_stage = $2 order by id asc limit 1
         )`,
        [viewerSub, stage],
      );
    }
    return true;
  });
}

// The columns to add to an order insert so the ship-to copy is written in the same
// statement as the order.
export function shipToValues(address: ShipTo): (string | null)[] {
  return values(address);
}

export const SHIP_TO_COLUMNS = COLUMNS;
