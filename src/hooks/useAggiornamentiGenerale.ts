import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

const famiglie = new Set([
  "commessa-generale-riepilogo", "generale-unita", "generale-costi-comuni",
  "generale-piano-versioni", "generale-piano-reale", "generale-piano-pagato",
  "generale-piano-iva", "generale-piano-unita", "generale-piano-fotografie",
  "generale-criterio-ripartizione",
]);

export function interessaGenerale(key: readonly unknown[], id: string, versioni: Set<string>) {
  if (key[0] === "generale-piano-voci") return versioni.has(String(key[1]));
  return key[1] === id && famiglie.has(String(key[0]));
}

// I messaggi invalidano soltanto le letture. Mai copiare i valori del canale in cache.
export function useAggiornamentiGenerale(id: string, figlie?: {id:string}[]) {
  const qc = useQueryClient();
  const ids = figlie?.map(f => f.id).sort().join(",");
  useEffect(() => {
    if (ids === undefined || !/^[a-f0-9-]{36}$/i.test(id)) return;
    let timer: ReturnType<typeof setTimeout>;
    const aggiorna = () => {
      if (document.hidden) return;
      const versioni = qc.getQueryData<{id:string}[]>(["generale-piano-versioni",id]) ?? [];
      const note = new Set(versioni.map(v => v.id));
      void qc.invalidateQueries({predicate: query => interessaGenerale(query.queryKey,id,note)});
    };
    const programma = () => {
      clearTimeout(timer);
      timer = setTimeout(aggiorna, 350);
    };
    const canale = supabase.channel("piano-generale-" + id);
    canale.on("broadcast", {event:"rileggi"}, programma);
    const ordini = [id,...ids.split(",").filter(Boolean)];
    for (const [table, campo] of [
      ["generale_piano_voci","generale_id"],["generale_piano_versioni","generale_id"],
      ["generale_fotografie","generale_id"],["company_costs","order_id"],
      ["unita_immobiliari","order_id"],["invoices","order_id"],
      ["documenti_fiscali","ordine_id"],["prima_nota_entries","order_id"],
    ]) {
      const filter = campo === "generale_id" ? campo+"=eq."+id : campo+"=in.("+ordini.slice(0,100).join(",")+")";
      canale.on("postgres_changes",{event:"*",schema:"public",table,filter},programma);
    }
    let attivo = true;
    let recupero: ReturnType<typeof setInterval> | undefined;
    canale.subscribe(stato => {
      if (!attivo) return;
      if (stato === "SUBSCRIBED") {
        clearInterval(recupero);
        recupero = undefined;
        programma();
      } else if (recupero === undefined) {
        recupero = setInterval(aggiorna, 5000);
      }
    });
    // Copre anche cancellazioni, cambi di commessa e tabelle non pubblicate.
    const verifica = setInterval(aggiorna, 60000);
    document.addEventListener("visibilitychange",programma);
    return () => {
      attivo = false;
      clearInterval(recupero);
      clearInterval(verifica);
      clearTimeout(timer);
      document.removeEventListener("visibilitychange",programma);
      void supabase.removeChannel(canale);
    };
  },[id,ids,qc]);
}
