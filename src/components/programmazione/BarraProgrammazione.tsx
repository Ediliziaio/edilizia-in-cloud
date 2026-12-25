import { WorkspaceTabs, type MenuSchede } from "@/components/ui/workspace-tabs";
import { Tabs } from "@/components/ui/tabs";
import { forwardRef, useEffect, useRef, type ButtonHTMLAttributes, type ReactNode } from "react";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { seguiLuce } from "@/lib/luceVetro";
import { cn } from "@/lib/utils";
import "@/components/ui/fish-agent-pipeline.css";

/** Una voce della barra di vetro: stesso aspetto delle schede delle altre pagine, qualunque sia il suo ruolo.
 *  Il riferimento serve a «Altre viste»: il menu si apre agganciato al suo pulsante. */
export const VoceBarra = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { scelta: boolean }>(function VoceBarra({ scelta, className, children, ...props }, ref) {
  return (
    <button ref={ref} type="button" data-state={scelta ? "active" : "inactive"} {...props}
      className={cn("eic-workspace-tab relative isolate inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400 max-sm:h-9 max-sm:rounded-lg max-sm:px-2.5 sm:py-2",
        scelta && "max-sm:bg-orange-50 max-sm:ring-1 max-sm:ring-inset max-sm:ring-orange-100 dark:max-sm:bg-orange-500/15", className)}>
      {scelta && <span aria-hidden="true" className="eic-workspace-tab-marker" />}
      {children}
    </button>
  );
});

/**
 * La barra di vetro di Programmazione: a sinistra le viste, a destra il giorno. Resta ferma in alto mentre si scorrono
 * i lavori, così si cambia vista o giorno da qualunque punto. Dove non ci stanno, il giorno va sulla riga sotto.
 */
export function BarraProgrammazione({ vista, viste, giorno }: { vista: string; viste: ReactNode; giorno: ReactNode }) {
  const barra = useRef<HTMLDivElement>(null), elenco = useRef<HTMLDivElement>(null);
  useEffect(() => seguiLuce(barra.current?.closest<HTMLElement>(".eic-workspace") ?? null), []);
  // Sul telefono le viste scorrono di lato: quella aperta si deve vedere.
  useEffect(() => {
    const riga = elenco.current, scelta = riga?.querySelector<HTMLElement>('[data-state="active"]');
    if (!riga || !scelta || riga.scrollWidth <= riga.clientWidth) return;
    riga.scrollLeft = scelta.offsetLeft - riga.offsetLeft - (riga.clientWidth - scelta.offsetWidth) / 2;
  }, [vista]);
  return (
    <div className="eic-barra-fissa print:hidden">
      <div ref={barra} className="eic-workspace-tabs flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <div ref={elenco} className="relative flex min-w-0 max-w-full items-center gap-1 max-sm:w-full max-sm:[scrollbar-width:none] max-sm:overflow-x-auto max-sm:p-px">{viste}</div>
        <div className="flex min-w-0 items-center gap-1 max-sm:w-full">{giorno}</div>
      </div>
    </div>
  );
}

/**
 * Da telefono la barra è quella di tutte le altre pagine: le viste che non ci stanno vanno dietro «Altro», e il giorno
 * ha una riga sua, sempre alla stessa altezza qualunque vista sia aperta (24/12/2026).
 */
export function BarraProgrammazioneTelefono({ vista, viste, menu, giorno, onVista }: {
  vista: string;
  viste: readonly { id: string; label: string }[];
  menu: MenuSchede;
  giorno: ReactNode;
  onVista: (v: string) => void;
}) {
  return <>
    <Tabs value={vista} onValueChange={onVista} className="eic-barra-fissa print:hidden">
      <WorkspaceTabs label="Viste della programmazione" items={viste} selected={vista} menu={menu} onCambia={onVista} />
    </Tabs>
    <div className="flex h-11 min-w-0 items-center gap-0.5 rounded-xl border bg-card px-0.5 print:hidden">{giorno}</div>
  </>;
}

const FRECCIA = "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-500/10 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400 max-md:size-10";

const NOMI_FRECCE = { giorno: ["Giorno prima", "Giorno dopo"], settimana: ["Periodo precedente", "Periodo successivo"], mese: ["Periodo precedente", "Periodo successivo"] } as const;

/** Il giorno scelto: frecce, calendario e i due salti che si usano sempre (oggi e domani). */
export function SceltaGiorno({ giorno, etichetta, breve, prefisso, passo = "giorno", oggi, domani, onGiorno, onPrima, onDopo }: {
  giorno: string;
  etichetta: string;
  /** Dove la riga è stretta (tablet): «Domani, ven 25 dic». */
  breve: string;
  /** Nelle viste su più giorni dice a cosa serve la data. */
  prefisso?: string;
  /** Di quanto spostano le frecce. */
  passo?: "giorno" | "settimana" | "mese";
  oggi: string;
  domani: string;
  onGiorno: (g: string) => void;
  onPrima: () => void;
  onDopo: () => void;
}) {
  return <>
    {prefisso && <span className="text-xs text-muted-foreground max-2xl:sr-only">{prefisso}</span>}
    <button type="button" aria-label={NOMI_FRECCE[passo][0]} className={FRECCIA} onClick={onPrima}><ChevronLeft className="h-4 w-4" aria-hidden="true" /></button>
    <label className="relative flex h-8 min-w-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-1.5 hover:bg-slate-500/10 max-md:h-10 max-md:flex-1 xl:min-w-[13.5rem]">
      <CalendarDays className="h-4 w-4 shrink-0 text-orange-500 max-[359px]:hidden" aria-hidden="true" />
      <span className="truncate text-sm font-semibold text-slate-900 max-xl:sr-only">{etichetta}</span>
      <span aria-hidden="true" className="min-w-0 truncate whitespace-nowrap text-sm font-semibold text-slate-900 xl:hidden">{breve}</span>
      <input type="date" aria-label="Scegli il giorno" value={giorno} onChange={(e) => e.target.value && onGiorno(e.target.value)}
        className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
    </label>
    <button type="button" aria-label={NOMI_FRECCE[passo][1]} className={FRECCIA} onClick={onDopo}><ChevronRight className="h-4 w-4" aria-hidden="true" /></button>
    <span className="flex items-center gap-0.5">
      {([["Oggi", oggi], ["Domani", domani]] as const).map(([nome, g]) => (
        <button key={nome} type="button" aria-pressed={giorno === g} onClick={() => onGiorno(g)}
          className={cn("h-7 rounded-lg px-2 text-xs font-medium max-md:h-10 max-md:px-3", nome === "Domani" && "max-xl:hidden", giorno === g ? "bg-orange-50 text-orange-700 ring-1 ring-inset ring-orange-200 dark:bg-orange-500/15 dark:text-orange-300 dark:ring-orange-500/40" : "text-slate-500 hover:bg-slate-500/10 hover:text-slate-900")}>
          {nome}
        </button>
      ))}
    </span>
  </>;
}
