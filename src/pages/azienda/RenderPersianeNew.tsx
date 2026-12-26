import { PanelLeftClose } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { PersianeConfigForm } from "@/components/render-persiane/PersianeConfigForm";
import { DEFAULT_PERSIANE_CONFIG } from "@/components/render-persiane/defaultPersianeConfig";
import { riepilogoPersiane, sezioniPersiane } from "@/components/render-persiane/sezioniPersiane";
import { PaginaRender } from "@/components/render/guscio/PaginaRender";
import { useFlussoRender, type ModuloRender } from "@/components/render/guscio/useFlussoRender";
import { createRenderOriginalSignedUrl } from "@/lib/render/renderStorage";
import { getEdgeFunctionAuthHeaders, resolveEdgeFunctionErrorMessage } from "@/modules/render/lib/edgeFunctionClient";
import type { AnalisiPersiane, ConfigurazionePersiane } from "@/modules/render-persiane/lib/types";
import { buildPersianeRenderConfig } from "@/modules/render-persiane/lib/persianeRenderConfig";
import { normalizePersianeSceneAnalysis } from "@/modules/render-persiane/lib/persianeSceneAnalysis";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const MODULO: ModuloRender<ConfigurazionePersiane, AnalisiPersiane> = {
  tabella: "render_persiane_sessions",
  bucket: "persiane-originals",
  percorso: (companyId, est) => `${companyId}/${Date.now()}_persiane_original.${est}`,
  funzione: "generate-shutter-render",
  iniziale: DEFAULT_PERSIANE_CONFIG,
  note: "note_libere",
  attesaMax: 180,
  chiavi: (companyId) => [["render-persiane-sessions", companyId], ["render-persiane-gallery", companyId]],
  leggi: async ({ sessionId, percorso, meta }) => {
    const image_url = await createRenderOriginalSignedUrl("persiane-originals", percorso, 600);
    const { data, error } = await supabase.functions.invoke("generate-shutter-render", {
      body: { action: "analyze", session_id: sessionId, image_url, ...(meta ? { target_width: meta.width, target_height: meta.height } : {}) },
      headers: await getEdgeFunctionAuthHeaders(),
    });
    if (error || data?.error) throw new Error(await resolveEdgeFunctionErrorMessage({ error, data, fallback: "Analisi AI persiane fallita" }));
    return normalizePersianeSceneAnalysis(data?.analisi_persiane, meta);
  },
  ripiego: (meta) => normalizePersianeSceneAnalysis(null, meta),
  // Il motore riceve le scelte già legate alle aperture lette nella foto.
  prepara: (config, { analisi, meta }) => ({
    ...buildPersianeRenderConfig(config, { sceneAnalysis: analisi ?? normalizePersianeSceneAnalysis(null, meta), photoMeta: meta, notes: config.note_libere }),
    zone_foto: config.zone_foto,
  }),
};

export default function RenderPersianeNew() {
  const t = useT();
  const flusso = useFlussoRender(MODULO);
  const { config, setConfig, analisi } = flusso;

  return (
    <PaginaRender
      modulo="persiane"
      icona={PanelLeftClose}
      parole={{
        titolo: t("Render Persiane"),
        foto: t("Foto della facciata"),
        inizio: t("Stessa facciata, nuove persiane"),
        consigli: [
          t("Frontale, con le finestre intere nell'inquadratura"),
          t("Telefono dritto, senza zoom"),
          t("Muri, finestre e punto di vista restano quelli della foto"),
        ],
        attesa: t("L'AI sta elaborando il render delle persiane"),
      }}
      flusso={flusso}
      note="note_libere"
      sezioni={sezioniPersiane(config)}
      riepilogo={riepilogoPersiane(config, t)}
      letta={analisi && t("Aperture lette nella foto: {n}.", { n: analisi.openings.length })}
    >
      {(sezione) => <PersianeConfigForm value={config} onChange={setConfig} analysis={analisi} sezione={sezione} />}
    </PaginaRender>
  );
}
