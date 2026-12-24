import type { ReactNode } from "react";
import { CalendarDays, ChevronDown, Copy, LayoutGrid, Mic, MoveRight, PenLine, Repeat2, TriangleAlert } from "lucide-react";
import { spostaGiorno, type Giornata, type PersonaGiorno } from "@/lib/programmazione/giornata";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

const VOCE = "inline-flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2 text-xs font-medium text-slate-600 hover:bg-slate-500/10 hover:text-slate-900 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400 max-sm:h-8 max-sm:px-1.5 [&>svg]:h-3.5 [&>svg]:w-3.5";

/** Un numero della giornata: se porta da qualche parte è un pulsante. */
function Conto({ n, nome, avviso, onClick, disabled }: { n: ReactNode; nome: ReactNode; avviso?: boolean; onClick?: () => void; disabled?: boolean }) {
  const classe = cn("inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-1.5 text-xs text-slate-500",
    onClick && !disabled && "hover:bg-slate-500/10 hover:text-slate-900",
    avviso && "bg-orange-50 font-medium text-orange-800 dark:bg-orange-500/15 dark:text-orange-200");
  const testo = <><strong className={cn("font-semibold tabular-nums", !avviso && "text-slate-900")}>{n}</strong>{nome}</>;
  return onClick ? <button type="button" className={classe} disabled={disabled} onClick={onClick}>{testo}</button> : <span className={classe}>{testo}</span>;
}

/**
 * La riga dei numeri e delle azioni veloci della giornata (Programmazione estesa). Data e «Pubblica» stanno già nella
 * barra di vetro e nella testata: qui non si ripetono.
 */
export function AzioniGiornata(p: {
  g: Giornata;
  oggi: string;
  persone: PersonaGiorno[];
  problemi: number;
  modifica: boolean;
  pronta: boolean;
  /** Con gli appunti aperti accanto alle schede: «Organizza» riporta alle schede. */
  conNote: boolean;
  apri: (v: "lavagna" | "persone" | "scrivi" | "detta") => void;
  importa: () => void;
  settimana: () => void;
  sposta?: () => void;
  ripeti: () => void;
  pubblica: () => void;
}) {
  const { giorno, interventi } = p.g;
  const disponibili = p.persone.filter((x) => !x.assenza && x.ruolo !== "altro");
  const assegnati = new Set(interventi.flatMap((i) => i.persone));
  const mezzi = new Set(interventi.flatMap((i) => i.mezzi)).size;
  const copie = [
    { nome: giorno === spostaGiorno(p.oggi, 1) ? "Copia oggi su domani" : "Copia il giorno prima", Icona: Copy, esegui: p.importa, spento: false },
    { nome: "Ripeti settimana", Icona: CalendarDays, esegui: p.settimana, spento: !p.pronta },
    ...(interventi.length && p.sposta ? [{ nome: "Sposta lavori", Icona: MoveRight, esegui: p.sposta, spento: false }] : []),
    ...(interventi.length ? [{ nome: "Ripeti giornata", Icona: Repeat2, esegui: p.ripeti, spento: false }] : []),
  ];
  return (
    <section aria-label="Organizza la giornata" className="flex items-center justify-between gap-x-2 rounded-lg border bg-card px-1.5 py-0.5 print:hidden">
      <div className="flex min-w-0 items-center overflow-x-auto [scrollbar-width:none] sm:gap-1">
        <Conto n={<>{disponibili.filter((x) => assegnati.has(x.id)).length} su {disponibili.length}</>} nome={<span>persone<span className="max-lg:sr-only"> assegnate</span></span>} onClick={() => p.apri("persone")} />
        <Conto n={interventi.length} nome={interventi.length === 1 ? "lavoro" : "lavori"} onClick={() => p.apri("lavagna")} />
        <span className="max-sm:hidden"><Conto n={mezzi} nome={mezzi === 1 ? "mezzo" : "mezzi"} /></span>
        {p.problemi > 0 && <Conto n={p.problemi} nome={<><span className="max-sm:sr-only">da verificare</span><TriangleAlert className="h-3.5 w-3.5 sm:hidden" aria-hidden="true" /></>} avviso disabled={!p.modifica} onClick={p.pubblica} />}
      </div>
      {p.modifica && (
        <div className="flex shrink-0 items-center">
          <button type="button" className={VOCE} title="Scrivi la giornata" onClick={() => p.apri("scrivi")}><PenLine aria-hidden="true" /><span className="max-sm:sr-only">Scrivi</span></button>
          <button type="button" className={VOCE} title="Detta a voce" onClick={() => p.apri("detta")}><Mic aria-hidden="true" /><span className="max-sm:sr-only">Detta</span></button>
          {p.conNote && <button type="button" className={VOCE} onClick={() => p.apri("lavagna")}><LayoutGrid aria-hidden="true" /><span className="max-sm:sr-only">Organizza</span></button>}
          <span className="mx-1 h-4 w-px bg-border max-xl:hidden" aria-hidden="true" />
          {copie.map(({ nome, Icona, esegui, spento }) => (
            <button key={nome} type="button" className={cn(VOCE, "max-xl:hidden")} disabled={spento} onClick={esegui}><Icona aria-hidden="true" />{nome}</button>
          ))}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" className={cn(VOCE, "xl:hidden")}><Copy aria-hidden="true" /><span className="max-sm:sr-only">Copia</span><ChevronDown className="max-sm:hidden" aria-hidden="true" /></button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {copie.map(({ nome, Icona, esegui, spento }) => (
                <DropdownMenuItem key={nome} disabled={spento} onSelect={esegui}><Icona className="mr-2 h-4 w-4" aria-hidden="true" />{nome}</DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )}
    </section>
  );
}
