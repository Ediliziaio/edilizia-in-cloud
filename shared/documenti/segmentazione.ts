/** Proposta di confini documentali, non estrazione né autorizzazione a dividere il file. */
export const VERSIONE_SEGMENTAZIONE = 1;
export const MAX_SEGMENTI_DOCUMENTO = 32;
export const SOGLIA_SEGMENTO_SICURO = 0.85;
export const TIPI_SEGMENTO_DOCUMENTO = ["computo_metrico", "ddt", "fattura", "ricevuta", "contratto", "preventivo", "listino_prezzi", "biglietto_visita", "foto_cantiere", "foto_generale", "tabella_finanziamento", "documento_identita", "verbale_collaudo", "polizza_assicurativa", "documento_pa", "scheda_tecnica", "documento_generico", "altro"] as const;

export interface SegmentoDocumento {
  /** Indici fisici del PDF, inclusivi e a partire da 1; mai numeri stampati sulle pagine. */
  start_page: number;
  end_page: number;
  doc_type: string;
  confidence: number;
  label: string;
}
export interface OriginaleSegmentazione {
  storage_bucket: string;
  storage_path: string;
  file_name: string;
  sha256: string;
  page_count: number | null;
}
export interface SegmentazioneDocumento {
  version: 1;
  classified_doc_type: string;
  status: "single_document" | "human_review_required";
  requires_human_decision: boolean;
  original_preserved: true;
  automatic_merge_allowed: false;
  original: OriginaleSegmentazione;
  segments: SegmentoDocumento[];
  issues: string[];
}

const oggetto = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/**
 * Il modello propone, il server valida. I riferimenti allo storage e il numero di pagine
 * arrivano soltanto dal file autorizzato, mai dalla risposta AI. Due segmenti dello stesso
 * tipo rimangono due documenti: non basta che siano entrambi DDT per unirli.
 */
export function valutaSegmentazioneDocumento(params: {
  proposta: unknown;
  originale: OriginaleSegmentazione;
  tipiConsentiti: readonly string[];
  tipoClassificato: string;
}): SegmentazioneDocumento {
  const { proposta, originale, tipiConsentiti, tipoClassificato } = params;
  const issues: string[] = [];
  const segments: SegmentoDocumento[] = [];
  const errore = (code: string) => { if (!issues.includes(code)) issues.push(code); };
  if (originale.page_count === null) errore("page_count_unknown");
  if (!oggetto(proposta)) {
    errore(proposta === undefined ? "segmentation_missing" : "segmentation_invalid");
  } else {
    if (typeof proposta.multiple_documents !== "boolean" || typeof proposta.uncertain !== "boolean") errore("segmentation_invalid");
    if (proposta.uncertain !== false) errore("document_boundaries_uncertain");
    if (proposta.multiple_documents === true) errore("multiple_documents");
    if (!Array.isArray(proposta.segments) || !proposta.segments.length || proposta.segments.length > MAX_SEGMENTI_DOCUMENTO) {
      errore("segment_count_invalid");
    } else {
      for (const raw of proposta.segments) {
        if (!oggetto(raw) || !Number.isInteger(raw.start_page) || !Number.isInteger(raw.end_page)
          || (raw.start_page as number) < 1 || (raw.end_page as number) < (raw.start_page as number)
          || (originale.page_count !== null && (raw.end_page as number) > originale.page_count)
          || typeof raw.doc_type !== "string" || !tipiConsentiti.includes(raw.doc_type)
          || typeof raw.confidence !== "number" || !Number.isFinite(raw.confidence) || raw.confidence < 0 || raw.confidence > 1
          || typeof raw.label !== "string") {
          errore("segment_invalid");
          continue;
        }
        segments.push({ start_page: raw.start_page as number, end_page: raw.end_page as number,
          doc_type: raw.doc_type, confidence: raw.confidence, label: raw.label.slice(0, 160) });
        if (raw.confidence < SOGLIA_SEGMENTO_SICURO) errore("segment_low_confidence");
      }
      // Non riordinare o correggere confini inventando una proposta diversa da quella ricevuta.
      let expectedPage = 1;
      for (const segment of segments) {
        if (segment.start_page < expectedPage) errore("segments_overlap_or_unordered");
        if (segment.start_page > expectedPage) errore("pages_unassigned");
        expectedPage = segment.end_page + 1;
      }
      if (originale.page_count !== null && expectedPage !== originale.page_count + 1) errore("pages_unassigned");
      if (segments.length > 1) errore("multiple_documents");
      if (segments.length === 1 && segments[0].doc_type !== tipoClassificato) errore("document_type_conflict");
      if (proposta.multiple_documents === true && segments.length < 2) errore("segmentation_contradictory");
    }
  }
  return {
    version: VERSIONE_SEGMENTAZIONE,
    classified_doc_type: tipoClassificato,
    status: issues.length ? "human_review_required" : "single_document",
    requires_human_decision: issues.length > 0,
    original_preserved: true,
    automatic_merge_allowed: false,
    original: { ...originale },
    segments,
    issues,
  };
}

/** Contratto conservato in structured_fields anche quando l'analisi viene riaperta dalla cache. */
export function leggiSegmentazioneDocumento(fields: Record<string, unknown> | null | undefined): SegmentazioneDocumento | null {
  const value = fields?._document_segments;
  if (!oggetto(value) || value.version !== VERSIONE_SEGMENTAZIONE || !oggetto(value.original)
    || !Array.isArray(value.segments) || !Array.isArray(value.issues)
    || typeof value.requires_human_decision !== "boolean") return null;
  const segments: SegmentoDocumento[] = [];
  for (const raw of value.segments.slice(0, MAX_SEGMENTI_DOCUMENTO)) {
    if (!oggetto(raw) || !Number.isInteger(raw.start_page) || !Number.isInteger(raw.end_page)
      || (raw.start_page as number) < 1 || (raw.end_page as number) < (raw.start_page as number)
      || typeof raw.doc_type !== "string" || typeof raw.label !== "string"
      || typeof raw.confidence !== "number" || !Number.isFinite(raw.confidence) || raw.confidence < 0 || raw.confidence > 1) continue;
    segments.push({ start_page: raw.start_page as number, end_page: raw.end_page as number,
      doc_type: raw.doc_type.slice(0, 80), label: raw.label.slice(0, 160), confidence: raw.confidence });
  }
  const originale = value.original;
  const stringa = (key: string) => typeof originale[key] === "string" ? originale[key] as string : "";
  const original: OriginaleSegmentazione = {
    storage_bucket: stringa("storage_bucket"), storage_path: stringa("storage_path"),
    file_name: stringa("file_name"), sha256: stringa("sha256"),
    page_count: typeof originale.page_count === "number" && Number.isInteger(originale.page_count) && originale.page_count > 0 ? originale.page_count : null,
  };
  const checked = valutaSegmentazioneDocumento({ originale: original, tipiConsentiti: TIPI_SEGMENTO_DOCUMENTO,
    tipoClassificato: typeof value.classified_doc_type === "string" ? value.classified_doc_type : "altro",
    proposta: {multiple_documents: segments.length > 1, uncertain: false, segments} });
  const corrupt = segments.length !== value.segments.length || !["single_document", "human_review_required"].includes(String(value.status))
    || Object.values(original).some(v => v === "") || checked.issues.some(issue => issue !== "multiple_documents")
    || typeof value.classified_doc_type !== "string" || !(TIPI_SEGMENTO_DOCUMENTO as readonly string[]).includes(value.classified_doc_type)
    || (checked.requires_human_decision && !value.requires_human_decision && value.status === "single_document");
  const review = corrupt || checked.requires_human_decision || value.requires_human_decision || value.status === "human_review_required";
  return {
    version: VERSIONE_SEGMENTAZIONE, classified_doc_type: checked.classified_doc_type,
    status: review ? "human_review_required" : "single_document",
    requires_human_decision: review, original_preserved: true, automatic_merge_allowed: false,
    original,
    segments,
    issues: [...new Set([...value.issues.filter((issue): issue is string => typeof issue === "string").slice(0, 32),
      ...checked.issues, ...(corrupt ? ["persisted_segmentation_invalid"] : [])])],
  };
}

export function richiedeRevisioneSegmenti(fields: Record<string, unknown> | null | undefined): boolean {
  const value = fields?._document_segments;
  if (!fields || !Object.prototype.hasOwnProperty.call(fields, "_document_segments")) return false;
  // Contratto presente ma illeggibile/versione sconosciuta: non autorizza mai il file intero.
  const checked = leggiSegmentazioneDocumento(fields);
  return !checked || checked.requires_human_decision || (oggetto(value)
    && (value.requires_human_decision === true || value.status === "human_review_required"));
}
