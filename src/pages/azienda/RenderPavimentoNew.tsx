import { Grid3X3 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { PavimentoConfigForm } from "@/components/render-pavimento/PavimentoConfigForm";
import { DEFAULT_PAVIMENTO_CONFIG } from "@/components/render-pavimento/defaultPavimentoConfig";
import { riepilogoPavimento, sezioniPavimento } from "@/components/render-pavimento/sezioniPavimento";
import { PaginaRender } from "@/components/render/guscio/PaginaRender";
import { useFlussoRender, type ModuloRender } from "@/components/render/guscio/useFlussoRender";
import { createRenderOriginalSignedUrl } from "@/lib/render/renderStorage";
import { getEdgeFunctionAuthHeaders, resolveEdgeFunctionErrorMessage } from "@/modules/render/lib/edgeFunctionClient";
import type { AnalisiPavimento, ConfigurazionePavimento } from "@/modules/render-pavimento/lib/types";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const MODULO: ModuloRender<ConfigurazionePavimento, AnalisiPavimento> = {
  tabella: "render_pavimento_sessions",
  bucket: "pavimento-originals",
  percorso: (companyId, est) => `${companyId}/${Date.now()}_original.${est}`,
  funzione: "generate-floor-render",
  iniziale: DEFAULT_PAVIMENTO_CONFIG,
  note: "note_libere",
  attesaMax: 180,
  chiavi: (companyId) => [["render-pavimento-sessions", companyId]],
  // La lettura aiuta il render ma non è indispensabile: se manca si genera lo stesso.
  leggi: async ({ sessionId, percorso }) => {
    const image_url = await createRenderOriginalSignedUrl("pavimento-originals", percorso, 300);
    const { data, error } = await supabase.functions.invoke("generate-floor-render", {
      body: { action: "analyze", image_url, session_id: sessionId },
      headers: await getEdgeFunctionAuthHeaders(),
    });
    if (error || data?.error) throw new Error(await resolveEdgeFunctionErrorMessage({ error, data, fallback: "Errore" }));
    return (data?.analisi as AnalisiPavimento | undefined) ?? null;
  },
  corpo: (_config, { analisi, meta }) => ({ action: "render", analysis: analisi, photo_meta: meta }),
};

export default function RenderPavimentoNew() {
  const t = useT();
  const flusso = useFlussoRender(MODULO);
  const { config, setConfig, analisi } = flusso;

  return (
    <PaginaRender
      modulo="pavimento"
      icona={Grid3X3}
      parole={{
        titolo: t("Render Pavimento"),
        foto: t("Foto della stanza"),
        inizio: t("Stessa stanza, nuovo pavimento"),
        consigli: [
          t("Prospettica e luminosa, con il pavimento ben visibile"),
          t("Telefono dritto, senza zoom"),
          t("Arredi, pareti e prospettiva restano quelli della foto"),
        ],
        attesa: t("L'AI sta elaborando il render del pavimento"),
      }}
      flusso={flusso}
      note="note_libere"
      sezioni={sezioniPavimento(config)}
      riepilogo={riepilogoPavimento(config, t)}
      letta={analisi && t("Letti nella foto: {ambiente}, pavimento attuale: {pavimento}.", {
        ambiente: String(analisi.tipo_stanza ?? t("Stanza")).replace(/_/g, " "),
        pavimento: String(analisi.pavimento_attuale ?? t("non rilevata")).replace(/_/g, " "),
      })}
    >
      {(sezione) => <PavimentoConfigForm value={config} onChange={setConfig} companyId={flusso.companyId} sezione={sezione} />}
    </PaginaRender>
  );
}
