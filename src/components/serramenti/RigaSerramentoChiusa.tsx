/**
 * La riga chiusa di «Composizione offerta»: una voce per riga, coi numeri modificabili lì.
 *
 * Larghezza, altezza, quantità e prezzo si correggono senza aprire la finestra: aprire serve per colori, varianti, posa e
 * complementi. Un prezzo del listino cambiato a mano resta quello, con sotto quanto farebbe il listino e il modo di tornarci. Con poco spazio la riga diventa una scheda: il nome sopra, i campi
 * affiancati sotto, ognuno col suo nome. Le larghezze stanno in rigaSerramento.css.
 */
import type { ReactNode } from "react";
import { ChevronDown, RotateCcw } from "lucide-react";
import { ATTESA_MISURA_MS, CampoNumeroVivo } from "@/components/serramenti/CampoNumeroVivo";
import { misuraDaTesto, quantitaDaTesto } from "@/lib/serramenti/righePreventivo";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";
import "./rigaSerramento.css";

const CAMPO = "sr-riga-numero h-8 px-2 text-right text-[13px] tabular-nums";

/** I titoli delle colonne: si vedono solo quando la riga sta tutta in orizzontale. I campi hanno comunque il loro nome. */
export function IntestazioneRigheSerramenti() {
  const tr = useT();
  return (
    <div className="sr-riga-guscio" aria-hidden="true">
      <div className="sr-riga sr-riga-titoli">
        <span className="sr-riga-apri">{tr("Articolo")}</span>
        <span className="sr-riga-misura">{tr("Largh. (mm)")}</span>
        <span className="sr-riga-misura">{tr("Altezza (mm)")}</span>
        <span className="sr-riga-pezzi">{tr("Q.tà")}</span>
        <span className="sr-riga-prezzo">{tr("Prezzo")}</span>
        <span className="sr-riga-importo">{tr("Importo")}</span>
        <span className="sr-riga-azioni" />
      </div>
    </div>
  );
}

interface Props {
  numero: number;
  miniatura?: ReactNode;
  nome: ReactNode;
  /** Sotto il nome: ambiente, metri quadri, apertura e colori. */
  dettagli?: ReactNode;
  /** Quello che va guardato prima di mandare il preventivo: misure fuori standard, solo fornitura, complementi. */
  avvisi?: ReactNode;
  onApri: () => void;
  larghezza: number | null;
  altezza: number | null;
  quantita: number | null;
  onLarghezza: (mm: number | null) => void;
  onAltezza: (mm: number | null) => void;
  onQuantita: (pezzi: number) => void;
  /** Una fornitura già configurata dal listino: cambiare misura vuol dire un'altra posizione. */
  misureFerme?: boolean;
  /** Un importo a corpo non ha né misure né pezzi. */
  aCorpo?: boolean;
  prezzo: {
    valore: number | null;
    daTesto: (testo: string) => number | null | undefined;
    onCambia: (prezzo: number | null) => void;
    etichetta: string;
    manca?: boolean;
    /** Una voce del listino col prezzo cambiato su questo preventivo. */
    aMano?: boolean;
    /** Quanto farebbe il listino adesso, e come tornarci. */
    tornaAlListino?: { importo: string; onClick: () => void };
  };
  importo: ReactNode;
  azioni: ReactNode;
}

export function RigaSerramentoChiusa({
  numero, miniatura, nome, dettagli, avvisi, onApri, larghezza, altezza, quantita, onLarghezza, onAltezza, onQuantita,
  misureFerme, aCorpo, prezzo, importo, azioni,
}: Props) {
  const tr = useT();
  const motivoFermo = misureFerme ? tr("Per cambiare misure o varianti, aggiungi una nuova posizione dal listino.") : undefined;
  const campoMisura = cn(CAMPO, misureFerme && "cursor-not-allowed bg-slate-50 text-slate-700");
  return (
    <div className="sr-riga-guscio">
      <div className={cn("sr-riga", aCorpo && "sr-riga-corpo")} role="group" aria-label={tr("Riga {n}", { n: numero })}>
        <button type="button" onClick={onApri} aria-expanded={false} className="sr-riga-apri">
          <span className="sr-riga-n">{numero}</span>
          {miniatura}
          <span className="min-w-0 flex-1">
            <span className="sr-riga-nome">{nome}</span>
            {dettagli && <span className="sr-riga-dettagli">{dettagli}</span>}
            {avvisi && <span className="sr-riga-avvisi">{avvisi}</span>}
          </span>
          <ChevronDown aria-hidden="true" className="sr-riga-freccia" />
        </button>

        <div className="sr-riga-campi">
          {!aCorpo && (
            <>
              <div className="sr-riga-misura">
                <span aria-hidden="true" className="sr-riga-etichetta">{tr("Largh. (mm)")}</span>
                <CampoNumeroVivo
                  aria-label={tr("Larghezza in mm")}
                  inputMode="numeric"
                  readOnly={misureFerme}
                  title={motivoFermo}
                  valore={larghezza}
                  daTesto={misuraDaTesto}
                  attesaMs={ATTESA_MISURA_MS}
                  onCambia={onLarghezza}
                  className={campoMisura}
                />
              </div>
              <div className="sr-riga-misura">
                <span aria-hidden="true" className="sr-riga-etichetta">{tr("Altezza (mm)")}</span>
                <CampoNumeroVivo
                  aria-label={tr("Altezza in mm")}
                  inputMode="numeric"
                  readOnly={misureFerme}
                  title={motivoFermo}
                  valore={altezza}
                  daTesto={misuraDaTesto}
                  attesaMs={ATTESA_MISURA_MS}
                  onCambia={onAltezza}
                  className={campoMisura}
                />
              </div>
              <div className="sr-riga-pezzi">
                <span aria-hidden="true" className="sr-riga-etichetta">{tr("Q.tà")}</span>
                <CampoNumeroVivo
                  aria-label={tr("Quantità")}
                  inputMode="numeric"
                  min={1}
                  step={1}
                  valore={quantita}
                  daTesto={quantitaDaTesto}
                  onCambia={(pezzi) => { if (pezzi !== null) onQuantita(pezzi); }}
                  className={CAMPO}
                />
              </div>
            </>
          )}
          <div className="sr-riga-prezzo">
            <span aria-hidden="true" className="sr-riga-etichetta">{tr("Prezzo")}</span>
            <CampoNumeroVivo
              aria-label={prezzo.etichetta}
              inputMode="decimal"
              step="0.01"
              placeholder={prezzo.manca ? tr("es. 850") : undefined}
              valore={prezzo.valore}
              daTesto={prezzo.daTesto}
              attesaMs={ATTESA_MISURA_MS}
              onCambia={prezzo.onCambia}
              className={cn(
                CAMPO,
                prezzo.manca && "border-orange-400 bg-orange-50/60 placeholder:text-orange-700/70",
                prezzo.aMano && "border-orange-300 font-semibold",
              )}
            />
            {prezzo.tornaAlListino && (
              <button
                type="button"
                onClick={prezzo.tornaAlListino.onClick}
                className="sr-riga-torna"
                title={tr("Torna al prezzo di listino")}
                aria-label={`${tr("Torna al prezzo di listino")} (${prezzo.tornaAlListino.importo})`}
              >
                <RotateCcw aria-hidden="true" />
                <span>{tr("listino {importo}", { importo: prezzo.tornaAlListino.importo })}</span>
              </button>
            )}
          </div>
        </div>

        <div className="sr-riga-importo">{importo}</div>
        <div className="sr-riga-azioni">{azioni}</div>
      </div>
    </div>
  );
}
