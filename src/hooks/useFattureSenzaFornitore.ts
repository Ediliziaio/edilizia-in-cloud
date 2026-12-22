/**
 * Le fatture senza fornitore e senza identificativo fiscale, a gruppi per nome, e l'assegnazione
 * di un fornitore a un gruppo intero (`collega_fornitore_ricevute`: permesso e registro li tiene il database).
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { tutteLePagine } from "@/lib/fatturazione/registroVendite";
import { assegnaALotti, quanteSenzaNome, raggruppaPerNome, type FatturaSenzaFornitore } from "@/lib/acquisti/gruppiSenzaFornitore";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export interface FornitoreRubrica { id: string; name: string; email: string | null; vat_number: string | null; is_active: boolean | null }

export function useFattureSenzaFornitore(companyId: string, attiva: boolean) {
  return useQuery({
    queryKey: ["fatture-senza-fornitore", companyId],
    enabled: !!companyId && attiva,
    staleTime: 30 * 1000,
    queryFn: async () => {
      const [fatture, fornitori] = await Promise.all([
        tutteLePagine<FatturaSenzaFornitore>((da, a) => db.from("fatture_ricevute")
          .select("id, cedente_ragione_sociale, cedente_piva, cedente_cf, data_fattura, totale_documento")
          .eq("company_id", companyId).is("fornitore_id", null).order("id").range(da, a)),
        tutteLePagine<FornitoreRubrica>((da, a) => db.from("suppliers")
          .select("id, name, email, vat_number, is_active").eq("company_id", companyId).order("id").range(da, a)),
      ]);
      return { gruppi: raggruppaPerNome(fatture, fornitori), senzaNome: quanteSenzaNome(fatture), fornitori };
    },
  });
}

export function useAssegnaFornitore(companyId: string) {
  const qc = useQueryClient();
  const t = useT();
  return useMutation({
    mutationFn: async (scelte: Array<{ ids: string[]; fornitoreId: string }>) => {
      let fatte = 0;
      let doppioni = 0;
      for (const s of scelte) {
        try {
          const r = await assegnaALotti(s.ids, async (lotto) => {
            const { error } = await db.rpc("collega_fornitore_ricevute", { p_company_id: companyId, p_invoice_ids: lotto, p_supplier_id: s.fornitoreId });
            if (error) throw error;
          });
          fatte += r.fatte;
          doppioni += r.doppioni.length;
        } catch (e) {
          throw Object.assign(new Error(messaggioErrore(e)), { fatte: fatte + ((e as { fatte?: number }).fatte ?? 0) });
        }
      }
      return { fatte, doppioni };
    },
    onSuccess: ({ fatte, doppioni }) => {
      const altro = doppioni ? { description: t("{n} saltate: sembrano doppioni di fatture già registrate.", { n: doppioni }) } : undefined;
      if (fatte) toast.success(t("Fatture assegnate al fornitore: {n}", { n: fatte }), altro);
      else toast.warning(t("Nessuna fattura assegnata"), altro);
    },
    onError: (e: Error & { fatte?: number }) =>
      toast.error(t("Non riuscito"), { description: `${e.fatte ? `${t("Fatture assegnate al fornitore: {n}", { n: e.fatte })}. ` : ""}${e.message}` }),
    onSettled: () => {
      for (const k of ["fatture-senza-fornitore", "acquisti-da-fare", "fatture-ricevute", "cedenti-fatture-ricevute", "ultimo-esito-fornitori-dalle-fatture", "registrazione-anteprima", "ultimo-collegamento"])
        void qc.invalidateQueries({ queryKey: [k] });
    },
  });
}
