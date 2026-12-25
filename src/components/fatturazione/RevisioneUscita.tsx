import { quotaAllocata } from "@/lib/orders/quoteCostoCommessa";
import { leggiEconomiaAzienda } from "@/lib/economiaCommesse";
import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import type { Riscontro } from "@/lib/costi/riscontroUscite";
import { Button } from "@/components/ui/button";
import { formatCurrency } from "@/lib/formatters";
import { tutteLePagine } from "@/lib/fatturazione/registroVendite";

const eventi = {
  creata: "Nuova uscita", modificata: "Modificata", collegata: "Collegata", annullata: "Annullata",
  verificata: "Verificata", approvata: "Approvata", riaperta: "Da verificare",
};
type Evento = {id:number; data_evento:string; evento:keyof typeof eventi; campi:string[]; autore:string|null};
export function RevisioneUscita({companyId, versione, r, coerente, aggiorna}: {
  companyId:string; versione:string; r:Riscontro; coerente:boolean; aggiorna:()=>void;
}) {
  const t = useT();
  const [aperto, setAperto] = useState(false);
  const storico = useQuery({
    queryKey: ["uscite-senza-fattura",companyId,"storico",r.costo,r.ultimo_id],
    enabled: aperto,
    queryFn: () => tutteLePagine<Evento>((da,a) => supabase.from("uscite_storico" as never)
      .select("id,data_evento,evento,campi,autore").eq("company_id",companyId).eq("costo",r.costo)
      .order("id",{ascending:false}).range(da,a) as never),
  });
  const azione = useMutation({
    mutationFn: async (azione:"verificata"|"approvata"|"riaperta") => {
      const {error} = await supabase.rpc("uscita_verifica" as never, {
        p_company:companyId,p_costo:r.costo,p_versione:versione,p_ultimo:r.ultimo_id,p_azione:azione,
      } as never);
      if (error) throw error;
    },
    onSettled: aggiorna,
  });
  const verificata = r.revisione === "verificata";
  const approvata = r.revisione === "approvata";
  return <section className="mt-2 flex flex-wrap items-center gap-2 border-t pt-2">
    {r.scadenze_pagato != null && <span>{t("Scadenzario")} · {t("Pagato")} {formatCurrency(r.scadenze_pagato)}</span>}
    {r.autorizzato && <>
      {!approvata && <Button size="sm" disabled={!coerente || azione.isPending}
        onClick={() => azione.mutate(verificata ? "approvata" : "verificata")}>{verificata ? t("Approva") : t("Verifica")}</Button>}
      {(approvata || verificata) && <Button size="sm" variant="outline" disabled={azione.isPending}
        onClick={() => azione.mutate("riaperta")}>{t("Riapri")}</Button>}
    </>}
    {azione.isError && <p role="alert">{t("Salvataggio non riuscito")} · {t("Riprova")}</p>}
    <Button size="sm" variant="ghost" aria-expanded={aperto} onClick={() => setAperto(!aperto)}>{t("Cronologia")}</Button>
    {aperto && <ol className="max-h-44 w-full overflow-auto text-xs">
      {storico.isLoading ? <li>{t("Caricamento…")}</li> : storico.isError ?
        <li><button onClick={() => void storico.refetch()}>{t("Riprova")}</button></li> :
        !storico.data?.length ? <li>{t("Nessun dato")}</li> : storico.data.map(e =>
        <li key={e.id} className="border-b py-1">{new Date(e.data_evento).toLocaleString()} · {t(eventi[e.evento])}
          {e.autore && <span title={e.autore}> · {e.autore.slice(0,8)}</span>}
          {e.campi.length > 0 && <span className="text-muted-foreground"> · {e.campi.join(", ")}</span>}</li>)}
    </ol>}
  </section>;
}

/** Margine complessivo già calcolato dal gestionale. Non sottrarre di nuovo la quota. */
export function MarginiUscita({companyId, costo}: {companyId:string; costo: {
  amount:number; order_id:string|null; allocations:{order_id:string;pct:number}[]|null;
}}) {
  const t = useT();
  const ids = costo.allocations?.length ? [...new Set(costo.allocations.map(q => q.order_id))] : costo.order_id ? [costo.order_id] : [];
  const margini = useQuery({
    queryKey: ["uscite-senza-fattura", companyId, "margini", ids],
    enabled: !!ids.length,
    queryFn: () => leggiEconomiaAzienda<{id:string; order_code:string|null; margine:number|null}>(companyId,
      {ids, colonne: "id, order_code, margine"}),
  });
  if (!ids.length) return null;
  return <ul>{ids.map(id => {
    const commessa = margini.data?.find(m => m.id === id);
    const quota = costo.allocations?.length ? quotaAllocata(costo,id) : costo.amount;
    return <li key={id}>{commessa?.order_code || t("Commessa")} · {t("Costo diretto")} {formatCurrency(quota)}
      {" · "}{t("Margine")} {margini.isError ? <button className="underline" onClick={() => void margini.refetch()}>{t("Riprova")}</button>
        : commessa?.margine != null ? formatCurrency(commessa.margine) : "—"}</li>;
  })}</ul>;
}
