import type { PagamentoInteressi } from "@/lib/orders/generali/oneriDebito";
import { useState } from "react";
import { useFontiGenerale, useMovimentiFonti } from "@/hooks/useGeneraleInvestitori";
import type { PianoCalcolato } from "@/lib/orders/generali/pianoConti";
import { provaCopertura } from "@/lib/orders/generali/controlliSviluppo";
import { euroPreciso } from "../unita/aspetto";
import { nomeMese } from "./formato";
import { format } from "date-fns";

export function ProvaCopertura({id,piano}:{id:string;piano:PianoCalcolato}) {
  const f=useFontiGenerale(id);
  const m=useMovimentiFonti(id);
  const [impegni,cambia]=useState(false);
  const [programmati,includi]=useState(false);
  const [ritardo,sposta]=useState(0);
  const [calcola,imposta]=useState(false);
  const [pagamento,frequenza]=useState<PagamentoInteressi>("scadenza");
  const [scelte,seleziona]=useState<string[]>([]);
  const [separati,conferma]=useState(false);
  const voci=piano.confronto.costi.flatMap(({voce:v})=>v?.categoria==="finanziari" && v.importo>0 && v.mese?[v]:[]);
  const sostituisci=voci.filter(v=>scelte.includes(v.id)).map(v=>v.id);
  if (f.isError || m.isError) return <p role="alert">Fonti non disponibili. <button className="underline" onClick={()=>{void f.refetch();void m.refetch();}}>Riprova</button></p>;
  if (f.isLoading || m.isLoading) return <p role="status">Lettura delle fonti…</p>;
  if (!f.data?.length || !m.data) return null;
  const prova=provaCopertura(piano,f.data,m.data,format(new Date(),"yyyy-MM-dd"),impegni,ritardo,programmati,calcola?{pagamento,sostituisci}:undefined);
  if (!prova) return null;
  return <section className="generale-panel my-3 min-w-0 space-y-3 p-4 text-sm">
    <h3 className="font-semibold">Il budget regge alle scadenze dei prestiti?</h3>
    <p>Simulazione separata sulla versione del budget selezionata, a saldo iniziale zero e senza IVA. Include i movimenti confermati di capitale e i rimborsi del debito. Le rate automatiche dividono il capitale residuo in quote mensili fino alla scadenza. Di base valgono gli oneri del budget.</p>
    <div className="flex flex-wrap items-center gap-3">
      <label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={impegni} onChange={e=>cambia(e.target.checked)}/>Simula anche gli impegni residui alla data di inizio</label>
      <label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={programmati} onChange={e=>includi(e.target.checked)}/>Includi movimenti programmati e accolli futuri</label>
      <label>Ritarda tutte le entrate di budget <select className="min-h-11 rounded border bg-background px-2" value={ritardo} onChange={e=>sposta(Number(e.target.value))}>
        {[0,1,3,6].map(n=><option key={n} value={n}>{n===1?"1 mese":n+" mesi"}</option>)}</select></label>
    </div>
    <label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={calcola} onChange={e=>imposta(e.target.checked)}/>Ricalcola interessi e spese dalle fonti</label>
    {calcola && <fieldset className="space-y-2 border-t pt-3">
      <legend className="font-medium">Simulazione degli oneri</legend>
      <p>Interesse semplice sul capitale residuo per i giorni effettivi divisi per 365, al tasso annuo della fonte. Pagamenti inclusi alle loro date, spese iniziali al netto delle spese già incluse. Le ipotesi non cambiano il piano.</p>
      <label>Interessi residui <select className="min-h-11 rounded border bg-background px-2" value={pagamento} onChange={e=>frequenza(e.target.value as PagamentoInteressi)}>
        <option value="scadenza">Alla scadenza</option><option value="mensile">A fine mese</option><option value="trimestrale">A fine trimestre</option>
      </select></label>
      {voci.length>0 && <>
        <p>Seleziona solo le voci già coperte dal calcolo. Le altre restano nel budget, incluse eventuali garanzie.</p>
        {voci.map(v=><label key={v.id} className="flex min-h-10 items-center gap-2"><input type="checkbox" checked={sostituisci.includes(v.id)} onChange={e=>{conferma(false);seleziona(e.target.checked?[...sostituisci,v.id]:sostituisci.filter(id=>id!==v.id));}}/>{v.descrizione} · {euroPreciso(v.importo)}</label>)}
        {!sostituisci.length && <label className="flex min-h-10 items-center gap-2"><input type="checkbox" checked={separati} onChange={e=>conferma(e.target.checked)}/>Gli oneri calcolati sono aggiuntivi rispetto alle voci elencate</label>}
      </>}
    </fieldset>}
    {calcola && voci.length>0 && !sostituisci.length && !separati ? <p role="status">Indica come trattare le voci esistenti per evitare doppi conteggi.</p> : prova.blocchi.length ? <div role="alert">Simulazione sospesa{prova.blocchi.map(n=><p key={n}>{n}</p>)}</div> : <>
    {calcola && <p className="border-t pt-3 tabular-nums">Interessi {euroPreciso(prova.oneri.interessi)} · Spese {euroPreciso(prova.oneri.spese)} · Budget sostituito {euroPreciso(prova.oneri.sostituito)} · <strong>Variazione costi {prova.oneri.differenza>0?"+":""}{euroPreciso(prova.oneri.differenza)}</strong></p>}
    <p aria-live="polite">{prova.primo ? <>Primo mese scoperto · {nomeMese(prova.primo.mese)}. Da coprire nel mese più esposto · <strong>{euroPreciso(-prova.minimo.saldo)} a {nomeMese(prova.minimo.mese)}</strong>.</> : "Nessun saldo negativo nei flussi inclusi."}</p>
    {prova.note.map(n=><p key={n} className="text-xs">{n}</p>)}
    <details><summary className="piano-apri">Controlla i saldi mensili</summary>
      <ul className="max-h-80 divide-y overflow-auto sm:hidden">
        {prova.mesi.map(x=><li key={x.mese} className="py-2 tabular-nums">
          <div className="flex flex-wrap justify-between gap-1 font-semibold">
            <span>{nomeMese(x.mese)}</span>
            <span className={x.saldo<0?"generale-negative":""}>Saldo {euroPreciso(x.saldo)}</span>
          </div>
          {x.rata>0 && <p>Rimborso simulato {euroPreciso(x.rata)}</p>}
          {(x.interessi>0 || x.spese>0) && <p>Interessi {euroPreciso(x.interessi)} · Spese {euroPreciso(x.spese)}</p>}
          {x.accollo>0 && <p>Accollo {euroPreciso(x.accollo)}</p>}
          <p className="text-xs">Flusso di piano {euroPreciso(x.piano)} · Fonti nette {euroPreciso(x.capitale)}</p>
        </li>)}
      </ul>
      <div className="hidden max-h-80 overflow-auto sm:block"><table className="w-full whitespace-nowrap text-right text-xs tabular-nums">
        <thead className="sticky top-0 bg-card"><tr>{["Mese","Entrate − uscite","Fonti − rimborsi e riparti","Saldo cumulato"].map(h=><th key={h} className="p-2">{h}</th>)}</tr></thead>
        <tbody>{prova.mesi.map(x=><tr key={x.mese} className="border-t"><th className="p-2">{nomeMese(x.mese)}
            {x.rata>0 && <small className="block">Rimborso simulato {euroPreciso(x.rata)}</small>}
            {(x.interessi>0 || x.spese>0) && <small className="block">Interessi {euroPreciso(x.interessi)} · Spese {euroPreciso(x.spese)}</small>}
            {x.accollo>0 && <small className="block">Accollo {euroPreciso(x.accollo)}</small>}</th>
          <td className="p-2">{euroPreciso(x.piano)}</td><td className="p-2">{euroPreciso(x.capitale)}</td>
          <td className={x.saldo<0?"generale-negative p-2":"p-2"}>{euroPreciso(x.saldo)}</td></tr>)}</tbody>
      </table></div>
    </details>
    </>}
  </section>;
}
