import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { readAllOrderRows } from "@/lib/orders/listScope";
import { autonomiaScorta, intervalloScorta, type RapportoScorta } from "@/lib/magazzino/autonomiaScorta";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { RigaApribile } from "@/components/ui/riga-apribile";
import type { StockItem } from "@/types/warehouse";

export function ConsumiScorta({ item, disponibile }: {item: StockItem; disponibile?: number | null}) {
  const [aperto, setAperto] = useState(false);
  const t = useT();
  const periodo = intervalloScorta(new Date());
  const um = item.unita_misura ?? "";
  const query = useQuery({
    queryKey: ["consumi-materiali", "scorta", item.company_id, item.id, periodo.fino, um, disponibile],
    enabled: aperto && !!item.company_id,
    staleTime: 0,
    queryFn: async () => {
      const rapporti = await readAllOrderRows<RapportoScorta>((da, a) => supabase.from("campo_rapportini")
        .select("id,data_lavoro,stato,annullato_at,materiali_usati")
        .eq("company_id", item.company_id).eq("stato", "approvato").is("annullato_at", null)
        .gte("data_lavoro", periodo.da).lte("data_lavoro", periodo.fino)
        // Il client trasforma gli array JS in array SQL. Qui la colonna è JSONB.
        .contains("materiali_usati", JSON.stringify([{ stock_item_id: item.id, provenienza: "magazzino" }]))
        .order("id").range(da, a));
      return autonomiaScorta(rapporti, periodo, item.id, um, disponibile);
    },
  });
  const dati = query.data;
  const numero = (n: number) => n.toLocaleString(intlCampo(), { maximumFractionDigits: 4 }) + " " + um;
  return <details onToggle={e => setAperto(e.currentTarget.open)} className="rounded-xl border bg-card p-3 text-sm">
    <RigaApribile className="font-semibold">{t("Consumi e autonomia")}</RigaApribile>
    <p className="my-2 text-xs text-muted-foreground">{t("Solo consumi da magazzino nei rapportini approvati, fino a ieri. Gli arrivi futuri sono esclusi.")}</p>
    {query.isError ? <p role="alert">{t("Dati non disponibili")} <button type="button" className="underline" onClick={()=>void query.refetch()}>{t("Riprova")}</button></p>
      : !dati || (query.isFetching && !query.isFetchedAfterMount) ? <p role="status">{t("Caricamento…")}</p> : <>
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[[t("Ultimi 7 giorni"), numero(dati.settimana)], [t("Ultimi 30 giorni"),numero(dati.mese)],
            [t("Media giornaliera"),numero(dati.media)], [t("Autonomia stimata"),dati.autonomia == null ? "—" : t("{n} giorni",{n:dati.autonomia})]]
            .map(([k,v])=><div key={k}><dt className="text-xs text-muted-foreground">{k}</dt><dd className="font-semibold tabular-nums">{v}</dd></div>)}
        </dl>
        {dati.autonomia == null && <p className="mt-2 text-xs text-muted-foreground">{dati.esclusi ? t("Verifica quantità e unità") : t("Dati insufficienti per stimare l’autonomia")}</p>}
      </>}
  </details>;
}
