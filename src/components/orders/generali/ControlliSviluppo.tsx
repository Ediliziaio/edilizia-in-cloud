import { lazy, Suspense, useState } from "react";
import { Link } from "react-router-dom";
import { useGeneraleInvestitori } from "@/hooks/useGeneraleInvestitori";
import { useUnitaGenerale } from "@/hooks/useGeneraleUnita";
import type { RiepilogoGenerale } from "@/lib/orders/commesseGenerali";
import { controlliFonti, controlliPiano, controlliUnita } from "@/lib/orders/generali/controlliSviluppo";
import { euroPreciso } from "./unita/aspetto";

const ChiudiVerifiche = lazy(()=>import("./ChiudiVerifiche"));
const Attivita = lazy(()=>import("./AttivitaVerifica"));
const percorsi = {
  investitori:["investitori&vista-investitori=fonti","Apri banca e soci"],
  unita:["unita","Apri unità"],
  voci:["piano&vista-piano=voci","Apri voci"],
  cassa:["piano&vista-piano=cassa","Apri cassa"],
};

export default function ControlliSviluppo({r,telefono,modifica}:{
  r:RiepilogoGenerale;telefono:boolean;modifica:boolean;
}) {
  const i=useGeneraleInvestitori(r);
  const u=useUnitaGenerale(r.generale.id);
  const [assegna,mostra]=useState(false);
  const n=i.controlloPiano;
  const url="/azienda/ordini/"+r.generale.id+"?scheda=";
  if (n.isLoading || n.scadenzeCaricamento) return <p role="status">Confronto tra budget, vendite e fonti…</p>;
  if (n.isError || n.scadenzeErrore) return <p role="alert">Controllo del piano incompleto. <button className="underline" onClick={()=>{n.refetch();n.rileggiScadenze();}}>Riprova</button></p>;
  const p=n.piano;
  if (!p || !n.voci.length) return <Link className="underline" to={url+percorsi.voci[0]}>Completa il piano per confrontare budget, vendite e fonti</Link>;
  if (p.chiusa || !n.reale?.permessi?.costi || !n.reale.permessi.importi) return null;
  const problemi=i.isError || u.isError || (!u.isLoading && !u.data?.permessi.importi);
  const controlli=[
    ...(!i.isError && !i.isLoading ? controlliFonti(p,i.fonti,i.movimenti,i.oggi):[]),
    ...controlliPiano(n.voci,p),
    ...(!u.isError && u.data?.permessi.importi ? controlliUnita(u.data.unita,n.voci):[]),
  ];
  const margine=p.confronto.totali.margine;
  const variazione=Math.round((margine.stima-margine.previsto)*100)/100;
  const titoli=[...new Set([...controlli.map(c=>c.titolo),...i.verifichePiano])];
  return <section className="generale-panel space-y-3 p-4 text-sm" aria-label="Controlli sullo sviluppo">
    <h3 className="font-semibold">Controlli sullo sviluppo · {i.pianoInBozza?"Bozza":"Versione"} {n.inVista?.numero}</h3>
    {problemi && <p role="alert">Controlli parziali su fonti o unità. <button className="underline" onClick={()=>{i.refetch();void u.refetch();}}>Riprova</button></p>}
    {(i.isLoading || u.isLoading) && <p role="status">Verifica delle fonti e delle unità…</p>}
    {p.budgetCompleto===false ? <p>Margine da verificare. Completa le stime e le attribuzioni.</p> :
      variazione!==0 && <p>Margine di piano {euroPreciso(margine.previsto)} · Stima finale {euroPreciso(margine.stima)} · <strong>{variazione>0?"+":""}{euroPreciso(variazione)}</strong></p>}
    {controlli.length>0 ? <details>
      <summary className="piano-apri font-medium">{controlli.length} {controlli.length===1?"verifica":"verifiche"} · {controlli[0].titolo}</summary>
      <ul className="max-h-96 divide-y overflow-auto">{controlli.map((c,k)=><li className="py-3" key={k}>
        <strong>{c.titolo}</strong><p className="break-words">{c.motivo}</p>
        {telefono && c.destinazione==="investitori" ? <span>Modifica le fonti da tablet o computer.</span> :
          <Link className="inline-flex min-h-10 items-center text-primary underline" to={url+percorsi[c.destinazione][0]}>{percorsi[c.destinazione][1]}</Link>}
      </li>)}</ul>
    </details> : !problemi && !i.isLoading && !u.isLoading && <p>Nessun avviso nei controlli eseguiti.</p>}
    {controlli.some(c=>c.destinazione==="investitori") && p.calendarioCompleto!==false &&
      <Link className="block text-primary underline" to={url+percorsi.cassa[0]}>Confronta impegni e versamenti in Cassa</Link>}
    {modifica && n.inVista?.id && !problemi && !i.isLoading && !u.isLoading &&
      p.budgetCompleto && r.figlie.every(f=>f.divisa || u.data?.unita.some(x=>x.orderId===f.id && !x.divisaIl)) &&
      <Suspense fallback={null}><ChiudiVerifiche key={n.inVista.id} id={r.generale.id} versione={n.inVista.id}
        aggiornando={i.aggiornamentoControlli || u.isFetching || u.isPaused}
        aperte={controlli.map(c=>c.codice)} /></Suspense>}
    {modifica && n.inVista?.id && titoli.length>0 && <>
      <button className="min-h-10 font-medium text-primary underline" aria-expanded={assegna} onClick={()=>mostra(!assegna)}>Assegna una verifica</button>
      {assegna && <Suspense fallback={<p>Caricamento attività…</p>}><Attivita generale={r.generale} oggi={i.oggi} anomalie={titoli} automatiche={new Map(controlli.map(c=>[c.titolo,n.inVista!.id+":"+c.codice]))}/></Suspense>}
    </>}
  </section>;
}
