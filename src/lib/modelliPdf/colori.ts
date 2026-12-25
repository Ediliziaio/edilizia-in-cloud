import { accentoDocumento, colore } from "../../../supabase/functions/_shared/stileDocumenti";
import { personalizzazioneDocumento } from "../../../supabase/functions/_shared/personalizzazioneDocumenti";
import { rgbModello } from "../../../supabase/functions/_shared/modelliPdfOperativi";

/**
 * Il colore che esce davvero nel PDF (22/12/2026), con la stessa regola dei generatori. Il selettore mostrava sempre
 * un blu fisso quando l'azienda non aveva scelto niente, e un colore troppo chiaro veniva sostituito senza dirlo.
 */
export function coloreNelPdf(
  scelto: string,
  azienda: { id: string; brand_primary_color?: string | null },
): { effettivo: string; motivo: "veste" | "chiaro" | null } {
  const veste = personalizzazioneDocumento(azienda.id).piedeColore ?? null;
  const effettivo = accentoDocumento({ coloreVeste: veste, coloreAzienda: scelto || azienda.brand_primary_color });
  const diverso = !!scelto && scelto.toLowerCase() !== effettivo.toLowerCase();
  return { effettivo, motivo: !diverso ? null : veste ? "veste" : "chiaro" };
}

const luminanza = (hex: string) => {
  const [r, g, b] = rgbModello(hex).map((v) => v / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** Le scritte dei riquadri sono scure (le etichette, grigie): sotto questo contrasto non si leggono. */
export const sfondoLeggibile = (sfondo: string): boolean =>
  !sfondo || (luminanza(sfondo) + 0.05) / (luminanza(colore.testoTenue) + 0.05) >= 3;
