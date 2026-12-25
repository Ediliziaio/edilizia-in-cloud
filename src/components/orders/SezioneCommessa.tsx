/**
 * Lo schema unico delle schede di una commessa (23/12/2026). Prima ogni sotto-scheda aveva la sua testata: titoli da 15,
 * 16, 18 e 24 punti che partivano da quattro posizioni diverse, pulsanti alti 28, 36 o 40, filtri di quattro forme.
 *
 *   icona · Titolo · cosa manca (parole da toccare)              pulsanti, il principale per ultimo
 *           una riga piccola: quanti e a che punto
 *   numeri, in una striscia sola
 *   ricerca · filtri · strumenti
 *   elenco (o una riga, se è vuoto: EmptyRow)
 *
 * Il riquadro attorno è `RiquadroCommessa` (TabellaCommessa.tsx). Regole in docs/stile-area-azienda.md.
 */
import { createContext, useContext, type ReactNode } from "react";
import { Search, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/** Cosa si trova nella vista aperta: la testata principale la scrive sotto al titolo se non ha di meglio da dire. */
export const DescrizioneVista = createContext<string | undefined>(undefined);

export function TestataSezione({ icona, titolo, livello: Titolo = "h2", idTitolo, conteggio, avvisi, sotto, azioni, etichettaAzioni, dettoSopra }: {
  icona: ReactNode;
  titolo: ReactNode;
  livello?: "h2" | "h3";
  idTitolo?: string;
  conteggio?: number;
  /** Cosa manca, accanto al titolo: parole con CLASSE_AVVISO_IN_RIGA, mai fondi colorati. */
  avvisi?: ReactNode;
  /** Una riga piccola: quanti e a che punto. */
  sotto?: ReactNode;
  azioni?: ReactNode;
  etichettaAzioni?: string;
  /** È la prima testata della sotto-scheda: da telefono il nome lo dice già il menu delle viste. */
  dettoSopra?: boolean;
}) {
  const descrizione = useContext(DescrizioneVista);
  const generica = !sotto && dettoSopra ? descrizione : undefined;
  return (
    <div className={cn("flex flex-col gap-2 sm:min-h-10 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-3", dettoSopra && "testata-detta")}>
      {/* Il titolo prende lo spazio che resta e si accorcia lui: i pulsanti non vanno a capo per una riga di spiegazione lunga. */}
      <div className="testata-titolo flex min-w-0 items-center gap-2.5 sm:min-h-10 sm:flex-1 sm:basis-64 sm:self-start">
        <span aria-hidden="true" className={cn("commessa-card-icon flex size-8 shrink-0 items-center justify-center rounded-lg bg-orange-50 text-orange-800 dark:bg-orange-950/50 dark:text-orange-300", dettoSopra && "max-sm:hidden")}>{icona}</span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-3">
            <Titolo id={idTitolo} data-ui="card-title" className={cn("text-[15px] font-bold leading-6 tracking-normal", dettoSopra && "max-sm:sr-only")}>{titolo}</Titolo>
            {!!conteggio && <span className={cn("-ml-1.5 rounded-full bg-muted px-1.5 text-[11px] font-semibold leading-5 tabular-nums text-muted-foreground", dettoSopra && "max-sm:hidden")}>{conteggio}</span>}
            <span className="avvisi-sezione contents">{avvisi}</span>
          </div>
          {sotto && <p className={cn("text-xs tabular-nums text-muted-foreground", dettoSopra && "max-sm:hidden")}>{sotto}</p>}
          {generica && <p className="truncate text-xs text-muted-foreground max-sm:hidden" title={generica}>{generica}</p>}
        </div>
      </div>
      {azioni && <div role={etichettaAzioni ? "group" : undefined} aria-label={etichettaAzioni} className="azioni-sezione flex flex-wrap items-center gap-2 empty:hidden">{azioni}</div>}
    </div>
  );
}

export interface NumeroSezione {
  nome: string;
  valore: ReactNode;
  /** Arancione: qui c'è qualcosa da fare. */
  daFare?: boolean;
  /** Rosso: un termine già passato o soldi persi. */
  urgente?: boolean;
  nota?: ReactNode;
  /** La spiegazione, al passaggio del mouse e per i lettori di schermo. */
  spiega?: string;
}

/** I numeri della sezione in una striscia sola; `prima` è lo spazio per una barra di avanzamento. */
export function NumeriSezione({ voci, prima, etichetta }: { voci: ReadonlyArray<NumeroSezione>; prima?: ReactNode; etichetta?: string }) {
  return (
    <div role={etichetta ? "group" : undefined} aria-label={etichetta} className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl border px-3 py-2">
      {prima}
      <dl className="flex flex-wrap items-start gap-x-6 gap-y-2">
        {voci.map((v) => (
          <div key={v.nome} className="min-w-0" title={v.spiega}>
            <dt className="text-xs text-muted-foreground">{v.nome}</dt>
            <dd className={cn("text-sm font-semibold tabular-nums text-primary", v.daFare && "text-orange-800 dark:text-orange-300", v.urgente && "text-red-700 dark:text-red-400")}>
              {v.valore}{v.nota && <span className="block text-[11px] font-normal text-muted-foreground">{v.nota}</span>}
              {v.spiega && <span className="sr-only">{v.spiega}</span>}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** Ricerca, filtri e strumenti: una riga, in quest'ordine. */
export function BarraSezione({ children, etichetta }: { children: ReactNode; etichetta?: string }) {
  return <div role={etichetta ? "search" : undefined} aria-label={etichetta} className="flex flex-wrap items-center gap-2">{children}</div>;
}

export function CercaSezione({ valore, onCambia, etichetta, suggerimento, svuota }: {
  valore: string; onCambia: (v: string) => void; etichetta: string; suggerimento?: string;
  /** Il nome del pulsante che svuota la ricerca; senza, resta quello del browser. */
  svuota?: string;
}) {
  return (
    <div className="relative min-w-48 flex-1 sm:max-w-sm">
      <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground sm:top-2" aria-hidden="true" />
      <Input type="search" value={valore} onChange={(e) => onCambia(e.target.value)} placeholder={suggerimento} aria-label={etichetta}
        className={cn("h-9 pl-8 sm:h-8 md:text-[13px]", svuota && "pr-8 [&::-webkit-search-cancel-button]:hidden")} />
      {svuota && valore && <button type="button" aria-label={svuota} className="tap-compact absolute right-2 top-2 rounded p-0.5 text-muted-foreground sm:top-1.5 hover:text-foreground" onClick={() => onCambia("")}>
        <X className="size-4" aria-hidden="true" />
      </button>}
    </div>
  );
}

export interface VoceFiltro<T extends string> {
  valore: T;
  nome: ReactNode;
  /** Quanti, o quanto (un importo già scritto). */
  n?: number | string | null;
  /** Arancione: qui c'è qualcosa da fare. */
  daFare?: boolean;
  icona?: ReactNode;
  /** Il nome letto a voce, se dice di più di nome e numero. */
  voce?: string;
}

/**
 * I filtri di un elenco, uguali in tutte le schede. Con `modi` è una scelta fra due modi di vedere la stessa cosa
 * (un bordo attorno); con `radio` si annuncia come scelta singola.
 */
export function FiltriSezione<T extends string>({ voci, scelto, onScegli, etichetta, modi, radio, className }: {
  voci: ReadonlyArray<VoceFiltro<NoInfer<T>>>; scelto: T; onScegli: (v: NoInfer<T>) => void; etichetta: string; modi?: boolean; radio?: boolean; className?: string;
}) {
  return (
    <div role={radio ? "radiogroup" : "group"} aria-label={etichetta}
      className={cn("flex flex-wrap items-center gap-1 max-sm:w-full max-sm:flex-nowrap max-sm:overflow-x-auto max-sm:[scrollbar-width:none]", modi && "w-fit rounded-lg border p-0.5", className)}>
      {voci.map((v) => {
        const attivo = v.valore === scelto;
        return (
          <button key={v.valore} type="button" role={radio ? "radio" : undefined} aria-checked={radio ? attivo : undefined} aria-pressed={radio ? undefined : attivo}
            aria-label={v.voce} onClick={() => onScegli(v.valore)}
            className={cn("tap-compact inline-flex h-8 !min-h-0 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border px-2 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring",
              attivo ? "border-orange-200 bg-orange-50 font-semibold text-orange-700 dark:border-orange-500/40 dark:bg-orange-500/15 dark:text-orange-300"
                : "border-transparent font-medium text-muted-foreground hover:bg-muted hover:text-foreground")}>
            {v.icona}{v.nome}{v.n != null && " "}
            {v.n != null && <span className={cn("rounded px-1 text-[10px] tabular-nums", attivo ? "bg-orange-100 dark:bg-orange-500/20" : "bg-muted", v.daFare && !attivo && "text-orange-800 dark:text-orange-300")}>{v.n}</span>}
          </button>
        );
      })}
    </div>
  );
}
