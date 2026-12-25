import { flag, formatValue, QUALITY_TEXT, type MetricDescriptor, type Region, type RegionTable } from "@lifeweave/domain";
import { useEffect, useId, useMemo, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import { Icon, type IconName } from "./icons.tsx";

export function Button({ main, icon, children, className = "", ...p }: { main?: boolean; icon?: IconName } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" className={`lw-btn ${main ? "main" : ""} ${className}`} {...p}>
      {icon && <Icon name={icon} />}
      {children}
    </button>
  );
}

export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLElement>(null);
  const id = useId();
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    ref.current?.focus({ preventScroll: true });
    return () => before?.focus?.({ preventScroll: true });
  }, [title]);
  return (
    <aside className="lw-sheet" ref={ref} tabIndex={-1} aria-labelledby={id} onKeyDown={(e) => e.key === "Escape" && onClose()} style={{ outline: "none" }}>
      <header>
        <h2 id={id}>{title}</h2>
        <button type="button" className="lw-icon" onClick={onClose} aria-label="Close">
          <Icon name="close" />
        </button>
      </header>
      <div className="body">{children}</div>
    </aside>
  );
}

export function Quality({ code }: { code: number }) {
  const q = QUALITY_TEXT[code] ?? QUALITY_TEXT[255];
  return (
    <span className="lw-quality" data-q={code} title={q.about}>
      {q.label}
    </span>
  );
}

export function Figure({ value, label, quality, wide }: { value: string; label: ReactNode; quality?: number; wide?: boolean }) {
  return (
    <div className="lw-figure">
      <div className={`n ${wide ? "wide" : ""}`}>{value}</div>
      <div className="l">{label}</div>
      {quality !== undefined && <Quality code={quality} />}
    </div>
  );
}

export const MetricFigure = ({ metric, value, quality, label }: { metric: MetricDescriptor; value: number; quality: number; label?: string }) => (
  <Figure value={formatValue(metric, value)} label={label ?? metric.name} quality={quality} />
);

/** Searchable country list (an ARIA combobox). */
export function CountryPicker({ table, value, onChange, label = "Country", up, id }: { table: RegionTable; value: string | null; onChange: (id: string | null) => void; label?: string; up?: boolean; id?: string }) {
  const auto = useId();
  const base = id ?? auto;
  const chosen = value ? table.at(table.index(value)) : null;
  const [text, setText] = useState(chosen?.name ?? "");
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  const all = useMemo(() => [...table.list].sort((a, b) => a.name.localeCompare(b.name)), [table]);
  const found: Region[] = useMemo(() => (text.trim() && text !== chosen?.name ? table.search(text, 30) : all), [table, text, all, chosen]);
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => setText(chosen?.name ?? ""), [chosen]);
  useEffect(() => {
    list.current?.children[at]?.scrollIntoView({ block: "nearest" });
  }, [at, open]);
  const choose = (r: Region) => {
    onChange(r.id);
    setText(r.name);
    setOpen(false);
  };
  return (
    <div className={`lw-field lw-combo ${up ? "combo-up" : ""}`}>
      <label htmlFor={base} style={{ display: "block", fontSize: 14, color: "var(--soft)", marginBottom: 5 }}>
        {label}
      </label>
      <input
        id={base} className="lw-input" role="combobox" autoComplete="off" spellCheck={false} placeholder="Start typing"
        aria-expanded={open} aria-controls={`${base}-list`} aria-autocomplete="list" aria-activedescendant={open && found[at] ? `${base}-${found[at].id}` : undefined}
        value={text}
        onFocus={(e) => (e.target.select(), setOpen(true), setAt(0))}
        onBlur={() => {
          setOpen(false);
          if (text !== chosen?.name) {
            const exact = text.trim() ? table.search(text, 1)[0] : undefined;
            if (exact) choose(exact);
            else setText(chosen?.name ?? "");
          }
        }}
        onChange={(e) => (setText(e.target.value), setOpen(true), setAt(0))}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") (e.preventDefault(), setOpen(true), setAt((i) => Math.min(found.length - 1, i + 1)));
          else if (e.key === "ArrowUp") (e.preventDefault(), setAt((i) => Math.max(0, i - 1)));
          else if (e.key === "Enter" && open && found[at]) (e.preventDefault(), choose(found[at]));
          else if (e.key === "Escape" && open) (e.stopPropagation(), setOpen(false));
        }}
      />
      {open && found.length > 0 && (
        <ul id={`${base}-list`} role="listbox" ref={list}>
          {found.map((r, i) => (
            <li key={r.id} id={`${base}-${r.id}`} role="option" aria-selected={i === at} onPointerDown={(e) => (e.preventDefault(), choose(r))} onPointerMove={() => setAt(i)}>
              <span aria-hidden="true">{flag(r.iso2)}</span>
              {r.name}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function YearField({ value, onChange, min, max, label = "Born in", error, id }: { value: string; onChange: (v: string) => void; min: number; max: number; label?: string; error?: string | null; id?: string }) {
  const auto = useId();
  const key = id ?? auto;
  return (
    <div className="lw-field">
      <label htmlFor={key} style={{ display: "block", fontSize: 14, color: "var(--soft)", marginBottom: 5 }}>
        {label}
      </label>
      <input id={key} className="lw-input" inputMode="numeric" pattern="[0-9]*" maxLength={4} placeholder="1999" value={value} aria-invalid={!!error} aria-describedby={error ? `${key}-e` : undefined} onChange={(e) => onChange(e.target.value.replace(/\D/g, ""))} />
      {error && (
        <div className="lw-error" id={`${key}-e`} role="alert">
          {error}
        </div>
      )}
      <span className="sr">{`Between ${min} and ${max}`}</span>
    </div>
  );
}

/** Checks a typed year; returns a message when it cannot be used. */
export function yearProblem(text: string, min: number, max: number): string | null {
  const y = Number(text);
  if (!text) return "Type a year";
  return y >= min && y <= max ? null : `Use a year from ${min} to ${max}`;
}

export function Dock({ items, active, onPick }: { items: { id: string; title: string; icon: IconName }[]; active: string | null; onPick: (id: string) => void }) {
  return (
    <nav className="lw-dock" aria-label="Lifeweave">
      {items.map((i) => (
        <button key={i.id} type="button" aria-pressed={active === i.id} onClick={() => onPick(i.id)}>
          <Icon name={i.icon} />
          {i.title}
        </button>
      ))}
    </nav>
  );
}
