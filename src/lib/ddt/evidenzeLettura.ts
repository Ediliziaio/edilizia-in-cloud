import { normalizzaEvidenze, type EvidenzaDocumento } from "../../../shared/documenti/evidenze";
export { normalizzaEvidenze, evidenzaPerCampo, type EvidenzaDocumento } from "../../../shared/documenti/evidenze";

/** Le correzioni non perdono il riferimento ai campi e alle righe della lettura iniziale. */
export function evidenzeLettura(grezzo: unknown, righe: ReadonlyArray<{ ai_originale?: unknown }> = []): EvidenzaDocumento[] {
  const d = grezzo && typeof grezzo === "object" ? grezzo as Record<string, unknown> : {};
  const fonti = normalizzaEvidenze(d.evidenze);
  righe.forEach(r => {
    const indice = indiceFonteRiga(grezzo, r);
    if (indice === null) return;
    const o = r.ai_originale && typeof r.ai_originale === "object" ? r.ai_originale as Record<string, unknown> : {};
    const fonte = o.fonte && typeof o.fonte === "object" ? o.fonte as Record<string, unknown> : null;
    if (fonte) fonti.push(...normalizzaEvidenze([{ ...fonte, campo: `righe_merce.${indice}.descrizione` }]));
  });
  return normalizzaEvidenze(fonti);
}

/** Confronto prudente della citazione, senza interpretarne il contenuto. */
export function testoDiConfronto(testo: string): string {
  return testo.normalize("NFKC").toLocaleLowerCase("it").replace(/\s+/g, " ").trim();
}

/** L'indice è assegnato dal normalizzatore, non dalla posizione modificabile nell'editor. */
export function indiceFonteRiga(grezzo: unknown, riga: {ai_originale?: unknown}): number | null {
  const originale = riga.ai_originale;
  if (!originale || typeof originale !== "object" || Array.isArray(originale)) return null;
  const indice = (originale as Record<string, unknown>)._indice_ocr;
  if (typeof indice === "number" && Number.isInteger(indice) && indice >= 0) return indice;
  const raw = grezzo && typeof grezzo === "object" ? (grezzo as Record<string, unknown>).righe_merce : null;
  if (!Array.isArray(raw)) return null;
  const corrispondenze = raw.flatMap((r, i) => r === originale || JSON.stringify(r) === JSON.stringify(originale) ? [i] : []);
  return corrispondenze.length === 1 ? corrispondenze[0] : null;
}
