import type { GalleryLavoroItem } from "./gallery";
import type { DettagliVoce } from "@/lib/computo/vociDettagli";
import type { IvaMistaSalvata } from "@/lib/orders/ivaMista";

export type BgnUnitaMisura = "mq" | "ml" | "cad" | "corpo" | "kg" | "h" | "a corpo";
export type BgnStato = "bozza" | "da_consegnare" | "consegnato" | "in_valutazione" | "accettato" | "rifiutato" | "scaduto" | "archiviato";

export interface BgnListinoCapitolo { id: string; company_id: string; nome: string; ordine: number; }
export interface BgnListinoVoce {
  id: string; company_id: string; capitolo_id: string | null; codice: string | null;
  descrizione: string; unita_misura: BgnUnitaMisura;
  costo_materiali: number; costo_manodopera: number; ricarico_pct: number; prezzo_unitario: number;
  articolo_id: string | null; tariffa_id: string | null; note: string | null; ordine: number;
}
export interface BgnComputoVoce extends DettagliVoce {
  id: string; progetto_id: string; company_id: string; capitolo_nome: string;
  descrizione: string; unita_misura: BgnUnitaMisura; quantita: number | null;
  prezzo_unitario: number | null; costo_materiali: number | null; costo_manodopera: number | null;
  sconto_pct: number; importo: number | null; margine_eur: number | null; margine_pct: number | null;
  listino_voce_id: string | null; ordine: number;
  /** Prezzario regionale di provenienza della voce (citazione base d'asta). NULL = voce libera/listino. */
  fonte?: string | null;
  /** Il prodotto del listino prodotti da cui viene la riga (article_families.id): tracciabilità, nessuna chiave esterna. */
  famiglia_id?: string | null;
  /** La foto del prodotto, copiata dal listino quando la voce è stata scelta (percorso dell'app o link pubblico). */
  immagine_url?: string | null;
  /** La descrizione del prodotto, copiata dal listino quando la voce è stata scelta. */
  descrizione_estesa?: string | null;
}
export interface BgnProgetto {
  /** Il modello della libreria congelato nel preventivo (lib/moduli/modelloPreventivo). */
  modello_snapshot?: import("@/lib/moduli/modelloPreventivo").ModelloPreventivo<BgnTemplatePdf> | null;
  /** Le esigenze del cliente scelte per QUESTO preventivo (facoltative): se ce ne sono, nel PDF escono loro; se no, lo standard del modello. */
  esigenze?: BgnListItem[];
  id: string; company_id: string; code: string | null; stato: BgnStato; tipo_intervento: string | null; numero_bagni: number | null;
  cliente_nome: string | null; cliente_cognome: string | null; cliente_email: string | null; cliente_telefono: string | null;
  /** Preventivo cointestato: il secondo intestatario (vuoto se non c'è). */
  cointestatario_nome?: string | null; cointestatario_cognome?: string | null; cointestatario_codice_fiscale?: string | null;
  /** Privato o azienda, con i dati fiscali (30/10/2026). */
  cliente_tipo?: "privato" | "azienda" | "pa" | null; cliente_codice_univoco?: string | null; cliente_ragione_sociale?: string | null;
  cliente_codice_fiscale?: string | null; cliente_partita_iva?: string | null;
  /** Email e cellulare del cointestatario: servono per la sua firma online. */
  cointestatario_email?: string | null; cointestatario_telefono?: string | null;
  cantiere_indirizzo: string | null; cantiere_citta: string | null; cantiere_provincia: string | null; cantiere_cap: string | null;
  immobile_tipo: string | null; immobile_superficie_mq: number | null; immobile_anno: number | null; immobile_piani: number | null;
  perimetro_ml: number | null; altezza_rivestimento_m: number | null; accessibile: boolean; massimale_detrazione: number | null;
  opportunita_id: string | null; cliente_id: string | null; template_id: string | null;
  /** Rata finanziamento nel PDF: null=segui template, false=nascondi, true=mostra. */
  mostra_finanziamento?: boolean | null;
  /** Numero di rate scelto per questo preventivo (rata nel PDF): null = quello del modello (finanziamento_promo.rate); il TAN è quello del modello. */
  finanziamento_rate?: number | null;
  /** Il piano di pagamento di questo preventivo: { modo, righe, note }. Null = vale il testo del modello. */
  piano_pagamento?: unknown;
  /** Le fasi del cantiere per questo preventivo. Null = quelle del modello. */
  cronoprogramma?: unknown;
  /** false = il PDF esce senza la parte contrattuale (in firma ci sono comunque). */
  condizioni_nel_pdf?: boolean | null;
  /** Condizioni scritte per questo preventivo. Null = quelle del modello. */
  condizioni_testo?: string | null;
  /** La versione delle condizioni fissata quando il preventivo è partito, e i valori dei campi {{contratto.…}}. */
  condizioni_origine?: unknown;
  contratto_valori?: unknown;
  /** La finanziaria scelta: la tabella, il suo TAN, la rata e l'importo su cui è calcolata. */
  finanziamento_tabella_id?: string | null;
  finanziamento_tan_pct?: number | null;
  finanziamento_rata?: number | null;
  finanziamento_importo?: number | null;
  sconto_pct: number; iva_pct: number; detrazione_pct: number;
  /**
   * Prezzo pieno scritto a mano, IVA esclusa: sostituisce la somma delle righe
   * del computo; sconto e IVA si calcolano sopra. Null = somma delle righe. Si
   * scrive solo se l'azienda l'ha acceso (preventivo_impostazioni.prezzo_finale_a_mano).
   */
  prezzo_manuale?: number | null;
  /** IVA mista 10%/22% scritta a mano sul prezzo manuale (come la commessa); null = aliquota unica (iva_pct). */
  prezzo_manuale_iva_mista?: IvaMistaSalvata | null;
  /** Ripartizione su più agevolazioni fiscali (jsonb, come quotes.bonus_lines); vedi lib/orders/bonusFiscali.ts. */
  bonus_lines?: unknown[] | null;
  totale_imponibile: number; totale: number; note: string | null;
}
export interface BgnProgettoMedia { id: string; progetto_id: string; company_id: string; tipo: string; url: string; caption: string | null; ordine: number; }

// ─── Template PDF (un record per azienda) ────────────────────────────────────
// Le liste jsonb hanno shape uniforme {titolo, descrizione} (esigenze/soluzione/
// usp) e {autore, ruolo, testo} (testimonianze), {fase, durata, descrizione}
// (cronoprogramma). Esposte come tipi dedicati così editor e PDF condividono
// la stessa forma.
export interface BgnListItem { titolo: string; descrizione?: string | null; }
export interface BgnTestimonianza { autore: string; ruolo?: string | null; testo: string; }
export interface BgnCronoFase { fase: string; durata?: string | null; descrizione?: string | null; }
export interface BgnFaqItem { domanda: string; risposta: string; }

export interface BgnTemplatePdf {
  id: string;
  company_id: string;
  logo_url: string | null;
  cover_logo_url: string | null;
  color_primary: string | null;
  color_secondary: string | null;
  color_accent: string | null;
  color_text: string | null;
  chi_siamo: string | null;
  chi_siamo_foto_url: string | null;
  esigenze: BgnListItem[];
  soluzione: BgnListItem[];
  usp: BgnListItem[];
  testimonianze: BgnTestimonianza[];
  cronoprogramma: BgnCronoFase[];
  cover_title: string | null;
  cover_subtitle: string | null;
  cover_image_url: string | null;
  payment_terms_text: string | null;
  validity_text: string | null;
  footer_text: string | null;
  show_chi_siamo: boolean;
  show_cronoprogramma: boolean;
  show_margine: boolean;
  ragione_sociale: string | null;
  indirizzo_completo: string | null;
  telefono: string | null;
  email: string | null;
  partita_iva: string | null;
  font_family: string | null;
  show_footer_version: boolean;
  show_footer_legal: boolean;
  cover_logo_position: "top_left" | "top_center" | "top_right" | "hidden" | null;
  cover_text_color: string | null;
  cover_overlay_opacity: number | null;
  garanzie: BgnListItem[];
  faq: BgnFaqItem[];
  percorso: BgnListItem[];
  show_garanzie: boolean;
  show_percorso: boolean;
  cover_title_size: number | null;
  cover_text_align: "left" | "center" | "right" | null;
  default_iva_pct: number | null;
  default_detrazione_pct: number | null;
  default_validita_giorni: number | null;
  // ─── Cover PDF "1-click" parity con sr_template_pdf (migration
  // 20271110000000_bagni_cover_parity). Layout completo della copertina:
  // sfondo/immagine + overlay (stile+opacità) + testo (eyebrow/hero/subhero +
  // dimensioni font + allineamento orizzontale/verticale + colore) +
  // decorazione SVG + posizione/scala logo + card cliente. I nomi delle
  // colonne sono IDENTICI a Serramenti per riuso di preset e renderer. ──────
  pdf_cover_bg_color: string | null;
  pdf_cover_image_url: string | null;
  pdf_cover_eyebrow: string | null;
  pdf_cover_hero: string | null;
  pdf_cover_subhero: string | null;
  pdf_cover_subhero_template: string | null;
  pdf_cover_text_color: string | null;
  pdf_cover_text_align: "left" | "center" | null;
  pdf_cover_overlay_opacity: number | null;
  pdf_cover_eyebrow_size: number | null;
  pdf_cover_title_size: number | null;
  pdf_cover_subtitle_size: number | null;
  pdf_cover_logo_size: number | null;
  pdf_cover_show_client_card: boolean | null;
  pdf_cover_show_decoration: boolean | null;
  /** 'square' (default) | 'circle' | 'line' | 'pattern' | 'none'. */
  pdf_cover_decoration_style: "square" | "circle" | "line" | "pattern" | "none";
  /** 'top' | 'center' | 'bottom' (default). */
  pdf_cover_text_vertical: "top" | "center" | "bottom";
  /** 'flat' (default) | 'gradient' | 'gradient_diag' | 'vignette'. */
  pdf_cover_overlay_style: "flat" | "gradient" | "gradient_diag" | "vignette";
  /** 'top_left' (default) | 'top_center' | 'top_right' | 'hidden'. */
  pdf_cover_logo_position: "top_left" | "top_center" | "top_right" | "hidden";
  gallery_lavori: GalleryLavoroItem[] | null;
  /** Condizioni generali di contratto in markdown povero: il PDF le stampa in coda. */
  condizioni_legali_testo: string | null;
  /** Il modello di «Contratti e condizioni» che usa questo preventivatore. NULL = il predefinito (07/11/2026). */
  condizioni_modello_id?: string | null;
  condizioni_legali_attivo: boolean | null;
  /** Allega il modulo di recesso: serve se si firma con un privato a casa sua o a distanza. Spento di serie. */
  modulo_recesso_attivo?: boolean | null;
  /** I blocchi del preventivo: solo i campi cambiati dall'azienda (vedi _shared/blocchiPreventivo.ts). */
  pdf_blocchi?: Record<string, unknown> | null;
  /** La rata di esempio nella pagina dell'investimento: { attivo, rate, tan_pct } (vedi lib/preventivi/finanziamentoLite). */
  finanziamento_promo?: Record<string, unknown> | null;
  /** Ordine e visibilità dei capitoli del PDF: [{chiave, visibile}]. null = di serie. */
  pdf_ordine_capitoli: Array<{ chiave: string; visibile: boolean }> | null;
  /** Pagine scritte dall'azienda, dentro la sequenza dei capitoli. */
  pdf_pagine_libere: Array<{ id: string; occhiello?: string | null; titolo: string; testoHtml?: string | null; fotoUrl?: string | null; didascalia?: string | null }>;
}
