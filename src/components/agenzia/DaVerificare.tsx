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
                <p className="my-1 text-xs">{s.azione}</p>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                  {seguito && <div>{seguito(s)}</div>}
                  {referente && <span className="text-muted-foreground">{referente(s) ?? "Senza referente"}</span>}
                </div>
                <details className="text-xs text-muted-foreground">
                  <summary className="cursor-pointer py-1 hover:text-foreground">Dati e controlli</summary>
                  <div className="space-y-1 pb-1">
                    <p className="font-medium text-foreground">{s.osservato}{s.confronto && ` · ${s.confronto}`}</p>
                    <p>{s.spiegazione}</p>
                    <p>{s.escludere}</p>
                    <p>{TIPO[s.tipo]} · Intervento di {s.responsabile}</p>
                  </div>
                </details>
              </div>
            </li>
          ))}
        </ol>
        {voci.length > PRIME && (
          <button type="button" aria-expanded={tutte} onClick={() => setTutte((t) => !t)} className="flex min-h-10 w-full items-center justify-center gap-1 border-t text-xs font-medium text-primary hover:bg-muted/50 lg:min-h-8">
            {tutte ? "Solo le prime tre" : `Vedi tutte (${voci.length})`} <ChevronDown aria-hidden="true" className={cn("size-3.5 motion-safe:transition-transform", tutte && "rotate-180")} />
          </button>
        )}
      </>}
      <p className="border-t px-3 py-1.5 text-[11px] text-muted-foreground sm:px-4"><Link to="/agenzia/regole" className="underline-offset-2 hover:underline max-lg:inline-flex max-lg:min-h-9 max-lg:items-center">Regole e soglie delle segnalazioni</Link></p>
    </Riquadro>
  );
}
