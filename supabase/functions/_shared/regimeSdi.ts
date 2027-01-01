import { notaForfettario } from "../../../shared/fiscale/riferimentiNormativiIva.ts";

type Dati = Record<string, any>;
const calendarioItaliano = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Europe/Rome", year: "numeric", month: "2-digit", day: "2-digit",
});

// Decorrenza del tracciato, indipendente dalla data riportata sul documento.
export function rf21Disponibile(istante = new Date()): boolean {
  return calendarioItaliano.format(istante) >= "2027-01-11";
}

export const NOTA_RF21 = "Operazione effettuata in regime forfetario ai sensi dell'art. 86 del Codice del Terzo settore (D.Lgs. 117/2017).";

export function haNotaArt86(doc: Dati): boolean {
  const testi = [doc.causale, doc.note_documento].flat().join(" ");
  return /art(?:icolo|\.)?\s*86\b/i.test(testi) && /terzo settore|\bCTS\b|117\s*\/\s*2017/i.test(testi);
}

const esteri = ["integrazione_servizi_estero", "integrazione_beni_ue", "integrazione_beni_extra_ue"];
const inversioni = [...esteri, "autofattura", "reverse_charge_interno"];

export function notaRegimePdf(doc: Dati, regime: unknown): string {
  if (doc.tipo === "ddt" || inversioni.includes(doc.tipo) || haNotaArt86(doc)) return "";
  if (regime === "RF21") return NOTA_RF21;
  return regime === "RF19" ? notaForfettario(doc.data_emissione ?? "") : "";
}

export function venditaNazionaleRf21(doc: Dati, regime: unknown): boolean {
  const paese = String(doc.cliente_snapshot?.indirizzo_nazione ?? "").trim().toUpperCase();
  return regime === "RF21" && !inversioni.includes(doc.tipo) && doc.tipo !== "ddt"
    && doc.tipo !== "autofattura_splafonamento"
    && (paese === "IT" || !/^[A-Z]{2}$/.test(paese));
}

export function erroreRf21(doc: Dati, regime: unknown): string | undefined {
  if (esteri.includes(doc.tipo) || ["ddt", "preventivo", "proforma"].includes(doc.tipo)) return;
  const inversione = inversioni.includes(doc.tipo);
  const cliente = doc.cliente_snapshot ?? {};
  if (!inversione && regime === "RF19" && haNotaArt86(doc) && rf21Disponibile())
    return "La causale cita il regime APS/ODV dell’art. 86. Verifica la scelta tra RF19 e RF21 prima dell’invio.";
  if ((inversione ? cliente.regime_fiscale : regime) !== "RF21") return;
  if (!rf21Disponibile()) return "RF21 è utilizzabile per la trasmissione allo SdI dall’11 gennaio 2027.";
  if (!venditaNazionaleRf21(doc, regime)) return;
  const note = [doc.causale, doc.note_documento].flat().join(" ");
  if (/\bRF19\b/i.test(note) || (/117\s*\/\s*2026|190\s*\/\s*2014/.test(note)
      && /forfett?ari|ritenuta|\b(232|234|235|67)\b/i.test(note)))
    return "RF21 e riferimenti al forfettario RF19 non sono coerenti. Verifica causale e note del documento.";

  const righe: Dati[] = Array.isArray(doc.righe) ? doc.righe : [];
  const riepilogo: Dati[] = Array.isArray(doc.riepilogo_iva) ? doc.riepilogo_iva : [];
  if (doc.esigibilita_iva === "S" || riepilogo.some(r => r.esigibilita === "S"))
    return "RF21 non prevede la scissione dei pagamenti sulle operazioni nazionali in regime forfetario.";
  if (righe.some(r => Number(r.aliquota_iva) !== 0 || Number(r.imposta ?? 0) !== 0)
    || riepilogo.some(r => Number(r.aliquota) !== 0 || Number(r.imposta) !== 0)
    || Number(doc.iva_totale ?? 0) !== 0
    || (doc.cassa_previdenziale && Number(doc.cassa_aliquota_iva ?? 22) !== 0 && !/^N2[_.]2$/.test(doc.cassa_aliquota_iva)))
    return "RF21 richiede IVA a zero sulle operazioni nazionali in regime forfetario.";
  // Le anticipazioni escluse ex art. 15 conservano la propria Natura N1.
  const ammessa = (n: unknown) => /^(N2[_.]2|N1)$/.test(String(n));
  if (righe.some(r => !ammessa(r.natura_iva)) || riepilogo.some(r => !ammessa(r.natura)))
    return "RF21 richiede Natura N2.2 per le operazioni nazionali in regime forfetario. Verifica righe e riepilogo.";
}
