/** «Da verificare oggi»: le tre priorità per esteso, le altre a richiesta. */
import { useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { Link } from "react-router-dom";
import type { Segnalazione } from "@/lib/agenzia/segnalazioni";
import { cn } from "@/lib/utils";
import { AVVISO, GRAVE, Riquadro, Vuoto } from "./comuni";

const PRIME = 3;
const TIPO: Record<Segnalazione["tipo"], string> = { dati: "Dati", operativo: "Lavoro", rendimento: "Risultati" };

export function DaVerificare({ voci, apri, seguito, referente, destra, nota }: {
  voci: Segnalazione[];
  /** Il link o il bottone che porta dove si sistema. */
  apri: (s: Segnalazione, testo: string, stile: string) => ReactNode;
  /** «Crea attività», oppure l'attività già aperta per questa segnalazione. */
  seguito?: (s: Segnalazione) => ReactNode;
  /** Chi segue il cliente nell'agenzia: la persona vera, accanto al tipo di intervento. */
  referente?: (s: Segnalazione) => string | null;
  destra?: ReactNode;
  nota?: ReactNode;
}) {
  const [tutte, setTutte] = useState(false);
  const mostrate = tutte ? voci : voci.slice(0, PRIME);
  return (
    <Riquadro titolo="Da verificare oggi" conto={voci.length ? String(voci.length) : undefined} destra={destra} nota={nota}>
      {voci.length === 0 ? <Vuoto>Niente da verificare adesso.</Vuoto> : <>
        <ol className={cn("divide-y", tutte && "max-h-[28rem] overflow-y-auto")}>
          {mostrate.map((s, i) => (
            <li key={s.id} className="flex gap-2.5 px-3 py-2.5 sm:px-4">
              <span aria-hidden="true" className={cn("mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold tabular-nums text-white", s.grave ? "bg-red-600" : "bg-amber-500")}>{i + 1}</span>
              <div className="min-w-0 flex-1 text-[13px]">
                <div className="flex flex-wrap items-baseline gap-x-2">
                  {apri(s, `${s.grave ? "Urgente: " : ""}${s.titolo}`, cn("text-left font-semibold underline-offset-2 hover:underline", s.grave ? GRAVE : AVVISO))}
                  <span className="text-xs text-muted-foreground">{s.cliente}</span>
                </div>
                <p className="mt-0.5 text-xs">{s.osservato}{s.confronto && <span className="text-muted-foreground"> · {s.confronto}</span>}</p>
                {i < PRIME && <p className="mt-0.5 text-xs text-muted-foreground">Possibile causa: {s.spiegazione}. Prima escludere: {s.escludere}.</p>}
                <p className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs">
                  <span><span className="text-muted-foreground">Chi:</span> {referente ? <>{referente(s) ?? <span className={AVVISO}>nessun referente</span>} <span className="text-muted-foreground">· intervento: {s.responsabile}</span></> : s.responsabile}</span>
                  <span><span className="text-muted-foreground">Cosa:</span> {s.azione}</span>
                  <span className="rounded bg-muted px-1.5 text-[11px] text-muted-foreground">{TIPO[s.tipo]}</span>
                </p>
                {seguito && <div className="mt-1 text-xs">{seguito(s)}</div>}
              </div>
            </li>
          ))}
        </ol>
        {voci.length > PRIME && (
          <button type="button" aria-expanded={tutte} onClick={() => setTutte((t) => !t)} className="flex min-h-10 w-full items-center justify-center gap-1 border-t text-xs font-medium text-primary hover:bg-muted/50 lg:min-h-8">
            {tutte ? "Solo le prime tre" : `Vedi tutte (${voci.length})`} <ChevronDown aria-hidden="true" className={cn("size-3.5 transition-transform", tutte && "rotate-180")} />
          </button>
        )}
      </>}
      <p className="border-t px-3 py-1.5 text-[11px] text-muted-foreground sm:px-4"><Link to="/agenzia/regole" className="underline-offset-2 hover:underline max-lg:inline-flex max-lg:min-h-9 max-lg:items-center">Come si decide cosa segnalare: regole e soglie</Link></p>
    </Riquadro>
  );
}
