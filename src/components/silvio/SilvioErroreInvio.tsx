import { AlertTriangle, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export interface ErroreInvioSilvio {
  messaggio: string;
  /** La domanda che non ha avuto risposta. */
  testo: string;
  /** Già nella conversazione: Silvio potrebbe ancora risponderle, quindi non si rispedisce alla cieca. */
  salvata: boolean;
  /** Rimandarla non cambierebbe niente (permesso, accesso, credito). */
  definitivo?: boolean;
}

/** L'errore resta nella conversazione finché non lo si chiude, e dice cosa fare. */
export function SilvioErroreInvio({ errore, onRiprova, onRiscrivi, onChiudi }: {
  errore: ErroreInvioSilvio;
  onRiprova?: () => void;
  onRiscrivi: (testo: string) => void;
  onChiudi: () => void;
}) {
  const t = useT();
  return <div role="alert" className="flex items-start gap-2.5 rounded-xl border border-orange-300 bg-orange-50 px-3 py-2.5 text-[13px] leading-5 text-slate-800">
    <AlertTriangle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-orange-700" />
    <div className="min-w-0 flex-1">
      <p className="font-semibold text-orange-900">{errore.messaggio}</p>
      <p>{errore.salvata
        ? errore.definitivo ? t("La domanda resta salvata qui sopra.") : t("La domanda è salvata qui sopra. Aspetta un minuto: se la risposta non arriva, mandala di nuovo.")
        : t("La domanda non è partita. Il testo è ancora nel campo.")}</p>
      {(onRiprova || (errore.salvata && !errore.definitivo && errore.testo.trim())) && <div className="mt-2">
        {onRiprova
          ? <Button type="button" size="sm" variant="outline" onClick={onRiprova}>{t("Riprova")}</Button>
          : <Button type="button" size="sm" variant="outline" onClick={() => onRiscrivi(errore.testo)}>{t("Rimetti la domanda nel campo")}</Button>}
      </div>}
    </div>
    <button type="button" onClick={onChiudi} aria-label={t("Chiudi avviso")} className="tap-compact -mr-1 rounded-md p-1 text-slate-500 hover:bg-orange-100">
      <X aria-hidden="true" className="h-4 w-4" />
    </button>
  </div>;
}
