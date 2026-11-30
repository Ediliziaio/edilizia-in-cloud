import type { PDFDocument as DocumentoPdf } from "pdf-lib";
import { MAX_DOCUMENTO_OCR_BYTE } from "../../../shared/documenti/formati";
import { TIPI_SEGMENTO_DOCUMENTO, valutaSegmentazioneDocumento, type SegmentazioneDocumento } from "../../../shared/documenti/segmentazione";

export interface DocumentoSeparato {
  file: File;
  provenienza: {
    original_name: string;
    original_sha256: string;
    original_analysis_id?: string;
    page_start: number;
    page_end: number;
    pages: number[];
  };
}

/**
 * Prepara copie PDF soltanto nel browser dopo conferma esplicita. Non carica file,
 * non avvia OCR/analisi e non salva record. L'originale rimane immutato.
 */
export async function preparaDocumentiSeparati(params: {
  file: File;
  segmentazione: SegmentazioneDocumento;
  confermaUtente: boolean;
  originalAnalysisId?: string;
}): Promise<DocumentoSeparato[]> {
  const { file, segmentazione, confermaUtente, originalAnalysisId } = params;
  if (confermaUtente !== true) throw new Error("Conferma esplicitamente i gruppi di pagine prima di preparare i PDF.");
  if (!segmentazione || !segmentazione.original || !Array.isArray(segmentazione.segments)) {
    throw new Error("Gruppi di pagine non validi: ripeti la revisione del documento.");
  }
  if (!file.size || file.size > MAX_DOCUMENTO_OCR_BYTE) throw new Error("Il PDF originale deve essere leggibile e non superare 18 MB.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!bytes.length || bytes.length > MAX_DOCUMENTO_OCR_BYTE) throw new Error("Il PDF originale supera il limite consentito.");
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), b => b.toString(16).padStart(2, "0")).join("");
  if (segmentazione.original.sha256 && segmentazione.original.sha256 !== hash) {
    throw new Error("Il file selezionato è diverso dall’originale analizzato. Ripeti l’analisi del file corretto.");
  }
  // Il motore PDF serve soltanto a chi conferma questa operazione, non a ogni apertura del modal.
  const { PDFDocument } = await import("pdf-lib");
  let source: DocumentoPdf;
  try {
    source = await PDFDocument.load(bytes, { updateMetadata: false });
    if (source.isEncrypted) throw new Error("encrypted");
  } catch {
    throw new Error("PDF non leggibile o protetto da password: usa una copia PDF accessibile.");
  }
  const count = source.getPageCount();
  if (segmentazione.original.page_count !== null && segmentazione.original.page_count !== count) {
    throw new Error("Il numero di pagine non coincide con l’originale analizzato.");
  }
  // Ricalcolo indipendente: un contratto client manipolato non autorizza pagine perse,
  // duplicazioni o confini non validi. Conferma umana non significa correggerli da soli.
  const validation = valutaSegmentazioneDocumento({
    originale: { ...segmentazione.original, page_count: count, sha256: hash },
    tipoClassificato: segmentazione.segments[0]?.doc_type ?? "altro",
    tipiConsentiti: TIPI_SEGMENTO_DOCUMENTO,
    proposta: { multiple_documents: segmentazione.segments.length > 1, uncertain: false, segments: segmentazione.segments },
  });
  if (validation.issues.some(issue => issue !== "multiple_documents")) {
    throw new Error("Gruppi di pagine non validi: devono coprire tutto il PDF, in ordine e senza sovrapposizioni.");
  }
  const base = Array.from(file.name.replace(/\.pdf$/i, "").replace(/[\\/:*?"<>|]/g, "_"))
    .map(c => c.charCodeAt(0) < 32 ? "_" : c).join("").slice(0, 100) || "documento";
  const risultati: DocumentoSeparato[] = [];
  for (const [index, segment] of validation.segments.entries()) {
    const pages = Array.from({ length: segment.end_page - segment.start_page + 1 }, (_, n) => segment.start_page + n);
    const target = await PDFDocument.create();
    const copies = await target.copyPages(source, pages.map(p => p - 1));
    copies.forEach(page => target.addPage(page));
    target.setTitle(`${base} — pagine ${segment.start_page}-${segment.end_page}`);
    target.setSubject(`Copia delle pagine fisiche ${pages.join(", ")} dell'originale ${file.name}; SHA-256 ${hash}${originalAnalysisId ? `; analisi ${originalAnalysisId}` : ""}.`);
    const output = await target.save();
    risultati.push({
      file: new File([output as Uint8Array<ArrayBuffer>], `${base}__${index + 1}__p${segment.start_page}-${segment.end_page}.pdf`, { type: "application/pdf" }),
      provenienza: { original_name: file.name, original_sha256: hash, ...(originalAnalysisId ? {original_analysis_id: originalAnalysisId} : {}),
        page_start: segment.start_page, page_end: segment.end_page, pages },
    });
  }
  return risultati;
}
