"use client";

import { type DragEvent, useEffect, useId, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { AccessAccount } from "@/lib/access";
import {
  COA_MAX_BYTES,
  COA_MAX_PER_PRODUCT,
  coaLabel,
  formatBytes,
  formatCoaDate,
  sortCoasNewestFirst,
  type AdminCoa,
  type CoaVisibility,
} from "@/lib/coa-format";
import type { AliasLists, InboxItem } from "@/lib/coa-inbox";
import type { Product } from "@/lib/types";
import { AdminCoaInbox } from "./admin-coa-inbox";
import { listCustomers } from "./admin-prices";
import { CustomerPicker, type CustomerOption } from "./customer-picker";

type Notice = { tone: "error" | "ok"; text: string };

type Details = {
  coaDate: string;
  lot: string;
  laboratory: string;
  visibility: CoaVisibility;
  accountIds: number[];
};

type Queued = Details & {
  key: string;
  file: File;
  state: "ready" | "uploading" | "failed" | "rejected";
  progress: number;
  error: string;
};

const input = "input input-sm";
const smallButton = "btn btn-quiet btn-sm";
const primaryButton = "btn btn-sm";
const radio = "size-4 accent-green-600";

let queueSerial = 0;

function hasFiles(event: DragEvent) {
  return Array.from(event.dataTransfer.types).includes("Files");
}

function looksLikePdf(file: File) {
  return file.type === "application/pdf" || /\.pdf$/i.test(file.name);
}

function accountLabel(account: AccessAccount | undefined, id: number): string {
  if (!account) return `Account ${id} (removed)`;
  const email = account.contact_email || account.viewer_email;
  const label = account.company || account.contact_name || account.viewer_name || email || `Account ${account.id}`;
  return account.status === "approved" ? label : `${label} (${account.status}, cannot see it)`;
}

function detailProblem(details: Details): string | null {
  if (!details.coaDate) return "Enter the COA date.";
  if (details.visibility === "selected" && details.accountIds.length === 0) {
    return "Choose at least one customer, or show it to all approved customers.";
  }
  return null;
}

type UploadOutcome = { error: string; final: boolean } | null;

function upload(productId: number, item: Queued, onProgress: (percent: number) => void): Promise<UploadOutcome> {
  const form = new FormData();
  form.append("productId", String(productId));
  form.append("coaDate", item.coaDate);
  form.append("lot", item.lot);
  form.append("laboratory", item.laboratory);
  form.append("visibility", item.visibility);
  form.append("accountIds", item.accountIds.join(","));
  form.append("file", item.file, item.file.name);
  return new Promise((resolve) => {
    const request = new XMLHttpRequest();
    request.open("POST", "/api/admin/coas");
    request.responseType = "json";
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(Math.round((event.loaded / event.total) * 100));
    };
    request.onload = () => {
      if (request.status >= 200 && request.status < 300) return resolve(null);
      const payload = request.response as { error?: string } | null;
      // The file itself was refused, so sending it again cannot help.
      const final = request.status === 413 || request.status === 415;
      if (request.status === 413) return resolve({ error: payload?.error || "Each COA must be a PDF of 10 MB or less.", final });
      resolve({ error: payload?.error || `The upload failed (error ${request.status}).`, final });
    };
    request.onerror = () =>
      resolve({ error: "The upload did not reach the server. Check the connection and try again.", final: false });
    request.send(form);
  });
}

function VisibilityField({
  value,
  accountIds,
  options,
  accountsById,
  onChange,
}: {
  value: CoaVisibility;
  accountIds: number[];
  options: CustomerOption[];
  accountsById: Map<number, AccessAccount>;
  onChange: (visibility: CoaVisibility, accountIds: number[]) => void;
}) {
  const name = useId();
  const remaining = options.filter((option) => option.id !== null && !accountIds.includes(option.id));
  return (
    <fieldset className="field gap-2 sm:col-span-3">
      <legend className="mb-1.5">Who can see it</legend>
      <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm font-normal text-ink">
        <label className="flex items-center gap-2">
          <input className={radio} type="radio" name={name} checked={value === "all"} onChange={() => onChange("all", accountIds)} />
          All approved customers
        </label>
        <label className="flex items-center gap-2">
          <input
            className={radio}
            type="radio"
            name={name}
            checked={value === "selected"}
            onChange={() => onChange("selected", accountIds)}
          />
          Specific customers
        </label>
      </div>
      {value === "selected" ? (
        <div className="grid gap-2 font-normal">
          {accountIds.length > 0 ? (
            <ul className="flex flex-wrap gap-2" aria-label="Chosen customers">
              {accountIds.map((id) => (
                <li key={id} className="flex items-center gap-1 rounded-full border border-green-200 bg-green-50 py-1 pl-3 pr-1 text-sm text-green-800">
                  <span>{accountLabel(accountsById.get(id), id)}</span>
                  <button
                    type="button"
                    className="grid size-6 place-items-center rounded-full text-green-700 hover:bg-green-100"
                    aria-label={`Remove ${accountLabel(accountsById.get(id), id)}`}
                    onClick={() => onChange("selected", accountIds.filter((other) => other !== id))}
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">No customers chosen yet.</p>
          )}
          {options.length === 0 ? (
            <p className="text-sm text-muted">There are no approved customers yet. Approve one in Access first.</p>
          ) : (
            <CustomerPicker
              options={remaining}
              selected={null}
              onSelect={(id) => {
                if (id !== null && !accountIds.includes(id)) onChange("selected", [...accountIds, id]);
              }}
            />
          )}
        </div>
      ) : null}
    </fieldset>
  );
}

function DetailFields({
  details,
  onChange,
  options,
  accountsById,
  disabled,
}: {
  details: Details;
  onChange: (next: Details) => void;
  options: CustomerOption[];
  accountsById: Map<number, AccessAccount>;
  disabled?: boolean;
}) {
  return (
    <fieldset className="grid gap-4 sm:grid-cols-3" disabled={disabled}>
      <label className="field">
        COA date (required)
        <input
          className={input}
          type="date"
          required
          value={details.coaDate}
          onChange={(event) => onChange({ ...details, coaDate: event.target.value })}
        />
      </label>
      <label className="field">
        Lot or batch (optional)
        <input
          className={input}
          maxLength={100}
          value={details.lot}
          onChange={(event) => onChange({ ...details, lot: event.target.value })}
        />
      </label>
      <label className="field">
        Laboratory (optional)
        <input
          className={input}
          maxLength={200}
          value={details.laboratory}
          onChange={(event) => onChange({ ...details, laboratory: event.target.value })}
        />
      </label>
      <VisibilityField
        value={details.visibility}
        accountIds={details.accountIds}
        options={options}
        accountsById={accountsById}
        onChange={(visibility, accountIds) => onChange({ ...details, visibility, accountIds })}
      />
    </fieldset>
  );
}

function ProductCoas({
  product,
  coas,
  queued,
  options,
  accountsById,
  onAddFiles,
  onQueueChange,
  onUploadAll,
  onNotice,
}: {
  product: Product;
  coas: AdminCoa[];
  queued: Queued[];
  options: CustomerOption[];
  accountsById: Map<number, AccessAccount>;
  onAddFiles: (files: File[]) => void;
  onQueueChange: (key: string, change: Partial<Queued> | null) => void;
  onUploadAll: (keys: string[]) => void;
  onNotice: (notice: Notice) => void;
}) {
  const router = useRouter();
  const fileInput = useRef<HTMLInputElement>(null);
  const depth = useRef(0);
  const [dragging, setDragging] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState<Details | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [rowError, setRowError] = useState("");
  const name = product.name || "Untitled product";
  const uploading = queued.some((item) => item.state === "uploading");
  const ready = queued.filter((item) => item.state === "ready" || item.state === "failed");
  const room = COA_MAX_PER_PRODUCT - coas.length;

  async function saveEdit(coa: AdminCoa) {
    if (!draft) return;
    const problem = detailProblem(draft);
    if (problem) return setRowError(problem);
    setBusy(coa.id);
    setRowError("");
    const response = await fetch(`/api/admin/coas/${coa.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(draft),
    }).catch(() => null);
    const payload = (await response?.json().catch(() => ({}))) as { error?: string } | undefined;
    setBusy(null);
    if (!response?.ok) return setRowError(payload?.error || "The COA could not be saved.");
    setEditing(null);
    setDraft(null);
    onNotice({ tone: "ok", text: `Saved ${coaLabel({ coa_date: draft.coaDate })} for ${name}.` });
    router.refresh();
  }

  async function remove(coa: AdminCoa) {
    const ok = window.confirm(
      `Delete ${coaLabel(coa)} (${coa.file_name}) from ${name}?\n\nCustomers will no longer see it. This cannot be undone.`,
    );
    if (!ok) return;
    setBusy(coa.id);
    setRowError("");
    const response = await fetch(`/api/admin/coas/${coa.id}`, { method: "DELETE" }).catch(() => null);
    setBusy(null);
    if (!response?.ok) {
      const payload = (await response?.json().catch(() => ({}))) as { error?: string } | undefined;
      return setRowError(payload?.error || "The COA could not be deleted.");
    }
    onNotice({ tone: "ok", text: `Deleted ${coaLabel(coa)} from ${name}.` });
    router.refresh();
  }

  return (
    <li
      className={`desk-item transition-colors ${dragging ? "!border-green-600 bg-green-50" : ""}`}
      data-dragging={dragging || undefined}
      data-testid={`coa-product-${product.id}`}
      onDragEnter={(event) => {
        if (!hasFiles(event)) return;
        event.preventDefault();
        depth.current += 1;
        setDragging(true);
      }}
      onDragOver={(event) => {
        if (!hasFiles(event)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
      }}
      onDragLeave={() => {
        depth.current = Math.max(0, depth.current - 1);
        if (depth.current === 0) setDragging(false);
      }}
      onDrop={(event) => {
        if (!hasFiles(event)) return;
        event.preventDefault();
        depth.current = 0;
        setDragging(false);
        onAddFiles(Array.from(event.dataTransfer.files));
      }}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-semibold text-heading">{name}</p>
          <p className="text-sm text-muted">
            {[product.sku, `${coas.length} ${coas.length === 1 ? "COA" : "COAs"}`].filter(Boolean).join(" · ")}
          </p>
        </div>
      </div>

      <div
        className={`mt-3 flex flex-wrap items-center justify-between gap-3 rounded-[10px] border-2 border-dashed px-4 py-3 text-sm transition-colors ${
          dragging ? "border-green-600 bg-white text-green-800" : "border-line-strong bg-gray-50 text-muted"
        }`}
      >
        <span className={dragging ? "font-semibold" : ""}>{dragging ? `Drop to add PDFs to ${name}` : "Drag COA PDFs here, or"}</span>
        <button
          type="button"
          className={smallButton}
          disabled={room <= 0}
          onClick={() => fileInput.current?.click()}
        >
          Choose PDFs
        </button>
        <input
          ref={fileInput}
          type="file"
          accept="application/pdf,.pdf"
          multiple
          hidden
          aria-label={`Choose COA PDFs for ${name}`}
          onChange={(event) => {
            onAddFiles(Array.from(event.target.files ?? []));
            event.target.value = "";
          }}
        />
        <span className="w-full text-xs">PDF only, up to 10 MB each, {COA_MAX_PER_PRODUCT} per product.</span>
      </div>

      {queued.length > 0 ? (
        <div className="mt-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-heading">Ready to upload</h3>
            {ready.length > 1 ? (
              <button
                type="button"
                className={primaryButton}
                disabled={uploading}
                onClick={() => onUploadAll(ready.map((item) => item.key))}
              >
                Upload all {ready.length}
              </button>
            ) : null}
          </div>
          <ul className="space-y-3">
            {queued.map((item) => (
              <li key={item.key} className="rounded-[10px] border border-line bg-gray-50 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span className="break-all font-medium text-heading">
                    {item.file.name} <span className="font-normal text-muted">· {formatBytes(item.file.size)}</span>
                  </span>
                  <span className="flex gap-2">
                    {item.state !== "rejected" ? (
                      <button
                        type="button"
                        className={primaryButton}
                        disabled={item.state === "uploading"}
                        onClick={() => onUploadAll([item.key])}
                      >
                        {item.state === "uploading" ? "Uploading…" : item.state === "failed" ? "Try again" : "Upload"}
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className={smallButton}
                      disabled={item.state === "uploading"}
                      onClick={() => onQueueChange(item.key, null)}
                    >
                      Remove
                    </button>
                  </span>
                </div>
                {item.state === "uploading" ? (
                  <div className="mt-2">
                    <div
                      className="h-2 overflow-hidden rounded-full bg-gray-200"
                      role="progressbar"
                      aria-label={`Uploading ${item.file.name}`}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={item.progress}
                    >
                      <div className="h-full rounded-full bg-green-600 transition-[width]" style={{ width: `${item.progress}%` }} />
                    </div>
                    <p className="mt-1 text-xs text-muted">
                      {item.progress < 100 ? `Uploading ${item.progress}%` : "Checking the PDF…"}
                    </p>
                  </div>
                ) : null}
                {item.error ? (
                  <p className="notice notice-error mt-3 !py-2" role="alert">
                    {item.error}
                  </p>
                ) : null}
                {item.state !== "rejected" ? (
                  <div className="mt-3">
                    <DetailFields
                      details={item}
                      options={options}
                      accountsById={accountsById}
                      disabled={item.state === "uploading"}
                      onChange={(next) => onQueueChange(item.key, { ...next, error: "" })}
                    />
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="mt-4">
        <h3 className="text-sm font-semibold text-heading">COAs on file</h3>
        {rowError ? (
          <p className="notice notice-error mt-2 !py-2" role="alert">
            {rowError}
          </p>
        ) : null}
        {coas.length === 0 ? <p className="mt-2 text-sm text-muted">No COAs yet.</p> : null}
        <ul className="mt-2 divide-y divide-line">
          {coas.map((coa) => (
            <li key={coa.id} className="py-3 text-sm">
              {editing === coa.id && draft ? (
                <div className="space-y-3">
                  <p className="font-medium text-heading">
                    Editing {coa.file_name} <span className="font-normal text-muted">· {formatBytes(coa.byte_size)}</span>
                  </p>
                  <DetailFields details={draft} onChange={setDraft} options={options} accountsById={accountsById} />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      className={primaryButton}
                      disabled={busy === coa.id}
                      onClick={() => saveEdit(coa)}
                    >
                      {busy === coa.id ? "Saving…" : "Save COA"}
                    </button>
                    <button
                      type="button"
                      className={smallButton}
                      onClick={() => {
                        setEditing(null);
                        setDraft(null);
                        setRowError("");
                      }}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold text-heading">{coaLabel(coa)}</p>
                    <p className="break-all text-muted">
                      {[
                        coa.lot ? `Lot ${coa.lot}` : "",
                        coa.laboratory ?? "",
                        `${coa.file_name} (${formatBytes(coa.byte_size)})`,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                    <p className="mt-1.5 text-muted">
                      {coa.visibility === "all" ? (
                        <span className="chip chip-approved">All approved customers</span>
                      ) : coa.account_ids.length === 0 ? (
                        <span className="chip chip-pending">Visible to no one: its customers were removed</span>
                      ) : (
                        `Visible only to ${coa.account_ids.map((id) => accountLabel(accountsById.get(id), id)).join(", ")}`
                      )}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <a className={smallButton} href={`/api/coas/${coa.id}`} target="_blank" rel="noopener noreferrer">
                      View
                    </a>
                    <button
                      type="button"
                      className={smallButton}
                      disabled={busy === coa.id}
                      onClick={() => {
                        setRowError("");
                        setEditing(coa.id);
                        setDraft({
                          coaDate: coa.coa_date,
                          lot: coa.lot ?? "",
                          laboratory: coa.laboratory ?? "",
                          visibility: coa.visibility,
                          accountIds: coa.account_ids,
                        });
                      }}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      className={`${smallButton} !text-danger`}
                      disabled={busy === coa.id}
                      onClick={() => remove(coa)}
                    >
                      {busy === coa.id ? "Deleting…" : "Delete"}
                    </button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      </div>
    </li>
  );
}

export function AdminCoas({
  products,
  accounts,
  coas,
  inbox,
  aliases,
}: {
  products: Product[];
  accounts: AccessAccount[];
  coas: AdminCoa[];
  inbox: InboxItem[];
  aliases: AliasLists;
}) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [queue, setQueue] = useState<Record<number, Queued[]>>({});
  const [notice, setNotice] = useState<Notice | null>(null);
  const queueRef = useRef(queue);
  queueRef.current = queue;

  const options = useMemo(() => listCustomers(accounts.filter((account) => account.status === "approved")), [accounts]);
  const accountsById = useMemo(() => new Map(accounts.map((account) => [account.id, account])), [accounts]);
  const coasByProduct = useMemo(() => {
    const map = new Map<number, AdminCoa[]>();
    for (const coa of coas) map.set(coa.product_id, [...(map.get(coa.product_id) ?? []), coa]);
    for (const [id, list] of map) map.set(id, sortCoasNewestFirst(list));
    return map;
  }, [coas]);

  // A file dropped beside a product would otherwise replace the admin page with the PDF.
  useEffect(() => {
    function keep(event: globalThis.DragEvent) {
      if (event.dataTransfer && Array.from(event.dataTransfer.types).includes("Files")) event.preventDefault();
    }
    window.addEventListener("dragover", keep);
    window.addEventListener("drop", keep);
    return () => {
      window.removeEventListener("dragover", keep);
      window.removeEventListener("drop", keep);
    };
  }, []);

  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = products.filter((product) => {
    const text = `${product.name ?? ""} ${product.sku ?? ""}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });
  const total = coas.length;

  function change(productId: number, key: string, update: Partial<Queued> | null) {
    setQueue((current) => {
      const list = current[productId] ?? [];
      const next = update === null ? list.filter((item) => item.key !== key) : list.map((item) => (item.key === key ? { ...item, ...update } : item));
      return { ...current, [productId]: next };
    });
  }

  function addFiles(product: Product, files: File[]) {
    if (files.length === 0) return;
    setNotice(null);
    const existing = coasByProduct.get(product.id)?.length ?? 0;
    const waiting = (queueRef.current[product.id] ?? []).filter((item) => item.state !== "rejected").length;
    let room = COA_MAX_PER_PRODUCT - existing - waiting;
    const added = files.map((file): Queued => {
      const base: Queued = {
        key: `q${(queueSerial += 1)}`,
        file,
        coaDate: "",
        lot: "",
        laboratory: "",
        visibility: "all",
        accountIds: [],
        state: "ready",
        progress: 0,
        error: "",
      };
      if (!looksLikePdf(file)) {
        return { ...base, state: "rejected", error: `${file.name} is not a PDF. Only PDF files can be uploaded as a COA.` };
      }
      if (file.size > COA_MAX_BYTES) {
        return {
          ...base,
          state: "rejected",
          error: `${file.name} is ${formatBytes(file.size)}. Each COA must be 10 MB or less.`,
        };
      }
      if (file.size === 0) return { ...base, state: "rejected", error: `${file.name} is empty.` };
      if (room <= 0) {
        return {
          ...base,
          state: "rejected",
          error: `${product.name || "This product"} already has the most COAs allowed (${COA_MAX_PER_PRODUCT}). Delete an older one first.`,
        };
      }
      room -= 1;
      return base;
    });
    setQueue((current) => ({ ...current, [product.id]: [...(current[product.id] ?? []), ...added] }));
  }

  async function uploadKeys(product: Product, keys: string[]) {
    setNotice(null);
    let uploaded = 0;
    for (const key of keys) {
      const item = (queueRef.current[product.id] ?? []).find((entry) => entry.key === key);
      if (!item || item.state === "uploading" || item.state === "rejected") continue;
      const problem = detailProblem(item);
      if (problem) {
        change(product.id, key, { state: "ready", error: problem });
        continue;
      }
      change(product.id, key, { state: "uploading", progress: 0, error: "" });
      const outcome = await upload(product.id, item, (progress) => change(product.id, key, { progress }));
      if (outcome) {
        change(product.id, key, { state: outcome.final ? "rejected" : "failed", error: outcome.error });
      } else {
        uploaded += 1;
        change(product.id, key, null);
        router.refresh();
      }
    }
    if (uploaded > 0) {
      setNotice({
        tone: "ok",
        text: `Uploaded ${uploaded} ${uploaded === 1 ? "COA" : "COAs"} to ${product.name || "the product"}.`,
      });
    }
  }

  return (
    <section className="desk-panel">
      <h2 className="card-title">Certificates of analysis</h2>
      <p className="mt-2 max-w-2xl text-sm text-muted">
        Drop a batch of COA PDFs, or a folder of them, into the inbox and the site reads each one and files it on its
        product for its customer. You can also drag COA PDFs onto a product below, give each one its COA date and decide
        who sees it. Customers see the COAs shown to them on that product in the catalog and in their account&apos;s COA
        library.
      </p>
      <AdminCoaInbox products={products} accounts={accounts} initialItems={inbox} initialAliases={aliases} />
      <h3 className="mt-8 text-sm font-semibold text-heading">COAs by product</h3>
      {notice ? (
        <p className={`desk-notice notice ${notice.tone === "error" ? "notice-error" : "notice-success"}`} role="status">
          {notice.text}
        </p>
      ) : null}
      <div className="mt-4 flex flex-wrap items-end justify-between gap-3">
        <label className="field w-full max-w-sm">
          Find a product
          <input
            className="input"
            type="search"
            placeholder="Name or SKU"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
        <p className="text-sm text-muted">
          {total} {total === 1 ? "COA" : "COAs"} on file · {formatCoaDateRange(coas)}
        </p>
      </div>
      {products.length === 0 ? <div className="empty-panel mt-5 text-muted">Add a product first, then upload its COAs here.</div> : null}
      {products.length > 0 && shown.length === 0 ? <p className="mt-4 text-muted">No product matches that search.</p> : null}
      <ul className="desk-list mt-5">
        {shown.map((product) => (
          <ProductCoas
            key={product.id}
            product={product}
            coas={coasByProduct.get(product.id) ?? []}
            queued={queue[product.id] ?? []}
            options={options}
            accountsById={accountsById}
            onAddFiles={(files) => addFiles(product, files)}
            onQueueChange={(key, update) => change(product.id, key, update)}
            onUploadAll={(keys) => uploadKeys(product, keys)}
            onNotice={setNotice}
          />
        ))}
      </ul>
    </section>
  );
}

function formatCoaDateRange(coas: AdminCoa[]): string {
  if (coas.length === 0) return "none yet";
  const dates = coas.map((coa) => coa.coa_date).sort();
  return `newest ${formatCoaDate(dates[dates.length - 1])}`;
}
