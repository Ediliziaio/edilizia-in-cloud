import { Home } from "lucide-react";
import { DEFAULT_TETTO_CONFIG, TettoConfigForm } from "@/components/render-tetto/TettoConfigForm";
import { riepilogoTetto, sezioniTetto, tettoCambia } from "@/components/render-tetto/sezioniTetto";
import { PaginaRender } from "@/components/render/guscio/PaginaRender";
import { useFlussoRender, type ModuloRender } from "@/components/render/guscio/useFlussoRender";
import type { ConfigurazioneTetto } from "@/modules/render-tetto/lib/types";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const MODULO: ModuloRender<ConfigurazioneTetto> = {
  tabella: "render_tetto_sessions",
  bucket: "tetto-originals",
  percorso: (companyId, est) => `${companyId}/${Date.now()}_tetto_original.${est}`,
  funzione: "generate-roof-render",
  iniziale: DEFAULT_TETTO_CONFIG,
  note: "note_libere",
  attesaMax: 420,
  controllaSubito: true,
  chiavi: (companyId) => [["render-tetto-sessions", companyId]],
};

export default function RenderTettoNew() {
  const t = useT();
  const flusso = useFlussoRender(MODULO);
  const { config, setConfig } = flusso;

  return (
    <PaginaRender
      modulo="tetto"
      icona={Home}
      parole={{
        titolo: t("Render Tetto"),
        foto: t("Foto del tetto"),
        inizio: t("Stessa casa, stesso tetto, nuova copertura"),
        consigli: [
          t("Frontale o dall'alto, con tutto il tetto visibile"),
          t("Telefono dritto, senza zoom"),
          t("Forma del tetto, casa e contorno restano quelli della foto"),
        ],
        attesa: t("L'AI sta elaborando il render del tetto"),
      }}
      flusso={flusso}
      note="note_libere"
      sezioni={sezioniTetto(config)}
      riepilogo={riepilogoTetto(config, t)}
      motivo={tettoCambia(config) ? null : t("Scegli almeno una cosa da cambiare.")}
    >
      {(sezione) => <TettoConfigForm value={config} onChange={setConfig} sezione={sezione} />}
    </PaginaRender>
  );
}
