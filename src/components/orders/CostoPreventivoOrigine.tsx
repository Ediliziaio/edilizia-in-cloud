import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { formatCurrency } from "@/lib/formatters";

// Il preventivo copre l'intero contratto originale. Non si può ripartire
// per somiglianza del testo, né sommare ai materiali trasferiti in commessa.
export function CostoPreventivoOrigine({ azienda, preventivo, ambito, lavori }: {
  azienda: string; preventivo: string; ambito: string; lavori: number;
}) {
  const t = useT();
  const costo = useQuery({
    queryKey: ["budget-preventivo-origine", azienda, preventivo, ambito],
    staleTime: 60_000,
    retry: false,
    queryFn: async () => {
      const { data, error } = await supabase.from("quotes")
        .select("id,source,subtotal,discount_amount,discount_percent,prezzo_manuale,totale_costo_interno")
        .eq("company_id", azienda).eq("id", preventivo).is("deleted_at", null)
        .in("status", ["accettata", "convertita"]).maybeSingle();
      if (error) throw error;
      if (!data) return null;
      if (Number(data.totale_costo_interno) > 0) return Number(data.totale_costo_interno);
      const { conCostiDalleRighe } = await import("@/lib/preventivi/costiDaRighe");
      const [calcolato] = await conCostiDalleRighe(supabase, azienda, [data]);
      return Number(calcolato.totale_costo_interno) || null;
    },
  });
  if (costo.isError) return <p>{t("Costo del preventivo non verificabile")}</p>;
  if (costo.isPending) return <p>{t("Verifica del preventivo…")}</p>;
  if (!costo.data || costo.data <= 0) return null;
  return <p>{t("Costo nel preventivo originale")} · <strong>{formatCurrency(costo.data)}</strong> · {t("Senza IVA")}
    {lavori > 0 && <> · {t("Importo di confronto escluso dalla somma")}</>}</p>;
}
