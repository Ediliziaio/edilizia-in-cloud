import { useState } from "react";
import { campiScenario, simulaLavorazione } from "@/lib/controlloGestione/simulaLavorazione";
import { formatCurrency } from "@/lib/formatters";

const iniziale = { cliente: "", vendita: "", ditta: "", costo: "", interno: "", materiali: "0", altri: "0" };
const percentuale = (n: number | null) => n == null ? "—" : n.toLocaleString("it-IT", { maximumFractionDigits: 2 }) + "%";

export function SimulaLavorazione() {
  const [valori, cambia] = useState(iniziale);
  const [confronta, confrontaQuantita] = useState(true);
  const r = simulaLavorazione(valori, confronta);
  return (
    <details className="space-y-3 rounded-2xl border p-4 text-sm">
      <summary className="cursor-pointer font-medium">Simula il margine di una lavorazione</summary>
      <p>Usa importi al netto dell’IVA recuperabile e quantità senza separatori delle migliaia.
        Inserisci solo i costi interni esclusi dal subappalto. La prova non cambia i contratti.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        {(Object.keys(campiScenario) as Array<keyof typeof campiScenario>).map(k =>
          <label key={k}>{campiScenario[k]}
            <input className="mt-1 block min-h-11 w-full rounded-md border bg-background p-2" inputMode="decimal"
              value={valori[k]} onChange={e => cambia({ ...valori, [k]: e.target.value })} />
          </label>)}
      </div>
      <label className="flex min-h-11 items-center gap-2">
        <input type="checkbox" checked={confronta} onChange={e => confrontaQuantita(e.target.checked)} />
        Committente e ditta usano la stessa unità di misura
      </label>
      <div role="status" className="rounded-lg bg-muted p-3 tabular-nums">
        {!r ? "Completa tutti i valori con numeri positivi o zero, fino a quattro decimali." : <>
          <p>Ricavi {formatCurrency(r.ricavi)} · Costi diretti {formatCurrency(r.costi)}</p>
          <p>Subappalto {formatCurrency(r.subappalto)} · Materiali {formatCurrency(r.materiali)} · Altri {formatCurrency(r.altri)}</p>
          <strong className={r.margine < 0 ? "text-destructive" : ""}>{r.margine < 0 ? "Perdita" : "Margine"} {formatCurrency(r.margine)}</strong>
          <p>Marginalità {percentuale(r.marginalita)} · Ricarico {percentuale(r.ricarico)}</p>
          {r.differenza != null && r.differenza !== 0 && <p>Differenza ditta − committente {r.differenza.toLocaleString("it-IT", { maximumFractionDigits: 4 })}
            {r.extra > 0 && <strong> · Maggior costo già incluso {formatCurrency(r.extra)}</strong>}</p>}
        </>}
      </div>
      <button type="button" className="min-h-11 underline" onClick={() => { cambia(iniziale); confrontaQuantita(true); }}>Azzera simulazione</button>
    </details>
  );
}
