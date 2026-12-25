import { useRef, type ElementType, type ReactNode } from "react";
import { ChevronDown, ClipboardList } from "lucide-react";
import type { Giornata, PersonaGiorno } from "@/lib/programmazione/giornata";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

/** Un numero della giornata: se porta da qualche parte è un pulsante. */
function Conto({ n, nome, onClick }: { n: ReactNode; nome: ReactNode; onClick?: () => void }) {
  const classe = "inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-1.5 text-xs text-slate-500";
  const testo = <><strong className="font-semibold tabular-nums text-slate-900">{n}</strong>{nome}</>;
  return onClick
    ? <button type="button" className={cn(classe, "hover:bg-slate-500/10 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400")} onClick={onClick}>{testo}</button>
    : <span className={classe}>{testo}</span>;
}

/** I numeri della giornata, a sinistra nella riga sotto la barra: gli stessi in tutte le viste del giorno. */
export function NumeriGiornata({ g, persone, apri }: {
  g: Giornata;
  persone: PersonaGiorno[];
  apri: (v: "lavagna" | "persone") => void;
}) {
  const assegnati = new Set(g.interventi.flatMap((i) => i.persone));
  // Chi sta in ufficio si conta solo se quel giorno è stato messo in un lavoro.
  const disponibili = persone.filter((x) => !x.assenza && (x.ruolo !== "altro" || assegnati.has(x.id)));
  const mezzi = new Set(g.interventi.flatMap((i) => i.mezzi)).size;
  return <>
    <Conto n={<>{disponibili.filter((x) => assegnati.has(x.id)).length} su {disponibili.length}</>} nome={<span>persone<span className="max-[1399px]:sr-only"> assegnate</span></span>} onClick={() => apri("persone")} />
    <Conto n={g.interventi.length} nome={g.interventi.length === 1 ? "lavoro" : "lavori"} onClick={() => apri("lavagna")} />
    {mezzi > 0 && <span className="max-sm:hidden"><Conto n={mezzi} nome={mezzi === 1 ? "mezzo" : "mezzi"} /></span>}
  </>;
}

export interface VocePrepara {
  nome: string;
  gruppo: string;
  icona: ElementType;
  esegui: () => void;
  spento?: boolean;
  /** La voce porta il cursore altrove: parte a menu chiuso, altrimenti il menu se lo riprende. */
  portaIlCursore?: boolean;
}

/** Tutto quello che serve a riempire una giornata sta qui, qualunque vista sia aperta: scrivere, copiare, spostare. */
export function PreparaGiornata({ voci }: { voci: VocePrepara[] }) {
  const dopo = useRef<(() => void) | null>(null);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border bg-card px-2.5 text-xs font-medium text-slate-700 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400">
          <ClipboardList className="h-3.5 w-3.5" aria-hidden="true" />Prepara<span className="-ml-0.5 max-[1399px]:sr-only"> la giornata</span><ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" collisionPadding={8} className="max-h-[var(--radix-dropdown-menu-content-available-height)] w-72 max-w-[calc(100vw-1rem)] overflow-y-auto" onCloseAutoFocus={(e) => {
        const esegui = dopo.current;
        dopo.current = null;
        if (esegui) { e.preventDefault(); esegui(); }
      }}>
        {voci.map(({ nome, gruppo, icona: Icona, esegui, spento, portaIlCursore }, i) => {
          const nuovo = gruppo !== voci[i - 1]?.gruppo;
          return <div key={nome} role="none">
            {nuovo && i > 0 && <DropdownMenuSeparator />}
            {nuovo && <DropdownMenuLabel className="py-1 text-xs font-medium text-muted-foreground">{gruppo}</DropdownMenuLabel>}
            <DropdownMenuItem disabled={spento} onSelect={portaIlCursore ? () => { dopo.current = esegui; } : esegui}><Icona className="mr-2 h-4 w-4" aria-hidden="true" />{nome}</DropdownMenuItem>
          </div>;
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
