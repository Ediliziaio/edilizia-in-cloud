import {SaldoEstero} from "./SaldoEstero";
import {CollegaNotaCreditoDialog} from "./CollegaNotaCreditoDialog";
import {descrizioneSdi,useEstereRealtime} from "./useEstereRealtime";
import {useState} from "react";
import {useQuery} from "@tanstack/react-query";
import {Link} from "react-router-dom";
import {supabase} from "@/integrations/supabase/client";
import {pilotaEstere} from "@/lib/fatturazione/estere";
import {usePermissions} from "@/hooks/usePermissions";
import {AllegatiLocali} from "./DettagliEstere";
import {CollegaFatturaCommesseDialog} from "./CollegaFatturaCommesseDialog";

type Props={azienda?:string|null; ricevuta?:string|null;  scadenza?:boolean};
export function OriginaleEstero(props:Props){
 if(!props.azienda||!pilotaEstere(props.azienda)||!props.ricevuta)return null;
 return <Scheda key={[props.azienda,props.ricevuta].join(":")} {...props} azienda={props.azienda}/>;
}

function Scheda({azienda,ricevuta,scadenza}:Props&{azienda:string}){
 const online=useEstereRealtime(azienda);
 const [nota,setNota]=useState(false);
 const [assegna,setAssegna]=useState(false);
 const {canManagePurchasing,canViewCosts,solaLettura}=usePermissions();
 const q=useQuery({
   queryKey:["originale-estero",azienda,ricevuta],refetchInterval:30000,
   queryFn:async()=>{
     const base=supabase.from("fatture_ricevute").select("id,company_id,tipo_documento,iva_totale,note_interne,data_fattura,pagata_il,numero_fattura,cedente_ragione_sociale,cedente_paese,company_cost_id,purchase_order_id,imponibile_totale,totale_documento").eq("company_id",azienda);
     const {data:f,error}=await base.eq("id",ricevuta!).maybeSingle();
     if(error)throw error;
     if(!f||!f.cedente_paese||f.cedente_paese==="IT")return null;
     const docs=await supabase.from("documenti_fiscali").select("id,stato,tipo,sdi_stato,numero").eq("company_id",azienda).eq("fattura_ricevuta_id",f.id).is("deleted_at",null)
       .in("tipo",["integrazione_servizi_estero","integrazione_beni_ue","integrazione_beni_extra_ue"]);
     if(docs.error)throw docs.error;
     return {f,docs:docs.data};
   }
 });
 if(q.isError)return <p role="alert">Verifica il collegamento alla fattura originale.</p>;
 if(!q.data)return null;
 const {f,docs}=q.data;
 const credito=["TD04","TD08","passive_credit_note"].includes(f.tipo_documento??"");
 return <section className="my-2 space-y-2 rounded-lg border bg-background p-3 text-sm text-foreground">
   <strong>Fascicolo · {f.numero_fattura}</strong>
   <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
    <span>{f.cedente_ragione_sociale} · {f.data_fattura?.split("-").reverse().join("/")}</span>
    {canViewCosts&&<span>{f.company_cost_id?"Costo collegato":"Costo da collegare"}{f.pagata_il?" · Saldata il "+f.pagata_il.slice(0,10).split("-").reverse().join("/"):""}</span>}
    <span>{online?"In tempo reale":"Aggiornamento periodico"}</span>
    {!credito&&!docs.length&&<span>Nessuna integrazione collegata</span>}
    {docs.map(d=><span key={d.id}>{d.tipo==="integrazione_servizi_estero"?"TD17":d.tipo==="integrazione_beni_ue"?"TD18":"TD19"} {d.numero} · {d.stato} · {descrizioneSdi(d.sdi_stato)}</span>)}
   </div>
   <div className="flex flex-wrap gap-3 text-primary">
    {!scadenza&&<Link to={"/azienda/documenti/fatture-ricevute?fattura="+f.id}>Apri originale</Link>}
    <AllegatiLocali soloPdf={/^Pilota · SHA256 PDF [a-f0-9]{64}$/.test(f.note_interne??"")} chiave={azienda+"."+f.id} scaricaRemoto={async tipo=>{
      const r=await supabase.rpc("estere_scarica" as never,{p_company:azienda,p_id:f.id,p_tipo:tipo} as never);
      const contenuto=r.data as unknown as string|null;
      if(r.error||!contenuto)throw Error();
      return new Blob([Uint8Array.from(atob(contenuto),c=>c.charCodeAt(0))],{type:tipo==="pdf"?"application/pdf":"application/xml"});
    }}/>
    {scadenza&&docs.map(d=><Link key={d.id} to={"/azienda/documenti/"+d.id}>Autofattura · {d.stato}</Link>)}
    {!credito&&canViewCosts&&canManagePurchasing&&!solaLettura&&<button type="button" onClick={()=>setAssegna(true)}>Associa ai cantieri</button>}
   </div>
   {credito&&canViewCosts&&canManagePurchasing&&!solaLettura&&<button type="button" className="text-primary" onClick={()=>setNota(true)}>Collega o rettifica lo storno</button>}
   {nota&&credito&&canViewCosts&&canManagePurchasing&&!solaLettura&&<CollegaNotaCreditoDialog nota={f} onChiudi={()=>{setNota(false);void q.refetch()}}/>}
   {!credito&&canViewCosts&&f.company_cost_id&&<SaldoEstero key={f.company_cost_id} azienda={azienda} costo={f.company_cost_id} modifica={canManagePurchasing&&!solaLettura}/>}
   {!credito&&<p className="text-xs text-muted-foreground">Il pagamento riguarda solo la fattura originale. Puoi dividere l’imponibile tra cantieri in euro o in percentuale.</p>}
   {assegna&&<CollegaFatturaCommesseDialog suImponibile companyId={azienda} fattura={{id:f.id,numero:f.numero_fattura,fornitore:f.cedente_ragione_sociale,imponibile:f.imponibile_totale,totale:f.totale_documento,companyCostId:f.company_cost_id,purchaseOrderId:f.purchase_order_id}} onChiudi={()=>{setAssegna(false);void q.refetch()}}/>}
 </section>;
}
