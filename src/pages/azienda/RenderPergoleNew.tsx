import { Sun } from "lucide-react";
import { PergoleConfigForm } from "@/components/render-pergole/PergoleConfigForm";
import { DEFAULT_PERGOLE_CONFIG } from "@/components/render-pergole/defaultPergoleConfig";
import { riepilogoPergole, SEZIONI_PERGOLE } from "@/components/render-pergole/sezioniPergole";
import { PaginaRender } from "@/components/render/guscio/PaginaRender";
import { useFlussoRender, type ModuloRender } from "@/components/render/guscio/useFlussoRender";
import type { ConfigurazionePergole } from "@/modules/render-pergole/lib/types";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const MODULO: ModuloRender<ConfigurazionePergole> = {
  tabella: "render_pergole_sessions",
  bucket: "pergole-originals",
  percorso: (companyId, est) => `${companyId}/${Date.now()}_pergole_original.${est}`,
  funzione: "generate-pergola-render",
  iniziale: DEFAULT_PERGOLE_CONFIG,
  note: "note_libere",
  pianta: "pergole",
  attesaMax: 420,
  controllaSubito: true,
  chiavi: (companyId) => [["render-pergole-sessions", companyId]],
};

export default function RenderPergoleNew() {
  const t = useT();
  const flusso = useFlussoRender(MODULO);
  const { config, setConfig } = flusso;

  return (
    <PaginaRender
      modulo="pergole"
      icona={Sun}
      parole={{
        titolo: t("Render Pergole"),
        foto: t("Foto dell'esterno"),
        inizio: t("Stesso esterno, nuova pergola"),
        consigli: [
          t("Terrazza, patio o giardino, con la parete di appoggio"),
          t("Telefono dritto, senza zoom"),
          t("Casa, passaggi e punto di vista restano quelli della foto"),
        ],
        attesa: t("L'AI sta elaborando il render della pergola"),
      }}
      flusso={flusso}
      note="note_libere"
      sezioni={SEZIONI_PERGOLE}
      riepilogo={riepilogoPergole(config, t)}
    >
      {(sezione) => <PergoleConfigForm value={config} onChange={setConfig} sezione={sezione} />}
    </PaginaRender>
  );
}
