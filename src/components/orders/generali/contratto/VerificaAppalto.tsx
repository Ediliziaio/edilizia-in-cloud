import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useState } from "react";
import { Link } from "react-router-dom";
import { CalendarDays, ChartNoAxesCombined } from "lucide-react";
import { useFotografieGenerale, useGeneralePianoNumeri } from "@/hooks/useGeneralePiano";
import { oggiIso, type DatiContratto } from "@/lib/orders/generali/contratto";
import { aggiungiMesi } from "@/lib/orders/generali/pianoCategorie";
import type { Subappalto } from "@/lib/orders/generali/subappalti";
import { agendaAppalto, ipotesiRiparto, confrontoSal, marginiLavori, simulaRitardo } from "@/lib/orders/generali/verificaAppalto";
import type { PropsScheda } from "../tipiScheda";
import { euro, dataIt } from "./formato";

type Props = Pick<PropsScheda,"riepilogo"> & { contratto:DatiContratto; sub:Subappalto[]|null };
const periodo = (m:string|null) => m ? m.slice(5,7)+"/"+m.slice(0,4) : "—";

export function VerificaAppalto(props:Props) {
  const [aperto,setAperto] = useState(false);
  const ids = props.contratto.sal.flatMap(s=>s.registro && s.registro.stato!=="svincolata" ? [s.registro.id] : []);
  const agenda = agendaAppalto(props.contratto);
  const oggi = oggiIso();
  return <>
    <details className="rounded-lg border px-3 py-2">
      <summary className="cursor-pointer text-sm font-medium"><CalendarDays className="mr-2 inline size-4"/>Scadenziario · {agenda.length} aperte
        {agenda.some(a=>a.data && a.data<oggi) && <span className="ml-2 text-destructive">Scadenze superate</span>}
      </summary>
      {!agenda.length && <p className="mt-2 text-xs">Nessuna garanzia, ritenuta o anticipazione aperta.</p>}
      {ids.length>0 ? <DateRegistro ids={ids} {...props}/> : <Elenco agenda={agenda}/>}
    </details>
    {props.riepilogo.permessi.margini && props.riepilogo.permessi.costi &&
      <details className="rounded-lg border px-3 py-2" onToggle={e=>setAperto(e.currentTarget.open)}>
        <summary className="cursor-pointer text-sm font-medium"><ChartNoAxesCombined className="mr-2 inline size-4"/>Report mensile · SAL, margini e liquidità</summary>
        {aperto && <Report key={props.riepilogo.generale.id} {...props}/>}
      </details>}
  </>;
}

function DateRegistro({ids,contratto,riepilogo}:Props & {ids:string[]}) {
  const q = useQuery({
    queryKey:["ritenute-garanzia","appalto",riepilogo.generale.id,ids],
    queryFn:async()=>{
      const {data,error}=await supabase.from("ritenute_garanzia").select("id,data_svincolo_prevista")
        .eq("order_id",riepilogo.generale.id).in("id",ids);
      if(error) throw error;
      return new Map(data.map(r=>[r.id,r.data_svincolo_prevista] as const));
    },
  });
  return <>
    {q.isError && <button onClick={()=>void q.refetch()}>Date registro non disponibili · Riprova</button>}
    <Elenco agenda={agendaAppalto(contratto,q.data)}/>
    <Link to="/azienda/ritenute-garanzia" className="underline">Apri registro ritenute</Link>
  </>;
}

function Elenco({agenda}:{agenda:ReturnType<typeof agendaAppalto>}) {
  return <>
    {agenda.map((a,i)=><div key={i} className="mt-2 flex flex-wrap justify-between gap-2 border-t pt-2 text-xs">
      <span>{a.nome}</span><strong>{euro(a.importo)}</strong>
      <span className={a.data && a.data<oggiIso()?"text-destructive":""}>{a.data ? dataIt(a.data) : "Data da definire"}</span>
    </div>)}
  </>;
}

function Report({riepilogo,contratto,sub}:Props) {
  const corrente = oggiIso().slice(0,7);
  const [mese,setMese] = useState(aggiungiMesi(corrente,-1));
  const [ritardo,setRitardo] = useState(3);
  const id = riepilogo.generale.id;
  const storico = useFotografieGenerale(id);
  const foto = storico.data?.find(f=>f.mese.slice(0,7)===mese);
  const n = useGeneralePianoNumeri(riepilogo);
  const p = n.piano;
  const base = "/azienda/ordini/"+id+"?scheda=piano&vista-piano=";
  const [riparto,setRiparto]=useState(false);
  const diretti=p ? marginiLavori(p.confronto,riepilogo.figlie) : [];
  const ipotesi=ipotesiRiparto(diretti,contratto.sal);
  const cassa = p && simulaRitardo(p.cassa.stima,corrente,ritardo);
  const sal = confrontoSal(contratto.sal,sub??[],mese);
  const tutti = confrontoSal(contratto.sal,sub??[]);
  return <div className="mt-3 space-y-3 text-xs tabular-nums">
    <label className="flex flex-wrap items-center gap-2 font-medium">Mese del report
      <input type="month" className="rounded border bg-background p-1" value={mese} max={corrente}
        onChange={e=>{if(e.target.value && e.target.value<=corrente)setMese(e.target.value)}}/>
    </label>
    <div className="overflow-auto"><table className="w-full whitespace-nowrap text-right [&_td]:p-2 [&_th]:p-2">
      <thead><tr><th className="text-left">Periodo</th><th>SAL attivi</th><th>SAL passivi</th><th>Differenza</th></tr></thead>
      <tbody>{[sal,tutti].map((s,i)=><tr key={i} className="border-t"><th className="text-left">{i?"Da inizio contratto":periodo(mese)}</th>
        <td>{euro(s.lordo)}</td><td>{sub?euro(s.passivi.lordo):"—"}</td><td>{sub?euro(s.differenza):"—"}</td></tr>)}</tbody>
    </table></div>
    <p className="text-muted-foreground">Importi lordi per data del SAL. La differenza esclude gli altri costi del cantiere. {sub ? "SAL contestati esclusi nel mese · "+sal.passivi.contestati : "SAL passivi non disponibili."}</p>
    {storico.isLoading ? "Caricamento storico…" : storico.isError ? <button onClick={()=>void storico.refetch()}>Storico non disponibile · Riprova</button> : foto ?
      <p className="rounded bg-muted p-3">Chiusura {periodo(mese)} · ricavi cumulati {euro(foto.ricaviReali)} · costi cumulati {euro(foto.costiReali)} · margine stimato {euro(foto.ricaviStima-foto.costiStima)}</p>
      : <p>Nessuna fotografia economica per questo mese. Il riepilogo SAL usa i documenti datati disponibili.</p>}
    <h4 className="border-t pt-3 text-sm font-semibold">Previsione aggiornata a oggi</h4>
    {n.isLoading ? "Caricamento piano…" : n.isError ? <button onClick={n.refetch}>Piano non disponibile · Riprova</button> : !p || !cassa ? "Piano da compilare" : <>
      <div className="overflow-auto"><table className="w-full whitespace-nowrap text-right [&_td]:p-2 [&_th]:p-2">
        <thead><tr><th className="text-left">Lavoro</th><th>Ricavi finali</th><th>Costi finali</th><th>Di cui a finire</th><th>Margine</th></tr></thead>
        <tbody>{(riparto && ipotesi ? ipotesi : diretti).map(r=><tr key={r.id} className="border-t">
          <th className="text-left">{r.nome}</th><td>{euro(r.ricavo)}</td><td>{euro(r.costo)}</td><td>{euro(r.residuo)}</td>
          <td className={r.margine!==null && r.margine<0?"text-destructive":""}>{r.margine===null?"Da attribuire":euro(r.margine)}</td>
        </tr>)}</tbody>
      </table></div>
      {ipotesi && <label className="flex items-center gap-2"><input type="checkbox" checked={riparto} onChange={e=>setRiparto(e.target.checked)}/>Simula riparto di ricavi e costi comuni in proporzione ai lavori dell’ultimo SAL</label>}
      <p>{riparto && ipotesi ? "Simulazione indicativa, senza modifiche al piano." : "Margini diretti prima del riparto dei costi comuni."} <Link className="underline" to={base+"voci"}>Verifica le attribuzioni</Link></p>
      <div className="rounded-lg bg-muted p-3">
        <label>Ritardo sugli incassi previsti <select className="rounded border bg-background p-1" value={ritardo} onChange={e=>setRitardo(Number(e.target.value))}>
          {[0,1,2,3,6,9,12].map(x=><option key={x} value={x}>{x} {x===1?"mese":"mesi"}</option>)}</select></label>
        <div className="my-2 grid gap-2 sm:grid-cols-3">
          <span>Picco base <strong className="block">{euro(cassa.base.importo)}</strong>{periodo(cassa.base.mese)}</span>
          <span>Picco simulato <strong className="block">{euro(cassa.scenario.importo)}</strong>{periodo(cassa.scenario.mese)}</span>
          <span>Liquidità aggiuntiva <strong className="block">{euro(cassa.extra)}</strong></span>
        </div>
        {(!p.calendarioCompleto || !p.budgetCompleto || n.scadenzeErrore) && <p>Stima parziale · verifica importi e date.</p>}
        <Link className="underline" to={base+"cassa"}>Apri il flusso di cassa</Link>
      </div>
    </>}
  </div>;
}
