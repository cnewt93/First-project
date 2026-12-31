import { adminFromPage } from "@/lib/admin-session";
import { listProducts } from "@/lib/catalog";
import { listAccessAccounts } from "@/lib/access";
import { listCustomers } from "@/lib/customers";
import { listOrders } from "@/lib/orders";
import { getPaymentDetails } from "@/lib/payment";
import { listAllCustomerPrices } from "@/lib/prices";
import { AdminDesk } from "./admin-desk";
import { AdminLogin } from "./admin-login";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const admin = await adminFromPage();
  if (!admin) {
    return <AdminLogin />;
  }

  const [products, orders, customers, paymentDetails, accounts, customPrices] = await Promise.all([
    listProducts(admin.stage),
    listOrders(admin.stage),
    listCustomers(admin.stage),
    getPaymentDetails(admin.stage),
    listAccessAccounts(admin.stage),
    listAllCustomerPrices(admin.stage),
  ]);
  return (
    <AdminDesk
      products={products}
      orders={orders}
      customers={customers}
      accounts={accounts}
      customPrices={customPrices}
      paymentDetails={paymentDetails}
      viewerName={admin.name}
      simulated={admin.simulated}
    />
  );
}
