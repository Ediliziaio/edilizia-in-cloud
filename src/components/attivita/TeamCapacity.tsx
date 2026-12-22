import { useState } from "react";
import { capacityPlan, planningDraft } from "@/lib/attivita/capacity";
import type { DashboardTask } from "@/lib/attivita/dashboardTasks";

type Props = {
  groups: Parameters<typeof capacityPlan>[0];
  hours: Record<string, string>;
  today: string;
  until: string;
  recap: string;
  person: (r: DashboardTask) => string;
  open: (r: DashboardTask) => void;
};
const fmt = new Intl.NumberFormat("it-IT", { maximumFractionDigits: 2 });
export function TeamCapacity({
  groups,
  hours,
  today,
  until,
  recap,
  person,
  open,
}: Props) {
  const [preview, show] = useState(false);
  const plan = capacityPlan(groups, hours, today, until);
  const name = ({ group }: (typeof plan.people)[number]) =>
    group.id === "none"
      ? "Da assegnare"
      : person(group.open[0] ?? group.completed[0]);
  const all = groups.flatMap((g) => g.open);
  const done = groups.flatMap((g) => g.completed);
  const unassigned = all.filter((t) => !t.assigned_to);
  const missing = all.filter(
    (t) =>
      t.estimated_hours == null &&
      t.due_date &&
      t.due_date.slice(0, 10) >= today &&
      t.due_date.slice(0, 10) <= until,
  );
  const urgent = all.filter((t) => t.priority === "urgente");
  const [focus, select] = useState("");
  const cards = [
    {
      label: "Chiuse oggi entro scadenza",
      rows: done.filter((t) => t.due_date && t.due_date.slice(0, 10) >= today),
      tone: "text-emerald-700",
    },
    { label: "Urgenti aperte", rows: urgent, tone: "text-allerta-700" },
    { label: "Da assegnare", rows: unassigned, tone: "text-destructive" },
    { label: "Senza stima · 7 giorni", rows: missing, tone: "text-amber-700" },
  ];
  const current = cards.find((c) => c.label === focus);
  const draft = planningDraft(plan, recap);
  return (
    <div className="my-3 space-y-3">
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        {cards.map(({ label, rows, tone }) => (
          <button
            type="button"
            key={label}
            aria-pressed={focus === label}
            onClick={() => select(focus === label ? "" : label)}
            className="rounded-lg border p-3 text-start hover:bg-muted aria-pressed:border-primary aria-pressed:bg-primary/5"
          >
            <span className="text-xs text-muted-foreground">{label}</span>
            <strong className={"block text-xl tabular-nums " + tone}>
              {rows.length}
            </strong>
          </button>
        ))}
      </div>
      {current && (
        <div className="max-h-60 divide-y overflow-auto rounded-lg border px-3">
          {!current.rows.length && (
            <p className="py-2">Nessuna attività in questo gruppo.</p>
          )}
          {current.rows.map((r) => (
            <button
              key={r.id}
              type="button"
              className="block w-full py-2 text-start hover:text-primary"
              onClick={() => open(r)}
            >
              {r.title} · {person(r)} ·{" "}
              {r.due_date?.slice(0, 10) ?? "Senza data"}
            </button>
          ))}
        </div>
      )}
      <details className="rounded-lg border p-3">
        <summary className="cursor-pointer font-semibold">
          Simula distribuzione ·{" "}
          {plan.people.filter((p) => p.balance != null && p.balance < 0).length}{" "}
          sovraccarichi
        </summary>
        <p className="my-2 text-xs text-muted-foreground">
          Inserisci le disponibilità nella tabella. Il calcolo considera le
          scadenze nei prossimi sette giorni. Chi ha arretrati o stime mancanti
          non riceve altro lavoro nella simulazione.
        </p>
        {plan.people.map((p) => (
          <div key={p.group.id} className="border-t py-2">
            <div className="flex flex-wrap justify-between gap-1">
              <span>
                {p.alias} · {name(p)}
              </span>
              <span
                className={
                  p.balance != null && p.balance < 0
                    ? "font-semibold text-destructive"
                    : "text-muted-foreground"
                }
              >
                {fmt.format(p.need)} h ·{" "}
                {p.balance === null
                  ? "disponibilità assente"
                  : fmt.format(Math.abs(p.balance)) +
                    (p.balance < 0 ? " h in eccesso" : " h residue")}
                {p.missing > 0 && " · senza stima " + p.missing}
              </span>
            </div>
            {p.available !== null && (
              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted">
                <div
                  className={
                    p.need > p.available
                      ? "h-full bg-destructive"
                      : "h-full bg-primary"
                  }
                  style={{
                    width:
                      (p.available
                        ? Math.min(100, (p.need / p.available) * 100)
                        : p.need
                          ? 100
                          : 0) + "%",
                  }}
                />
              </div>
            )}
          </div>
        ))}
        {plan.proposals.map((r) => (
          <p
            key={r.source.group.id + r.target.group.id}
            className="mt-1 rounded bg-primary/5 p-2"
          >
            Valuta {fmt.format(r.amount)} h da {name(r.source)} a{" "}
            {name(r.target)}. Verifica prima competenze e cantiere.
          </p>
        ))}
      </details>
      <button
        type="button"
        className="rounded-lg border px-3 py-2 font-semibold text-orange-700"
        aria-expanded={preview}
        onClick={() => show(!preview)}
      >
        Prepara riepilogo con Silvio
      </button>
      {preview && (
        <div className="space-y-2 rounded-lg bg-muted/40 p-3">
          <pre className="max-h-60 overflow-y-auto whitespace-pre-wrap font-sans text-xs">
            {draft}
          </pre>
          <button
            type="button"
            className="rounded-lg bg-primary px-3 py-2 text-primary-foreground"
            onClick={() => {
              window.dispatchEvent(
                new CustomEvent("silvio:open-chat", { detail: { draft } }),
              );
            }}
          >
            Apri bozza in Silvio
          </button>
        </div>
      )}
    </div>
  );
}
