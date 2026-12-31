"use client";

import { type DragEvent, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { AccessAccount } from "@/lib/access";
import { COA_MAX_BYTES, formatBytes } from "@/lib/coa-format";
import type { AliasLists, InboxItem } from "@/lib/coa-inbox";
import type { EmailFileResult } from "@/lib/coa-email";
import type { Product } from "@/lib/types";
import { listCustomers } from "./admin-prices";

type Dropped = { file: File; path: string | null };
type Outcome = { name: string; tone: "ok" | "held" | "skip" | "error"; text: string };
type EmailSetup = {
  configured: boolean;
  account: string | null;
  label: string;
  filedLabel: string;
  perRun: number;
  perCheck: number;
  status: { counts: Record<string, number>; lastChecked: string | null };
};

const emailTone: Record<EmailFileResult["outcome"], Outcome["tone"]> = {
  filed: "ok",
  held: "held",
  duplicate: "skip",
  skipped: "skip",
  failed: "error",
};

const smallButton = "btn btn-quiet btn-sm";
const input = "input input-sm";

function customerName(account: AccessAccount): string {
  return account.company || account.contact_name || account.viewer_name || account.contact_email || `Account ${account.id}`;
}

/** Every file in a drop, walking into folders and keeping each file's folder path. */
async function filesFromDrop(transfer: DataTransfer): Promise<Dropped[]> {
  const entries = Array.from(transfer.items)
    .map((item) => (typeof item.webkitGetAsEntry === "function" ? item.webkitGetAsEntry() : null))
    .filter((entry): entry is FileSystemEntry => entry !== null);
  if (entries.length === 0) return Array.from(transfer.files).map((file) => ({ file, path: null }));

  const out: Dropped[] = [];
  async function walk(entry: FileSystemEntry, folder: string): Promise<void> {
    if (entry.isFile) {
      const file = await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject));
      out.push({ file, path: folder ? `${folder}/${file.name}` : null });
    } else if (entry.isDirectory) {
      const reader = (entry as FileSystemDirectoryEntry).createReader();
      // readEntries returns results in batches; keep reading until it returns none.
      for (;;) {
        const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
        if (batch.length === 0) break;
        for (const child of batch) await walk(child, folder ? `${folder}/${entry.name}` : entry.name);
      }
    }
  }
  for (const entry of entries) await walk(entry, "");
  return out;
}

function uploadOne(dropped: Dropped): Promise<{ status: number; payload: Record<string, unknown> }> {
  const form = new FormData();
  form.append("file", dropped.file, dropped.file.name);
  if (dropped.path) form.append("path", dropped.path);
  return new Promise((resolve) => {
    const request = new XMLHttpRequest();
    request.open("POST", "/api/admin/coas/inbox");
    request.responseType = "json";
    request.onload = () => resolve({ status: request.status, payload: (request.response as Record<string, unknown>) ?? {} });
    request.onerror = () => resolve({ status: 0, payload: { error: "The upload did not reach the server." } });
    request.send(form);
  });
}

export function AdminCoaInbox({
  products,
  accounts,
  initialItems,
  initialAliases,
}: {
  products: Product[];
  accounts: AccessAccount[];
  initialItems: InboxItem[];
  initialAliases: AliasLists;
}) {
  const router = useRouter();
  const fileInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const depth = useRef(0);
  const [dragging, setDragging] = useState(false);
  const [items, setItems] = useState(initialItems);
  const [aliases, setAliases] = useState(initialAliases);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [outcomes, setOutcomes] = useState<Outcome[]>([]);
  const [notice, setNotice] = useState("");
  const [dropbox, setDropbox] = useState<{ configured: boolean; folders: { folder: string; vendor: string }[] } | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [email, setEmail] = useState<EmailSetup | null>(null);
  const [checking, setChecking] = useState(false);

  useEffect(() => setItems(initialItems), [initialItems]);
  useEffect(() => {
    fetch("/api/admin/coas/dropbox")
      .then((response) => (response.ok ? response.json() : null))
      .then((payload) => payload && setDropbox(payload))
      .catch(() => undefined);
    loadEmailSetup();
  }, []);

  function loadEmailSetup() {
    fetch("/api/admin/coas/email")
      .then((response) => (response.ok ? response.json() : null))
      .then((payload) => payload && setEmail(payload))
      .catch(() => undefined);
  }

  // Each call reads a few unprocessed emails; keep calling until none are left or this check's cap is reached.
  async function checkEmail() {
    if (!email) return;
    setChecking(true);
    setNotice("");
    setOutcomes([]);
    const total = { filed: 0, held: 0, duplicate: 0, skipped: 0, failed: 0, ignored: 0, messages: 0 };
    const results: Outcome[] = [];
    const notes: string[] = [];
    let remaining = 0;
    try {
      for (let round = 0; round * email.perRun < email.perCheck; round += 1) {
        const response = await fetch("/api/admin/coas/email", { method: "POST" }).catch(() => null);
        const payload = (await response?.json().catch(() => null)) as
          | ({ error?: string; remaining: number; notes: string[]; files: EmailFileResult[]; items: InboxItem[] } & typeof total)
          | null;
        if (!response?.ok || !payload) {
          setNotice(payload?.error || "Email could not be checked. Try again.");
          return;
        }
        for (const key of Object.keys(total) as (keyof typeof total)[]) total[key] += payload[key];
        results.push(
          ...payload.files.map((file) => ({ name: `${file.message} · ${file.file}`, tone: emailTone[file.outcome], text: file.detail })),
        );
        notes.push(...payload.notes);
        remaining = payload.remaining;
        setItems(payload.items);
        setOutcomes([...results]);
        setNotice(`Checking email: ${total.messages} read, ${remaining} left.`);
        if (remaining === 0 || payload.messages === 0) break;
      }
      setNotice(
        total.messages === 0
          ? `No new emails under "${email.label}".`
          : `Email check finished: ${total.messages} ${total.messages === 1 ? "email" : "emails"} read. ${total.filed} filed, ${total.held} waiting in the inbox, ${total.duplicate} already on file, ${total.skipped} skipped, ${total.failed} failed${total.ignored ? `, ${total.ignored} with no PDF` : ""}.${remaining ? ` ${remaining} more waiting; check again to read them.` : ""}${notes.length ? ` ${notes.slice(0, 5).join(" ")}` : ""}`,
      );
    } finally {
      setChecking(false);
      loadEmailSetup();
      router.refresh();
    }
  }

  // Each call reads a few new files; keep calling until Dropbox has nothing new.
  async function pullFromDropbox() {
    setSyncing(true);
    setNotice("");
    const total = { filed: 0, held: 0, duplicate: 0, skipped: 0, failed: 0 };
    const notes: string[] = [];
    try {
      for (let round = 0; round < 200; round += 1) {
        const response = await fetch("/api/admin/coas/dropbox", { method: "POST" }).catch(() => null);
        const payload = (await response?.json().catch(() => null)) as
          | { error?: string; filed: number; held: number; duplicate: number; skipped: number; failed: number; remaining: number; notes: string[]; items: InboxItem[] }
          | null;
        if (!response?.ok || !payload) {
          setNotice(payload?.error || "Dropbox could not be read. Try again.");
          return;
        }
        for (const key of ["filed", "held", "duplicate", "skipped", "failed"] as const) total[key] += payload[key];
        notes.push(...payload.notes);
        setItems(payload.items);
        setNotice(
          `Pulling from Dropbox: ${total.filed} filed, ${total.held} waiting in the inbox, ${total.duplicate} already on file, ${total.skipped} skipped, ${total.failed} failed. ${payload.remaining} left.`,
        );
        if (payload.remaining === 0) break;
      }
      setNotice(
        `Dropbox pull finished: ${total.filed} filed, ${total.held} waiting in the inbox, ${total.duplicate} already on file, ${total.skipped} skipped, ${total.failed} failed.${notes.length ? ` ${notes.slice(0, 5).join(" ")}` : ""}`,
      );
    } finally {
      setSyncing(false);
      router.refresh();
    }
  }

  const approved = accounts.filter((account) => account.status === "approved");
  const productName = (id: number | null) =>
    id === null ? null : products.find((product) => product.id === id)?.name || `Product ${id}`;
  const accountName = (id: number | null) => {
    const account = id === null ? undefined : accounts.find((item) => item.id === id);
    return account ? customerName(account) : null;
  };

  async function intake(dropped: Dropped[]) {
    const pdfs = dropped.filter(({ file }) => file.type === "application/pdf" || /\.pdf$/i.test(file.name));
    const skipped: Outcome[] = dropped
      .filter((entry) => !pdfs.includes(entry))
      .map(({ file }) => ({ name: file.name, tone: "skip", text: "not a PDF" }));
    if (pdfs.length === 0) {
      setOutcomes(skipped);
      return;
    }
    setNotice("");
    setOutcomes(skipped);
    setProgress({ done: 0, total: pdfs.length });
    const results: Outcome[] = [...skipped];
    // One at a time, so each file is read and matched before the next arrives.
    for (const [index, entry] of pdfs.entries()) {
      const label = entry.path ?? entry.file.name;
      if (entry.file.size > COA_MAX_BYTES) {
        results.push({ name: label, tone: "error", text: `${formatBytes(entry.file.size)} is over 10 MB` });
      } else {
        const { status, payload } = await uploadOne(entry);
        if (status === 201) {
          results.push({
            name: label,
            tone: "ok",
            text: payload.accountId
              ? `filed on ${productName(payload.productId as number)} for ${accountName(payload.accountId as number)}`
              : `filed on ${productName(payload.productId as number)}, not assigned to a customer yet`,
          });
        } else if (status === 202) {
          results.push({ name: label, tone: "held", text: "waiting in the inbox" });
        } else if (status === 409 && String(payload.error ?? "").includes("skipped")) {
          results.push({ name: label, tone: "skip", text: String(payload.error).replace(/^"[^"]*" was skipped: /, "") });
        } else {
          results.push({ name: label, tone: "error", text: String(payload.error ?? `error ${status}`) });
        }
      }
      setProgress({ done: index + 1, total: pdfs.length });
      setOutcomes([...results]);
    }
    setProgress(null);
    await reload();
  }

  async function reload() {
    const response = await fetch("/api/admin/coas/inbox").catch(() => null);
    const payload = (await response?.json().catch(() => null)) as { items?: InboxItem[] } | null;
    if (payload?.items) setItems(payload.items);
    router.refresh();
  }

  async function rematch() {
    setNotice("Reading the waiting COAs again…");
    const response = await fetch("/api/admin/coas/inbox", { method: "PATCH" }).catch(() => null);
    const payload = (await response?.json().catch(() => null)) as { filed?: number; items?: InboxItem[]; error?: string } | null;
    if (!response?.ok || !payload) return setNotice(payload?.error || "The COAs could not be read again.");
    setItems(payload.items ?? []);
    setNotice(payload.filed ? `Filed ${payload.filed} more ${payload.filed === 1 ? "COA" : "COAs"}.` : "No more COAs could be filed automatically.");
    router.refresh();
  }

  async function changeAlias(method: "POST" | "DELETE", body: Record<string, unknown>) {
    const response = await fetch("/api/admin/coas/aliases", {
      method,
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => null);
    const payload = (await response?.json().catch(() => null)) as (AliasLists & { error?: string }) | null;
    if (!response?.ok || !payload) {
      setNotice(payload?.error || "The match name could not be saved.");
      return false;
    }
    setAliases({ products: payload.products, customers: payload.customers });
    setNotice(method === "POST" ? "Match name saved. Use \"Read waiting COAs again\" to apply it." : "Match name removed.");
    return true;
  }

  return (
    <div className="mt-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-line bg-gray-50 px-4 py-3">
        <div className="text-sm">
          <p className="font-semibold text-heading">Vendor COAs in Dropbox</p>
          <p className="text-muted">
            {dropbox
              ? `Reads new PDFs from ${dropbox.folders.map((entry) => entry.folder.replace(/^\//, "")).join(", ")}. Each folder is that vendor's, and each COA is shown only to that vendor.`
              : "Checking the Dropbox connection…"}
          </p>
          {dropbox && !dropbox.configured ? (
            <p className="mt-1 text-muted">Dropbox is not connected yet. The three Dropbox secrets need to be added first.</p>
          ) : null}
        </div>
        <button type="button" className="btn btn-sm" disabled={!dropbox?.configured || syncing || progress !== null} onClick={pullFromDropbox}>
          {syncing ? "Pulling…" : "Pull new COAs from Dropbox"}
        </button>
      </div>
      <div
        className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-line bg-gray-50 px-4 py-3"
        data-testid="coa-email-import"
      >
        <div className="text-sm">
          <p className="font-semibold text-heading">Vendor COAs in email</p>
          <p className="text-muted">
            {email
              ? email.configured
                ? `Reads PDFs from emails under the Gmail label "${email.label}" in ${email.account}. Only that label is opened; each email read gets the "${email.filedLabel}" label and is never moved or deleted.`
                : `Email import is off. It reads the Gmail label "${email.label}" with GMAIL_USER and GMAIL_APP_PASSWORD, and needs both set.`
              : "Checking the email setup…"}
          </p>
          {email?.configured ? (
            <p className="mt-1 text-muted">
              {email.status.lastChecked
                ? `${Object.values(email.status.counts).reduce((a, b) => a + b, 0)} emails read so far, last on ${new Date(email.status.lastChecked).toLocaleString()}.`
                : "No emails read yet."}{" "}
              Up to {email.perCheck} emails per check.
            </p>
          ) : null}
        </div>
        <button
          type="button"
          className="btn btn-sm"
          disabled={!email?.configured || checking || syncing || progress !== null}
          onClick={checkEmail}
        >
          {checking ? "Checking…" : "Check email for COAs"}
        </button>
      </div>
      <div
        className={`rounded-[10px] border-2 border-dashed px-5 py-6 text-center transition-colors ${
          dragging ? "border-green-600 bg-green-50" : "border-line-strong bg-gray-50"
        }`}
        data-testid="coa-inbox-drop"
        onDragEnter={(event: DragEvent) => {
          if (!Array.from(event.dataTransfer.types).includes("Files")) return;
          event.preventDefault();
          depth.current += 1;
          setDragging(true);
        }}
        onDragOver={(event: DragEvent) => {
          if (!Array.from(event.dataTransfer.types).includes("Files")) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = "copy";
        }}
        onDragLeave={() => {
          depth.current = Math.max(0, depth.current - 1);
          if (depth.current === 0) setDragging(false);
        }}
        onDrop={(event: DragEvent) => {
          event.preventDefault();
          depth.current = 0;
          setDragging(false);
          void filesFromDrop(event.dataTransfer).then(intake);
        }}
      >
        <p className="font-semibold text-heading">{dragging ? "Drop to read these COAs" : "Drop COA PDFs or a whole folder here"}</p>
        <p className="mx-auto mt-1 max-w-xl text-sm text-muted">
          Each PDF is read and matched to its product and customer by the names in the file, its folder and its text. A
          certain match is filed straight away and shown only to that customer. Anything else waits below for you.
        </p>
        <div className="mt-3 flex flex-wrap justify-center gap-2">
          <button type="button" className="btn btn-sm" disabled={progress !== null} onClick={() => fileInput.current?.click()}>
            Choose PDFs
          </button>
          <button type="button" className={smallButton} disabled={progress !== null} onClick={() => folderInput.current?.click()}>
            Choose a folder
          </button>
        </div>
        <input
          ref={fileInput}
          type="file"
          accept="application/pdf,.pdf"
          multiple
          hidden
          aria-label="Choose COA PDFs for the inbox"
          onChange={(event) => {
            void intake(Array.from(event.target.files ?? []).map((file) => ({ file, path: null })));
            event.target.value = "";
          }}
        />
        <input
          ref={(element) => {
            folderInput.current = element;
            element?.setAttribute("webkitdirectory", "");
          }}
          type="file"
          multiple
          hidden
          aria-label="Choose a folder of COA PDFs"
          onChange={(event) => {
            void intake(
              Array.from(event.target.files ?? []).map((file) => ({
                file,
                path: file.webkitRelativePath || null,
              })),
            );
            event.target.value = "";
          }}
        />
      </div>

      {progress ? (
        <p className="mt-3 text-sm text-muted" role="status">
          Reading {Math.min(progress.done + 1, progress.total)} of {progress.total}…
        </p>
      ) : null}

      {outcomes.length > 0 ? (
        <ul className="mt-3 space-y-1 text-sm" aria-label="Results of the last drop or email check">
          {outcomes.map((outcome, index) => (
            <li key={`${outcome.name}-${index}`} className="flex flex-wrap gap-x-2">
              <span
                className={`chip ${outcome.tone === "ok" ? "chip-approved" : outcome.tone === "held" ? "chip-pending" : outcome.tone === "error" ? "chip-denied" : ""}`}
              >
                {outcome.tone === "ok" ? "Filed" : outcome.tone === "held" ? "Inbox" : outcome.tone === "skip" ? "Skipped" : "Failed"}
              </span>
              <span className="break-all text-heading">{outcome.name}</span>
              <span className="text-muted">{outcome.text}</span>
            </li>
          ))}
        </ul>
      ) : null}

      {notice ? (
        <p className="notice mt-3 !py-2" role="status">
          {notice}
        </p>
      ) : null}

      <div className="mt-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-heading">
            Waiting in the inbox {items.length > 0 ? <span className="font-normal text-muted">· {items.length}</span> : null}
          </h3>
          {items.length > 0 ? (
            <button type="button" className={smallButton} onClick={rematch}>
              Read waiting COAs again
            </button>
          ) : null}
        </div>
        {items.length === 0 ? (
          <p className="mt-2 text-sm text-muted">Nothing is waiting.</p>
        ) : (
          <ul className="mt-2 space-y-3">
            {items.map((item) => (
              <InboxRow
                key={item.id}
                item={item}
                products={products}
                customers={listCustomers(approved)}
                onDone={async (text) => {
                  setNotice(text);
                  await reload();
                }}
              />
            ))}
          </ul>
        )}
      </div>

      <MatchNames products={products} accounts={approved} aliases={aliases} onChange={changeAlias} />
    </div>
  );
}

function InboxRow({
  item,
  products,
  customers,
  onDone,
}: {
  item: InboxItem;
  products: Product[];
  customers: { id: number | null; label: string; detail: string }[];
  onDone: (text: string) => Promise<void>;
}) {
  const [productId, setProductId] = useState(item.product_id ? String(item.product_id) : "");
  const [accountId, setAccountId] = useState(item.account_id ? String(item.account_id) : "");
  const [coaDate, setCoaDate] = useState(item.coa_date ?? "");
  const [lot, setLot] = useState(item.lot ?? "");
  const [laboratory, setLaboratory] = useState(item.laboratory ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    setProductId(item.product_id ? String(item.product_id) : "");
    setAccountId(item.account_id ? String(item.account_id) : "");
    setCoaDate(item.coa_date ?? "");
    setLot(item.lot ?? "");
    setLaboratory(item.laboratory ?? "");
  }, [item]);

  async function file() {
    setBusy(true);
    setError("");
    const response = await fetch(`/api/admin/coas/inbox/${item.id}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ productId, accountId, coaDate, lot, laboratory }),
    }).catch(() => null);
    const payload = (await response?.json().catch(() => ({}))) as { error?: string } | undefined;
    setBusy(false);
    if (!response?.ok) return setError(payload?.error || "The COA could not be filed.");
    await onDone(`Filed ${item.file_name}.`);
  }

  async function discard() {
    if (!window.confirm(`Discard ${item.file_name}? It will not be filed.`)) return;
    setBusy(true);
    const response = await fetch(`/api/admin/coas/inbox/${item.id}`, { method: "DELETE" }).catch(() => null);
    setBusy(false);
    if (!response?.ok) return setError("The COA could not be discarded.");
    await onDone(`Discarded ${item.file_name}.`);
  }

  return (
    <li className="rounded-[10px] border border-line bg-gray-50 p-4 text-sm" data-testid={`coa-inbox-${item.id}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="break-all font-medium text-heading">
            {item.source_path ?? item.file_name} <span className="font-normal text-muted">· {formatBytes(item.byte_size)}</span>
          </p>
          <ul className="mt-1 list-disc pl-5 text-muted">
            {item.reasons.map((reason) => (
              <li key={reason}>{reason}</li>
            ))}
          </ul>
          {item.excerpt ? <p className="mt-2 line-clamp-2 text-xs text-muted">Read: {item.excerpt}</p> : null}
        </div>
        <a className={smallButton} href={`/api/admin/coas/inbox/${item.id}`} target="_blank" rel="noopener noreferrer">
          View PDF
        </a>
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-3">
        <label className="field">
          Product
          <select className={input} value={productId} onChange={(event) => setProductId(event.target.value)}>
            <option value="">Choose a product</option>
            {products.map((product) => (
              <option key={product.id} value={product.id}>
                {[product.name || "Untitled product", product.sku].filter(Boolean).join(" · ")}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          Customer
          <select className={input} value={accountId} onChange={(event) => setAccountId(event.target.value)}>
            <option value="">Assign later (shown to no one yet)</option>
            {customers.map((customer) => (
              <option key={customer.id} value={customer.id ?? ""}>
                {customer.label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          COA date
          <input className={input} type="date" value={coaDate} onChange={(event) => setCoaDate(event.target.value)} />
        </label>
        <label className="field">
          Lot or batch
          <input className={input} maxLength={100} value={lot} onChange={(event) => setLot(event.target.value)} />
        </label>
        <label className="field">
          Laboratory
          <input className={input} maxLength={200} value={laboratory} onChange={(event) => setLaboratory(event.target.value)} />
        </label>
      </div>
      {error ? (
        <p className="notice notice-error mt-3 !py-2" role="alert">
          {error}
        </p>
      ) : null}
      <div className="mt-3 flex gap-2">
        <button type="button" className="btn btn-sm" disabled={busy || !productId || !coaDate} onClick={file}>
          {busy ? "Saving…" : "File COA"}
        </button>
        <button type="button" className={`${smallButton} !text-danger`} disabled={busy} onClick={discard}>
          Discard
        </button>
      </div>
    </li>
  );
}

function MatchNames({
  products,
  accounts,
  aliases,
  onChange,
}: {
  products: Product[];
  accounts: AccessAccount[];
  aliases: AliasLists;
  onChange: (method: "POST" | "DELETE", body: Record<string, unknown>) => Promise<boolean>;
}) {
  const [kind, setKind] = useState<"product" | "customer">("product");
  const [targetId, setTargetId] = useState("");
  const [alias, setAlias] = useState("");
  const nameOfProduct = (id: number) => products.find((product) => product.id === id)?.name || `Product ${id}`;
  const nameOfAccount = (id: number) => {
    const account = accounts.find((item) => item.id === id);
    return account ? customerName(account) : `Account ${id}`;
  };
  const rows = [
    ...aliases.products.map((entry) => ({ key: `p${entry.product_id}-${entry.alias}`, label: nameOfProduct(entry.product_id), alias: entry.alias, body: { productId: entry.product_id, alias: entry.alias } })),
    ...aliases.customers.map((entry) => ({ key: `c${entry.account_id}-${entry.alias}`, label: nameOfAccount(entry.account_id), alias: entry.alias, body: { accountId: entry.account_id, alias: entry.alias } })),
  ];

  return (
    <details className="mt-6 rounded-[10px] border border-line p-4">
      <summary className="cursor-pointer text-sm font-semibold text-heading">Match names ({rows.length})</summary>
      <p className="mt-2 text-sm text-muted">
        Products are matched by name and SKU, and customers by company and contact name. Add any other name a COA uses,
        such as a supplier&apos;s code for a product or a shortened company name.
      </p>
      <p className="mt-2 text-sm text-muted">
        Built in: Retatrutide, 3G-RT and ORB-R (in any spacing, case or hyphenation) all name the ORB-R line, and the
        COA&apos;s strength in mg picks the product, so &quot;3G-RT 36mg&quot; files to R40. A COA with no strength, or
        a strength the catalog lacks, waits here.
      </p>
      <form
        className="mt-3 grid gap-3 sm:grid-cols-[140px_1fr_1fr_auto]"
        onSubmit={async (event) => {
          event.preventDefault();
          if (!targetId || !alias.trim()) return;
          const body = kind === "product" ? { productId: targetId, alias } : { accountId: targetId, alias };
          if (await onChange("POST", body)) setAlias("");
        }}
      >
        <label className="field">
          For
          <select
            className={input}
            value={kind}
            onChange={(event) => {
              setKind(event.target.value as "product" | "customer");
              setTargetId("");
            }}
          >
            <option value="product">Product</option>
            <option value="customer">Customer</option>
          </select>
        </label>
        <label className="field">
          {kind === "product" ? "Product" : "Customer"}
          <select className={input} value={targetId} onChange={(event) => setTargetId(event.target.value)}>
            <option value="">Choose</option>
            {kind === "product"
              ? products.map((product) => (
                  <option key={product.id} value={product.id}>
                    {product.name || "Untitled product"}
                  </option>
                ))
              : accounts.map((account) => (
                  <option key={account.id} value={account.id}>
                    {customerName(account)}
                  </option>
                ))}
          </select>
        </label>
        <label className="field">
          Also called
          <input className={input} maxLength={100} value={alias} onChange={(event) => setAlias(event.target.value)} />
        </label>
        <button type="submit" className="btn btn-sm self-end" disabled={!targetId || alias.trim().length < 3}>
          Add
        </button>
      </form>
      {rows.length > 0 ? (
        <ul className="mt-3 flex flex-wrap gap-2">
          {rows.map((row) => (
            <li key={row.key} className="flex items-center gap-1 rounded-full border border-line bg-gray-50 py-1 pl-3 pr-1 text-sm">
              <span>
                {row.label}: <span className="font-medium">{row.alias}</span>
              </span>
              <button
                type="button"
                className="grid size-6 place-items-center rounded-full hover:bg-gray-200"
                aria-label={`Remove match name ${row.alias}`}
                onClick={() => onChange("DELETE", row.body)}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </details>
  );
}
