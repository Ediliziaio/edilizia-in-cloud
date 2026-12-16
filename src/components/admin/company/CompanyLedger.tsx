import { useState, type ReactNode } from "react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { UniformSelect } from "@/components/ui/uniform-select";
import "./company-ledger.css";

export function CompanyLedger({
  title,
  columns,
  rows,
  filters,
  action,
  loading,
  error,
  hint,
}: {
  title: string;
  columns: string[];
  rows: {
    id: string;
    values: string[];
    open: () => void;
    extra?: string;
    date: string | null;
    opened?: string;
  }[];
  filters: number[];
  action: ReactNode | ((ids: string[]) => ReactNode);
  loading: boolean;
  error: string;
  hint?: string;
}) {
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<Record<number, string>>({});
  const [order, setOrder] = useState({ index: -1, desc: true });
  const [page, setPage] = useState(0);
  const items = rows.filter(
    (r) =>
      Object.entries(selected).every(
        ([i, v]) => !v || r.values[Number(i)] === v,
      ) &&
      [...r.values, r.extra, r.id]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const index = order.index < 0 ? columns.length - 1 : order.index;
  items.sort((a, b) => {
    const opened = index === columns.length - 2 && a.opened !== undefined;
    const date = index === columns.length - 1 || opened;
    const left = opened ? a.opened : date ? a.date : a.values[index],
      right = opened ? b.opened : date ? b.date : b.values[index];
    if (!left || !right) return Number(!left) - Number(!right);
    return (
      (order.desc ? -1 : 1) *
      (date
        ? Date.parse(left) - Date.parse(right)
        : left.localeCompare(right, "it", { numeric: true }))
    );
  });
  const start =
    Math.min(page, Math.max(0, Math.ceil(items.length / 25) - 1)) * 25;
  return (
    <section className="company-ledger">
      <header>
        <h3>
          {title} <span>{items.length}</span>
        </h3>
        {typeof action === "function" ? action(items.map((r) => r.id)) : action}
      </header>
      {hint && <p>{hint}</p>}
      <div className="ledger-filters">
        <Input
          aria-label={"Cerca in " + title}
          placeholder={"Cerca in " + title.toLowerCase() + "…"}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setPage(0);
          }}
        />
        {filters.map((i) => (
          <UniformSelect
            key={i}
            aria-label={columns[i]}
            className="w-40 h-9 text-xs"
            value={selected[i] || ""}
            onChange={(e) => {
              setSelected({ ...selected, [i]: e.target.value });
              setPage(0);
            }}
          >
            <option value="">{columns[i]} · Tutti</option>
            {[...new Set(rows.map((r) => r.values[i]))].sort().map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </UniformSelect>
        ))}
        {(query || Object.values(selected).some(Boolean)) && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setSelected({});
              setQuery("");
              setPage(0);
            }}
          >
            Azzera
          </Button>
        )}
      </div>
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      {loading ? (
        <p role="status">Caricamento…</p>
      ) : items.length ? (
        <div className="ledger-scroll">
          <table aria-label={title}>
            <thead>
              <tr>
                {columns.map((c, i) => (
                  <th
                    key={c}
                    aria-sort={
                      index === i
                        ? order.desc
                          ? "descending"
                          : "ascending"
                        : "none"
                    }
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setOrder({
                          index: i,
                          desc: index === i ? !order.desc : false,
                        });
                        setPage(0);
                      }}
                    >
                      {c}
                      {index === i ? (order.desc ? " ↓" : " ↑") : ""}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {items.slice(start, start + 25).map((r) => (
                <tr key={r.id} onClick={r.open}>
                  {r.values.map((v, i) => (
                    <td key={columns[i]} title={v}>
                      {i === 0 ? (
                        <button type="button">{v}</button>
                      ) : filters.includes(i) ? (
                        <span data-state={v}>{v}</span>
                      ) : (
                        v
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        (!error || rows.length > 0) && (
          <p>
            {rows.length
              ? "Nessun risultato per questi filtri."
              : "Nessun elemento registrato."}
          </p>
        )
      )}
      {items.length > 25 && (
        <footer>
          {start + 1}–{Math.min(start + 25, items.length)} di {items.length}
          <Button
            size="sm"
            variant="outline"
            disabled={!start}
            onClick={() => setPage(start / 25 - 1)}
          >
            Precedente
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={start + 25 >= items.length}
            onClick={() => setPage(start / 25 + 1)}
          >
            Successiva
          </Button>
        </footer>
      )}
    </section>
  );
}
