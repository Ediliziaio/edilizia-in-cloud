/** Riepilogo guidato: ricevute condivise, rapportini e uscita rimangono fatti distinti. */
import { useState } from "react";
import { Link } from "react-router-dom";
import { AlertCircle, CheckCircle2, ChevronRight, Circle, Cloud, MoonStar, Package } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useCampoDayTime } from "@/hooks/campo/useCampoDayTime";
import { useCampoWorkDay } from "@/hooks/campo/useCampoWorkDay";
import { useFineGiornataServer } from "@/hooks/campo/useFineGiornataServer";
import { scopeMateriali } from "@/lib/campo/fineGiornataServer";
import { cn } from "@/lib/utils";
import { RIQUADRO, TITOLO_RIQUADRO } from "@/lib/campo/stileCampo";
import { passiFineGiornata } from "@/lib/campo/fineGiornata";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
export function FineGiornataCaposquadra({ timbra }: { timbra: boolean }) {
 const {user,effectiveCompany}=useAuth();const giorno=useCampoWorkDay();
 if(!user?.id||!effectiveCompany?.id)return null;
 return <FineGiornataResponsabile key={JSON.stringify([effectiveCompany.id,user.id,giorno])} companyId={effectiveCompany.id} userId={user.id} giorno={giorno} timbra={timbra}/>;
}
function FineGiornataResponsabile({companyId,userId,giorno,timbra}:{companyId:string;userId:string;giorno:string;timbra:boolean}){
 const t=useT();const verifica=useFineGiornataServer(companyId,userId,giorno);const dayTime=useCampoDayTime(userId,companyId,giorno);
 const [avviso,setAvviso]=useState<string|null>(null);
 const nonVerificabile=verifica.isError||verifica.erroreLocale||(timbra&&dayTime.isError);
 const caricamento=!verifica.localiPronti||verifica.isPending||!verifica.data||verifica.isFetching||(timbra&&!dayTime.data);
 const dto=!nonVerificabile&&!caricamento?verifica.data:undefined;
 const rows=dto?.cantieri??[];
 const cantieri=rows.map(c=>({order_id:c.order_id,codice:[c.codice,c.squadra_nome].filter(Boolean).join(" · "),capo:true,squadraId:c.squadra_id,scopeKey:scopeMateriali(c.order_id,c.squadra_id)}));
 const passi=passiFineGiornata({giorno,cantieri,rapportiniInviati:new Set(rows.filter(c=>c.rapportino_inviato).map(c=>c.order_id)),timbra,dentro:dayTime.summary.state!=="out",haTimbratoOggi:dayTime.todayPunches.length>0,materialiDichiarati:new Set(rows.filter(c=>c.materiali.stato==="nessuna_necessita_dichiarata"&&!verifica.pendente(c)).map(c=>scopeMateriali(c.order_id,c.squadra_id)))});
 const daFare=passi.filter(p=>!p.fatto).length;
 if(dto&&rows.length===0)return null;
 const dichiara=async(key:string,nessuna:boolean)=>{setAvviso(null);const c=rows.find(c=>scopeMateriali(c.order_id,c.squadra_id)===key);if(!c)return;try{await verifica.dichiara(c,nessuna);}catch(e){setAvviso(e instanceof Error?e.message:t("La risposta non è stata salvata: riprova."));}};
 return <section className={RIQUADRO} aria-label={t("Fine giornata")}>
  <div className="flex flex-wrap items-center justify-between gap-2"><h2 className={cn(TITOLO_RIQUADRO,"flex items-center gap-2")}><MoonStar className="size-4 text-primary" aria-hidden="true"/>
   {nonVerificabile?t("Fine giornata: verifica non disponibile"):caricamento?t("Verifico la fine giornata…"):daFare===0?t("Controlli di fine giornata completati"):t("Fine giornata: {n} da fare",{n:daFare})}</h2>
   {dto&&<span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-1 text-[11px] font-medium text-emerald-700"><Cloud className="size-3" aria-hidden="true"/>{t("Stato condiviso")}</span>}</div>
  {nonVerificabile?<div role="alert" className="mt-3 space-y-2 rounded-xl border border-amber-300/60 bg-amber-50/60 p-3 text-sm dark:bg-amber-950/20"><p className="flex items-start gap-2"><AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true"/>{t("Non posso confermare i controlli dell’azienda selezionata. Le risposte sul telefono restano in attesa di verifica.")}</p><button className="min-h-11 font-semibold text-primary" onClick={()=>{void verifica.refetch();if(timbra)void dayTime.refetch();}}>{t("Riprova verifica")}</button></div>
   :caricamento?<p role="status" className="mt-2 text-sm text-muted-foreground">{verifica.fetchStatus==="paused"?t("Torna online per leggere lo stato condiviso. Nessun completamento è confermato."):t("Controllo cantieri e ricevute server…")}</p>
   :<ol className="mt-2 divide-y">{passi.map(p=>{const c=rows.find(c=>scopeMateriali(c.order_id,c.squadra_id)===p.scopeKey);const pending=c?verifica.pendente(c):undefined;
    return <li key={p.chiave} className="py-2"><div className="flex items-start gap-3">{p.fatto?<CheckCircle2 className="mt-2 size-5 shrink-0 text-emerald-600" aria-label={t("Fatto")}/>:p.tipo==="materiale"?<Package className="mt-2 size-5 shrink-0 text-amber-600" aria-hidden="true"/>:<Circle className="mt-2 size-5 shrink-0 text-muted-foreground/60" aria-hidden="true"/>}<div className="min-w-0 flex-1"><Link to={p.link} className="flex min-h-11 items-center gap-2"><span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{t(p.testo)}</span>{p.dettaglio&&<span className="block break-words text-xs text-muted-foreground">{p.dettaglio}</span>}</span><ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true"/></Link>
    {p.tipo==="materiale"&&<div className="space-y-2"><p className="text-xs text-muted-foreground">{c?.materiali.stato==="nessuna_necessita_dichiarata"?t("Nessuna necessità dichiarata · ricevuta sul server"):t("Non risposto · verifica questa commessa")}{c&&` · ${t("Revisione")} ${c.materiali.revision}`}</p>
     {pending&&<p role="status" className="rounded-lg bg-amber-500/10 p-2 text-xs text-amber-800">{pending.status==="failed"?pending.lastError??t("Risposta da rivedere: il server non l’ha accettata."):t("Risposta sul telefono · in attesa della ricevuta server. Non conferma il completamento.")}</p>}
     {pending?.status==="failed"&&pending.errorCode==="40001"&&c&&<button type="button" className="min-h-11 text-xs font-semibold text-primary" onClick={()=>{setAvviso(null);void verifica.rileggiConflitto(c).catch(e=>setAvviso(e instanceof Error?e.message:t("Verifica non riuscita.")));}}>{t("Scarta risposta superata e rileggi")}</button>}
     <div className="flex flex-wrap gap-2"><Link to={p.link} className="inline-flex min-h-11 items-center rounded-full border border-primary/25 bg-primary/5 px-3 text-xs font-semibold text-primary">{t("Segnala necessità")}</Link><button type="button" disabled={!dto?.can_write||!!pending} aria-label={t(p.fatto?"Rivedi risposta materiali {cantiere}":"Nessuna necessità per {cantiere}",{cantiere:p.dettaglio??p.orderId!})} onClick={()=>void dichiara(p.scopeKey!,!p.fatto)} className="min-h-11 rounded-full border px-3 text-xs font-semibold disabled:opacity-50">{p.fatto?t("Rivedi risposta"):t("Non serve altro")}</button></div>
    </div>}</div></div></li>;})}</ol>}
  {avviso&&<p role="alert" className="mt-2 rounded-xl bg-destructive/5 p-2 text-xs text-destructive">{avviso}</p>}
  {dto&&<p className="mt-2 text-xs text-muted-foreground">{dto.can_write?t("Le risposte confermate sono condivise tra dispositivi. Una risposta in coda non equivale a richiesta inviata, acquisto o consegna."):t("Consultazione in sola lettura: le risposte non possono essere modificate.")}</p>}
  {timbra&&<Link to="/campo/timbratura" className="mt-2 inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-primary">{t("Apri timbratura")}<ChevronRight className="size-4" aria-hidden="true"/></Link>}
 </section>;
}
