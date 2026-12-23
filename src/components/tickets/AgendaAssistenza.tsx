import {conflittoVisita,codeAgenda,dataOraRoma,istanteRoma} from "@/lib/manutenzione/agenda";
import { useState } from "react";
import { Link } from "react-router-dom";
import { CalendarDays, MapPin, UserRound, ArrowUpRight, Mail, Phone, Navigation, MessageCircle, Save } from "lucide-react";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { TICKET_MOTIVI_GRATUITO, TICKET_MERCE_STATI, TICKET_STATI, type TicketListItem } from "@/types/tickets";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const giorno = new Intl.DateTimeFormat("sv-SE", { timeZone:"Europe/Rome" });
const ora = new Intl.DateTimeFormat("it-IT", { hour:"2-digit", minute:"2-digit",timeZone:"Europe/Rome" });
const nome = (p:TicketListItem["assignee"]) => [p?.first_name,p?.last_name].filter(Boolean).join(" ");
const stato = (r:TicketListItem) => TICKET_STATI.find(s=>s.value===r.status);
export function AgendaAssistenza({ tickets, apri,utente,fatture }: {utente?:string;fatture?:boolean;tickets:TicketListItem[];apri:(id:string)=>void}) {
  const t=useT();
  const [data,setData]=useState("");
  const titoli={aperti:"Aperti",miei:"I miei interventi",oggi:"Oggi",domani:"Domani",arretrati:"In ritardo",urgenti:"Urgenti",liberi:"Da assegnare",fatture:"Da fatturare"};
  const [filtro,setFiltro]=useState<keyof typeof titoli>("aperti");
  const code=codeAgenda(tickets,utente);
  const aperti=code[filtro==="fatture"&&!fatture?"aperti":filtro];
  const gruppi=new Map<string,TicketListItem[]>();
  for (const r of [...aperti].sort((a,b)=>(a.data_intervento_prevista||"z").localeCompare(b.data_intervento_prevista||"z"))) {
    const key=r.data_intervento_prevista?giorno.format(new Date(r.data_intervento_prevista)):"";
    if(data && key!==data) continue;
    if(!gruppi.has(key)) gruppi.set(key,[]);
    gruppi.get(key)!.push(r);
  }
  return <section className="space-y-3 rounded-xl border bg-background p-3 sm:p-5">
    <h2 className="flex items-center gap-2 font-semibold"><CalendarDays className="size-5 text-blue-700"/>{t("Agenda interventi")}</h2>
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {(Object.keys(titoli) as (keyof typeof titoli)[]).filter(k=>fatture||k!=="fatture").map(k=>
        <button key={k} type="button" aria-pressed={k===filtro} onClick={()=>{setFiltro(k);setData("")}}
          className="flex min-h-12 items-center justify-between gap-1 rounded-lg border px-3 text-left text-sm hover:bg-muted aria-pressed:border-blue-600 aria-pressed:bg-blue-50 aria-pressed:text-blue-900">
          {t(titoli[k])}<strong className="text-lg tabular-nums">{code[k].length}</strong>
        </button>)}
    </div>
    <div className="flex flex-wrap items-center gap-2">
      <input aria-label={t("Giorno intervento")} type="date" className="h-11 rounded-md border bg-background px-2" value={data} onChange={e=>{setData(e.target.value);if(["oggi","domani","arretrati"].includes(filtro))setFiltro("aperti")}}/>
      <Button variant="ghost" className="h-11" onClick={()=>{setData("");setFiltro("aperti")}}>{t("Azzera filtri")}</Button>
    </div>
    {!gruppi.size && <p role="status">{t("Nessuna richiesta per la selezione.")}</p>}
    {[...gruppi].map(([key,rows])=><div key={key}>
      <h3 className="rounded-md bg-muted px-3 py-2 text-sm font-medium">{key?key.split("-").reverse().join("/"):t("Senza data")} · {rows.length}</h3>
      {rows.map(r=><button type="button" key={r.id} onClick={()=>apri(r.id)} className="flex w-full items-center gap-3 border-b p-3 text-left hover:bg-muted/50">
        <span className="font-semibold tabular-nums text-blue-700">{r.data_intervento_prevista?ora.format(new Date(r.data_intervento_prevista)):"—"}</span>
        <span className="min-w-0 flex-1 break-words"><strong>{r.subject}</strong><span className="block text-sm text-muted-foreground">{nome(r.customer)} · {nome(r.assignee)||t("Da assegnare")}</span></span>
        <ArrowUpRight className="size-4 shrink-0"/>
      </button>)}
    </div>)}
  </section>;
}

export function AnteprimaAssistenza({ticket:r, economia=false, elenco=[], staff, chiudi, modifica, salva, busy}:{
  economia?:boolean; ticket?:TicketListItem; chiudi:()=>void; modifica:boolean; elenco?:TicketListItem[]; staff:{id:string;first_name?:string|null;last_name?:string|null}[]; salva:(id:string,updates:Record<string,unknown>)=>void;busy:boolean;
}) {
  const t=useT();
  const [scelta,setScelta]=useState("");
  const [oraControllo,verificaOra]=useState(()=>Date.now());
  const [tecnico,assegna]=useState(r?.assigned_to??"");
  const [priorita,cambia]=useState<string>(r?.priority??"normale");
  const iniziale=dataOraRoma(r?.data_intervento_prevista);
  const [dataVisita,setDataVisita]=useState(iniziale.slice(0,10));
  const [orario,setOrario]=useState(iniziale.slice(11));
  const quando=dataVisita && orario ? dataVisita+"T"+orario : "";
  const [durata,setDurata]=useState(String(r?.durata_ore??""));
  if(!r) return null;
  const telefono=r.customer?.phone?.replace(/[^+0-9]/g,"");
  const modifiche:Record<string,unknown>={};
  if(tecnico!==(r.assigned_to??"")) modifiche.assigned_to=tecnico||null;
  if(priorita!==r.priority) modifiche.priority=priorita;
  if(scelta && scelta!==r.status) modifiche.status=scelta;
  const iso=istanteRoma(quando);
  if(quando!==iniziale) modifiche.data_intervento_prevista=iso;
  const ore=durata==="" ? null : Number(durata);
  const durataModificata=ore!==(r.durata_ore??null);
  if(durataModificata) modifiche.durata_ore=ore;
  const conflitto=conflittoVisita(elenco,r.id,tecnico,iso,ore);
  const fine=iso && ore && ore>0 && Number.isFinite(ore) && Date.parse(iso)+ore*3600000<8.64e15
    ? new Date(Date.parse(iso)+ore*3600000) : null;
  const merce=TICKET_MERCE_STATI.find(m=>m.value===r.merce_stato);
  const motivo=TICKET_MOTIVI_GRATUITO.find(m=>m.value===r.motivo_gratuito);
  const euro=new Intl.NumberFormat("it-IT",{style:"currency",currency:"EUR"});
  const dataBreve=(v:string)=>new Date(v).toLocaleDateString("it-IT",{timeZone:"Europe/Rome"});
  const dettagli=[
    [t("Provenienza"),r.fonte?.replaceAll("_"," ")],
    [t("Categoria"),r.category],
    [t("Ultima modifica"),r.updated_at && dataBreve(r.updated_at)],
    [t("Ultimo messaggio"),r.last_message_at && dataBreve(r.last_message_at)],
    [t("Data effettiva registrata"),r.data_intervento_effettiva && dataBreve(r.data_intervento_effettiva)],
    [t("Scadenza richiesta"),r.serve_entro && dataBreve(r.serve_entro)],
    [t("Durata prevista"),(!modifica || stato(r)?.chiuso || r.status==="da_fatturare") && ore ? ore+" h" : null],
    [t("Copertura"),economia && r.a_pagamento!=null ? (r.a_pagamento?t("A pagamento"):t(motivo?.label||"Non a pagamento")):null],
    [t("Preventivato"),economia && r.importo_preventivato!=null ? euro.format(r.importo_preventivato):null],
    [t("Totale finale"),economia && r.importo_finale!=null ? euro.format(r.importo_finale):null],
    [t("Pagamento"),economia && r.a_pagamento && r.pagato!=null ? t(r.pagato?"Pagato":"Non pagato"):null],
  ].filter(([,v])=>!!v);
  const editabile=modifica && !stato(r)?.chiuso && r.status!=="da_fatturare";
  const errore=durataModificata && ore!==null && (!Number.isFinite(ore)||ore<=0) ? t("Inserisci una durata positiva.") : !!dataVisita!==!!orario ? t("Completa sia la data sia l’ora oppure cancella entrambe.")
    : quando && (quando!==iniziale || (scelta==="programmato" && r.status!=="programmato")) && (!iso || Date.parse(iso)<=oraControllo)
    ? t("Scegli un orario futuro valido e univoco in Italia.")
    : (scelta||r.status)==="programmato"&&!quando ? t("Per programmare serve una data.") : "";
  const campo="mt-1 block h-11 sm:h-10 w-full min-w-0 rounded-lg border bg-background px-3 font-normal focus-visible:outline-blue-600";
  const url="/azienda/assistenza/"+r.id;
  const data=r.data_intervento_prevista && new Date(r.data_intervento_prevista);
  return <Dialog open onOpenChange={v=>{if(!v)chiudi()}}>
    <DialogContent className="max-h-[92dvh] w-[calc(100vw-1.5rem)] max-w-3xl gap-4 overflow-y-auto rounded-2xl p-4 sm:p-6">
      <div className="pr-7">
        <div className="mb-2 flex flex-wrap gap-2 text-xs font-medium">
          {r.tipo && <span className="rounded-full bg-orange-50 px-3 py-1 capitalize text-orange-900">{t(r.tipo)}</span>}
          <span className="rounded-full bg-blue-50 px-3 py-1 text-blue-900">{t(stato(r)?.label||r.status)}</span>
          <span className="rounded-full bg-muted px-3 py-1 capitalize">{t("Priorità")} · {r.priority}</span>
        </div>
        <DialogTitle className="break-words text-xl">{r.subject}</DialogTitle>
        <DialogDescription className="mt-1 break-words">{nome(r.customer)||t("Cliente non indicato")} · {t("Aperto il")} {new Date(r.created_at).toLocaleDateString("it-IT")}</DialogDescription>
      </div>
      {r.descrizione && <p className="whitespace-pre-wrap break-words border-l-2 border-orange-400 pl-3 text-sm leading-relaxed">{r.descrizione}</p>}
      {(!editabile || r.indirizzo_intervento || r.customer?.email || r.order?.description || telefono || r.impianto_id) &&
      <div className="grid min-w-0 gap-2 rounded-xl border bg-muted/30 p-3 text-sm sm:grid-cols-2">
        {!editabile && <>
        <div><CalendarDays className="mr-2 inline size-4"/>{data?giorno.format(data).split("-").reverse().join("/")+" · "+ora.format(data):t("Data da concordare")}</div>
        <div><UserRound className="mr-2 inline size-4"/>{nome(r.assignee)||t("Da assegnare")}</div>
        </>}
        {r.indirizzo_intervento && <div className="break-words sm:col-span-2"><MapPin className="mr-2 inline size-4"/>{r.indirizzo_intervento}</div>}
        {telefono && <a className="break-all text-blue-700" href={"tel:"+telefono}><Phone className="mr-2 inline size-4"/>{r.customer?.phone}</a>}
        {r.customer?.email && <a className="break-all text-blue-700" href={"mailto:"+r.customer.email}><Mail className="mr-2 inline size-4"/>{r.customer.email}</a>}
        {r.order?.description && <p className="break-words sm:col-span-2">{t("Commessa")} · {r.order.description}</p>}

      <div className="flex flex-wrap gap-2 text-sm font-medium text-blue-700 sm:col-span-2 empty:hidden [&>a]:inline-flex [&>a]:items-center [&>a]:gap-1.5 [&>a]:rounded-lg [&>a]:border [&>a]:bg-background [&>a]:px-3 [&>a]:min-h-11 sm:[&>a]:min-h-9 [&>a:hover]:bg-blue-50">
        {telefono && <a href={"tel:"+telefono}><Phone className="size-4"/>{t("Chiama")}</a>}
        {telefono?.startsWith("+") && <a target="_blank" rel="noreferrer" href={"https://wa.me/"+telefono.slice(1)}><MessageCircle className="size-4"/>WhatsApp</a>}
        {r.indirizzo_intervento && <a target="_blank" rel="noreferrer" href={"https://www.google.com/maps/dir/?api=1&destination="+encodeURIComponent(r.indirizzo_intervento)}><Navigation className="size-4"/>{t("Naviga")}</a>}
        {r.impianto_id && <Link to={"/azienda/impianti/"+r.impianto_id+"/storico"}>{t("Storico impianto")}</Link>}
      </div>
      </div>}
      {(merce || r.merce_mancante || !!r.richiami_count) && <div className="flex flex-wrap gap-2 text-sm">
        {(merce||r.merce_mancante) && <span className="rounded-lg bg-muted px-3 py-2">{t("Materiali")} · {merce && t(merce.label)} {r.merce_mancante}</span>}
        {!!r.richiami_count && <span className="rounded-lg bg-allerta-50 px-3 py-2 text-allerta-800 dark:bg-allerta-950/50 dark:text-allerta-300">{t("Richiami")} · {r.richiami_count} {r.ultimo_richiamo_at && " · "+dataBreve(r.ultimo_richiamo_at)}</span>}
      </div>}
      {editabile && <div className="grid gap-3 text-sm font-medium sm:grid-cols-2 [&>label]:min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2 sm:col-span-2">
          <h3 className="flex items-center gap-2 font-semibold"><CalendarDays className="size-4 text-orange-600"/>{t("Pianificazione")}</h3>
          {iniziale && Date.parse(r.data_intervento_prevista!)<oraControllo && quando===iniziale &&
            <span className="rounded-full bg-allerta-50 px-2 py-1 text-xs text-allerta-800 dark:bg-allerta-950/50 dark:text-allerta-300">{t("Data prevista superata")}</span>}
        </div>
        <div className="grid min-w-0 grid-cols-[minmax(0,2fr)_minmax(0,1fr)] gap-2">
        <label className="min-w-0">{t("Tecnico")}
          <select className={campo} value={tecnico} onChange={e=>assegna(e.target.value)}>
            <option value="">{t("Da assegnare")}</option>
            {r.assigned_to&&!staff.some(p=>p.id===r.assigned_to)&&<option value={r.assigned_to}>{nome(r.assignee)||t("Tecnico attuale")}</option>}
            {staff.map(p=><option key={p.id} value={p.id}>{[p.first_name,p.last_name].filter(Boolean).join(" ")||t("Tecnico")}</option>)}
          </select>
        </label>
        <label className="min-w-0">{t("Durata (h)")}
          <input type="number" step="any" min="0" placeholder="—" className={campo} value={durata} onChange={e=>setDurata(e.target.value)}/>
        </label>
        </div>
        <div className="grid min-w-0 grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] gap-2">
          <label className="min-w-0">{t("Data intervento")}
            <input type="date" className={campo} value={dataVisita} onChange={e=>setDataVisita(e.target.value)}/>
          </label>
          <label className="min-w-0">{t("Ora")} <span className="text-xs font-normal text-muted-foreground">({t("Italia")})</span>
            <input type="time" className={campo} value={orario} onChange={e=>setOrario(e.target.value)}/>
          </label>
        </div>
        <label>{t("Priorità")}
          <select className={campo} value={priorita} onChange={e=>cambia(e.target.value)}>
            {["bassa","normale",...(r.priority==="media"?["media"]:[]),"alta","urgente"].map(v=><option key={v} value={v}>{t(v)}</option>)}
          </select>
        </label>
        <label className="min-w-0 flex-1 text-sm font-medium">{t("Stato della richiesta")}
          <select className={campo} value={scelta||r.status} onChange={e=>setScelta(e.target.value)}>
            {TICKET_STATI.filter(s=>!s.chiuso&&s.value!=="da_fatturare").map(s=><option key={s.value} value={s.value}>{t(s.label)}</option>)}
          </select>
        </label>
        {fine && !errore && <p className="text-sm text-muted-foreground sm:col-span-2">{t("Fine prevista")} · {dataBreve(fine.toISOString())} · {ora.format(fine)}</p>}
        {conflitto && <p role="alert" className="rounded-lg bg-allerta-50 p-3 text-allerta-800 sm:col-span-2 dark:bg-allerta-950/50 dark:text-allerta-300">{t("Possibile sovrapposizione con un intervento del tecnico")} · {conflitto.subject}</p>}
        {errore && <p role="alert" className="text-sm text-red-700 sm:col-span-2">{errore}</p>}
      </div>}
      {(dettagli.length>0 || r.note_tecnico) && <details className="rounded-xl border px-4 text-sm">
        <summary className="cursor-pointer py-3 font-medium">{t("Dettagli richiesta")}{r.note_tecnico && " · "+t("Note del tecnico")}</summary>
        <dl className="grid grid-cols-2 gap-3 pb-3 sm:grid-cols-3">
          {dettagli.map(([label,value])=><div key={label} className="min-w-0"><dt className="text-xs text-muted-foreground">{label}</dt><dd className="break-words font-medium first-letter:uppercase">{value}</dd></div>)}
        </dl>
        {r.note_tecnico && <p className="mb-3 whitespace-pre-wrap break-words rounded-lg bg-muted p-3">{r.note_tecnico}</p>}
      </details>}
      <div className="flex flex-wrap items-center gap-2 border-t pt-4">
        <Button asChild variant="outline" className="mr-auto h-11"><Link to={url}>{t("Apri scheda completa")} <ArrowUpRight className="ml-1 size-4"/></Link></Button>
        <Button variant="ghost" className="h-11" disabled={busy} onClick={chiudi}>{t("Chiudi")}</Button>
        {editabile && <Button className="h-11 max-sm:w-full" disabled={busy||!!errore||!Object.keys(modifiche).length} onClick={()=>{
          const ora=Date.now();
          verificaOra(ora);
          if(quando && (quando!==iniziale || (scelta==="programmato" && r.status!=="programmato")) && (!iso || Date.parse(iso)<=ora)) return;
          salva(r.id,modifiche);
        }}><Save className="mr-2 size-4"/>{busy?t("Salvataggio…"):t("Salva modifiche")}</Button>}
      </div>
    </DialogContent>
  </Dialog>;
}
