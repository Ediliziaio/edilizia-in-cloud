// src/lib/fatturazione/generateXML.ts
// «Scarica XML» dell'app: lo stesso generatore che spedisce allo SDI.
//
// Fino al 24/09/2026 qui c'era una copia a parte, e le due erano divergite: il
// file scaricato (che si può caricare a mano sul portale dell'Agenzia) e quello
// inviato non erano la stessa fattura, e questo aveva i suoi difetti (condizioni
// di pagamento invertite, banca dopo l'IBAN, caratteri non ammessi dallo schema).
// Ora c'è un generatore solo: supabase/functions/_shared/generateXML.ts.

import type { DocumentoFiscale, AnagraficaAzienda } from "@/types/fatturazione";
import { generateXML } from "../../../supabase/functions/_shared/generateXML";

export function generateFatturaPAXML(
  doc: DocumentoFiscale,
  azienda: AnagraficaAzienda,
  progressivoInvio?: string
): string {
  return generateXML(
    doc as unknown as Record<string, unknown>,
    azienda as unknown as Record<string, unknown>,
    progressivoInvio,
  );
}

// ─── Validation ──────────────────────────────────────────────

export interface XMLValidationError {
  field: string;
  message: string;
}

export function validateXML(xml: string): XMLValidationError[] {
  const errors: XMLValidationError[] = [];

  const parsed = new DOMParser().parseFromString(xml, "application/xml");
  const semplificata = parsed.documentElement.localName === "FatturaElettronicaSemplificata";
  if (parsed.getElementsByTagNameNS("*", "parsererror").length || (!semplificata && parsed.documentElement.localName !== "FatturaElettronica")) return [{ field: "xml", message: "Il file XML non è una FatturaPA valida o contiene errori di sintassi." }];
  const requiredElements = ["IdTrasmittente", "ProgressivoInvio", "FormatoTrasmissione", "CodiceDestinatario", "CedentePrestatore", "CessionarioCommittente", "TipoDocumento", "Divisa", "Data", "Numero"];
  if (semplificata) {
    requiredElements.push("Descrizione", "Importo", "RegimeFiscale");
    const regime = parsed.getElementsByTagNameNS("*", "CedentePrestatore")[0]
      ?.getElementsByTagNameNS("*", "RegimeFiscale")[0]?.textContent?.trim();
    // Allegato A, 00460. Il limite vale per ciascun corpo. RF21 non è tra le deroghe.
    for (const body of Array.from(parsed.getElementsByTagNameNS("*", "FatturaElettronicaBody"))) {
      let centesimi = 0;
      for (const riga of Array.from(body.getElementsByTagNameNS("*", "DatiBeniServizi"))) {
        const importo = riga.getElementsByTagNameNS("*", "Importo")[0]?.textContent?.trim() ?? "";
        if (!/^-?\d+\.\d{2}$/.test(importo) || !riga.getElementsByTagNameNS("*", "DatiIVA").length)
          errors.push({ field: "DatiBeniServizi", message: "Verifica Importo e DatiIVA della fattura semplificata." });
        else centesimi += Number(importo.replace(".", ""));
      }
      if (centesimi > 40000 && regime !== "RF19" && regime !== "RF20"
        && !body.getElementsByTagNameNS("*", "DatiFatturaRettificata").length)
        errors.push({ field: "Importo", message: "00460 — La fattura semplificata supera il limite di 400 euro." });
    }
  } else requiredElements.push("DettaglioLinee", "DatiRiepilogo");
  for (const el of requiredElements) {
    const found = parsed.getElementsByTagNameNS("*", el);
    if (!found.length || !Array.from(found).some(x=>x.textContent?.trim())) errors.push({field:el,message:`Elemento obbligatorio mancante o vuoto: ${el}`});
  }
  return errors;
}
