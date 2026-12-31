import { useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import type { DashboardTask } from "@/lib/attivita/dashboardTasks";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function Margini({
  rows,
  slack,
  open,
}: {
  rows: DashboardTask[];
  slack: Map<string, number>;
  open: (row: DashboardTask) => void;
}) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  const [tutte, setTutte] = useState(false);
  const virtuale = rows.length > 60 && !tutte;
  const ordinate = rows
    .slice()
    .sort((a, b) => slack.get(a.id)! - slack.get(b.id)!);
  const lista = useVirtualizer({
    enabled: virtuale,
    count: rows.length,
    getScrollElement: () => ref.current,
    estimateSize: () => 40,
    overscan: 5,
    getItemKey: (i) => ordinate[i].id,
  });
  const riga = (r: DashboardTask) => (
    <button
      type="button"
      key={r.id}
      onClick={() => open(r)}
      className="flex h-10 w-full items-center justify-between gap-3 border-t text-start hover:bg-muted/40"
    >
      <span className="min-w-0 truncate">{r.title}</span>
      <span
        className={
          slack.get(r.id) ? "shrink-0" : "shrink-0 font-medium text-destructive"
        }
      >
        {slack.get(r.id) === 1
          ? t("1 giorno di margine")
          : slack.get(r.id)
            ? t("{n} giorni di margine", { n: slack.get(r.id)! })
            : t("Critica")}
      </span>
    </button>
  );
  return (
    <>
      {rows.length > 60 && (
        <button
          type="button"
          className="min-h-9 text-primary"
          onClick={() => setTutte(!tutte)}
        >
          {t(
            tutte
              ? "Usa elenco compatto"
              : "Mostra tutte per navigare da tastiera",
          )}
        </button>
      )}
      <div ref={ref} className="max-h-56 overflow-y-auto">
        {virtuale ? (
          <div className="relative" style={{ height: lista.getTotalSize() }}>
            {lista.getVirtualItems().map((v) => (
              <div
                key={v.key}
                className="absolute inset-x-0 top-0"
                style={{ transform: "translateY(" + v.start + "px)" }}
              >
                {riga(ordinate[v.index])}
              </div>
            ))}
          </div>
        ) : (
          ordinate.map(riga)
        )}
      </div>
    </>
  );
}
