import { adminFromPage } from "@/lib/admin-session";
import { listBatches } from "@/lib/batches";
import { listProducts } from "@/lib/catalog";
import { listAccessAccounts } from "@/lib/access";
import { listAliases, listInbox } from "@/lib/coa-inbox";
import { listCoasForAdmin } from "@/lib/coas";
import { listCustomers } from "@/lib/customers";
import { listStock } from "@/lib/inventory";
import { shipStationSource } from "@/lib/shipstation-source";
import { listOrderEmails } from "@/lib/order-emails";
import { listOrders } from "@/lib/orders";
import { getPaymentSettings } from "@/lib/payment";
import { listAllCustomerPrices } from "@/lib/prices";
import { PageBand } from "../ui";
import { AdminDesk } from "./admin-desk";
import { AdminLogin } from "./admin-login";

export const dynamic = "force-dynamic";

const trail = [{ label: "Home", href: "/" }, { label: "Admin" }];

export default async function AdminPage() {
  const admin = await adminFromPage();
  if (!admin) {
    return (
      <>
        <PageBand trail={trail} />
        <AdminLogin />
      </>
    );
  }

  const shipStation = shipStationSource();
  const [products, orders, customers, payment, accounts, customPrices, coas, batches, inbox, aliases, orderEmails, stock] = await Promise.all([
    listProducts(admin.stage),
    listOrders(admin.stage),
    listCustomers(admin.stage),
    getPaymentSettings(admin.stage),
    listAccessAccounts(admin.stage),
    listAllCustomerPrices(admin.stage),
    listCoasForAdmin(admin.stage),
    listBatches(admin.stage),
    listInbox(admin.stage),
    listAliases(admin.stage),
    listOrderEmails(admin.stage),
    listStock(admin.stage),
  ]);
  return (
    <>
      <PageBand trail={trail} />
      <AdminDesk
        products={products}
        orders={orders}
        orderEmails={orderEmails}
        batches={batches}
        customers={customers}
        accounts={accounts}
        customPrices={customPrices}
        coas={coas}
        inbox={inbox}
        aliases={aliases}
        payment={payment}
        stock={stock}
        shipStation={{ connected: shipStation !== null, mock: shipStation?.mock ?? false }}
        viewerName={admin.name}
        simulated={admin.simulated}
      />
    </>
  );
}
