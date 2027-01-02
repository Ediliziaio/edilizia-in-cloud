import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { caricaRegistroVendite } from "@/lib/fatturazione/caricaRegistroVendite";
import { totaliVendite } from "@/lib/fatturazione/registroVendite";

// Il registro è aziendale. Il filtro riguarda la data di emissione della fattura.
export function useFatturatoCommesse(companyId: string | null, enabled: boolean, periodo: string | null) {
  const oggi = format(new Date(), "yyyy-MM-dd");
  return useQuery({
    queryKey: ["dashboard-billing-kpi", companyId, "commesse", periodo, oggi],
    enabled: enabled && !!companyId,
    queryFn: async () => {
      const registro = await caricaRegistroVendite(companyId!);
      // periodo è YYYY, YYYY-MM oppure null per tutti gli anni.
      const totali = totaliVendite(registro.filter(d =>
        d.data_emissione <= oggi && (periodo === null || d.data_emissione.startsWith(periodo + "-"))
      ));
      return { totale: totali.totale / 100, imponibile: totali.imponibile / 100 };
    },
    staleTime: 5 * 60_000,
  });
}
