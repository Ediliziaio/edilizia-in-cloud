import type { GalleryLavoroItem } from "./gallery";
import type { DettagliVoce } from "@/lib/computo/vociDettagli";
import type { IvaMistaSalvata } from "@/lib/orders/ivaMista";

export type TetUnitaMisura = "mq" | "ml" | "cad" | "corpo" | "kg" | "h" | "a corpo";
export type TetStato = "bozza" | "da_consegnare" | "consegnato" | "in_valutazione" | "accettato" | "rifiutato" | "scaduto" | "archiviato";

export interface TetListinoCapitolo { id: string; company_id: string; nome: string; ordine: number; }
export interface TetListinoVoce {
  id: string; company_id: string; capitolo_id: string | null; codice: string | null;
  descrizione: string; unita_misura: TetUnitaMisura;
  costo_materiali: number; costo_manodopera: number; ricarico_pct: number; prezzo_unitario: number;
  articolo_id: string | null; tariffa_id: string | null; note: string | null; ordine: number;
}
export interface TetComputoVoce extends DettagliVoce {
  id: string; progetto_id: string; company_id: string; capitolo_nome: string;
  descrizione: string; unita_misura: TetUnitaMisura; quantita: number | null;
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
export interface TetProgetto {
  modello_snapshot?: import("@/lib/tetti/quoteModel").TetQuoteModelSnapshot | null;
  /** Le esigenze del cliente scelte per QUESTO preventivo (facoltative): se ce ne sono, nel PDF escono loro; se no, lo standard del modello. */
  esigenze?: TetListItem[];
  id: string; company_id: string; code: string | null; stato: TetStato; tipo_intervento: string | null; numero_falde: number | null;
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
  superficie_pianta_mq: number | null; pendenza_pct: number | null; perimetro_ml: number | null; amianto: boolean;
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
  /** Tetto di spesa della detrazione (96.000 € per il bonus casa); null = nessun tetto. Colonna dal 14/09/2026. */
  massimale_detrazione?: number | null;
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
export interface TetProgettoMedia { id: string; progetto_id: string; company_id: string; tipo: string; url: string; caption: string | null; ordine: number; }

// ─── Template PDF (un record per azienda) ────────────────────────────────────
// Le liste jsonb hanno shape uniforme {titolo, descrizione} (esigenze/soluzione/
// usp) e {autore, ruolo, testo} (testimonianze), {fase, durata, descrizione}
// (cronoprogramma). Esposte come tipi dedicati così editor e PDF condividono
// la stessa forma.
export interface TetListItem { titolo: string; descrizione?: string | null; }
export interface TetTestimonianza { autore: string; ruolo?: string | null; testo: string; }
export interface TetCronoFase { fase: string; durata?: string | null; descrizione?: string | null; }
export interface TetFaqItem { domanda: string; risposta: string; }

export interface TetTemplatePdf {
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
  esigenze: TetListItem[];
  soluzione: TetListItem[];
  usp: TetListItem[];
  testimonianze: TetTestimonianza[];
  cronoprogramma: TetCronoFase[];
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
  garanzie: TetListItem[];
  faq: TetFaqItem[];
  percorso: TetListItem[];
  show_garanzie: boolean;
  show_percorso: boolean;
  cover_title_size: number | null;
  cover_text_align: "left" | "center" | "right" | null;
  // ─── Cover parity (preset 1-click, stesso set di sr_template_pdf) ──────────
  // Schema `cover_*` del modulo tetti che mappa 1:1 le `pdf_cover_*` di Serramenti.
  cover_bg_color: string | null;
  cover_eyebrow: string | null;
  cover_eyebrow_size: number | null;
  cover_subtitle_size: number | null;
  cover_logo_size: number | null;
  cover_overlay_style: "flat" | "gradient" | "gradient_diag" | "vignette" | null;
  cover_text_vertical: "top" | "center" | "bottom" | null;
  cover_decoration_style: "square" | "circle" | "line" | "pattern" | "none" | null;
  cover_show_decoration: boolean | null;
  cover_show_client_card: boolean | null;
  default_iva_pct: number | null;
  default_detrazione_pct: number | null;
  default_validita_giorni: number | null;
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
