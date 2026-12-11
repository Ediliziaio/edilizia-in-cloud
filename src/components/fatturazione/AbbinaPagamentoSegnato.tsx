/**
 * Nel pannello della singola fattura «risulta pagata, ma nessun pagamento è registrato» (11/12/2026):
 * se la banca ha un solo movimento che combacia, un clic lo abbina. Stesse funzioni dell'elenco dei
 * pagamenti da sistemare (`pagamentiSegnatiAzioni`): un solo modo di fare la cosa.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Landmark, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { formatCurrency, formatDateIt } from "@/lib/formatters";
import { refreshFinancialQueries } from "@/lib/orders/financialRefresh";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { abbinaMovimento, CHIAVI_DA_RINFRESCARE, chiamataRpc } from "@/lib/fatturazione/pagamentiSegnatiAzioni";
import type { MovimentoCandidato } from "@/lib/fatturazione/pagamentiSegnatiLogica";

export function AbbinaPagamentoSegnato({ companyId, fatturaId, numero }: { companyId: string; fatturaId: string; numero: string }) {
  const t = useT();
  const qc = useQueryClient();
  const candidati = useQuery({
    queryKey: ["pagamenti-segnati-candidati", companyId],
    enabled: !!companyId,
    staleTime: 60_000,
    retry: false,
    queryFn: async () => ((await chiamataRpc("pagamenti_segnati_movimenti_candidati", { p_company: companyId })) ?? []) as MovimentoCandidato[],
  });
  const abbina = useMutation({
    mutationFn: (m: MovimentoCandidato) => abbinaMovimento(fatturaId, m),
    onSuccess: () => {
      refreshFinancialQueries(qc);
      for (const k of CHIAVI_DA_RINFRESCARE) void qc.invalidateQueries({ queryKey: [k] });
      toast.success(t("Fattura {numero} abbinata al movimento della banca", { numero }));
    },
    onError: (e: Error) => toast.error(t("Non sono riuscito ad abbinarla"), { description: e.message }),
  });
  const suoi = (candidati.data ?? []).filter((c) => c.fattura_id === fatturaId);
  const m = suoi.length === 1 && suoi[0].n_fatture === 1 ? suoi[0] : null;
  if (!m) return null;
  return (
    <Button type="button" size="sm" className="h-7 gap-1 px-2 text-xs" disabled={abbina.isPending} onClick={() => abbina.mutate(m)}
      title={m.descrizione ?? undefined}>
      {abbina.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Landmark className="h-3.5 w-3.5" />}
      {t("Abbina alla banca: {data} · {importo}", { data: formatDateIt(m.data), importo: formatCurrency(m.importo) })}
    </Button>
  );
}
