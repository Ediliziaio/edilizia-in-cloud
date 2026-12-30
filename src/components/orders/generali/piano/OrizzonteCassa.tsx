import type { Movimento } from "@/lib/orders/generali/investitoriConti";
import { movimentoPrevisto } from "@/lib/orders/generali/movimentiFonti";
import { useState } from "react";
import type { ForecastMovement } from "@/lib/finance/forecastLedger";
import { cassaSemestre, previsione13Settimane } from "@/lib/orders/generali/decisioniOperazione";
import { euroPreciso } from "../unita/aspetto";

const dataIt = (iso: string) => iso.split("-").reverse().join("/");
const euro = (cent: number) => euroPreciso(cent / 100);

export function OrizzonteCassa({ oggi, previsti, ritardo, avvisi, fonti = [] }: {
  oggi: string; previsti: ForecastMovement[]; ritardo: number; avvisi: boolean; fonti?: Movimento[];
}) {
  const [semestre, estendi] = useState(false);
  const [iniziale, cambia] = useState("0");
  const [includi, simula] = useState(false);
  const conFonti = fonti.some(f => f.tipo !== "accollo" && movimentoPrevisto(f, oggi));
  const scenario = includi && conFonti;
  const saldo = Math.round(Number(iniziale.replace(",", ".")) * 100);
  const valido = /^-?\d+([,.]\d{1,2})?$/.test(iniziale) && Number.isSafeInteger(saldo);
  const p = previsione13Settimane(oggi, previsti, valido ? saldo : 0, ritardo, scenario ? fonti : []);
  const parziale = avvisi || p.esclusi > 0;
  const movimenti = p.giorni.filter(g => g.entrate || g.uscite || g.finanziamenti);
  const sei = semestre && valido ? cassaSemestre(oggi, previsti, saldo, ritardo, scenario ? fonti : []) : null;
  return <details className="rounded-lg border bg-card p-3 text-sm">
    <summary className="piano-apri cursor-pointer font-medium">Cassa a 13 settimane · {scenario && "Con fonti previste · "}{parziale || !valido ? "Dati da verificare" :
      p.picco ? `Scoperto massimo ${euro(p.scoperto)} il ${dataIt(p.picco)}` : "Nessuno scoperto sui flussi inseriti"}</summary>
    <div className="mt-3 flex flex-wrap items-end gap-3">
      <label>Saldo iniziale simulato (€)
        <input inputMode="decimal" value={iniziale} onChange={e => cambia(e.target.value)} aria-invalid={!valido}
          className="block rounded-md border bg-background p-2" />
      </label>
      {valido && !parziale && <strong aria-live="polite">Saldo al {dataIt(p.giorni[90].data)} · {euro(p.giorni[90].saldo)}</strong>}
    </div>
    {conFonti && <label className="mt-3 flex items-center gap-2"><input type="checkbox" checked={scenario} onChange={e => simula(e.target.checked)} />
      Simula anche i movimenti programmati di banca e soci</label>}
    {scenario && <p className="my-2 text-xs">Fonti nette = versamenti meno rimborsi, interessi, spese e distribuzioni. Verifica che le somme previste non siano già nelle scadenze o nel saldo. Le entrate programmate non sono garantite.</p>}
    {valido && !parziale && p.primo && <p className="mt-2 font-medium">Primo giorno in negativo · {dataIt(p.primo)}</p>}
    <p className="my-2 text-xs text-muted-foreground">{!scenario && "Solo scadenze operative, senza finanziamenti."} Arretrati riportati a oggi. Incassi posticipati di {ritardo} mesi. Movimenti stimati nel periodo · {p.stimati}.</p>
    {!valido ? <p>Indica un saldo con al massimo due decimali, senza separatori delle migliaia.</p> : <>
      {parziale && <p className="mb-2 text-orange-800">Proiezione parziale. Verifica gli avvisi e le scadenze escluse prima di usare i saldi.</p>}
      {movimenti.length === 0 ? <p>Nessun movimento con data nel periodo.</p> :
        <div className="max-h-72 overflow-auto"><table className="w-full text-right tabular-nums" aria-label="Cassa giornaliera a 13 settimane">
          <thead className="sticky top-0 bg-card"><tr><th className="text-left">Giorno</th><th>Entrate</th><th>Uscite</th>{scenario && <th>Fonti nette</th>}<th>Saldo</th></tr></thead>
          <tbody>{movimenti.map(g => <tr key={g.data} className="border-t">
            <th className="py-2 text-left font-normal">{dataIt(g.data)}</th><td>{euro(g.entrate)}</td><td>{euro(g.uscite)}</td>
            {scenario && <td>{euro(g.finanziamenti)}</td>}<td className={g.saldo < 0 ? "font-semibold text-destructive" : ""}>{euro(g.saldo)}</td>
          </tr>)}</tbody>
        </table></div>}
    </>}
    <details className="mt-3 border-t pt-3" onToggle={e=>estendi(e.currentTarget.open)}>
      <summary className="piano-apri cursor-pointer font-medium">Estendi al mese corrente e ai cinque successivi</summary>
      {sei && <div className="mt-2 space-y-2">
        <p className="text-xs text-muted-foreground">Dal {dataIt(oggi)} al {dataIt(sei.giorni[sei.giorni.length-1].data)}. Solo flussi disponibili, arretrati riportati a oggi. Il minimo giornaliero evidenzia scoperti anche se il mese chiude in positivo.</p>
        {avvisi || sei.esclusi ? <p role="status">Proiezione parziale. Controlla prima i movimenti esclusi.</p> :
          <p className="font-medium">{sei.picco ? "Scoperto massimo " + euro(sei.scoperto) + " il " + dataIt(sei.picco) : "Nessuno scoperto sui flussi inseriti nel semestre"}</p>}
        <div className="overflow-auto"><table aria-label="Cassa nei sei mesi" className="w-full whitespace-nowrap text-right text-xs tabular-nums">
          <thead><tr><th className="text-left">Mese</th><th>Entrate</th><th>Uscite</th>{scenario && <th>Fonti nette</th>}<th>Minimo giornaliero</th><th>Saldo finale</th></tr></thead>
          <tbody>{sei.mesi.map(m=><tr key={m.data} className="border-t">
            <th className="py-2 text-left font-normal">{m.data.split("-").reverse().join("/")}</th>
            <td>{euro(m.entrate)}</td><td>{euro(m.uscite)}</td>{scenario && <td>{euro(m.finanziamenti)}</td>}
            <td className={m.minimo<0?"font-semibold text-destructive":""}>{euro(m.minimo)}</td><td>{euro(m.saldo)}</td>
          </tr>)}</tbody>
        </table></div>
      </div>}
    </details>
  </details>;
}
