"use client";

import { Fragment, type KeyboardEvent, type RefObject, useEffect, useMemo, useState } from "react";
import { flushSync } from "react-dom";
import { useRouter, useSearchParams } from "next/navigation";
import type { AccessAccount } from "@/lib/access";
import type { Product } from "@/lib/types";
import { formatMoney, parsePriceCents, PRICE_HELP } from "@/lib/validate";
import { CustomerPicker, type CustomerOption } from "./customer-picker";
import { HiddenChip, HideToggle, hiddenTone, matchesVisibility, VisibilityFilterBar, type VisibilityFilter } from "./product-visibility";

type CustomPrice = {
  viewer_sub: string;
  product_id: number;
  price_cents: number;
};

// `base` is the saved price when the edit began. The server refuses the save if it has moved since.
type Draft = { text: string; base: number | null };

type Notice = { tone: "error" | "ok"; text: string };

const CATALOG: CustomerOption = { id: null, label: "Catalog prices (default for everyone)", detail: "" };

const secondaryButton = "btn btn-quiet btn-sm";
const rowButton = "btn btn-quiet !min-h-8 whitespace-nowrap !px-3 !py-1 !text-xs";

function optionFor(account: AccessAccount): CustomerOption {
  const email = account.contact_email || account.viewer_email;
  const label = account.company || account.contact_name || account.viewer_name || email || `Account ${account.id}`;
  const detail = [account.contact_name, email].filter((part) => part && part !== label).join(" · ");
  return { id: account.id, label, detail };
}

export function listCustomers(approved: AccessAccount[]): CustomerOption[] {
  const options = approved.map((account) => ({ ...optionFor(account), account }));
  const seen = new Map<string, number>();
  const key = (option: CustomerOption) => `${option.label}\n${option.detail}`.toLowerCase();
  for (const option of options) seen.set(key(option), (seen.get(key(option)) ?? 0) + 1);
  return options
    .map((option) => {
      if (seen.get(key(option)) === 1) return option;
      // Someone who registered again with a password has two accounts with the same details.
      const login = option.account.viewer_sub.startsWith("customer:") ? "password login" : "no password login";
      return { ...option, detail: [option.detail, `account ${option.id}, ${login}`].filter(Boolean).join(" · ") };
    })
    .map(({ id, label, detail }) => ({ id, label, detail }))
    .sort((a, b) => a.label.localeCompare(b.label) || a.detail.localeCompare(b.detail));
}

function money(cents: number | null): string {
  return cents === null ? "—" : `$${formatMoney(cents)}`;
}

function difference(cents: number, catalogCents: number | null): string {
  if (catalogCents === null) return "—";
  const change = cents - catalogCents;
  if (change === 0) return "Same as catalog";
  const sign = change > 0 ? "+" : "−";
  const amount = `${sign}$${formatMoney(Math.abs(change))}`;
  if (catalogCents === 0) return amount;
  return `${amount} (${sign}${Math.abs((change / catalogCents) * 100).toFixed(1)}%)`;
}

function countPrices(count: number): string {
  return `${count} ${count === 1 ? "price" : "prices"}`;
}

export function AdminPrices({
  products,
  accounts,
  customPrices,
  onSelect,
  leaveRef,
}: {
  products: Product[];
  accounts: AccessAccount[];
  customPrices: CustomPrice[];
  onSelect: (accountId: number | null) => void;
  leaveRef: RefObject<() => boolean>;
}) {
  const requested = useSearchParams().get("customer");
  const approved = useMemo(() => accounts.filter((account) => account.status === "approved"), [accounts]);
  const options = useMemo(() => [CATALOG, ...listCustomers(approved)], [approved]);
  const account = requested === null ? null : (approved.find((item) => String(item.id) === requested) ?? null);
  // Never fall back to the catalog for an unknown customer: edits there reach everyone.
  const missing = requested !== null && account === null;
  const selected = missing ? null : (options.find((option) => option.id === (account?.id ?? null)) ?? null);

  return (
    <section className="desk-panel">
      <h2 className="card-title">Prices</h2>
      <p className="mt-2 text-sm text-muted">
        Choose catalog prices or one customer, edit as many prices as you need, then save them together. Orders already placed keep their prices.
      </p>
      <div className="mt-5">
        <CustomerPicker
          options={options}
          selected={selected}
          onSelect={(id) => {
            if (id !== selected?.id) onSelect(id);
          }}
        />
        {selected?.detail ? <p className="mt-1 break-words text-sm text-muted">{selected.detail}</p> : null}
      </div>
      {selected ? (
        <PriceTable
          key={selected.id ?? "catalog"}
          products={products}
          account={account}
          customerName={selected.label}
          customPrices={customPrices}
          leaveRef={leaveRef}
        />
      ) : (
        <p className="notice notice-error mt-5">
          That customer is not approved, or no longer exists. Choose another customer, or approve the account in Access.
        </p>
      )}
    </section>
  );
}

function PriceTable({
  products,
  account,
  customerName,
  customPrices,
  leaveRef,
}: {
  products: Product[];
  account: AccessAccount | null;
  customerName: string;
  customPrices: CustomPrice[];
  leaveRef: RefObject<() => boolean>;
}) {
  const router = useRouter();
  const [drafts, setDrafts] = useState<Record<number, Draft>>({});
  const [rowErrors, setRowErrors] = useState<Record<number, string>>({});
  const [search, setSearch] = useState("");
  const [customOnly, setCustomOnly] = useState(false);
  const [visibility, setVisibility] = useState<VisibilityFilter>("all");
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  // Prices the server just reported. They stand in until the page's own data, `source`, is refreshed.
  const [latest, setLatest] = useState<{ source: Product[]; prices: Map<number, number | null> } | null>(null);

  const viewerSub = account?.viewer_sub ?? null;
  const overrides = useMemo(
    () =>
      new Map(customPrices.filter((price) => price.viewer_sub === viewerSub).map((price) => [price.product_id, price.price_cents])),
    [customPrices, viewerSub],
  );

  const rows = products.map((product) => {
    const loaded = account ? (overrides.get(product.id) ?? null) : product.price_cents;
    const reported = latest?.source === products ? latest.prices.get(product.id) : undefined;
    const saved = reported === undefined ? loaded : reported;
    const draft = drafts[product.id];
    const price = draft ? parsePriceCents(draft.text) : saved;
    const dirty = draft !== undefined && price !== saved;
    return {
      product,
      saved,
      price,
      dirty,
      text: draft ? draft.text : formatMoney(saved),
      conflict: dirty && draft.base !== saved,
    };
  });
  type Row = (typeof rows)[number];

  const dirtyRows = rows.filter((row) => row.dirty);
  const dirtyCount = dirtyRows.length;
  const customCount = account ? rows.filter((row) => row.saved !== null).length : 0;
  const needle = search.trim().toLowerCase();
  const visible = rows.filter((row) => {
    // A cleared custom price stays listed until it is saved.
    if (customOnly && row.saved === null && !row.dirty) return false;
    if (!matchesVisibility(row.product, visibility)) return false;
    return `${row.product.name ?? ""} ${row.product.sku ?? ""}`.toLowerCase().includes(needle);
  });
  const hiddenDirty = dirtyRows.filter((row) => !visible.includes(row)).length;

  const leaveQuestion = `You have ${dirtyCount} unsaved ${dirtyCount === 1 ? "price" : "prices"} in ${account ? customerName : "catalog prices"}. Leave without saving?`;

  useEffect(() => {
    leaveRef.current = () => {
      if (dirtyCount === 0) return true;
      if (!window.confirm(leaveQuestion)) return false;
      setDrafts({});
      return true;
    };
    return () => {
      leaveRef.current = () => true;
    };
  }, [leaveRef, dirtyCount, leaveQuestion]);

  const hasUnsaved = dirtyCount > 0;
  useEffect(() => {
    if (!hasUnsaved) return;
    let leaving = false;

    function onBeforeUnload(event: BeforeUnloadEvent) {
      if (!leaving) event.preventDefault();
    }
    function onLinkClick(event: MouseEvent) {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null;
      if (!link || link.target === "_blank") return;
      if (leaveRef.current()) {
        leaving = true;
      } else {
        event.preventDefault();
        event.stopPropagation();
      }
    }
    // Back cannot be cancelled, so a duplicate history entry absorbs the first press while we ask.
    function addGuardEntry() {
      if (!window.history.state?.unsavedPrices) window.history.pushState({ unsavedPrices: true }, "");
    }
    function onPopState() {
      if (leaving) return;
      if (leaveRef.current()) {
        leaving = true;
        window.history.back();
      } else {
        addGuardEntry();
      }
    }

    addGuardEntry();
    window.addEventListener("beforeunload", onBeforeUnload);
    window.addEventListener("popstate", onPopState);
    document.addEventListener("click", onLinkClick, true);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      window.removeEventListener("popstate", onPopState);
      document.removeEventListener("click", onLinkClick, true);
    };
  }, [hasUnsaved, leaveRef]);

  function forget<T>(current: Record<number, T>, id: number): Record<number, T> {
    const next = { ...current };
    delete next[id];
    return next;
  }

  function edit(row: Row, text: string) {
    const id = row.product.id;
    setNotice(null);
    setRowErrors((current) => forget(current, id));
    setDrafts((current) => ({ ...current, [id]: { text, base: current[id] ? current[id].base : row.saved } }));
  }

  function undo(row: Row) {
    setNotice(null);
    setRowErrors((current) => forget(current, row.product.id));
    setDrafts((current) => forget(current, row.product.id));
  }

  function keepMine(row: Row) {
    setNotice(null);
    setDrafts((current) => ({ ...current, [row.product.id]: { text: row.text, base: row.saved } }));
  }

  function tidy(row: Row) {
    if (!drafts[row.product.id] || row.price === "invalid") return;
    if (!row.dirty) {
      setDrafts((current) => forget(current, row.product.id));
      return;
    }
    const text = formatMoney(row.price);
    setDrafts((current) => ({ ...current, [row.product.id]: { ...current[row.product.id], text } }));
  }

  function focusPrice(id: number) {
    const input = document.getElementById(`price-${id}`) as HTMLInputElement | null;
    input?.focus();
    input?.select();
  }

  function reveal(id: number) {
    if (!visible.some((row) => row.product.id === id)) {
      flushSync(() => {
        setSearch("");
        setCustomOnly(false);
        setVisibility("all");
      });
    }
    focusPrice(id);
  }

  function onPriceKey(event: KeyboardEvent, index: number) {
    const down = event.key === "ArrowDown" || (event.key === "Enter" && !event.shiftKey);
    const up = event.key === "ArrowUp" || (event.key === "Enter" && event.shiftKey);
    if (!down && !up) return;
    event.preventDefault();
    const next = visible[index + (down ? 1 : -1)];
    if (next) focusPrice(next.product.id);
  }

  async function save() {
    if (saving || dirtyCount === 0) return;
    const invalid = dirtyRows.filter((row) => row.price === "invalid");
    if (invalid.length > 0) {
      setNotice({ tone: "error", text: `Fix ${countPrices(invalid.length)} first. Nothing was saved.` });
      reveal(invalid[0].product.id);
      return;
    }
    setSaving(true);
    setNotice(null);
    setRowErrors({});
    try {
      const response = await fetch("/api/admin/prices", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          viewerSub,
          changes: dirtyRows.map((row) => ({
            productId: row.product.id,
            price: row.text,
            expectedCents: drafts[row.product.id].base,
          })),
        }),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        error?: string;
        errors?: { productId: number; error: string }[];
        conflicts?: { productId: number; currentCents: number | null }[];
      };
      if (response.ok) {
        setLatest({ source: products, prices: new Map(dirtyRows.map((row) => [row.product.id, row.price as number | null])) });
        setDrafts({});
        setNotice({ tone: "ok", text: `Saved ${countPrices(dirtyCount)} ${account ? `for ${customerName}` : "in the catalog"}.` });
        router.refresh();
        return;
      }
      if (response.status === 403) {
        setNotice({
          tone: "error",
          text: "Your admin login has ended. Nothing was saved. Log in again in another browser tab, then save here.",
        });
        return;
      }
      if (payload.conflicts) {
        setLatest({ source: products, prices: new Map(payload.conflicts.map((row) => [row.productId, row.currentCents])) });
        setNotice({
          tone: "error",
          text: `${countPrices(payload.conflicts.length)} changed after you loaded this page. Nothing was saved. Choose which price to keep on each marked row, then save again.`,
        });
        reveal(payload.conflicts[0].productId);
        router.refresh();
        return;
      }
      if (payload.errors?.length) {
        setRowErrors(Object.fromEntries(payload.errors.map((row) => [row.productId, row.error])));
        reveal(payload.errors[0].productId);
      }
      setNotice({ tone: "error", text: payload.error || "The prices could not be saved. Your changes are still here." });
    } catch {
      setNotice({ tone: "error", text: "The server could not be reached. Your changes are still here, so try saving again." });
    } finally {
      setSaving(false);
    }
  }

  function noteFor(row: Row): { tone: "error" | "info"; text: string } | null {
    if (row.price === "invalid") return { tone: "error", text: PRICE_HELP };
    if (rowErrors[row.product.id]) return { tone: "error", text: rowErrors[row.product.id] };
    if (row.conflict) {
      const now = row.saved === null && account ? "the catalog price" : row.saved === null ? "blank" : money(row.saved);
      return { tone: "error", text: `This price was changed to ${now} after you loaded it.` };
    }
    if (row.price === 0) {
      return { tone: "info", text: account ? "Free for this customer." : "Free for every customer without a custom price." };
    }
    if (row.price === null && (!account || row.product.price_cents === null)) {
      return {
        tone: "info",
        text: row.product.hidden
          ? "No price. Hidden, so customers cannot order it. Show it once it has a price."
          : "No price. Orders for this product will show no amount.",
      };
    }
    return null;
  }

  const columns = account ? 8 : 5;

  return (
    <>
      <div className="mt-4 flex flex-wrap items-end gap-x-5 gap-y-3 text-sm">
        <label className="field w-full sm:w-72">
          Find a product
          <input
            className="input input-sm"
            type="search"
            placeholder="Name or SKU"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
        {account ? (
          <label className="flex items-center gap-2 py-2">
            <input className="size-4 accent-green-600" type="checkbox" checked={customOnly} onChange={(event) => setCustomOnly(event.target.checked)} />
            Custom only ({customCount})
          </label>
        ) : null}
        <VisibilityFilterBar products={products} value={visibility} onChange={setVisibility} />
      </div>
      <p className="mt-3 text-sm text-muted">
        {account
          ? "Leave the customer price blank to use the catalog price."
          : "These prices apply to every customer who has no custom price. Custom prices stay as they are."}
      </p>

      <table className="price-editor mt-4 block w-full text-left text-sm lg:table">
        <thead className="hidden lg:table-header-group">
          <tr className="border-b border-line text-muted">
            <th className="py-2 pl-2 pr-3 font-medium">Product</th>
            <th className="py-2 pr-3 font-medium">SKU</th>
            <th className="py-2 pr-3 font-medium">Unit</th>
            {account ? (
              <>
                <th className="py-2 pr-3 text-right font-medium">Catalog</th>
                <th className="py-2 pr-3 font-medium">Customer price</th>
                <th className="py-2 pr-5 text-right font-medium">Customer sees</th>
                <th className="py-2 pr-3 font-medium">Difference</th>
              </>
            ) : (
              <th className="py-2 pr-3 font-medium">Catalog price</th>
            )}
            <th className="py-2 pr-2">
              <span className="sr-only">Row actions</span>
            </th>
          </tr>
        </thead>
        <tbody className="block lg:table-row-group">
          {visible.map((row, index) => {
            const { product } = row;
            const name = product.name || "Untitled product";
            const note = noteFor(row);
            const noteId = `price-note-${product.id}`;
            const custom = account !== null && row.price !== null && row.price !== "invalid";
            const sees = row.price === "invalid" ? null : (row.price ?? product.price_cents);
            // Both buttons stay out of the tab order so Tab goes down the prices. Typing does the same work.
            const canReset = account !== null && row.saved !== null && row.text.trim() !== "";
            const canUndo = row.dirty && !row.conflict;
            const tint = row.dirty ? "bg-warn-soft" : "";
            const divider = note ? "" : "border-b border-line/70";
            const muted = hiddenTone(product);
            const shade = product.hidden && !row.dirty ? "bg-gray-50" : "";
            return (
              <Fragment key={product.id}>
                <tr
                  data-product={product.sku ?? product.id}
                  data-hidden={product.hidden || undefined}
                  className={`grid grid-cols-2 gap-x-3 sm:grid-cols-4 gap-y-2 px-2 py-3 lg:table-row ${tint} ${shade} ${divider}`}
                >
                  <td className="col-span-2 lg:py-1.5 lg:pl-2 lg:pr-3">
                    <span className={`mr-2 font-semibold text-heading ${muted}`}>{name}</span>
                    {product.hidden ? (
                      <span className="mr-1">
                        <HiddenChip product={product} />
                      </span>
                    ) : null}
                    {custom ? (
                      <span className="chip chip-approved mr-1 !px-2 !py-0.5 !text-[10px]">Custom</span>
                    ) : null}
                    {row.dirty ? (
                      <span className="chip chip-pending !px-2 !py-0.5 !text-[10px]">Unsaved</span>
                    ) : null}
                  </td>
                  <td className={`text-muted lg:whitespace-nowrap lg:py-1.5 lg:pr-3 ${muted}`}>
                    <span className="lg:hidden">SKU </span>
                    {product.sku || "—"}
                  </td>
                  <td className={`text-muted lg:py-1.5 lg:pr-3 ${muted}`}>
                    <span className="lg:hidden">Unit </span>
                    {product.unit || "—"}
                  </td>
                  {account ? (
                    <td className="num lg:py-1.5 lg:pr-3 lg:text-right">
                      <span className="block text-xs text-muted lg:hidden">Catalog</span>
                      {money(product.price_cents)}
                    </td>
                  ) : null}
                  <td className="lg:py-1.5 lg:pr-3">
                    <label className="block text-xs text-muted lg:hidden" htmlFor={`price-${product.id}`}>
                      {account ? "Customer price" : "Catalog price"}
                    </label>
                    <span className="flex items-center gap-1">
                      <span className="text-muted">$</span>
                      <input
                        id={`price-${product.id}`}
                        className={`input input-sm num !min-h-9 w-28 scroll-mb-32 text-right ${note?.tone === "error" ? "border-danger" : ""}`}
                        inputMode="decimal"
                        autoComplete="off"
                        enterKeyHint="next"
                        aria-label={`${account ? "Customer price" : "Catalog price"} for ${name}`}
                        aria-invalid={note?.tone === "error"}
                        aria-describedby={note ? noteId : undefined}
                        placeholder={account ? "Catalog" : "No price"}
                        readOnly={saving}
                        value={row.text}
                        onChange={(event) => edit(row, event.target.value)}
                        onFocus={(event) => event.target.select()}
                        onBlur={() => tidy(row)}
                        onKeyDown={(event) => onPriceKey(event, index)}
                      />
                    </span>
                  </td>
                  {account ? (
                    <>
                      <td className="font-medium num lg:py-1.5 lg:pr-5 lg:text-right">
                        <span className="block text-xs font-normal text-muted lg:hidden">Customer sees</span>
                        {money(sees)}
                      </td>
                      <td className="num lg:whitespace-nowrap lg:py-1.5 lg:pr-3">
                        <span className="block text-xs text-muted lg:hidden">Difference</span>
                        {custom && sees !== null ? difference(sees, product.price_cents) : <span className="text-muted">—</span>}
                      </td>
                    </>
                  ) : null}
                  <td className={`self-end lg:table-cell lg:py-1.5 lg:pr-2 lg:text-right ${account ? "col-span-2" : ""}`}>
                    <span className="inline-flex gap-1">
                      <HideToggle
                        product={product}
                        className={rowButton}
                        tabIndex={-1}
                        onError={(text) => setNotice({ tone: "error", text })}
                        onDone={(hidden) =>
                          setNotice({ tone: "ok", text: `${name} is ${hidden ? "hidden from every customer" : "shown to customers again"}.` })
                        }
                      />
                      {canReset ? (
                        <button className={rowButton} type="button" tabIndex={-1} disabled={saving} aria-label={`Use catalog price for ${name}`} onClick={() => edit(row, "")}>
                          Use catalog
                        </button>
                      ) : null}
                      {canUndo ? (
                        <button className={rowButton} type="button" tabIndex={-1} disabled={saving} aria-label={`Undo change to ${name}`} onClick={() => undo(row)}>
                          Undo
                        </button>
                      ) : null}
                    </span>
                  </td>
                </tr>
                {note ? (
                  <tr className={`block border-b border-line/70 px-2 pb-3 lg:table-row ${tint} ${shade}`}>
                    <td className="block lg:table-cell lg:pb-2 lg:pl-2" colSpan={columns}>
                      <span id={noteId} className={note.tone === "error" ? "text-danger" : "text-muted"}>
                        {note.text}
                      </span>
                      {row.conflict ? (
                        <span className="mt-2 flex flex-wrap gap-1.5">
                          {row.price === "invalid" ? null : (
                            <button className={rowButton} type="button" disabled={saving} onClick={() => keepMine(row)}>
                              Keep my {row.price === null ? "blank price" : money(row.price)}
                            </button>
                          )}
                          <button className={rowButton} type="button" disabled={saving} onClick={() => undo(row)}>
                            Use the changed price
                          </button>
                        </span>
                      ) : null}
                    </td>
                  </tr>
                ) : null}
              </Fragment>
            );
          })}
        </tbody>
      </table>
      {visible.length === 0 ? (
        <p className="mt-3 text-sm text-muted">
          {products.length === 0
            ? "No products yet. Add one in Products."
            : customOnly && customCount === 0
              ? "This customer has no custom prices."
              : visibility === "hidden" && !products.some((product) => product.hidden)
                ? "No hidden products."
                : "No product matches."}
        </p>
      ) : null}

      <div className="sticky bottom-0 z-10 -mx-5 -mb-5 mt-5 flex flex-wrap items-center justify-between gap-3 rounded-b-2xl border-t border-line bg-card px-5 py-3 text-sm sm:-mx-7 sm:-mb-7 sm:px-7">
        <div className="min-w-0 flex-1 basis-52" role="status">
          {notice ? <p className={notice.tone === "error" ? "text-danger" : "text-green-700"}>{notice.text}</p> : null}
          {dirtyCount > 0 ? (
            <p className="font-medium">
              {dirtyCount} unsaved {dirtyCount === 1 ? "change" : "changes"}
              {hiddenDirty > 0 ? `, ${hiddenDirty} hidden by the filter` : ""}
            </p>
          ) : notice ? null : (
            <p className="text-muted">No unsaved changes</p>
          )}
        </div>
        <div className="flex gap-2">
          <button
            className={secondaryButton}
            type="button"
            disabled={saving || dirtyCount === 0}
            onClick={() => {
              setDrafts({});
              setRowErrors({});
              setNotice(null);
              router.refresh();
            }}
          >
            Discard
          </button>
          <button
            className="btn btn-sm"
            type="button"
            disabled={saving || dirtyCount === 0}
            onClick={save}
          >
            {saving ? "Saving…" : dirtyCount > 0 ? `Save ${countPrices(dirtyCount)}` : "Save"}
          </button>
        </div>
      </div>
    </>
  );
}
