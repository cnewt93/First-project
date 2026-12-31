"use client";

import Link from "next/link";
import { FormEvent, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { AccessAccount } from "@/lib/access";
import type { Customer, Order, Product, ProductTest } from "@/lib/types";
import { formatMoney } from "@/lib/validate";
import { AdminAccess } from "./admin-access";
import { AdminPrices } from "./admin-prices";

type AdminTab = "products" | "prices" | "orders" | "customers" | "access";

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
  customers,
  accounts,
  customPrices,
  paymentDetails,
  viewerName,
  simulated,
}: {
  products: Product[];
  orders: Order[];
  customers: Customer[];
  accounts: AccessAccount[];
  customPrices: CustomPrice[];
  paymentDetails: string;
  viewerName: string;
  simulated: boolean;
}) {
  const router = useRouter();
  const [tab, setTab] = useState<AdminTab>("products");

  // Asks before unsaved prices are thrown away. False means stay.
  const leavePrices = useRef<() => boolean>(() => true);

  useEffect(() => {
    function syncTab() {
      const hash = window.location.hash.replace("#", "");
      if (hash === "products" || hash === "prices" || hash === "orders" || hash === "customers" || hash === "access") {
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

  function openPrices(accountId: number | null) {
    if (!leavePrices.current()) return;
    const query = accountId === null ? "" : `?customer=${accountId}`;
    window.history.pushState(null, "", `${window.location.pathname}${query}#prices`);
    setTab("prices");
    router.refresh();
  }
  const [paymentDraft, setPaymentDraft] = useState(paymentDetails);
  const [productDraft, setProductDraft] = useState<ProductDraft>(emptyProduct);
  const [editingProductId, setEditingProductId] = useState<number | null>(null);
  const [testDrafts, setTestDrafts] = useState<Record<number, TestDraft>>({});
  const [editingTestId, setEditingTestId] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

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

  async function savePayment(event: FormEvent) {
    event.preventDefault();
    const ok = await send("/api/admin/payment", "PUT", { paymentDetails: paymentDraft });
    if (ok) setMessage("Payment details saved. They are shared when a customer places an order.");
  }

  return (
    <div className="space-y-8">
      <section>
        <p className="text-sm text-muted">Locked operator desk</p>
        <h1 className="mt-1 text-3xl font-semibold tracking-tight">Admin</h1>
        <p className="mt-2 max-w-2xl text-muted">
          This page is locked to the wholesale operator. Approve catalog access, set a customer’s prices, add or edit products and tests, and review orders.
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          {(
            [
              ["products", "Products"],
              ["prices", "Prices"],
              ["orders", "Orders"],
              ["customers", "Registered customers"],
              ["access", "Access"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              className={`rounded-lg px-3 py-2 text-sm ${tab === id ? "bg-accent text-accent-ink" : "border border-line"}`}
              type="button"
              onClick={() => {
                if (id === tab || !leavePrices.current()) return;
                setTab(id);
                window.history.pushState(null, "", `#${id}`);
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
          className="mt-3 rounded-lg border border-line px-3 py-2 text-sm"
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
        {error ? <p className="mt-3 text-sm text-red-800">{error}</p> : null}
        {message ? <p className="mt-3 text-sm text-accent">{message}</p> : null}
      </section>

      {tab === "products" ? (
      <section className="rounded-2xl border border-line bg-card p-5">
        <h2 className="text-xl font-semibold">Products and prices</h2>
        <p className="mt-2 text-sm text-muted">Edit a listed product, or add another with empty fields. Tests stay empty until they are added.</p>
        <form className="mt-4 grid gap-3 sm:grid-cols-2" onSubmit={saveProduct}>
          <label className="grid gap-1 text-sm">
            Product name
            <input className="rounded-lg border border-line bg-paper px-3 py-2" value={productDraft.name} onChange={(event) => setProductDraft({ ...productDraft, name: event.target.value })} maxLength={200} />
          </label>
          <label className="grid gap-1 text-sm">
            SKU
            <input className="rounded-lg border border-line bg-paper px-3 py-2" value={productDraft.sku} onChange={(event) => setProductDraft({ ...productDraft, sku: event.target.value })} maxLength={80} />
          </label>
          <label className="grid gap-1 text-sm">
            Unit
            <input className="rounded-lg border border-line bg-paper px-3 py-2" value={productDraft.unit} onChange={(event) => setProductDraft({ ...productDraft, unit: event.target.value })} maxLength={40} />
          </label>
          <label className="grid gap-1 text-sm">
            Wholesale price
            <input className="rounded-lg border border-line bg-paper px-3 py-2" value={productDraft.price} onChange={(event) => setProductDraft({ ...productDraft, price: event.target.value })} inputMode="decimal" />
          </label>
          <label className="grid gap-1 text-sm sm:col-span-2">
            Description
            <textarea className="min-h-20 rounded-lg border border-line bg-paper px-3 py-2" value={productDraft.description} onChange={(event) => setProductDraft({ ...productDraft, description: event.target.value })} maxLength={2000} />
          </label>
          <div className="flex gap-3 sm:col-span-2">
            <button className="rounded-lg bg-accent px-4 py-2 text-accent-ink" type="submit">
              {editingProductId ? "Save product" : "Add product"}
            </button>
            {editingProductId ? (
              <button
                className="rounded-lg border border-line px-4 py-2"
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
          <div className="mt-5 space-y-2 text-muted">
            <p>No products yet.</p>
            <p>Tests can be added after a product exists. Test fields stay empty until then.</p>
          </div>
        ) : (
          <ul className="mt-5 space-y-4">
            {products.map((product) => (
              <li key={product.id} className="rounded-xl border border-line p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="font-medium">{product.name || "Untitled product"}</p>
                    <p className="text-sm text-muted">
                      {[product.sku, product.unit, product.price_cents === null ? "" : `$${formatMoney(product.price_cents)}`]
                        .filter(Boolean)
                        .join(" · ") || "Details still blank"}
                    </p>
                  </div>
                  <button
                    className="rounded-lg border border-line px-3 py-1 text-sm"
                    type="button"
                    onClick={() => {
                      setEditingProductId(product.id);
                      setProductDraft(draftFromProduct(product));
                    }}
                  >
                    Edit
                  </button>
                </div>
                <div className="mt-4">
                  <h3 className="text-sm font-semibold">Tests</h3>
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
                          className="rounded-lg border border-line px-3 py-1"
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
                  <form className="mt-3 grid gap-3 sm:grid-cols-2" onSubmit={(event) => saveTest(event, product.id)}>
                    {(["name", "laboratory", "result", "testedOn"] as const).map((field) => (
                      <label key={field} className="grid gap-1 text-sm">
                        {field === "testedOn" ? "Test date" : field === "laboratory" ? "Laboratory" : field === "result" ? "Result" : "Test name"}
                        <input
                          className="rounded-lg border border-line bg-paper px-3 py-2"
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
                    <label className="grid gap-1 text-sm sm:col-span-2">
                      Test notes
                      <textarea
                        className="min-h-16 rounded-lg border border-line bg-paper px-3 py-2"
                        value={(testDrafts[product.id] ?? emptyTest).notes}
                        onChange={(event) =>
                          setTestDrafts((current) => ({
                            ...current,
                            [product.id]: { ...(current[product.id] ?? emptyTest), notes: event.target.value },
                          }))
                        }
                      />
                    </label>
                    <button className="w-fit rounded-lg border border-line px-3 py-2 text-sm" type="submit">
                      {editingTestId ? "Save test" : "Add test"}
                    </button>
                  </form>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
      ) : null}

      {tab === "orders" ? (
      <section className="rounded-2xl border border-line bg-card p-5">
        <h2 className="text-xl font-semibold">Orders</h2>
        <form className="mt-4 grid gap-2" onSubmit={savePayment}>
          <label className="grid gap-1 text-sm">
            Payment details to share when a customer places an order
            <textarea
              className="min-h-24 rounded-lg border border-line bg-paper px-3 py-2"
              value={paymentDraft}
              onChange={(event) => setPaymentDraft(event.target.value)}
              maxLength={4000}
            />
          </label>
          <button className="w-fit rounded-lg bg-accent px-4 py-2 text-accent-ink" type="submit">
            Save payment details
          </button>
        </form>
        {orders.length === 0 ? (
          <div className="mt-3 space-y-2 text-muted">
            <p>No orders yet.</p>
            <p>Invoice generation and PDF fulfillment export appear on each order after one is submitted.</p>
          </div>
        ) : (
          <ul className="mt-4 space-y-4">
            {orders.map((order) => (
              <li key={order.id} className="rounded-xl border border-line p-4">
                <p className="font-medium">
                  Order {order.id} · {order.company}
                </p>
                <p className="text-sm text-muted">
                  {order.contact_name}
                  {order.contact_email ? ` · ${order.contact_email}` : ""}
                  {order.contact_phone ? ` · ${order.contact_phone}` : ""}
                </p>
                <ul className="mt-2 text-sm">
                  {order.lines.map((line) => (
                    <li key={line.id}>
                      {line.quantity} × {line.product_name || "Untitled product"}
                    </li>
                  ))}
                </ul>
                <div className="mt-3 flex flex-wrap gap-3 text-sm">
                  <Link className="rounded-lg bg-accent px-3 py-2 text-accent-ink" href={`/admin/orders/${order.id}/invoice`}>
                    Generate invoice
                  </Link>
                  <a className="rounded-lg border border-line px-3 py-2" href={`/api/admin/orders/${order.id}/fulfillment`}>
                    Export PDF fulfillment form
                  </a>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
      ) : null}

      {tab === "access" ? (
        <AdminAccess accounts={accounts} send={send} setMessage={setMessage} onSetPrices={openPrices} />
      ) : null}

      {tab === "prices" ? (
        <AdminPrices products={products} accounts={accounts} customPrices={customPrices} onSelect={openPrices} leaveRef={leavePrices} />
      ) : null}

      {tab === "customers" ? (
        <section className="rounded-2xl border border-line bg-card p-5">
          <h2 className="text-xl font-semibold">Registered customers</h2>
          {customers.length === 0 ? (
            <p className="mt-3 text-muted">No registered customers yet. A customer is added when an order is placed.</p>
          ) : (
            <ul className="mt-4 space-y-3">
              {customers.map((customer) => (
                <li key={customer.id} className="rounded-xl border border-line p-4">
                  <p className="font-medium">{customer.company}</p>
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
