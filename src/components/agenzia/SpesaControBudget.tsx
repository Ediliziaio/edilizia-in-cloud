import { formatCurrency } from "@/lib/formatters";
import { dataBreve } from "@/lib/periodoReport";
import { periodoDiUnMese, spesaCumulata, type GiornoSpesa } from "@/lib/agenzia/spesaBudget";

/**
 * Spesa cumulata del periodo (una linea) contro il budget del mese (linea tratteggiata) e il ritmo
 * che lo spenderebbe tutto in modo uniforme (puntinata). Fonti come la Panoramica: Meta, Google e
 * i costi inseriti a mano. Il budget compare solo se il periodo è un mese.
 */
export function SpesaControBudget({ giorni, budget, dal, al, oggi = new Date() }: { giorni: readonly GiornoSpesa[]; budget: number | null; dal: string; al: string; oggi?: Date }) {
  const { punti, totale } = spesaCumulata(giorni, oggi);
  if (punti.length === 0 || totale <= 0) return null;
  const conBudget = !!budget && budget > 0 && periodoDiUnMese(dal, al);
  const giorniMese = conBudget ? new Date(Number(dal.slice(0, 4)), Number(dal.slice(5, 7)), 0).getDate() : punti.length;
  const n = conBudget ? giorniMese : punti.length;
  const massimo = Math.max(totale, conBudget ? budget! : 0) * 1.08;
  const W = 600, H = 150;
  const x = (i: number) => (n <= 1 ? 0 : (i / (n - 1)) * W), y = (v: number) => H - (v / massimo) * H;
  const linea = punti.flatMap((p, i) => (p.cumulata === null ? [] : [`${x(i).toFixed(1)},${y(p.cumulata).toFixed(1)}`])).join(" ");
  const ultimo = [...punti].reverse().find((p) => p.cumulata !== null);
  const ritmoOggi = conBudget && ultimo ? (budget! * (punti.indexOf(ultimo) + 1)) / giorniMese : null;
  const scarto = ritmoOggi !== null ? totale - ritmoOggi : null;

  return (
    <section aria-labelledby="report-spesa" className="min-w-0 break-inside-avoid rounded-xl border bg-card p-3 sm:p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
        <h2 id="report-spesa" className="text-sm font-semibold">Spesa nel periodo{conBudget ? " contro il budget" : ""}</h2>
        <p className="text-xs tabular-nums text-muted-foreground">
          <b className="font-semibold text-foreground">{formatCurrency(totale)}</b>{conBudget && <> su {formatCurrency(budget!)}{scarto !== null && Math.abs(scarto) >= 1 ? ` · ${scarto > 0 ? "sopra" : "sotto"} il ritmo di ${formatCurrency(Math.abs(scarto))}` : " · in linea col ritmo"}</>}
        </p>
      </div>
      <div className="relative mt-3 h-36">
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true" className="absolute inset-0 h-full w-full overflow-visible">
          <line x1={0} x2={W} y1={H} y2={H} className="stroke-border" strokeWidth={1} vectorEffect="non-scaling-stroke" />
          {conBudget && <>
            <line x1={0} x2={W} y1={y(budget!)} y2={y(budget!)} className="stroke-muted-foreground" strokeWidth={1.5} strokeDasharray="6 4" vectorEffect="non-scaling-stroke" />
            <line x1={0} y1={H} x2={W} y2={y(budget!)} className="stroke-muted-foreground/60" strokeWidth={1.5} strokeDasharray="2 4" vectorEffect="non-scaling-stroke" />
          </>}
          <polyline points={linea} fill="none" stroke="#2a78d6" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" className="[print-color-adjust:exact]" />
        </svg>
        {conBudget && <span className="absolute right-0 -translate-y-full pb-0.5 text-[11px] text-muted-foreground" style={{ top: `${(y(budget!) / H) * 100}%` }}>Budget {formatCurrency(budget!)}</span>}
        <ul className="absolute inset-0 flex" aria-label="Spesa giorno per giorno">
          {Array.from({ length: n }, (_, i) => {
            const p = punti[i];
            if (!p || p.cumulata === null) return <li key={i} aria-hidden="true" className="flex-1" />;
            return <li key={p.giorno} tabIndex={0} aria-label={`${dataBreve(p.giorno)}: ${formatCurrency(p.cumulata)} da inizio periodo, ${formatCurrency(p.delGiorno)} nel giorno`}
              className="group relative flex-1 focus-visible:outline-none">
              <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-1/2 hidden w-px bg-muted-foreground/40 group-hover:block group-focus-visible:block" />
              <span aria-hidden="true" className={`pointer-events-none absolute top-0 z-10 hidden whitespace-nowrap rounded-md border bg-popover px-2 py-1 text-xs text-popover-foreground shadow-sm group-hover:block group-focus-visible:block ${i < n / 2 ? "left-0" : "right-0"}`}>
                {dataBreve(p.giorno)}: <b>{formatCurrency(p.cumulata)}</b> · nel giorno {p.delGiorno > 0 ? formatCurrency(p.delGiorno) : "—"}
              </span>
            </li>;
          })}
        </ul>
      </div>
      <div className="mt-1 flex justify-between text-xs tabular-nums text-muted-foreground"><span>{dataBreve(punti[0].giorno)}</span><span>{dataBreve(conBudget ? `${dal.slice(0, 8)}${String(giorniMese).padStart(2, "0")}` : punti[punti.length - 1].giorno)}</span></div>
      <p className="mt-2 text-xs text-muted-foreground">Linea blu: spesa sommata giorno per giorno (Meta, Google e costi inseriti a mano).{conBudget ? " Tratteggio: budget del mese. Puntini: il ritmo che lo spende tutto in modo uniforme." : " Il budget è mensile: si vede scegliendo un mese."}</p>
    </section>
  );
}
