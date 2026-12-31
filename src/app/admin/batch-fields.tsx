"use client";

import { useId, useState } from "react";
import {
  BATCHES_PER_LINE,
  BATCH_COLOR_MAX,
  BATCH_NUMBER_MAX,
  batchNumberProblem,
  colorLabel,
  normalizeBatchNumber,
} from "@/lib/batch-rules";
import type { Batch, Order, OrderLine } from "@/lib/types";

const inputClass = "input input-sm";
const quietButton = "btn btn-quiet btn-sm";

type Draft = { number: string; quantity: string; color: string };
export type BatchDrafts = Record<number, Draft[]>;

export function startDrafts(order: Order): BatchDrafts {
  return Object.fromEntries(
    order.lines.map((line) => [
      line.id,
      line.batches.length > 0
        ? line.batches.map((batch) => ({ number: batch.batch_number, quantity: String(batch.quantity), color: "" }))
        : [{ number: "", quantity: String(line.quantity), color: "" }],
    ]),
  );
}

function findBatch(batches: Batch[], productId: number | null, number: string): Batch | undefined {
  const wanted = normalizeBatchNumber(number);
  return batches.find((batch) => batch.product_id === productId && batch.batch_number === wanted);
}

// Rows without a batch number are left out, so batches stay optional.
export function readDrafts(order: Order, batches: Batch[], drafts: BatchDrafts): { lines: unknown[] } | { error: string } {
  const lines: unknown[] = [];
  for (const line of order.lines) {
    const name = line.product_name || "Untitled product";
    const entries = [];
    for (const draft of drafts[line.id] ?? []) {
      const number = normalizeBatchNumber(draft.number);
      if (number === "") {
        if (draft.color.trim() !== "") return { error: `Enter the batch number for ${name}, or clear its color.` };
        continue;
      }
      const problem = batchNumberProblem(number);
      if (problem) return { error: `${name}: ${problem}` };
      if (!/^[1-9]\d{0,6}$/.test(draft.quantity.trim())) return { error: `Enter a whole quantity for batch ${number}.` };
      const known = findBatch(batches, line.product_id, number)?.lid_crimp_color ?? null;
      entries.push({ number, quantity: Number(draft.quantity), color: known === null ? draft.color : null });
    }
    if (entries.length === 0 && line.batches.length === 0) continue;
    lines.push({
      lineId: line.id,
      entries,
      expected: line.batches.map((batch) => ({ number: batch.batch_number, quantity: batch.quantity })),
    });
  }
  return { lines };
}

export function BatchFields({
  order,
  batches,
  drafts,
  onChange,
}: {
  order: Order;
  batches: Batch[];
  drafts: BatchDrafts;
  onChange: (drafts: BatchDrafts) => void;
}) {
  const colors = [...new Set(batches.flatMap((batch) => batch.lid_crimp_color ?? []))].sort();
  const colorList = useId();
  return (
    <div className="grid gap-3">
      <datalist id={colorList}>
        {colors.map((color) => (
          <option key={color} value={color} />
        ))}
      </datalist>
      {order.lines.map((line) => (
        <LineFields
          key={line.id}
          line={line}
          batches={batches}
          colorList={colorList}
          rows={drafts[line.id] ?? []}
          onChange={(rows) => onChange({ ...drafts, [line.id]: rows })}
        />
      ))}
    </div>
  );
}

function LineFields({
  line,
  batches,
  colorList,
  rows,
  onChange,
}: {
  line: OrderLine;
  batches: Batch[];
  colorList: string;
  rows: Draft[];
  onChange: (rows: Draft[]) => void;
}) {
  const numberList = useId();
  const name = line.product_name || "Untitled product";
  const known = batches.filter((batch) => batch.product_id === line.product_id);
  const assigned = rows.reduce((sum, row) => sum + (row.number.trim() ? Number(row.quantity) || 0 : 0), 0);
  const claimed = rows.reduce((sum, row) => sum + (Number(row.quantity) || 0), 0);

  function edit(index: number, change: Partial<Draft>) {
    onChange(rows.map((row, at) => (at === index ? { ...row, ...change } : row)));
  }

  if (line.product_id === null) {
    return (
      <p className="text-muted">
        {line.quantity} × {name} is not linked to a catalog product, so it cannot have a batch number.
      </p>
    );
  }

  return (
    <fieldset className="@container min-w-0 rounded-[10px] border border-line bg-card p-4">
      <legend className="px-1 font-semibold text-heading">
        {line.quantity} × {name}
      </legend>
      <datalist id={numberList}>
        {known.map((batch) => (
          <option key={batch.id} value={batch.batch_number}>
            {colorLabel(batch.lid_crimp_color)}
          </option>
        ))}
      </datalist>
      <div className="grid gap-3">
        {rows.map((row, index) => {
          const match = findBatch(batches, line.product_id, row.number);
          const color = match?.lid_crimp_color ?? null;
          return (
            <div key={index} className="grid grid-cols-[1fr_5.5rem] gap-2 @xl:grid-cols-[1fr_5.5rem_1.3fr_auto] @xl:items-end">
              <label className="field">
                Batch number
                <input
                  className={`${inputClass} uppercase`}
                  list={numberList}
                  value={row.number}
                  onChange={(event) => edit(index, { number: event.target.value })}
                  maxLength={BATCH_NUMBER_MAX}
                  autoComplete="off"
                  spellCheck={false}
                />
              </label>
              <label className="field">
                Quantity
                <input className={inputClass} inputMode="numeric" value={row.quantity} onChange={(event) => edit(index, { quantity: event.target.value })} maxLength={7} />
              </label>
              <label className="field col-span-2 @xl:col-span-1">
                {color === null ? "Lid/crimp color" : "Lid/crimp color (known batch)"}
                <input
                  className={`${inputClass} read-only:bg-gray-100 read-only:text-muted`}
                  list={colorList}
                  value={color ?? row.color}
                  readOnly={color !== null}
                  onChange={(event) => edit(index, { color: event.target.value })}
                  maxLength={BATCH_COLOR_MAX}
                  autoComplete="off"
                />
              </label>
              {rows.length > 1 || row.number !== "" ? (
                <button
                  className={`${quietButton} w-fit`}
                  type="button"
                  aria-label={`Remove batch ${row.number || index + 1} from ${name}`}
                  onClick={() =>
                    onChange(rows.length > 1 ? rows.filter((_, at) => at !== index) : [{ number: "", quantity: String(line.quantity), color: "" }])
                  }
                >
                  Remove
                </button>
              ) : null}
            </div>
          );
        })}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        {rows.length < BATCHES_PER_LINE ? (
          <button
            className={quietButton}
            type="button"
            onClick={() => onChange([...rows, { number: "", quantity: String(Math.max(line.quantity - claimed, 0) || ""), color: "" }])}
          >
            Split across another batch
          </button>
        ) : null}
        <span className={assigned > line.quantity ? "text-danger" : "text-muted"} aria-live="polite">
          {assigned} of {line.quantity} have a batch{assigned > line.quantity ? ". That is more than was ordered." : ""}
        </span>
      </div>
    </fieldset>
  );
}

export function BatchesForm({
  order,
  batches,
  busy,
  onSave,
  onCancel,
}: {
  order: Order;
  batches: Batch[];
  busy: boolean;
  onSave: (body: unknown) => Promise<string | null>;
  onCancel: () => void;
}) {
  const [drafts, setDrafts] = useState(() => startDrafts(order));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  function editDrafts(next: BatchDrafts) {
    setDrafts(next);
    setError("");
  }

  return (
    <form
      className="mt-4 grid gap-4"
      onSubmit={async (event) => {
        event.preventDefault();
        const read = readDrafts(order, batches, drafts);
        if ("error" in read) return setError(read.error);
        if (read.lines.length === 0) return setError("Enter at least one batch number.");
        setError("");
        setPending(true);
        const problem = await onSave({ lines: read.lines });
        setPending(false);
        if (problem) setError(problem);
      }}
    >
      <BatchFields order={order} batches={batches} drafts={drafts} onChange={editDrafts} />
      {error ? <p className="text-danger" role="alert">{error}</p> : null}
      <div className="flex flex-wrap gap-2">
        <button className="btn btn-sm" type="submit" disabled={pending || busy}>
          {pending || busy ? "Saving…" : "Save batch numbers"}
        </button>
        <button className={quietButton} type="button" disabled={pending} onClick={onCancel}>
          Close without saving
        </button>
      </div>
    </form>
  );
}
