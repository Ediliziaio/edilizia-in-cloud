import type {StimaVoce} from "@/lib/fotovoltaico/stimaKit";
import {useState} from "react";
import {Dialog,DialogContent,DialogTitle} from "@/components/ui/dialog";
import {costruisciPagineSchedeTecniche} from "@/lib/fotovoltaico/schedeTecnichePreventivo";
import {useQuery} from "@tanstack/react-query";
import {supabase} from "@/integrations/supabase/client";
import {leggiKitFv,unisciSchede} from "../../../supabase/functions/_shared/fvKitSchede";

export function FvKitProdotti({azienda,kit,stima=[]}:{azienda:string;kit:string;stima?:StimaVoce[]}){
 const [aperto,apri]=useState(false);
 const pagine=useQuery({queryKey:["fv-kit-pagine",azienda,kit],enabled:aperto,retry:false,gcTime:0,
 queryFn:()=>costruisciPagineSchedeTecniche([],azienda,kit)});
 const {data,error,isPending}=useQuery({
  queryKey:["fv-kit-prodotti",azienda,kit],
  queryFn:()=>leggiKitFv(supabase,azienda,kit)
 });
 if(error)return <p role="alert" className="text-sm text-destructive">Prodotti del kit non verificabili. Controlla il catalogo prima di generare il PDF.</p>;
 if(isPending)return <p>Verifico foto e schede tecniche…</p>;
 if(!data?.length&&stima.length)return <section className="rounded-xl border bg-white text-sm">
 <h4 className="px-4 pt-3 font-semibold">Distinta proposta · da verificare</h4>
 <p className="px-4 py-2 text-xs text-slate-600">Dal testo del kit. Il prezzo resta a corpo. Verifica anche quadri, cavi, fissaggi e posa. Le proposte non modificano il listino né il PDF ufficiale.</p>
 {stima.map((r,i)=><div key={i} className="flex items-center gap-3 border-t px-4 py-2">
 {r.foto&&<img className="size-12 object-contain" src={r.foto} alt=""/>}
 <div className="flex-1">{r.quantita} × {r.nome}<p className={r.id?"text-xs text-emerald-700":"text-xs text-orange-800"}>{r.motivo}</p></div>
 {r.valore!=null&&<span className="text-xs">Listino {r.valore.toLocaleString("it-IT",{style:"currency",currency:"EUR"})}</span>}</div>)}</section>;
 if(!data?.length)return <p className="text-sm">Nessun prodotto collegato al kit.</p>;
 const totale=unisciSchede(data.flatMap(v=>v.schede)).length;
 return <section className="overflow-hidden rounded-xl border bg-background text-sm">
 <h4 className="bg-muted/40 px-4 py-3 font-semibold">Prodotti da installare · {totale} schede tecniche in fondo al PDF</h4>
 {data.map((v,i)=><div key={i} className="flex items-center gap-3 border-t px-4 py-2">
 {v.foto?<img className="size-14 object-contain" src={v.foto} alt={v.nome} loading="lazy"/>:<span className="w-14 text-xs text-muted-foreground">Foto assente</span>}
 <div className="min-w-0 flex-1"><strong>{v.nome}</strong>
 {v.descrizione && v.descrizione!==v.nome && <details className="text-xs text-slate-600 break-words"><summary className="cursor-pointer">Descrizione nel PDF</summary><p>{v.descrizione}</p></details>}
 {v.schede.length?v.schede.map(s=><div key={s.url} className="truncate text-xs text-emerald-700">{s.nome} · Da allegare</div>):<div className="text-xs text-muted-foreground">Nessuna scheda</div>}</div>
 <span>{v.quantita} {v.unita}</span></div>)}{totale>0&&<div className="border-t p-3">
 <button type="button" className="font-medium text-blue-700" onClick={()=>apri(true)}>Anteprima allegati del kit</button>
 <Dialog open={aperto} onOpenChange={apri}><DialogContent className="max-w-3xl">
 <DialogTitle>Schede tecniche · fine preventivo</DialogTitle>
 {pagine.error?<p role="alert">{pagine.error.message}</p>:pagine.isPending?<p>Preparazione delle pagine…</p>:
 <iframe sandbox="" title="Pagine delle schede tecniche" className="h-[75dvh] w-full" srcDoc={'<style>body{background:#eee}.page{aspect-ratio:210/297;background:white;margin-bottom:12px}img{width:100%;height:100%}</style>'+pagine.data}/>}
 </DialogContent></Dialog></div>}</section>
}
