import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { QUANDO_SI_PAGA, type QuandoSiPaga } from "@/lib/orders/pagamentiProvvigione";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const chiave = (companyId?: string) => ["regole-provvigioni", companyId];

/** Quando l'azienda paga le provvigioni. Chi non ha mai scelto paga subito, dal contratto. */
export function useRegolaProvvigioni(companyId?: string) {
  return useQuery({
    queryKey: chiave(companyId),
    enabled: !!companyId,
    queryFn: async () => {
      const { data, error } = await supabase.from("regole_provvigioni").select("quando_si_paga").eq("company_id", companyId!).maybeSingle();
      if (error) throw error;
      return (data?.quando_si_paga ?? "contratto") as QuandoSiPaga;
    },
  });
}

export function RegolaPagamentoProvvigioni({ companyId, soloLettura }: { companyId?: string; soloLettura?: boolean }) {
  const t = useT();
  const client = useQueryClient();
  const { data: regola, isError, refetch } = useRegolaProvvigioni(companyId);
  const salva = useMutation({
    mutationFn: async (quando: string) => {
      const { error } = await supabase.from("regole_provvigioni").upsert({ company_id: companyId!, quando_si_paga: quando, updated_at: new Date().toISOString() });
      if (error) throw error;
      return quando as QuandoSiPaga;
    },
    onSuccess: (quando) => { client.setQueryData(chiave(companyId), quando); toast.success(t("Regola salvata")); },
    onError: () => toast.error(t("Non sono riuscito a salvare la regola. Riprova tra un attimo.")),
  });
  // Non letta: niente tendina, altrimenti mostrerebbe una regola che forse non è quella scelta.
  if (isError) return (
    <p role="alert" className="mt-3 text-sm">{t("Regola di pagamento non disponibile.")} <button type="button" className="underline" aria-label={`${t("Riprova")}: ${t("Quando paghi la provvigione")}`} onClick={() => void refetch()}>{t("Riprova")}</button></p>
  );
  return (
    <div className="mt-3 max-w-md space-y-1.5">
      <Label htmlFor="quando-si-paga-azienda">{t("Quando paghi la provvigione")}</Label>
      <Select value={salva.isPending ? salva.variables : regola ?? ""} onValueChange={(v) => salva.mutate(v)} disabled={soloLettura || !regola || salva.isPending}>
        <SelectTrigger id="quando-si-paga-azienda"><SelectValue placeholder={t("Caricamento…")} /></SelectTrigger>
        <SelectContent>
          {Object.entries(QUANDO_SI_PAGA).map(([v, testo]) => <SelectItem key={v} value={v}>{t(testo)}</SelectItem>)}
        </SelectContent>
      </Select>
      <p className="text-xs text-muted-foreground">{t("Vale per le prossime commesse: quelle già assegnate tengono la loro regola. Su ogni venditore puoi sceglierne una diversa.")}</p>
    </div>
  );
}
