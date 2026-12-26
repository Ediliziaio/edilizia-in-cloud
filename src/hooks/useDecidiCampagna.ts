/**
 * L'ok del titolare a una campagna sopra la soglia di spesa (edge `meta-ads-approval-decide`): approva o rimanda in bozza.
 * L'elenco di quelle in attesa è già in `useMetaCampaigns` (stato `review`).
 */
import { useCallback, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { metaCampaignKeys } from "@/hooks/useMetaCampaigns";
import { edgeErrorDetail } from "@/lib/edgeFunctionError";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function useDecidiCampagna(companyId: string | undefined) {
  const t = useT();
  const qc = useQueryClient();
  const [inCorso, setInCorso] = useState(false);

  /** `true` se la decisione è stata registrata. Non pubblica e non avvia niente. */
  const decidi = useCallback(async (id: string, ok: boolean, motivo?: string): Promise<boolean> => {
    if (!companyId || inCorso) return false;
    setInCorso(true);
    try {
      const { data, error } = await supabase.functions.invoke<{ success?: boolean; error?: string; detail?: string }>("meta-ads-approval-decide", {
        body: { company_id: companyId, campaign_id: id, decision: ok ? "approve" : "reject", reason: motivo, publish_live: false },
      });
      if (error) throw new Error(await edgeErrorDetail(error, t("Decisione non registrata")));
      if (data?.error) throw new Error(data.detail || data.error);
      await qc.invalidateQueries({ queryKey: metaCampaignKeys.byCompany(companyId) });
      if (ok) toast.success(t("Budget approvato"), { description: t("Ora la campagna si può creare su Facebook. Non sta ancora spendendo.") });
      else toast.success(t("Campagna rimandata in bozza"), { description: motivo });
      return true;
    } catch (err) {
      toast.error(t("Decisione non registrata"), { description: String((err as Error).message ?? err) });
      return false;
    } finally {
      setInCorso(false);
    }
  }, [companyId, inCorso, qc, t]);

  return { decidi, inCorso };
}
