import { coaLabel, type CatalogCoa } from "@/lib/coa-format";

/** The certificates of analysis this viewer may open for one product, newest first. */
export function CatalogCoas({ coas, productName }: { coas: CatalogCoa[] | undefined; productName: string }) {
  if (!coas || coas.length === 0) return null;
  return (
    <ul className="mt-2 flex flex-col gap-1" aria-label={`Certificates of analysis for ${productName}`}>
      {coas.map((coa) => {
        const detail = [coa.lot ? `Lot ${coa.lot}` : "", coa.laboratory ?? ""].filter(Boolean).join(" · ");
        return (
          <li key={coa.id}>
            <a
              className="text-link whitespace-nowrap text-sm"
              href={`/api/coas/${coa.id}`}
              target="_blank"
              rel="noopener noreferrer"
              title={`Open the certificate of analysis PDF in a new tab${detail ? ` (${detail})` : ""}`}
            >
              {coaLabel(coa)}
            </a>
            {detail ? <span className="block text-xs text-muted sm:ml-2 sm:inline">{detail}</span> : null}
          </li>
        );
      })}
    </ul>
  );
}
