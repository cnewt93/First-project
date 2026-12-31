"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { Product } from "@/lib/types";

export type VisibilityFilter = "all" | "visible" | "hidden";

export function matchesVisibility(product: Pick<Product, "hidden">, filter: VisibilityFilter): boolean {
  return filter === "all" || (filter === "hidden") === product.hidden;
}

/** Tailwind classes that mute a hidden product's row. */
export function hiddenTone(product: Pick<Product, "hidden">): string {
  return product.hidden ? "opacity-60" : "";
}

export function VisibilityFilterBar({
  products,
  value,
  onChange,
}: {
  products: Pick<Product, "hidden">[];
  value: VisibilityFilter;
  onChange: (next: VisibilityFilter) => void;
}) {
  const hidden = products.filter((product) => product.hidden).length;
  const options: [VisibilityFilter, string][] = [
    ["all", `All (${products.length})`],
    ["visible", `Visible (${products.length - hidden})`],
    ["hidden", `Hidden (${hidden})`],
  ];
  return (
    <div className="tab-bar" role="group" aria-label="Show products">
      {options.map(([id, label]) => (
        <button key={id} className="tab !min-h-8 !px-4 !py-1" type="button" aria-pressed={value === id} onClick={() => onChange(id)}>
          {label}
        </button>
      ))}
    </div>
  );
}

export function HiddenChip({ product }: { product: Pick<Product, "hidden"> }) {
  if (!product.hidden) return null;
  return (
    <span className="chip chip-pending !px-2 !py-0.5 !text-[10px]" title="Customers do not see or order this product">
      Hidden
    </span>
  );
}

/** Hides the product from every customer, or shows it again. */
export function HideToggle({
  product,
  className,
  tabIndex,
  onError,
  onDone,
}: {
  product: Pick<Product, "id" | "name" | "hidden">;
  className: string;
  tabIndex?: number;
  onError: (message: string) => void;
  onDone?: (hidden: boolean) => void;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const name = product.name || "Untitled product";
  const next = !product.hidden;

  async function toggle() {
    setPending(true);
    try {
      const response = await fetch(`/api/admin/products/${product.id}/hidden`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ hidden: next }),
      });
      const payload = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        onError(payload.error || `${name} could not be ${next ? "hidden" : "shown"}.`);
        return;
      }
      onDone?.(next);
      router.refresh();
    } catch {
      onError("The server could not be reached. Try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <button
      className={className}
      type="button"
      tabIndex={tabIndex}
      disabled={pending}
      aria-label={`${next ? "Hide" : "Show"} ${name}`}
      title={next ? "Hide from every customer's catalog and order form" : "Show in the catalog again"}
      onClick={toggle}
    >
      {pending ? (next ? "Hiding…" : "Showing…") : next ? "Hide" : "Show"}
    </button>
  );
}
