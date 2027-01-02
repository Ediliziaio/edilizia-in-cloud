import { supabase } from "@/integrations/supabase/client";

export type PersonaSpesa = {
  dipendente?: string;
  registrataDa?: string;
  pagamento?: string;
  approvataIl?: string | null;
  notaUfficio?: string | null;
};

// Non attribuire al dipendente il nome di chi ha approvato la sua richiesta.
export async function personeSpese(company:string, ids:string[]) {
  const risultato: Record<string,PersonaSpesa> = {};
  for(let i=0;i<ids.length;i+=80){
    const gruppo=ids.slice(i,i+80);
    const [richieste,registro]=await Promise.all([
      supabase.from("campo_spese").select("company_cost_id,user_id,pagata_con,deciso_il,nota_ufficio")
        .eq("company_id",company).in("company_cost_id",gruppo),
      supabase.from("user_action_log").select("record_id,user_id")
        .eq("company_id",company).eq("tabella","company_costs").eq("azione","insert").in("record_id",gruppo),
    ]);
    if(richieste.error && registro.error) throw richieste.error;
    const persone=[...new Set([...(richieste.data??[]),...(registro.data??[])].map(r=>r.user_id))];
    if(!persone.length) continue;
    const {data,error}=await supabase.from("profiles").select("id,first_name,last_name")
      .eq("company_id",company).in("id",persone);
    if(error) throw error;
    const nomi=new Map(data.map(p=>[p.id,[p.first_name,p.last_name].filter(Boolean).join(" ")]));
    for(const r of registro.data??[]) if(r.record_id) risultato[r.record_id]={registrataDa:nomi.get(r.user_id)};
    for(const r of richieste.data??[]) if(r.company_cost_id) risultato[r.company_cost_id]={
      ...risultato[r.company_cost_id], dipendente:nomi.get(r.user_id), pagamento:r.pagata_con,
      approvataIl:r.deciso_il, notaUfficio:r.nota_ufficio,
    };
  }
  return risultato;
}
