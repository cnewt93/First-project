"use client";

import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";

export type CustomerOption = {
  // null is the catalog itself.
  id: number | null;
  label: string;
  detail: string;
};

/** A dropdown that filters as you type, so one account is quick to find among hundreds. */
export function CustomerPicker({
  options,
  selected,
  onSelect,
}: {
  options: CustomerOption[];
  selected: CustomerOption | null;
  onSelect: (id: number | null) => void;
}) {
  const listId = useId();
  const listRef = useRef<HTMLUListElement>(null);
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [active, setActive] = useState(0);

  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = options.filter((option) => {
    const text = `${option.label} ${option.detail}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });

  useEffect(() => {
    if (open) listRef.current?.children[active]?.scrollIntoView({ block: "nearest" });
  }, [open, active]);

  function show() {
    if (open) return;
    setSearch("");
    setActive(Math.max(0, options.findIndex((option) => option.id === selected?.id)));
    setOpen(true);
  }

  function choose(option: CustomerOption | undefined) {
    if (!option) return;
    setOpen(false);
    onSelect(option.id);
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) return show();
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive(Math.min(Math.max(active + step, 0), Math.max(matches.length - 1, 0)));
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (open) choose(matches[active]);
      else show();
    } else if (event.key === "Escape") {
      setOpen(false);
    }
  }

  return (
    <div className="relative max-w-xl">
      <label className="grid gap-1 text-sm">
        Customer
        <input
          className="w-full rounded-lg border border-line bg-paper py-2 pl-3 pr-9"
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={open && matches[active] ? `${listId}-${active}` : undefined}
          autoComplete="off"
          spellCheck={false}
          placeholder={open ? "Type a company, contact or email" : "Choose a customer"}
          value={open ? search : (selected?.label ?? "")}
          onChange={(event) => {
            setOpen(true);
            setSearch(event.target.value);
            setActive(0);
          }}
          onClick={show}
          onBlur={() => setOpen(false)}
          onKeyDown={onKeyDown}
        />
      </label>
      <span aria-hidden="true" className="pointer-events-none absolute bottom-2.5 right-3 text-xs text-muted">
        ▼
      </span>
      <ul
        ref={listRef}
        id={listId}
        role="listbox"
        aria-label="Customers"
        hidden={!open}
        className="absolute inset-x-0 top-full z-20 mt-1 max-h-80 overflow-y-auto rounded-lg border border-line bg-card p-1 text-sm shadow-lg"
      >
        {matches.map((option, index) => (
          <li
            key={option.id ?? "catalog"}
            id={`${listId}-${index}`}
            role="option"
            aria-selected={option.id === selected?.id}
            className={`cursor-pointer rounded-md px-3 py-2 ${index === active ? "bg-paper" : ""}`}
            // Keeps focus in the input, whose blur would close the list before the click lands.
            onMouseDown={(event) => event.preventDefault()}
            onMouseMove={() => setActive(index)}
            onClick={() => choose(option)}
          >
            <span className={option.id === selected?.id ? "font-semibold" : "font-medium"}>{option.label}</span>
            {option.detail ? <span className="block break-words text-muted">{option.detail}</span> : null}
          </li>
        ))}
        {matches.length === 0 ? <li className="px-3 py-2 text-muted">No approved customer matches.</li> : null}
      </ul>
    </div>
  );
}
