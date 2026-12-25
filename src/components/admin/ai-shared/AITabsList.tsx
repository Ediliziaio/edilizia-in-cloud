/**
 * Le sotto-sezioni delle pagine AI: accanto al titolo da computer, sotto la barra delle schede da telefono e tablet
 * (`AccantoPagina`), con lo stesso selettore dell'area azienda (`VisteElenco`). Se sono tante scorrono di lato.
 */
import { useLayoutEffect, useRef } from "react";
import { type LucideIcon } from "lucide-react";
import { AccantoPagina } from "@/components/shared/PaginaAzienda";
import { cn } from "@/lib/utils";

interface AITab {
  value: string;
  label: string;
  /** Il nome per esteso, quando in fila serve quello breve. */
  title?: string;
  icon?: LucideIcon;
  /** Quanti elementi aspettano. */
  count?: number;
  countTone?: "default" | "danger" | "success" | "warning";
}

interface Props {
  tabs: AITab[];
  /** Mappa value → contenuto da renderizzare */
  contents: Record<string, React.ReactNode>;
  /** La pagina tiene la sezione aperta nell'indirizzo (?tab=). */
  value: string;
  onValueChange: (value: string) => void;
}

export function AITabsList({ tabs, contents, value, onValueChange }: Props) {
  const aperta = tabs.some((t) => t.value === value) ? value : tabs[0]?.value;
  const fila = useRef<HTMLDivElement>(null);
  // Quando la fila scorre, la sotto-sezione aperta (anche da un collegamento) deve vedersi: si muove solo la fila.
  useLayoutEffect(() => {
    const scelta = fila.current?.querySelector<HTMLElement>("[aria-pressed=true]");
    if (!fila.current || !scelta) return;
    fila.current.scrollLeft = scelta.offsetLeft - (fila.current.clientWidth - scelta.offsetWidth) / 2;
  }, [aperta]);
  return (
    <>
      <AccantoPagina>
        {/* Da computer sta sempre sulla riga del titolo: la larghezza è quella che resta tra il titolo e i pulsanti. */}
        <div ref={fila} role="group" aria-label="Sotto-sezioni" className="relative flex max-w-full gap-0.5 lg:max-w-[calc(100vw-725px)] overflow-x-auto rounded-lg bg-muted/50 p-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {tabs.map(({ value: id, label, title, count, countTone }) => {
            const scelta = aperta === id;
            return (
              <button key={id} type="button" title={title} aria-pressed={scelta} onClick={() => onValueChange(id)}
                className={cn(
                  "inline-flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md text-xs transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-orange-500 max-sm:h-8",
                  tabs.length > 7 ? "px-1.5 max-sm:px-2.5" : "px-2.5",
                  scelta
                    ? "bg-orange-50 font-semibold text-[color:var(--blu)] ring-1 ring-inset ring-orange-100 dark:text-white"
                    : "font-medium text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100",
                )}>
                {label}
                {!!count && count > 0 && (
                  <span className={cn("inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-bold tabular-nums",
                    countTone === "danger" || countTone === "warning" ? "bg-orange-500 text-white" : "bg-slate-200 text-slate-700 dark:bg-white/20 dark:text-white")}>
                    {count > 99 ? "99+" : count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </AccantoPagina>
      <div className="space-y-3">{contents[aperta]}</div>
    </>
  );
}
