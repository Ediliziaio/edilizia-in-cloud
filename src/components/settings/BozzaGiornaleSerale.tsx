/**
 * «Prepara ogni sera la bozza del giornale»: la colonna è di `companies`, che si
 * scrive con il permesso sul profilo azienda (non con «Configurazione Ordini» come
 * il resto della pagina), e l'interruttore si salva subito.
 */
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { RigaInterruttore, SezioneImpostazione } from "@/components/impostazioni/SezioneImpostazione";
import { ScelteNonLette } from "@/components/impostazioni/ScelteNonLette";
import { MessaggioPerUtente, motivoDelRifiuto, righeToccate } from "@/lib/impostazioni/erroriPerUtente";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const chiave = (companyId: string | undefined) => ["giornale-bozza-serale", companyId];

export function useBozzaGiornaleSerale(companyId: string | undefined) {
  return useQuery({
    queryKey: chiave(companyId),
    queryFn: async (): Promise<boolean> => {
      const { data, error } = await supabase.from("companies").select("giornale_auto_enabled" as never).eq("id", companyId!).maybeSingle();
      if (error) throw error;
      return (data as { giornale_auto_enabled?: boolean } | null)?.giornale_auto_enabled === true;
    },
    enabled: !!companyId,
  });
}

export function BozzaGiornaleSerale({
  companyId, canEdit, evidenziata,
}: { companyId: string; canEdit: boolean; evidenziata?: boolean }) {
  const t = useT();
  const queryClient = useQueryClient();
  const { data: acceso, isLoading, isError, refetch } = useBozzaGiornaleSerale(companyId);
  const [inSalvataggio, setInSalvataggio] = useState(false);

  const cambia = async (valore: boolean) => {
    setInSalvataggio(true);
    try {
      const { data, error } = await supabase.from("companies")
        .update({ giornale_auto_enabled: valore } as never).eq("id", companyId).select("id");
      if (error) throw error;
      if (righeToccate(data) === 0) throw new MessaggioPerUtente(t("Il tuo utente non può cambiare le impostazioni dell'azienda: chiedi all'amministratore."));
      queryClient.setQueryData(chiave(companyId), valore);
      void queryClient.invalidateQueries({ queryKey: ["automazioni-che-partono-da-sole", companyId] });
      toast.success(valore ? t("Bozza serale accesa") : t("Bozza serale spenta"));
    } catch (e) {
      toast.error(motivoDelRifiuto(e, t("Non sono riuscito a salvare: riprova.")));
    } finally {
      setInSalvataggio(false);
    }
  };

  return (
    <SezioneImpostazione
      id="bozza-giornale"
      evidenziata={evidenziata}
      titolo={t("Bozza del giornale dei lavori")}
      descrizione={t("Si salva subito.")}
    >
      {isError ? <ScelteNonLette onRiprova={() => void refetch()} /> : (
        <RigaInterruttore
          id="bozza-giornale-serale"
          titolo={t("Prepara ogni sera la bozza del giornale")}
          descrizione={<>
            {t("Ogni sera prepara una bozza per i cantieri con lavoro registrato. Nessuna pagina viene firmata da sola.")}
            {!canEdit && <> {t("La cambia chi può modificare il profilo dell'azienda.")}</>}
          </>}
          checked={acceso === true}
          disabled={!canEdit || isLoading || inSalvataggio}
          onCheckedChange={(v) => void cambia(v)}
        />
      )}
    </SezioneImpostazione>
  );
}
