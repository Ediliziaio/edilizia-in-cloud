import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { usePermissions } from "@/hooks/usePermissions";
import { supabase } from "@/integrations/supabase/client";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { formatCurrency } from "@/lib/formatters";
import { Button } from "@/components/ui/button";

function misura(unita: string) {
  const chiave = unita.trim().toLowerCase();
  if (["m²", "m2", "mq"].includes(chiave)) return "mq";
  if (["m³", "m3", "mc"].includes(chiave)) return "mc";
  return chiave;
}

export function CostoDaListino({ codice, unita, applica, disabilitato }: {
  codice: string; unita: string; applica: (lavoro: number, materiali: number) => void; disabilitato: boolean;
}) {
  const tr = useT();
  const azienda = useEffectiveCompanyId();
  const { canViewSettingsPricing, canViewCosts } = usePermissions();
  const [aperto, setAperto] = useState(false);
  const visibile = !!azienda && canViewSettingsPricing && canViewCosts && !!codice.trim() && !!unita.trim();
  const ricerca = useQuery({
    queryKey: ["costo-voce-listino", azienda, codice.trim(), misura(unita)],
    enabled: aperto && visibile,
    retry: false,
    staleTime: 0,
    queryFn: async ({ signal }) => {
      const { data, error, count } = await supabase.from("rst_listino_voci")
        .select("descrizione,unita_misura,costo_manodopera,costo_materiali", { count: "exact" })
        .eq("company_id", azienda!).eq("codice", codice.trim()).limit(100).abortSignal(signal);
      if (error || !data || count !== data.length) throw error ?? new Error("Listino incompleto");
      const compatibili = data.filter(v => misura(v.unita_misura) === misura(unita));
      if (compatibili.length !== 1) return null;
      const r = compatibili[0];
      const l = r.costo_manodopera, m = r.costo_materiali;
      if (!Number.isFinite(l) || !Number.isFinite(m) || l < 0 || m < 0 || l + m <= 0) return null;
      return { descrizione: r.descrizione, l, m };
    },
  });
  if (!visibile) return null;
  const voce = ricerca.data;
  return <div className="col-span-2 space-y-1 text-xs">
    <Button type="button" size="sm" variant="outline" aria-expanded={aperto} disabled={disabilitato}
      onClick={() => setAperto(!aperto)}>{tr(aperto ? "Chiudi listino" : "Cerca costo nel listino")}</Button>
    {aperto && (ricerca.isFetching ? <p role="status">{tr("Ricerca in corso…")}</p>
      : ricerca.isError ? <Button type="button" size="sm" variant="ghost" onClick={() => void ricerca.refetch()}>{tr("Riprova la ricerca")}</Button>
      : !voce ? <p role="status">{tr("Nessun costo univoco per questo codice e unità. Inserisci i costi manualmente.")}</p>
      : <div className="space-y-1 rounded border p-2">
        <p className="font-medium">{codice} · {voce.descrizione}</p>
        <p>{tr("Lavoro {l} · Materiali {m} per {u}", { l: formatCurrency(voce.l), m: formatCurrency(voce.m), u: unita })}</p>
        <Button type="button" disabled={disabilitato} size="sm" onClick={() => applica(voce.l, voce.m)}>{tr("Compila i costi")}</Button>
        <p>{tr("Verifica i valori prima di salvare. Il prezzo di vendita resta invariato.")}</p>
      </div>)}
  </div>;
}
