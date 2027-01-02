import { UniformSelect } from "@/components/ui/uniform-select";
import { SettimanaSquadra } from "./SettimanaSquadra";
import { useState } from "react";
import { usePermissions } from "@/hooks/usePermissions";
import { oggiRoma } from "@/hooks/useOperai";
import { useBozzaGiornata } from "@/hooks/useProgrammazioneGiornata";
import { interventoDaCommessa, siSovrappongono, spostaGiorno, type Intervento } from "@/lib/programmazione/giornata";
import { dataCivileValida } from "@/lib/programmazione/assegnazioni";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { CalendarRange, ChevronDown } from "lucide-react";

type Props = { orderId:string; faseId:string|null; titolo:string; lavorativo:(giorno:string)=>boolean };

export function TurniLavorazione(props:Props) {
  const t=useT();
  const [aperto,apri]=useState(false);
  const [revision,aggiorna]=useState(0);
  const [data,cambia]=useState(()=>spostaGiorno(oggiRoma(),1));
  return <section className="rounded-xl border">
    <button type="button" aria-expanded={aperto} onClick={()=>apri(!aperto)} className="flex min-h-10 w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-[13px] font-semibold hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      <CalendarRange className="size-4 shrink-0 text-muted-foreground" aria-hidden="true"/>{t("Programma turni · giorno o settimana")}
      <ChevronDown className={cn("ml-auto size-4 shrink-0 text-muted-foreground", aperto && "rotate-180")} aria-hidden="true"/>
    </button>
    {revision>0 && <p role="status" className="px-3 pb-2 text-xs text-muted-foreground">{t("Turni salvati in bozza. Pubblica da Programmazione.")}</p>}
    {aperto && <div className="space-y-3 border-t p-3">
      <p className="text-xs text-muted-foreground">{t("Modifica la bozza di Programmazione per questo giorno. Incarichi e rapportini restano invariati.")}</p>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" size="sm" className="h-8" disabled={!dataCivileValida(data)} onClick={()=>cambia(spostaGiorno(data,-7))}>{t("Settimana precedente")}</Button>
        <input aria-label={t("Giorno del turno")} type="date" className="h-8 rounded-md border bg-background px-2 text-[13px]" value={data} onChange={e=>cambia(e.target.value)}/>
        <Button type="button" variant="outline" size="sm" className="h-8" disabled={!dataCivileValida(data)} onClick={()=>cambia(spostaGiorno(data,7))}>{t("Settimana successiva")}</Button>
        {[0,1,2].map((n,i)=><Button type="button" key={n} size="sm" variant="ghost" className="h-8" onClick={()=>cambia(spostaGiorno(oggiRoma(),n))}>{[t("Oggi"),t("Domani"),t("Dopodomani")][i]}</Button>)}
      </div>
      {dataCivileValida(data) && (props.lavorativo(data) ? <Giorno key={data+revision} completata={()=>aggiorna(v=>v+1)} {...props} data={data}/> : <p role="status">{t("Giorno di chiusura del cantiere")}</p>)}
    </div>}
  </section>;
}

function Giorno({data,orderId,faseId,titolo,lavorativo,completata}:Props & {data:string;completata:()=>void}) {
  const t=useT();
  const p=usePermissions();
  const d=useBozzaGiornata(data);
  const [inizio,da]=useState("08:00");
  const [fine,a]=useState("12:00");
  const [persona,scegli]=useState("");
  const [approvata,approva]=useState(false);
  const g=d.giornata;
  if(d.caricamento||d.caricamentoConfig) return <p>{t("Caricamento turni…")}</p>;
  if(!g||g.giorno!==data||!d.nelDatabase||d.errore||d.erroreConfig||d.erroreServer||!p.canEditOrders||p.solaLettura||p.isLoading||p.loadError)
    return <p role="alert">{t("Programmazione condivisa non disponibile.")}</p>;
  if(d.server?.stato==="pubblicata"||d.salvataggio==="conflitto"||d.salvataggio==="errore"||g.parziale)
    return <p role="alert">{t("Apri Programmazione per verificare la giornata prima di modificarla.")}</p>;
  const busy=d.salvataggio!=="salvato"||d.pubblicando;
  if(d.propostaAttiva && !approvata) return <div className="space-y-2 text-sm">
    <p>{t("La bozza iniziale comprende anche gli altri interventi proposti per la giornata. Controllali prima di modificare i turni.")}</p>
    <ul className="max-h-36 overflow-auto">{g.interventi.map(i=><li key={i.id}>{i.titolo} · {i.inizio} {i.fine} · {i.persone.length} {t("persone")}</li>)}</ul>
    <Button type="button" size="sm" variant="outline" className="h-8" onClick={()=>approva(true)}>{t("Continua con questa proposta")}</Button>
  </div>;
  const righe=g.interventi.filter(i=>i.tipo==="commessa"&&i.orderId===orderId&&(i.faseId??null)===faseId);
  const persone=d.persone.filter(x=>x.operaio);
  const disponibile=(id:string,r:Pick<Intervento,"inizio"|"fine">,escludi?:string)=>persone.some(x=>x.id===id&&!x.assenza)
    && !g.interventi.some(i=>i.id!==escludi&&i.persone.includes(id)&&(!i.inizio||!i.fine||!r.inizio||!r.fine||siSovrappongono(i,{...i,...r})));
  const nome=(id:string)=>{const x=d.persone.find(y=>y.id===id);return x?x.nome+" "+x.cognome:t("Persona non disponibile")};
  const squadra=d.squadre?.find(x=>"team-"+x.id===persona);
  const gruppo=squadra?[...new Set(squadra.componenti)]:[persona];
  const bloccati=gruppo.filter(id=>!disponibile(id,{inizio,fine}));
  const opzioni=(r:Pick<Intervento,"inizio"|"fine">,escludi?:string)=>persone.map(x=><option key={x.id} value={x.id} disabled={!disponibile(x.id,r,escludi)}>{nome(x.id)} {x.assenza||(!disponibile(x.id,r,escludi)?t("Occupato"):"")}</option>);
  const campi="h-8 min-w-0 max-w-full rounded-md border bg-background px-2 text-[13px]";
  return <fieldset disabled={busy} className="space-y-2 text-[13px]">
    <legend className="font-medium">{titolo}</legend>
    {righe.map(r=><div key={r.id} className="flex flex-wrap items-center gap-2 border-b py-2">
      {r.inizio||t("In giornata")} {r.fine&&"– "+r.fine}
      {r.persone.map(id=><label key={id}>{nome(id)} {r.capoId!==id && !r.richiede?.length && <UniformSelect disabled={busy} aria-label={t("Sostituisci per questo giorno") + " · " + nome(id)} className={campi} value="" onChange={e=>{
        const nuovo=e.target.value;
        if(!disponibile(nuovo,r,r.id)||r.persone.includes(nuovo))return;
        d.cambia(base=>({...base,interventi:base.interventi.map(i=>i.id===r.id?{...i,persone:i.persone.map(v=>v===id?nuovo:v)}:i)}));
      }}><option value="">{t("Sostituisci per questo giorno")}</option>{persone.filter(x=>!r.persone.includes(x.id)&&disponibile(x.id,r,r.id)).map(x=><option key={x.id} value={x.id}>{nome(x.id)}</option>)}</UniformSelect>}</label>)}
    </div>)}
    <div className="flex flex-wrap items-center gap-2">
      <UniformSelect disabled={busy} aria-label={t("Operaio del turno")} className={campi} value={persona} onChange={e=>scegli(e.target.value)}><option value="">{t("Scegli operaio")}</option>{opzioni({inizio,fine})}
        {d.squadre?.map(x=><option key={x.id} value={"team-"+x.id}>{t("Squadra")} · {x.nome}</option>)}
      </UniformSelect>
      <input type="time" aria-label={t("Inizio turno")} className={campi} value={inizio} onChange={e=>da(e.target.value)}/>
      <input type="time" aria-label={t("Fine turno")} className={campi} value={fine} onChange={e=>a(e.target.value)}/>
      <Button type="button" size="sm" variant="outline" className="h-8" disabled={!inizio||!fine||fine<=inizio||!gruppo.length||bloccati.length>0} onClick={()=>{
        const c=d.commesse.find(x=>x.id===orderId);
        const r=interventoDaCommessa(c??{id:orderId,codice:null,cliente:null,descrizione:titolo,indirizzo:null,inizio:null},{faseId,inizio,fine,persone:gruppo});
        d.cambia(base=>({...base,interventi:[...base.interventi,r]}));
        scegli("");
      }}>{t("Aggiungi alla bozza")}</Button>
    </div>
    {squadra && <p>{gruppo.map(nome).join(", ")||t("Squadra vuota")}</p>}
    {persona && bloccati.length>0 && <p role="alert">{t("Assenti o già impegnati")} · {bloccati.map(nome).join(", ")}</p>}
    {fine && inizio && fine<=inizio && <p role="alert">{t("La fine deve essere successiva all’inizio.")}</p>}
    {!persona && <p className="text-muted-foreground">{t("Scegli un operaio o una squadra per selezionare i giorni della settimana.")}</p>}
    {persona && gruppo.length>0 && inizio && fine>inizio && <SettimanaSquadra
      key={JSON.stringify([d.companyId,persona,gruppo,inizio,fine])} dati={d} data={data} completata={completata}
      nomi={gruppo.map(nome)} lavorativo={lavorativo}
      piano={{persone:gruppo,inizio,fine,faseId,commessa:d.commesse.find(x=>x.id===orderId)??{id:orderId,codice:null,cliente:null,descrizione:titolo,indirizzo:null,inizio:null}}}/>}
    <p role="status" className="text-xs text-muted-foreground">{busy?t("Salvataggio…"):d.propostaAttiva?t("Il primo salvataggio include la proposta automatica della giornata. Verificala in Programmazione."):t("Pubblica i turni da Programmazione.")}</p>
  </fieldset>;
}
