import { useState } from "react";
import { Check, FolderPlus, Loader2, Sofa } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { DEFAULT_STANZA_CONFIG, StanzaConfigForm } from "@/components/render-stanza/StanzaConfigForm";
import { riepilogoStanza, sezioniStanza, stanzaCambia } from "@/components/render-stanza/sezioniStanza";
import { PaginaRender } from "@/components/render/guscio/PaginaRender";
import { useFlussoRender, type ModuloRender } from "@/components/render/guscio/useFlussoRender";
import { preparaMaterialiStanza } from "@/lib/render/roomMaterialsBoard";
import { messaggioErrore } from "@/lib/messaggioErrore";
import type { ConfigurazioneStanza } from "@/modules/render-stanza/lib/types";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const MODULO: ModuloRender<ConfigurazioneStanza> = {
  tabella: "render_stanza_sessions",
  bucket: "stanza-originals",
  percorso: (companyId, est) => `${companyId}/${Date.now()}_original.${est}`,
  funzione: "generate-room-render",
  iniziale: DEFAULT_STANZA_CONFIG,
  note: "note_libere",
  attesaMax: 420,
  controllaSubito: true,
  chiavi: (companyId) => [["render-stanza-sessions", companyId]],
  prepara: async (config, { companyId }): Promise<unknown> => ({ ...(await preparaMaterialiStanza(config, companyId)), zone_foto: config.zone_foto }),
};

export default function RenderStanzaNew() {
  const t = useT();
  const flusso = useFlussoRender(MODULO);
  const { config, setConfig, sessionId, risultato } = flusso;
  // Vale per l'immagine salvata: una variante nuova si salva di nuovo.
  const [salvato, setSalvato] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const inGalleria = !!risultato && salvato === risultato;

  const salvaInGalleria = async (): Promise<void> => {
    if (!sessionId || !risultato || salvando || inGalleria) return;
    setSalvando(true);
    const { data, error } = await supabase
      .from("render_stanza_sessions")
      .update({
        saved_to_gallery: true,
        config_summary: { tipo_stanza: config.tipo_stanza, stile_target: config.stile_target, intensita: config.intensita },
      })
      .eq("id", sessionId)
      .select("id");
    setSalvando(false);
    if (error || !data?.length) return void toast.error(t("Salvataggio fallito: {valore}", { valore: error ? messaggioErrore(error) : t("Errore") }));
    setSalvato(risultato);
    toast.success(t("Render salvato in galleria!"));
  };

  return (
    <PaginaRender
      modulo="stanza"
      icona={Sofa}
      parole={{
        titolo: t("Render Stanza"),
        foto: t("Foto della stanza"),
        inizio: t("Stessa stanza, nuovo stile"),
        consigli: [
          t("Frontale e luminosa, con pareti e pavimento visibili"),
          t("Telefono dritto, senza zoom"),
          t("Stanza, misure e punto di vista restano quelli della foto"),
        ],
        attesa: t("L'AI sta elaborando il render della stanza"),
      }}
      flusso={flusso}
      note="note_libere"
      sezioni={sezioniStanza(config)}
      riepilogo={riepilogoStanza(config, t)}
      motivo={stanzaCambia(config) ? null : t("Scegli almeno una cosa da cambiare.")}
      azioni={(
        <Button variant="outline" onClick={() => void salvaInGalleria()} disabled={salvando || inGalleria}>
          {salvando ? <Loader2 className="h-4 w-4 animate-spin" /> : inGalleria ? <Check className="h-4 w-4" /> : <FolderPlus className="h-4 w-4" />}
          {inGalleria ? t("Salvato in galleria") : t("Salva in galleria")}
        </Button>
      )}
    >
      {(sezione) => <StanzaConfigForm value={config} onChange={setConfig} companyId={flusso.companyId} sezione={sezione} />}
    </PaginaRender>
  );
}
