"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { AccessAccount } from "@/lib/access";
import type { Batch, Customer, Order, Product, ProductTest } from "@/lib/types";
import { formatMoney } from "@/lib/validate";
import type { AdminCoa } from "@/lib/coa-format";
import type { AliasLists, InboxItem } from "@/lib/coa-inbox";
import type { PaymentSettings } from "@/lib/payment-methods";
import { AdminAccess } from "./admin-access";
import type { OrderEmail } from "@/lib/status-email";
import type { StockItem } from "@/lib/inventory-rules";
import type { OrderFilter } from "@/lib/order-status";
import { AdminInventory } from "./admin-inventory";
import { AdminOrders } from "./admin-orders";
import { AdminCoas } from "./admin-coas";
import { AdminPrices } from "./admin-prices";
import { PaymentSettingsForm, WireDetailsReminder } from "./payment-settings";
import { HiddenChip, HideToggle, hiddenTone, matchesVisibility, VisibilityFilterBar, type VisibilityFilter } from "./product-visibility";

type AdminTab = "products" | "coas" | "prices" | "orders" | "inventory" | "customers" | "access" | "payment";

type CustomPrice = {
  viewer_sub: string;
  product_id: number;
  price_cents: number;
};

type ProductDraft = {
  name: string;
  sku: string;
  unit: string;
  description: string;
  price: string;
};

type TestDraft = {
  name: string;
  laboratory: string;
  result: string;
  testedOn: string;
  notes: string;
};

const emptyProduct: ProductDraft = { name: "", sku: "", unit: "", description: "", price: "" };
const emptyTest: TestDraft = { name: "", laboratory: "", result: "", testedOn: "", notes: "" };

function draftFromProduct(product: Product): ProductDraft {
  return {
    name: product.name ?? "",
    sku: product.sku ?? "",
    unit: product.unit ?? "",
    description: product.description ?? "",
    price: formatMoney(product.price_cents),
  };
}

function draftFromTest(test: ProductTest): TestDraft {
  return {
    name: test.name ?? "",
    laboratory: test.laboratory ?? "",
    result: test.result ?? "",
    testedOn: test.tested_on ?? "",
    notes: test.notes ?? "",
  };
}

export function AdminDesk({
  products,
  orders,
  orderEmails,
  batches,
  customers,
  accounts,
  customPrices,
  coas,
  inbox,
  aliases,
  payment,
  stock,
  shipStation,
  viewerName,
  simulated,
}: {
  products: Product[];
  orders: Order[];
  orderEmails: Record<number, OrderEmail[]>;
  batches: Batch[];
  customers: Customer[];
  accounts: AccessAccount[];
  customPrices: CustomPrice[];
  coas: AdminCoa[];
  inbox: InboxItem[];
  aliases: AliasLists;
  payment: PaymentSettings;
  stock: StockItem[];
  shipStation: { connected: boolean; mock: boolean };
  viewerName: string;
  simulated: boolean;
}) {
  const router = useRouter();
  const [tab, setTab] = useState<AdminTab>("products");
  const productForm = useRef<HTMLFormElement>(null);

  // Asks before unsaved prices are thrown away. False means stay.
  const leavePrices = useRef<() => boolean>(() => true);

  useEffect(() => {
    function syncTab() {
      const hash = window.location.hash.replace("#", "");
      if (hash === "products" || hash === "coas" || hash === "prices" || hash === "orders" || hash === "inventory" || hash === "customers" || hash === "access" || hash === "payment") {
        setTab(hash);
      } else if (hash === "") {
        setTab("products");
      }
    }
    syncTab();
    // Not hashchange: browsers skip it when ?customer= changes along with the hash.
    window.addEventListener("popstate", syncTab);
    return () => window.removeEventListener("popstate", syncTab);
  }, []);

  // Where the Orders tab opens. The Inventory tab links into it with a filter or an order.
  const [ordersView, setOrdersView] = useState<{ filter: OrderFilter; query: string }>({ filter: "outstanding", query: "" });

  function openTab(next: AdminTab) {
    if (next === tab || !leavePrices.current()) return;
    if (next !== "orders") setOrdersView({ filter: "outstanding", query: "" });
    setTab(next);
    setMessage("");
    setError("");
    window.history.pushState(null, "", `#${next}`);
  }

  function openPrices(accountId: number | null) {
    if (!leavePrices.current()) return;
    const query = accountId === null ? "" : `?customer=${accountId}`;
    window.history.pushState(null, "", `${window.location.pathname}${query}#prices`);
    setTab("prices");
    setMessage("");
    setError("");
    router.refresh();
  }

  const [paymentDraft, setPaymentDraft] = useState(payment);
  const [productDraft, setProductDraft] = useState<ProductDraft>(emptyProduct);
  const [editingProductId, setEditingProductId] = useState<number | null>(null);
  const [testDrafts, setTestDrafts] = useState<Record<number, TestDraft>>({});
  const [editingTestId, setEditingTestId] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [productFilter, setProductFilter] = useState<VisibilityFilter>("all");
  const shownProducts = products.filter((product) => matchesVisibility(product, productFilter));

  async function send(url: string, method: string, body?: unknown) {
    setError("");
    setMessage("");
    const response = await fetch(url, {
      method,
      headers: body ? { "content-type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    const payload = (await response.json().catch(() => ({}))) as { error?: string };
    if (!response.ok) {
      setError(payload.error || "The change could not be saved.");
      return false;
    }
    router.refresh();
    return true;
  }

  async function saveProduct(event: FormEvent) {
    event.preventDefault();
    const ok = editingProductId
      ? await send(`/api/admin/products/${editingProductId}`, "PATCH", productDraft)
      : await send("/api/admin/products", "POST", productDraft);
    if (!ok) return;
    setProductDraft(emptyProduct);
    setEditingProductId(null);
    setMessage(editingProductId ? "Product updated." : "Product added.");
  }

  async function saveTest(event: FormEvent, productId: number) {
    event.preventDefault();
    const draft = testDrafts[productId] ?? emptyTest;
    const ok = editingTestId
      ? await send(`/api/admin/tests/${editingTestId}`, "PATCH", { ...draft, productId })
      : await send("/api/admin/tests", "POST", { ...draft, productId });
    if (!ok) return;
    setTestDrafts((current) => ({ ...current, [productId]: emptyTest }));
    setEditingTestId(null);
    setMessage(editingTestId ? "Test updated." : "Test added.");
  }

  return (
    <div className="admin-desk container-page page-section">
      <section className="contents">
        <h1 className="headline mt-3">Admin</h1>
        <p className="mt-3 max-w-2xl text-muted">
          Approve catalog access, set a customer’s prices, add or edit products and tests, and review orders.
        </p>
        <div className="tab-bar mt-8" role="group" aria-label="Admin sections">
          {(
            [
              ["products", "Products"],
              ["coas", "COAs"],
              ["prices", "Prices"],
              ["orders", "Orders"],
              ["inventory", "Inventory"],
              ["customers", "Registered customers"],
              ["access", "Access"],
              ["payment", "Payment details"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              className="tab"
              aria-pressed={tab === id}
              type="button"
              onClick={() => {
                openTab(id);
              }}
            >
              {label}
            </button>
          ))}
        </div>
        {viewerName ? (
          <p className="mt-3 text-sm text-muted">
            Viewing as {viewerName}
            {simulated ? " (simulated local viewer)" : ""}.
          </p>
        ) : null}
        <button
          className="desk-logout btn btn-quiet btn-sm"
          type="button"
          onClick={async () => {
            if (!leavePrices.current()) return;
            await fetch("/api/admin/logout", { method: "POST" });
            router.replace("/admin");
            router.refresh();
          }}
        >
          Log out
        </button>
        <WireDetailsReminder
          saved={payment}
          onOpen={
            tab === "payment"
              ? undefined
              : () => {
                  openTab("payment");
                }
          }
        />
        {error ? <p className="desk-notice notice notice-error" role="alert">{error}</p> : null}
        {message ? <p className="desk-notice notice notice-success" role="status">{message}</p> : null}
      </section>

      {tab === "products" ? (
      <section className="desk-panel desk-split">
        <h2 className="card-title">Products and prices</h2>
        <p className="mt-2 text-sm text-muted">Edit a listed product, or add another with empty fields. Tests stay empty until they are added.</p>
        <form ref={productForm} className="mt-5 grid scroll-mt-28 gap-4 sm:grid-cols-2" onSubmit={saveProduct}>
          <label className="field">
            Product name
            <input className="input" value={productDraft.name} onChange={(event) => setProductDraft({ ...productDraft, name: event.target.value })} maxLength={200} />
          </label>
          <label className="field">
            SKU
            <input className="input" value={productDraft.sku} onChange={(event) => setProductDraft({ ...productDraft, sku: event.target.value })} maxLength={80} />
          </label>
          <label className="field">
            Unit
            <input className="input" value={productDraft.unit} onChange={(event) => setProductDraft({ ...productDraft, unit: event.target.value })} maxLength={40} />
          </label>
          <label className="field">
            Wholesale price
            <input className="input" value={productDraft.price} onChange={(event) => setProductDraft({ ...productDraft, price: event.target.value })} inputMode="decimal" />
          </label>
          <label className="field sm:col-span-2">
            Description
            <textarea className="input" value={productDraft.description} onChange={(event) => setProductDraft({ ...productDraft, description: event.target.value })} maxLength={2000} />
          </label>
          <div className="flex gap-3 sm:col-span-2">
            <button className="btn btn-sm" type="submit">
              {editingProductId ? "Save product" : "Add product"}
            </button>
            {editingProductId ? (
              <button
                className="btn btn-quiet btn-sm"
                type="button"
                onClick={() => {
                  setEditingProductId(null);
                  setProductDraft(emptyProduct);
                }}
              >
                Cancel
              </button>
            ) : null}
          </div>
        </form>

        {products.length === 0 ? (
          <div className="empty-panel text-muted">
            <p>No products yet.</p>
            <p>Tests can be added after a product exists. Test fields stay empty until then.</p>
          </div>
        ) : (
          <>
          <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2">
            <VisibilityFilterBar products={products} value={productFilter} onChange={setProductFilter} />
            <p className="text-sm text-muted">Hidden products stay here and on past orders, but customers do not see or order them.</p>
          </div>
          {shownProducts.length === 0 ? (
            <p className="mt-4 text-sm text-muted">{productFilter === "hidden" ? "No hidden products." : "Every product is hidden."}</p>
          ) : null}
          <ul className="desk-list">
            {shownProducts.map((product) => (
              <li key={product.id} className={`desk-item ${product.hidden ? "bg-gray-50" : ""}`} data-hidden={product.hidden || undefined}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className={hiddenTone(product)}>
                    <p className="flex flex-wrap items-center gap-2 font-semibold text-heading">
                      {product.name || "Untitled product"} <HiddenChip product={product} />
                    </p>
                    <p className="text-sm text-muted">
                      {[product.sku, product.unit, product.price_cents === null ? "No price" : `$${formatMoney(product.price_cents)}`]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <HideToggle
                      product={product}
                      className="btn btn-quiet btn-sm"
                      onError={setError}
                      onDone={(hidden) => {
                        setError("");
                        setMessage(`${product.name || "Untitled product"} is ${hidden ? "hidden from customers" : "shown to customers again"}.`);
                      }}
                    />
                    <button
                      className="btn btn-quiet btn-sm"
                      type="button"
                      onClick={() => {
                        setEditingProductId(product.id);
                        setProductDraft(draftFromProduct(product));
                        productForm.current?.scrollIntoView({ block: "nearest" });
                      }}
                    >
                      Edit
                    </button>
                  </div>
                </div>
                <details className="disclosure mt-2">
                  <summary>Tests{product.tests.length ? ` (${product.tests.length})` : ""}</summary>
                  {product.tests.length === 0 ? <p className="mt-2 text-sm text-muted">No tests yet.</p> : null}
                  <ul className="mt-2 space-y-2">
                    {product.tests.map((test) => (
                      <li key={test.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                        <span>
                          {[test.name || "Untitled test", test.laboratory, test.result, test.tested_on]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                        <button
                          className="btn btn-quiet btn-sm"
                          type="button"
                          onClick={() => {
                            setEditingTestId(test.id);
                            setTestDrafts((current) => ({ ...current, [product.id]: draftFromTest(test) }));
                          }}
                        >
                          Edit test
                        </button>
                      </li>
                    ))}
                  </ul>
                  <form className="mt-3 grid gap-4 sm:grid-cols-2" onSubmit={(event) => saveTest(event, product.id)}>
                    {(["name", "laboratory", "result", "testedOn"] as const).map((field) => (
                      <label key={field} className="field">
                        {field === "testedOn" ? "Test date" : field === "laboratory" ? "Laboratory" : field === "result" ? "Result" : "Test name"}
                        <input
                          className="input input-sm"
                          type={field === "testedOn" ? "date" : "text"}
                          value={(testDrafts[product.id] ?? emptyTest)[field]}
                          onChange={(event) =>
                            setTestDrafts((current) => ({
                              ...current,
                              [product.id]: { ...(current[product.id] ?? emptyTest), [field]: event.target.value },
                            }))
                          }
                        />
                      </label>
                    ))}
                    <label className="field sm:col-span-2">
                      Test notes
                      <textarea
                        className="input input-sm !min-h-16"
                        value={(testDrafts[product.id] ?? emptyTest).notes}
                        onChange={(event) =>
                          setTestDrafts((current) => ({
                            ...current,
                            [product.id]: { ...(current[product.id] ?? emptyTest), notes: event.target.value },
                          }))
                        }
                      />
                    </label>
                    <button className="btn btn-outline btn-sm w-fit" type="submit">
                      {editingTestId ? "Save test" : "Add test"}
                    </button>
                  </form>
                </details>
              </li>
            ))}
          </ul>
          </>
        )}
      </section>
      ) : null}

      {tab === "orders" ? (
        <AdminOrders
          orders={orders}
          emails={orderEmails}
          batches={batches}
          initialFilter={ordersView.filter}
          initialQuery={ordersView.query}
        />
      ) : null}

      {tab === "inventory" ? (
        <AdminInventory
          stock={stock}
          orders={orders}
          shipStation={shipStation}
          onOpenOrders={(filter, query = "") => {
            setOrdersView({ filter, query });
            openTab("orders");
          }}
        />
      ) : null}

      {tab === "access" ? (
        <AdminAccess accounts={accounts} send={send} setMessage={setMessage} onSetPrices={openPrices} />
      ) : null}

      {tab === "coas" ? (
        <AdminCoas products={products} accounts={accounts} coas={coas} inbox={inbox} aliases={aliases} />
      ) : null}

      {tab === "prices" ? (
        <AdminPrices products={products} accounts={accounts} customPrices={customPrices} onSelect={openPrices} leaveRef={leavePrices} />
      ) : null}

      {tab === "payment" ? <PaymentSettingsForm draft={paymentDraft} onChange={setPaymentDraft} /> : null}

      {tab === "customers" ? (
        <section className="desk-panel">
          <h2 className="card-title">Registered customers</h2>
          {customers.length === 0 ? (
            <p className="mt-3 text-muted">No registered customers yet. A customer is added when an order is placed.</p>
          ) : (
            <ul className="desk-list mt-4 md:grid-cols-2 lg:grid-cols-3">
              {customers.map((customer) => (
                <li key={customer.id} className="desk-item">
                  <p className="font-semibold text-heading">{customer.company}</p>
                  <p className="text-sm text-muted">
                    {customer.contact_name}
                    {customer.contact_email ? ` · ${customer.contact_email}` : ""}
                    {customer.contact_phone ? ` · ${customer.contact_phone}` : ""}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}
    </div>
  );
}
