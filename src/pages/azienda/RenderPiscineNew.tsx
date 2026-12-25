import { Waves } from "lucide-react";
import { PiscineConfigForm } from "@/components/render-piscine/PiscineConfigForm";
import { DEFAULT_PISCINE_CONFIG } from "@/components/render-piscine/defaultPiscineConfig";
import { riepilogoPiscine, sezioniPiscine } from "@/components/render-piscine/sezioniPiscine";
import { PaginaRender } from "@/components/render/guscio/PaginaRender";
import { useFlussoRender, type ModuloRender } from "@/components/render/guscio/useFlussoRender";
import type { ConfigurazionePiscine } from "@/modules/render-piscine/lib/types";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const MODULO: ModuloRender<ConfigurazionePiscine> = {
  tabella: "render_piscine_sessions",
  bucket: "piscine-originals",
  percorso: (companyId, est) => `${companyId}/${Date.now()}_piscine_original.${est}`,
  funzione: "generate-pool-render",
  iniziale: DEFAULT_PISCINE_CONFIG,
  note: "note_libere",
  pianta: "piscine",
  attesaMax: 420,
  controllaSubito: true,
  chiavi: (companyId) => [["render-piscine-sessions", companyId]],
};

export default function RenderPiscineNew() {
  const t = useT();
  const flusso = useFlussoRender(MODULO);
  const { config, setConfig } = flusso;

  return (
    <PaginaRender
      modulo="piscine"
      icona={Waves}
      parole={{
        titolo: t("Render Piscine"),
        foto: t("Foto dell'esterno"),
        inizio: t("Stesso giardino, nuova piscina"),
        consigli: [
          t("Giardino o terrazzo, con la zona della piscina libera"),
          t("Telefono dritto, senza zoom"),
          t("Casa, passaggi e punto di vista restano quelli della foto"),
        ],
        attesa: t("L'AI sta elaborando il render della piscina"),
      }}
      flusso={flusso}
      note="note_libere"
      sezioni={sezioniPiscine(config)}
      riepilogo={riepilogoPiscine(config, t)}
    >
      {(sezione) => <PiscineConfigForm value={config} onChange={setConfig} sezione={sezione} />}
    </PaginaRender>
  );
}
