import Link from "next/link";
import { redirect } from "next/navigation";
import { getAccessAccount } from "@/lib/access";
import { listAddresses } from "@/lib/addresses";
import { HISTORY_LIMIT, listCustomerOrders } from "@/lib/customer-account";
import { siteViewerForPage } from "@/lib/customer-session";
import { statusEmailsOn } from "@/lib/email-preferences";
import { CustomerLogout } from "../customer-logout";
import { PageBand } from "../ui";
import { AccountProfile } from "./account-profile";
import { AddressBook } from "./address-book";
import { EmailSettings } from "./email-settings";
import { OrderHistory } from "./order-history";

export const dynamic = "force-dynamic";

const STATUS = {
  approved: { label: "Approved", chip: "chip-approved", notice: "", text: "" },
  pending: {
    label: "Pending approval",
    chip: "chip-pending",
    notice: "notice-warn",
    text: "The wholesale operator has not approved this account yet. You can update your profile and addresses now; the catalog and your order history open after approval.",
  },
  denied: {
    label: "Not approved",
    chip: "chip-denied",
    notice: "notice-error",
    text: "This account was not approved for wholesale ordering. Contact your Orbitrex representative if you think this is a mistake.",
  },
};

export default async function AccountPage() {
  const viewer = await siteViewerForPage();
  if (viewer?.kind !== "customer") redirect("/login");

  const account = await getAccessAccount(viewer.stage, viewer.sub);
  const status = account?.status ?? "pending";
  const [addresses, orders, emailsOn] = await Promise.all([
    listAddresses(viewer.stage, viewer.sub),
    status === "approved" ? listCustomerOrders(viewer) : Promise.resolve([]),
    statusEmailsOn(viewer.stage, viewer.sub),
  ]);
  const badge = STATUS[status];

  return (
    <>
      <PageBand trail={[{ label: "Home", href: "/" }, { label: "Account" }]} />
      <div className="container-page page-section">
        <section className="flex flex-wrap items-end justify-between gap-x-8 gap-y-5">
          <div className="min-w-0">
            <p className="eyebrow">Customer account</p>
            <h1 className="headline-sm mt-2">Your account</h1>
            <p className="mt-2 break-words text-muted">Logged in as {viewer.email}</p>
            <span className={`chip mt-4 ${badge.chip}`}>{badge.label}</span>
          </div>
          <div className="flex flex-wrap gap-3">
            {status === "approved" ? (
              <Link className="btn btn-sm" href="/catalog">
                Open catalog
              </Link>
            ) : null}
            <CustomerLogout className="btn btn-quiet btn-sm" />
          </div>
        </section>

        {badge.text ? (
          <p className={`notice mt-8 ${badge.notice}`} role="status">
            {badge.text}
          </p>
        ) : null}

        <AccountProfile
          company={account?.company ?? ""}
          email={viewer.email}
          contactName={account?.contact_name ?? ""}
          contactPhone={account?.contact_phone ?? ""}
        />

        <AddressBook addresses={addresses} />

        <EmailSettings email={viewer.email} on={emailsOn} />

        <section className="desk-panel" aria-labelledby="order-history">
          <h2 id="order-history" className="card-title">
            Order history
          </h2>
          {status === "approved" ? (
            <OrderHistory orders={orders} limit={HISTORY_LIMIT} />
          ) : (
            <p className="mt-2 text-muted">Your orders appear here once the account is approved.</p>
          )}
        </section>
      </div>
    </>
  );
}
