import {useState} from "react";
import {useQuery} from "@tanstack/react-query";
import {supabase} from "@/integrations/supabase/client";
import {AnticipoFornitoreForm} from "@/components/orders/AnticipoFornitoreForm";
import {formatCurrency} from "@/lib/formatters";

export function SaldoEstero({azienda,costo,modifica}:{azienda:string;costo:string;modifica:boolean}){
 const [aperto,setAperto]=useState(false);
 const saldo=useQuery({
   queryKey:["saldo-estero",azienda,costo],refetchInterval:30000,
   queryFn:async()=>{
     const r=await supabase.rpc("dettaglio_pagamento_costo",{p_costo:costo});
     const d=r.data as unknown as {residuo:number;pagato:number;da_verificare?:boolean;puo_compensare?:boolean;compensato?:number};
     if(r.error||!d||d.da_verificare||d.residuo==null||d.pagato==null||!Number.isFinite(+d.residuo)||!Number.isFinite(+d.pagato))throw Error();
     return d;
   }
 });
 if(!saldo.data||saldo.isError)return <p>{saldo.isLoading?"Verifica del saldo…":"Saldo da verificare nei pagamenti"}</p>;
 const {pagato,residuo}=saldo.data;
 return <div className="space-y-2">
  <p>Pagato {formatCurrency(+pagato)} · Residuo {formatCurrency(+residuo)}</p>
  {Number(saldo.data.compensato)>0&&<small>Di cui {formatCurrency(Number(saldo.data.compensato))} da anticipi compensati</small>}
  {modifica&&saldo.data.puo_compensare===true&&+residuo>0&&(aperto?<AnticipoFornitoreForm costId={costo} residuo={+residuo} onClose={()=>{setAperto(false);void saldo.refetch()}}/>:
   <button type="button" className="text-primary" onClick={()=>setAperto(true)}>Compensa anticipo registrato</button>)}
 </div>;
}
