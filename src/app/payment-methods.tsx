import type { PaymentMethods as Methods } from "@/lib/payment-methods";

export function PaymentMethods({ methods, level = 2 }: { methods: Methods; level?: 2 | 3 }) {
  const Heading = level === 2 ? "h2" : "h3";
  const Subheading = level === 2 ? "h3" : "h4";
  const { wire, crypto, additional } = methods;
  // Long wire details in half a page's width would be taller than a printed page.
  const wireLength = wire ? wire.rows.reduce((sum, row) => sum + row.value.length, 0) : 0;
  const columnsClass = wireLength > 700 ? "" : "@xl:grid-cols-2 print:grid-cols-2";
  const headingClass = "meta-label break-after-avoid";
  const blockClass = "break-inside-avoid rounded-[10px] border border-line bg-white p-4 sm:p-5";

  return (
    <div className="@container grid gap-6 text-sm">
      <section>
        <Heading className={headingClass}>{methods.title}</Heading>
        <div className={`mt-3 grid gap-4 ${columnsClass}`}>
          {wire ? (
            <div className={blockClass}>
              <Subheading className="text-base font-semibold text-heading">{wire.title}</Subheading>
              <dl className="mt-3 grid grid-cols-[6.75rem_minmax(0,1fr)] gap-x-3 gap-y-2">
                {wire.rows.map((row) => (
                  <div key={row.label} className="contents">
                    <dt className="text-muted">{row.label}</dt>
                    <dd className="whitespace-pre-wrap font-medium tabular-nums [overflow-wrap:anywhere]">
                      {row.value}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          ) : null}

          <div className={blockClass}>
            <Subheading className="text-base font-semibold text-heading">{crypto.title}</Subheading>
            <ul className="mt-3 flex flex-wrap gap-2">
              {crypto.currencies.map((currency) => (
                <li key={currency} className="rounded-full border border-green-200 bg-green-50 px-3 py-1 font-medium text-green-800">
                  {currency}
                </li>
              ))}
            </ul>
            <p className="mt-3">{crypto.walletNote}</p>
            {crypto.savings ? (
              <div className="mt-4 border-t border-line pt-3">
                <dl className="grid gap-1.5">
                  {crypto.savings.rows.map((row) => (
                    <div key={row.label} className="flex justify-between gap-4 last:font-semibold last:text-heading">
                      <dt>{row.label}</dt>
                      <dd className="num">{row.amount}</dd>
                    </div>
                  ))}
                </dl>
                <p className="mt-2 text-muted">{crypto.savings.note}</p>
              </div>
            ) : null}
          </div>
        </div>
      </section>

      {additional ? (
        <section>
          <Heading className={headingClass}>{additional.title}</Heading>
          <p className="mt-2 whitespace-pre-wrap [overflow-wrap:anywhere]">{additional.text}</p>
        </section>
      ) : null}
    </div>
  );
}
