/**
 * I campi propri dell'azienda da compilare: nell'app di cantiere e nella finestra dell'ufficio. Usa lo stesso
 * FieldRenderer dei sopralluoghi; i valori restano a chi lo usa e si salvano con il documento.
 *
 * Etichetta, aiuto e opzioni si leggono nella lingua di chi compila (`CampoModulo.etichette`, `aiuti`,
 * `opzioni_lingue`), con l'italiano dove la traduzione manca. Il VALORE salvato resta con l'etichetta italiana:
 * è la prova di cosa c'era nel modello, e non si ritraduce mai (vedi CampiModuloLettura).
 */
import { useMemo } from "react";
import { FieldRenderer } from "@/components/surveys/engine/FieldRenderer";
import type { FieldDefinition } from "@/types/surveys";
import { useLinguaCampo } from "@/lib/campo/lingua/LinguaCampo";
import { campoInLingua, chiaveValore, type CampoModulo } from "../../../supabase/functions/_shared/moduliCantiere";

interface Props {
  campi: CampoModulo[];
  valori: Record<string, unknown>;
  onChange: (chiave: string, valore: unknown) => void;
  mostraErrori?: boolean;
  /** I campi di una fase: ogni valore ha la sua chiave per quella fase. */
  phaseId?: string;
  /** Per vedere il modulo in una lingua senza cambiare la propria (anteprima delle impostazioni). */
  lingua?: string;
}

export function comeDefinizione(c: CampoModulo, chiave: string, lingua?: string): FieldDefinition {
  const l = campoInLingua(c, lingua);
  return {
    key: chiave,
    label: l.etichetta,
    type: l.tipo,
    required: l.obbligatorio,
    ...(l.aiuto ? { help: l.aiuto } : {}),
    // Il valore salvato è sempre l'opzione italiana: si traduce solo quello che si legge.
    ...(c.opzioni ? { options: c.opzioni.map((o, i) => ({ value: o, label: l.opzioni?.[i] ?? o })) } : {}),
    ...(c.tipo === "number" ? { step: 0.01 } : {}),
    ...(c.unita ? { placeholder: c.unita } : {}),
  };
}

export function CampiModulo({ campi, valori, onChange, mostraErrori, phaseId, lingua }: Props) {
  const { lingua: linguaAttiva } = useLinguaCampo();
  const codice = lingua ?? linguaAttiva.codice;
  const definizioni = useMemo(
    () => campi.map(c => comeDefinizione(c, chiaveValore(c.chiave, phaseId), codice)),
    [campi, phaseId, codice],
  );
  if (campi.length === 0) return null;
  return (
    <div className="grid grid-cols-12 gap-3">
      {definizioni.map(d => (
        <FieldRenderer key={d.key} field={d} value={valori[d.key]} allValues={valori} onChange={onChange} showErrors={mostraErrori} />
      ))}
    </div>
  );
}
