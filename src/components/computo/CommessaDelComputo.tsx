/**
 * «Crea commessa» nella testata del computo, accanto allo stato (22/12/2026). La firma non serve, ma il
 * preventivo dev'essere vinto (28/12/2026): da una bozza o da un inviato il pulsante dice cosa fare prima.
 * Se la commessa c'è già, il pulsante la apre.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Briefcase, Loader2 } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { usePermissions } from "@/hooks/usePermissions";
import { supabase } from "@/integrations/supabase/client";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { getModuleQuote } from "@/lib/moduli/quoteBridge";
import { preventivoAperto, SOLO_DA_UN_VINTO } from "@/lib/preventivi/prefillPreventivo";
import { SERIE_GIA_IN_COMMESSA, serieGiaInCommessa } from "@/lib/preventivi/versioniPreventivo";
import { mapClassicoStato } from "@/lib/preventivi/statoUnificato";
import { formatEuro } from "@/lib/computo/computoStrutturato";

export function CommessaDelComputo({ companyId, draftId, disabilitato, vuoto, totale, prepara, onApriCommessa }: {
  companyId: string; draftId: string; disabilitato?: boolean; vuoto: boolean;
  /** Il totale del computo com'è adesso: se il vinto ne ha un altro, lo si dice prima. */
  totale: number | null;
  /** Aggiorna il documento del cliente con voci e rate e ne restituisce l'id. */
  prepara: () => Promise<string>;
  /** Apre la commessa nuova, precompilata dal preventivo. */
  onApriCommessa: (quoteId: string) => void;
}) {
  const t = useT();
  const conferma = useConfirm();
  const client = useQueryClient();
  const vai = useNavigate();
  const permessi = usePermissions();
  // Stessa chiave e stessa lettura del menu dello stato.
  const documento = useQuery({
    queryKey: ["module-quote", companyId, "computo", draftId],
    queryFn: () => getModuleQuote(companyId, "computo", draftId),
  });
  const id = documento.data?.id;
  const commessa = useQuery({
    queryKey: ["hub-commessa", companyId, id],
    enabled: !!id && !!permessi.canViewOrders,
    retry: false,
    queryFn: async () => {
      const { data, error } = await supabase.from("orders").select("id").eq("company_id", companyId).eq("quote_id", id!).is("deleted_at", null).limit(1).maybeSingle();
      if (error) throw error;
      return data?.id ?? null;
    },
  });
  const stato = mapClassicoStato(documento.data?.status ?? "bozza");
  // Perso o annullato: la commessa non si può fare finché non si riapre.
  const chiuso = stato !== "vinto" && !preventivoAperto(documento.data?.status ?? "bozza");
  // Non spegne il pulsante: dal telefono il motivo di un pulsante spento non si legge.
  const daVincere = stato !== "vinto" && !chiuso;
  const crea = useMutation({
    mutationFn: async () => {
      // Lo stato in memoria può essere di qualche minuto fa: il cliente ha firmato, o è stato segnato vinto altrove.
      if (daVincere) {
        const { data, error } = await documento.refetch();
        if (error) throw new Error("Non riesco a leggere il preventivo: riprova.");
        if (mapClassicoStato(data?.status ?? "bozza") !== "vinto") {
          toast.info(t("Preventivo non ancora vinto"), { description: t(SOLO_DA_UN_VINTO) });
          return null;
        }
      }
      if (id && await serieGiaInCommessa(companyId, id)) throw new Error(SERIE_GIA_IN_COMMESSA);
      const quoteId = await prepara();
      // Un vinto non si riscrive: la commessa nasce coi suoi importi, non con quelli cambiati dopo.
      if (totale !== null) {
        const { data, error } = await supabase.from("quotes").select("total, signed_at").eq("id", quoteId).maybeSingle();
        if (error || !data) throw new Error(t("Non riesco a leggere il preventivo: riprova."));
        const vinto = Number(data.total);
        if (Math.abs(vinto - totale) > 0.01) {
          const ok = await conferma({
            title: t("Il computo è cambiato dopo il vinto"),
            description: `${t("Il preventivo vinto è di {vinto} €, qui ora il totale è {ora} €. La commessa nasce con {vinto} €.", { vinto: formatEuro(vinto), ora: formatEuro(totale) })} ${data.signed_at
              ? t("Le modifiche dopo la firma si aggiungono come lavoro extra nella commessa.")
              : t("Per usare i nuovi importi annulla e riapri il preventivo dallo stato.")}`,
            confirmLabel: t("Crea lo stesso"),
          });
          if (!ok) return null;
        }
      }
      // Il modulo della commessa rilegge il preventivo appena aggiornato, non la copia di un minuto fa.
      client.removeQueries({ queryKey: ["quote-prefill", quoteId] });
      void client.invalidateQueries({ queryKey: ["module-quote", companyId, "computo", draftId] });
      return quoteId;
    },
    onSuccess: quoteId => { if (quoteId) onApriCommessa(quoteId); },
    onError: e => toast.error(t("Commessa non preparata"), { description: e instanceof Error ? t(e.message) : undefined }),
  });

  if (commessa.data) return <Button type="button" variant="outline" size="sm" className="border-emerald-200 text-emerald-800 hover:bg-emerald-50 hover:text-emerald-900" onClick={() => vai(`/azienda/ordini/${commessa.data}`)}>
    <Briefcase className="mr-1.5 h-4 w-4" />{t("Apri commessa")}</Button>;
  // Già commessa ma non visibile a chi guarda, o stato non letto: niente pulsante che poi fallirebbe.
  if (!permessi.canEditOrders || !permessi.canEditPreventivi || permessi.solaLettura || documento.isError || documento.data?.status === "convertita") return null;
  const perche = stato === "altro" ? t("Il preventivo è annullato: la commessa non si può creare.") : chiuso ? t("Il preventivo è perso: riaprilo dallo stato per creare la commessa.") : vuoto ? t("Aggiungi almeno una lavorazione per creare la commessa.")
    : daVincere ? t(SOLO_DA_UN_VINTO) : t("Porta cliente, voci e rate nella commessa.");
  return <Button type="button" variant="outline" size="sm" title={perche} disabled={disabilitato || vuoto || chiuso || crea.isPending || documento.isLoading || commessa.isLoading}
    className={stato === "vinto" ? "border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700 hover:text-white" : undefined} onClick={() => crea.mutate()}>
    {crea.isPending ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Briefcase className="mr-1.5 h-4 w-4" />}{t("Crea commessa")}</Button>;
}
