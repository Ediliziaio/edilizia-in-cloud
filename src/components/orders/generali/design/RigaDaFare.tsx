/**
 * Una riga della lista «Da fare» della commessa generale (07/12/2026).
 *
 * Prima la Panoramica aveva quattro liste con quattro stili: «Completa l'operazione» a righe,
 * «Per partire» a pulsanti su sfondo tratteggiato, «Per lavorare ti mancano» in un riquadro
 * giallo, i documenti mancanti come avviso. Ora ogni cosa da fare è una riga uguale: cosa,
 * perché, e l'azione a destra.
 */
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export interface AzioneDaFare {
  etichetta: string;
  /** Un'azione nella pagina (apre una scheda, un dialogo)… */
  apri?: () => void;
  /** …oppure un'altra pagina. */
  a?: string;
  titolo?: string;
}

export function RigaDaFare({ titolo, testo, azioni = [], prima = false, onNascondi, icona }: {
  titolo: string;
  testo?: ReactNode;
  azioni?: AzioneDaFare[];
  /** La prima cosa da fare: leggermente evidenziata. */
  prima?: boolean;
  /** Se c'è, la riga si può nascondere (come «Per partire» e «Per lavorare» prima). */
  onNascondi?: () => void;
  icona?: ReactNode;
}) {
  const t = useT();
  return (
    <div className={cn(
      "generale-riga-da-fare flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2 sm:px-4",
      prima && "bg-orange-50/60 dark:bg-orange-500/5",
    )}>
      {icona}
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">{titolo}</p>
        {testo && <p className="text-xs text-muted-foreground">{testo}</p>}
      </div>
      {azioni.map((a) => {
        const contenuto = <>{a.etichetta} <ArrowRight className="size-3.5" aria-hidden="true" /></>;
        const classe = "generale-text-link inline-flex shrink-0 items-center gap-1 text-xs font-medium";
        return a.a
          ? <Link key={a.etichetta} to={a.a} className={classe} title={a.titolo}>{contenuto}</Link>
          : <button key={a.etichetta} type="button" onClick={a.apri} className={classe} title={a.titolo}>{contenuto}</button>;
      })}
      {onNascondi && (
        <button type="button" onClick={onNascondi} aria-label={t("Nascondi «{titolo}»", { titolo })}
          className="inline-flex size-7 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-muted">
          <X className="size-3.5" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
