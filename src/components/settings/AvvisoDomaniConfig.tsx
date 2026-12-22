/**
 * «Avvisa la sera dove si lavora domani» (26/11/2026, piano campo completo, punto 1.2).
 *
 * Alle 19 chi domani lavora in un cantiere diverso da oggi riceve una notifica con cantiere e indirizzo
 * (campo_promemoria, slot «domani»). Spento di default; si salva subito, come la bozza serale.
 * Con lui la timbratura dall'app (26/11/2026; la persona si può spegnere a parte nella sua scheda) e ciò che
 * vedono le ditte subappaltatrici (piano campo completo 3.3), accesi di default.
 * Lettura e scrittura passano dalle RPC campo_avvisi_azienda_leggi / _salva (permesso «Configurazione Ordini»).
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { RigaInterruttore, SezioneImpostazione } from "@/components/impostazioni/SezioneImpostazione";
import { ScelteNonLette } from "@/components/impostazioni/ScelteNonLette";
import { motivoDelRifiuto } from "@/lib/impostazioni/erroriPerUtente";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

type Rpc = "campo_avvisi_azienda_leggi" | "campo_avvisi_azienda_salva" | "campo_avvisi_azienda_salva_pagamenti_sub" | "campo_avvisi_azienda_salva_timbratura";
const db = () => supabase as unknown as {
  rpc: (nome: Rpc, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
};
const chiave = (companyId: string) => ["campo-avvisi-azienda", companyId];

interface Avvisi { domani: boolean; pagamentiSub: boolean; timbratura: boolean }
/** Ogni scelta ha la sua RPC: si manda solo quella cambiata. */
const SALVA: Record<keyof Avvisi, { rpc: Rpc; campo: string }> = {
  domani: { rpc: "campo_avvisi_azienda_salva", campo: "p_avviso_domani" },
  pagamentiSub: { rpc: "campo_avvisi_azienda_salva_pagamenti_sub", campo: "p_attivo" },
  timbratura: { rpc: "campo_avvisi_azienda_salva_timbratura", campo: "p_attivo" },
};

function useAvvisi(companyId: string) {
  const t = useT();
  const qc = useQueryClient();
  const lettura = useQuery({
    queryKey: chiave(companyId),
    queryFn: async (): Promise<Avvisi> => {
      const { data, error } = await db().rpc("campo_avvisi_azienda_leggi", { p_company_id: companyId });
      if (error) throw error;
      const d = data as { avviso_domani?: boolean; sub_vede_pagamenti?: boolean; timbratura_app?: boolean } | null;
      return { domani: d?.avviso_domani === true, pagamentiSub: d?.sub_vede_pagamenti !== false, timbratura: d?.timbratura_app !== false };
    },
  });
  const salva = useMutation({
    mutationFn: async ({ scelta, valore }: { scelta: keyof Avvisi; valore: boolean }) => {
      const { rpc, campo } = SALVA[scelta];
      const { error } = await db().rpc(rpc, { p_company_id: companyId, [campo]: valore });
      if (error) throw error;
    },
    onSuccess: (_esito, { scelta, valore }) => {
      qc.setQueryData<Avvisi>(chiave(companyId), (ora) => ora && { ...ora, [scelta]: valore });
      toast.success(t("Impostazione salvata"));
    },
    onError: (e) => toast.error(motivoDelRifiuto(e, t("Non sono riuscito a salvare: riprova."))),
  });
  return { ...lettura, fermo: !lettura.data || salva.isPending, cambia: (scelta: keyof Avvisi) => (valore: boolean) => salva.mutate({ scelta, valore }) };
}

interface Props { companyId: string; canEdit: boolean; evidenziata?: boolean }

export function AvvisoDomaniConfig({ companyId, canEdit, evidenziata }: Props) {
  const t = useT();
  const { data, isError, refetch, fermo, cambia } = useAvvisi(companyId);
  return (
    <SezioneImpostazione id="avviso-domani" evidenziata={evidenziata} titolo={t("Avvisi e ditte")} descrizione={t("Si salva subito.")}>
      {isError ? <ScelteNonLette onRiprova={() => void refetch()} /> : <>
        <RigaInterruttore id="avviso-domani-interruttore" titolo={t("Avvisa la sera chi domani cambia cantiere")}
          descrizione={t("Alle 19 una notifica con il cantiere e l'indirizzo di domani, solo a chi domani lavora in un posto diverso da oggi.")}
          checked={data?.domani === true} disabled={!canEdit || fermo} onCheckedChange={cambia("domani")} />
        <RigaInterruttore id="sub-vede-pagamenti" titolo={t("Le ditte subappaltatrici vedono contratto e pagamenti")}
          descrizione={t("Nell'app vedono solo i propri contratti: importo, SAL, pagato e da pagare.")}
          checked={data?.pagamentiSub !== false} disabled={!canEdit || fermo} onCheckedChange={cambia("pagamentiSub")} />
      </>}
    </SezioneImpostazione>
  );
}

export function TimbraturaAppConfig({ companyId, canEdit, evidenziata }: Props) {
  const t = useT();
  const { data, isError, refetch, fermo, cambia } = useAvvisi(companyId);
  return (
    <SezioneImpostazione id="timbratura-dall-app" evidenziata={evidenziata} titolo={t("Timbratura dall'app")} descrizione={t("Si salva subito.")}>
      {isError ? <ScelteNonLette onRiprova={() => void refetch()} /> : (
        <RigaInterruttore id="timbratura-app" titolo={t("In questa azienda si timbra dall'app")}
          descrizione={t("Se è spento, le ore le segnano il caposquadra o l'ufficio. Se è acceso, puoi comunque toglierla a una persona dalla sua scheda del personale.")}
          checked={data?.timbratura !== false} disabled={!canEdit || fermo} onCheckedChange={cambia("timbratura")} />
      )}
    </SezioneImpostazione>
  );
}
