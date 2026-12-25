import {useState} from "react";
import {BarChart, Bar, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis} from "recharts";
import {humanTaskLabel,euroBreve,andamentoOperazioni,importoAI,scaricaDatiAI} from "@/lib/agentMeasures";
import type {useCompanyAiSpendStats} from "@/hooks/ai-provider";
import {useT} from "@/lib/campo/lingua/LinguaCampo";
import {Button} from "@/components/ui/button";

type Dati=NonNullable<ReturnType<typeof useCompanyAiSpendStats>["data"]>;
export function AndamentoAI({dati,giorni,costi=false,apri}:{dati:Dati;giorni:number;costi?:boolean;apri?:()=>void}) {
  const t=useT();
  const [scelta,seleziona]=useState<string|null>(null);
  const filtro=dati.by_task.some(r=>r.task_kind===scelta)?scelta:null;
  const {corrente,totale,prima,dal,al}=andamentoOperazioni(dati.storico,dati.fine,giorni,filtro);
  const misura=costi?"spesa":"operazioni";
  const valore=(v:number)=>costi?euroBreve(v):v.toLocaleString("it-IT");
  const differenza=totale[misura]-prima[misura];
  const nome=filtro===null?t("Tutte le categorie"):t(humanTaskLabel(filtro));
  const quota=(n:number)=>dati.total_spent_eur>0?n/dati.total_spent_eur*100:0;
  const [espanso,espandi]=useState(false);
  return <section className="rounded-xl border bg-card text-sm shadow-sm">
    <div className="grid min-w-0 lg:grid-cols-[minmax(0,1.45fr)_minmax(300px,1fr)]">
      <div className="min-w-0 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold">{t(costi?"Spesa giornaliera":"Operazioni AI aziendali")}</h3>
          {apri && <Button variant="link" className="h-auto p-0" onClick={apri}>{t("Vedi i costi")} →</Button>}
        </div>
        <div className="my-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <strong className="text-3xl tracking-tight tabular-nums">{valore(totale[misura])}</strong>
          <span className="text-muted-foreground">{costi?totale.operazioni+" "+t("operazioni"):euroBreve(totale.spesa)}</span>
          {costi && totale.operazioni>0 && <span className="text-xs text-muted-foreground">{importoAI(totale.spesa/totale.operazioni)} / {t("operazione")}</span>}
        </div>
        <p className="text-xs text-muted-foreground">{nome} · {corrente[0].giorno} – {corrente.at(-1)?.giorno} · {t("oggi parziale")}</p>
        <div className="mb-3 mt-2 flex flex-wrap items-center gap-2 text-xs">
          <b className="rounded-md bg-muted px-2 py-1 tabular-nums">{differenza>0?"+":""}{valore(differenza)}</b>
          <span>{t("rispetto al periodo precedente")} ({dal} – {al} · {valore(prima[misura])})</span>
        </div>
        {totale.operazioni || totale.spesa ? <ResponsiveContainer width="100%" height={165}>
          <BarChart data={corrente} margin={{left:-18,top:8}}>
            <CartesianGrid vertical={false} strokeDasharray="3 3" className="stroke-border"/>
            <XAxis dataKey="giorno" tick={{fontSize:11}} minTickGap={20} axisLine={false} tickLine={false}/>
            <YAxis tick={{fontSize:10}} allowDecimals={costi} axisLine={false} tickLine={false}/>
            <Tooltip formatter={v=>valore(Number(v))} contentStyle={{backgroundColor:"hsl(var(--card))",borderRadius:10}}/>
            <Bar dataKey={misura} name={t(costi?"Spesa":"Operazioni")} fill={costi?"rgb(var(--brand-orange-600, 234 88 12))":"var(--blu)"} radius={[4,4,0,0]} maxBarSize={38}/>
          </BarChart>
        </ResponsiveContainer> : <p className="py-3">{t("Nessuna operazione AI registrata nel periodo.")}</p>}
      </div>
      <div className="min-w-0 border-t p-4 lg:border-l lg:border-t-0">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-semibold">{t(costi?"Spesa per categoria":"Operazioni per categoria")}</h3>
          {filtro!==null && <Button variant="link" size="sm" onClick={()=>seleziona(null)}>{t("Azzera")}</Button>}
        </div>
        <p className="mb-2 mt-1 text-xs text-muted-foreground">{t("Seleziona una categoria per filtrare il grafico.")}</p>
        <div className="max-h-64 overflow-auto">
          {[...dati.by_task].sort((a,b)=>costi?b.total_spent_eur-a.total_spent_eur:b.n_calls-a.n_calls).map(r=>{
            const percentuale=costi?quota(r.total_spent_eur):dati.total_calls?r.n_calls/dati.total_calls*100:0;
            return <button type="button" aria-pressed={filtro===r.task_kind} key={r.task_kind} onClick={()=>seleziona(filtro===r.task_kind?null:r.task_kind)}
              className="block w-full rounded-md p-2 text-left hover:bg-muted aria-pressed:bg-muted">
              <span className="flex flex-wrap justify-between gap-x-2"><span className="break-words">{t(humanTaskLabel(r.task_kind))}</span>
                <span className="tabular-nums"><b>{valore(costi?r.total_spent_eur:r.n_calls)}</b> <span className="text-xs text-muted-foreground">{percentuale.toLocaleString("it-IT",{maximumFractionDigits:1})}%</span></span></span>
              <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-muted-foreground/10"><span className={costi?"block h-full rounded-full bg-orange-500":"block h-full rounded-full bg-slate-600"} style={{width:Math.max(0,percentuale)+"%"}}/></span>
            </button>;
          })}
        </div>
      </div>
    </div>
    <div className="flex flex-wrap items-center gap-3 border-t px-4 py-2 text-xs">
      <button className="font-medium text-primary" aria-expanded={espanso} onClick={()=>espandi(!espanso)}>{t(espanso?"Chiudi dettaglio":"Dettaglio operazioni")}</button>
      <span className="min-w-0 flex-1 basis-60 text-muted-foreground">{t("Una conversazione può generare più operazioni. I costi delle due viste possono sovrapporsi.")}</span>
      <Button variant="outline" size="sm" className="h-8 px-2.5 text-xs" onClick={()=>scaricaDatiAI("andamento-ai-"+dati.fine,[["Data","Categoria","Operazioni","Spesa EUR"],...corrente.map(r=>[r.data,nome,r.operazioni,r.spesa])])}>{t("CSV giornaliero")}</Button>
    </div>
    {espanso && <div className="max-h-64 overflow-auto border-t px-4">
      <table className="w-full text-right tabular-nums"><thead className="sticky top-0 bg-card"><tr><th className="py-2 text-left">{nome}</th><th>{t("Operazioni")}</th><th>{t("Spesa")}</th></tr></thead>
      <tbody>{[...corrente].reverse().map(r=><tr key={r.data} className="border-t"><td className="py-2 text-left">{r.giorno}</td><td>{r.operazioni}</td><td>{importoAI(r.spesa)}</td></tr>)}</tbody></table>
    </div>}
  </section>;
}
