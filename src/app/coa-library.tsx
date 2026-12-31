import { coaLabel, formatCoaDate, type CatalogCoa } from "@/lib/coa-format";

export type LibraryProduct = { id: number; name: string | null; sku: string | null };

/** The products a customer has COAs for, each with its certificates, newest first. */
export function coaLibrary(products: LibraryProduct[], coas: Record<number, CatalogCoa[]>) {
  return products
    .filter((product) => (coas[product.id]?.length ?? 0) > 0)
    .map((product) => ({ product, coas: coas[product.id] }));
}

export function CoaLibrary({ products, coas }: { products: LibraryProduct[]; coas: Record<number, CatalogCoa[]> }) {
  const entries = coaLibrary(products, coas);
  if (entries.length === 0) {
    return <p className="mt-2 text-muted">No certificates of analysis have been shared with you yet.</p>;
  }
  const total = entries.reduce((sum, entry) => sum + entry.coas.length, 0);
  return (
    <>
      <p className="mt-2 text-sm text-muted">
        {total} {total === 1 ? "certificate" : "certificates"} for {entries.length}{" "}
        {entries.length === 1 ? "product" : "products"}. Each opens as a PDF in a new tab.
      </p>
      <ul className="mt-4 divide-y divide-line">
        {entries.map(({ product, coas: list }) => {
          const name = product.name || "Untitled product";
          return (
            <li key={product.id} className="py-3">
              <p className="font-semibold text-heading">
                {name} {product.sku ? <span className="font-normal text-muted">· {product.sku}</span> : null}
              </p>
              <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1" aria-label={`Certificates of analysis for ${name}`}>
                {list.map((coa) => {
                  const detail = [coa.lot ? `Lot ${coa.lot}` : "", coa.laboratory ?? ""].filter(Boolean).join(" · ");
                  return (
                    <li key={coa.id} className="text-sm">
                      <a className="text-link" href={`/api/coas/${coa.id}`} target="_blank" rel="noopener noreferrer">
                        {coaLabel(coa)}
                      </a>
                      {detail ? <span className="text-muted"> · {detail}</span> : null}
                      <span className="sr-only"> dated {formatCoaDate(coa.coa_date)}</span>
                    </li>
                  );
                })}
              </ul>
            </li>
          );
        })}
      </ul>
    </>
  );
}
