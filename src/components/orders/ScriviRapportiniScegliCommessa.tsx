/**
 * «Scrivi rapportini» dalla scheda Commesse → Rapportini (25/11/2026, richiesta di Florin).
 *
 * Dentro la commessa il bottone c'era già (RapportiniUfficio); dall'elenco di tutti i rapportini no,
 * e per scriverne uno bisognava aprire la commessa. Ora si sceglie anche un'assistenza o un lavoro
 * nuovo: sulla commessa si apre la stessa finestra, il rapportino entra da approvare e compare nell'elenco
 * (RapportiniUfficio invalida le liste dei rapportini al salvataggio).
 */
import { useState } from "react";
import { useApriDaIndirizzo } from "@/hooks/useApriDaIndirizzo";
import { useNavigate } from "react-router-dom";
import { NotebookPen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ScegliLavoroDocumento, type DestinazioneDocumento, type ContestoDocumento } from "./ScegliLavoroDocumento";
import { RapportiniUfficio } from "@/components/orders/RapportiniUfficio";
import type { TipoRapportinoUfficio } from "@/lib/campo/rapportiniUfficio";
import { usePermissions } from "@/hooks/usePermissions";
import { TipoRapportino } from "./TipoRapportino";
import { BOTTONE_NUOVO } from "@/components/orders/TestataScheda";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function ScriviRapportiniScegliCommessa({ className, contestoIniziale, contorno }: { className?: string; /** Nella pagina vuota: il pulsante pieno è già in testata. */ contorno?: boolean; contestoIniziale?: ContestoDocumento }) {
  const t = useT();
  const navigate = useNavigate();
  const { canViewCosts } = usePermissions();
  const [scelta, setScelta] = useState(false);
  /** La scelta che decide tutto sta per prima, come nel rendiconto: lavori o solo trasporti. */
  const [tipo, setTipo] = useState<TipoRapportinoUfficio>("lavori");
  const [commessa, setCommessa] = useState<string | null>(null);
  const [scrivi, setScrivi] = useState(false);
  const [giorno, setGiorno] = useState<string>();

  const apri = () => { setCommessa(null); setTipo("lavori"); setScelta(true); };
  // Nella pagina vuota ce ne sono due: risponde quello della testata.
  useApriDaIndirizzo("scrivi", !contorno, apri);
  const continua = (v: DestinazioneDocumento) => {
    if (v.tipo === "assistenza") {
      navigate(`/azienda/assistenza/${v.assistenza.id}/chiudi`);
      return;
    }
    setCommessa(v.orderId);
    setGiorno(v.giorno);
    setScrivi(true);
  };

  return (
    <>
      <Button size="sm" variant={contorno ? "outline" : "default"} className={cn(!contorno && BOTTONE_NUOVO, className)} aria-label={t("Scrivi rapportini")} data-silvio-passo="scrivi-rapportini" onClick={apri}>
        <NotebookPen className="h-3.5 w-3.5" /><span className="testo-intero">{t("Scrivi rapportini")}</span><span className="testo-minimo">{t("Scrivi")}</span>
      </Button>
      <ScegliLavoroDocumento open={scelta} onOpenChange={setScelta} titolo={t("Scrivi rapportini")} trasporti={tipo === "trasporti"} contestoIniziale={contestoIniziale} onContinua={continua}>
        <TipoRapportino riquadri tipo={tipo} onChange={setTipo} trasporti={canViewCosts} />
      </ScegliLavoroDocumento>
      {/* La finestra della commessa, col suo bottone nascosto: si apre da qui. */}
      {commessa && (
        <RapportiniUfficio
          key={`${commessa}-${tipo}`}
          orderId={commessa}
          tipo={tipo}
          giornoIniziale={giorno}
          nascondiScelta
          className="hidden"
          aperta={scrivi}
          onApertaChange={(v) => { setScrivi(v); if (!v) setCommessa(null); }}
        />
      )}
    </>
  );
}
