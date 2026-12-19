import { parseDecimalITStrict } from "@/lib/parseDecimalIT";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

type Movimento = {id:string; amount:number; entry_date:string; reference_number:string|null};
export function QuotaSal({ companyId, sal, fattura, numero, fatture }: {
  fatture: {id:string; numero_fattura?:string|null}[];
  companyId:string; sal:string; fattura:string; numero?:string|null;
}) {
  const t = useT();
  const qc = useQueryClient();
  const [aperto, apri] = useState(false);
  const [riparto, scegli] = useState<Movimento|null>(null);
  const [quote, modifica] = useState<Record<string,string>>({});
  const righe = fatture.map(f=>({fattura:f.id, importo:quote[f.id]?.trim()?parseDecimalITStrict(quote[f.id]):0}));
  const importi = righe.filter(q=>q.importo>0);
  const differenza = Math.round(Number(riparto?.amount??0)*100)-importi.reduce((n,q)=>n+Math.round(q.importo*100),0);
  const valido = !differenza && importi.length>=2 && righe.every(q=>Number.isFinite(q.importo)&&q.importo>=0&&Math.round(q.importo*100)/100===q.importo);
  const dividi = useMutation({
    mutationFn:async ()=>{
      if(!riparto || !valido) throw new Error(t("Verifica le quote"));
      const {error}=await supabase.rpc("ripartisci_pagamento_sal" as never,
        {p_sal:sal,p_movimento:riparto.id,p_quote:importi} as never);
      if(error) throw new Error(error.message);
    },
    onSuccess:()=>{
      scegli(null); apri(false);
      toast.success(t("Pagamento ripartito"));
    },
    onSettled:()=>{
      for(const prefix of ["movimenti-sal","fatture-sub","fornitore-fatture-debiti","pagamenti-sal-candidati","prima-nota","scadenze"])
        void qc.invalidateQueries({queryKey:[prefix]});
    }
  });
  const key = ["movimenti-sal",companyId,sal];
  const movimenti = useQuery({
    queryKey:key, enabled:aperto, staleTime:0,
    queryFn:async () => {
      const {data,error} = await supabase.from("prima_nota_entries" as never)
        .select("id,amount,entry_date,reference_number").eq("company_id",companyId)
        .eq("sal_sub_id",sal).eq("auto_source","sal_sub_payment").eq("direction","uscita")
        .is("cost_id",null).order("entry_date");
      if(error) throw error;
      return data as unknown as Movimento[];
    },
  });
  const assegna = useMutation({
    mutationFn:async (id:string) => {
      const {data,error} = await supabase.rpc("riconcilia_quota_sal" as never,
        {p_fattura:fattura,p_sal:sal,p_movimento:id} as never);
      if(error) throw new Error(error.message);
      return data as unknown as {residuo:number};
    },
    onSuccess:({residuo})=>{
      toast.success(t("Residuo fattura")+" "+euro(residuo));
      apri(false);
    },
    onError:(e:Error)=>toast.error(e.message),
    onSettled:()=>{
      for (const prefix of ["movimenti-sal","fatture-sub","fornitore-fatture-debiti","pagamenti-sal-candidati"])
        void qc.invalidateQueries({queryKey:[prefix]});
    },
  });
  return <div>
    <Button size="sm" variant="outline" aria-expanded={aperto} onClick={()=>apri(!aperto)}>{t("Scegli versamento")}</Button>
    {aperto && <div className="mt-2 grid gap-1">
      {movimenti.isLoading ? t("Caricamento…") : movimenti.isError ? <Button onClick={()=>void movimenti.refetch()}>{t("Riprova")}</Button> :
        !movimenti.data?.length ? t("Nessun versamento libero") : movimenti.data.map(m=>{
          const label = [euro(m.amount),m.entry_date,m.reference_number].filter(Boolean).join(" · ");
          return <div key={m.id}><Button variant="ghost" size="sm" disabled={assegna.isPending} onClick={()=>{
            if(window.confirm(t("Attribuire il versamento alla fattura senza creare una nuova uscita?")+" "+numero+" · "+label)) assegna.mutate(m.id);
          }}>{label}</Button>
          {fatture.length>1 && <Button variant="outline" size="sm" onClick={()=>{modifica({});dividi.reset();scegli(m);}}>{t("Dividi tra fatture")}</Button>}</div>;
        })}
    </div>}
    <Dialog open={!!riparto} onOpenChange={v=>{if(!v&&!dividi.isPending)scegli(null);}}>
      <DialogContent>
        <DialogTitle>{t("Dividi pagamento")} · {euro(Number(riparto?.amount??0))}</DialogTitle>
        <DialogDescription>{t("Usa almeno due fatture dello stesso SAL. Il totale del versamento resta invariato.")} {riparto?.reference_number}</DialogDescription>
        <div className="max-h-72 space-y-3 overflow-auto">
          {fatture.map(f=><label key={f.id} className="flex items-center justify-between gap-2">
            {f.numero_fattura || f.id}
            <input inputMode="decimal" disabled={dividi.isPending} placeholder="0,00" className="w-32 rounded-md border p-2 text-right" value={quote[f.id]??""}
              onChange={e=>modifica({...quote,[f.id]:e.target.value})} />
          </label>)}
        </div>
        <p aria-live="polite">{differenza<0?t("Eccedenza"):t("Da distribuire")} · {euro(Math.abs(differenza)/100)}</p>
        {dividi.isError && <p role="alert">{dividi.error.message}</p>}
        <Button disabled={!valido||dividi.isPending} onClick={()=>dividi.mutate()}>{t("Conferma ripartizione")}</Button>
      </DialogContent>
    </Dialog>
  </div>;
}
const euro = (n:number) => Number(n).toLocaleString("it-IT",{style:"currency",currency:"EUR"});
