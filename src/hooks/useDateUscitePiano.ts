import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { allPaymentRows } from "./useSupplierPayments";
import { leggiScadenzeIncasso, type RataIncassoPiano } from "@/lib/orders/generali/pianoLettura";
import { costoId, mesiPagati, type DateUscite, type MovimentoCosto } from "@/lib/orders/generali/usciteCalendario";
import type { RigaReale } from "@/lib/orders/generali/pianoConti";

export function useDateUscitePiano(azienda: string | undefined, righe: RigaReale[], attiva: boolean) {
  const ids = [...new Set(righe.map(costoId).filter((id): id is string => !!id))].sort();
  const riferimenti = righe.filter(r => r.tipo === "costo" && r.rifId && ["oda","squadra"].includes(r.fonte))
    .map(r => ({ fonte:r.fonte, id:r.rifId!, importo:r.importo }));
  const richieste = attiva && (ids.length > 0 || riferimenti.length > 0);
  const date = useQuery({
    queryKey: ["generale-piano-date-uscite", azienda, ids, riferimenti],
    enabled: richieste && !!azienda,
    staleTime: 30000,
    queryFn: async ({signal}): Promise<DateUscite> => {
      const costi: {id:string; due_date:string | null}[] = [];
      const rate: RataIncassoPiano[] = [];
      const movimenti: MovimentoCosto[] = [];
      const campi = "id,cost_id,entry_date,amount,direction,reversal_of";
      // Solo un documento di pari netto può rappresentare da solo un ordine o una squadra.
      const equivalenti = new Map<string,string>();
      for (const [fonte, campo] of [["oda","purchase_order_id"],["squadra","order_external_team_id"]] as const) {
        const elenco = riferimenti.filter(r => r.fonte === fonte);
        for (let i=0; i<elenco.length; i+=60) {
          const blocco = elenco.slice(i,i+60);
          const collegati = await allPaymentRows((a,b) => supabase.from("company_costs")
            .select("id,amount,purchase_order_id,order_external_team_id").eq("company_id",azienda!)
            .in(campo,blocco.map(r => r.id)).order("id").range(a,b).abortSignal(signal));
          for (const r of blocco) {
            const candidati = collegati.filter(c => c[campo] === r.id);
            if (candidati.length === 1 && Number(candidati[0].amount) === r.importo)
              equivalenti.set(fonte + ":" + r.id, candidati[0].id);
          }
        }
      }
      const tutti = [...new Set([...ids,...equivalenti.values()])];
      for (let i=0; i<tutti.length; i+=60) {
        const gruppo = tutti.slice(i,i+60);
        const [c, s, m] = await Promise.all([
          allPaymentRows((a,b) => supabase.from("company_costs").select("id,due_date")
            .eq("company_id",azienda!).in("id",gruppo).order("id").range(a,b).abortSignal(signal)),
          allPaymentRows((a,b) => supabase.from("scadenze").select("cost_id,due_date,amount,paid_amount,status,rata_numero")
            .eq("company_id",azienda!).eq("direction","uscita").in("cost_id",gruppo).order("id").range(a,b).abortSignal(signal)),
          allPaymentRows<MovimentoCosto>((a,b) => supabase.from("prima_nota_entries").select(campi)
            .eq("company_id",azienda!).in("cost_id",gruppo).order("id").range(a,b).abortSignal(signal)),
        ]);
        costi.push(...c);
        rate.push(...s.map(r => ({...r, invoice_id:r.cost_id})));
        movimenti.push(...m);
      }
      const originali = movimenti.map(m => m.id);
      for (let i=0; i<originali.length; i+=60) {
        movimenti.push(...await allPaymentRows<MovimentoCosto>((a,b) => supabase.from("prima_nota_entries").select(campi)
          .eq("company_id",azienda!).in("reversal_of",originali.slice(i,i+60)).order("id").range(a,b).abortSignal(signal)));
      }
      const scadenze = leggiScadenzeIncasso(costi,rate);
      const pagati = mesiPagati(movimenti);
      for (const [rif,id] of equivalenti) {
        if (scadenze.has(id)) scadenze.set(rif,scadenze.get(id)!);
        if (pagati.has(id)) pagati.set(rif,pagati.get(id)!);
      }
      return {scadenze,movimenti:pagati};
    },
  });
  return { ...date, richieste };
}
