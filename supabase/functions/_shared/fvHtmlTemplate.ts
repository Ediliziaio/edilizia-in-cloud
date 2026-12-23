import {unitaFv} from "./fvListino.ts";
import { fontePvgis } from "./fvMappa.ts";
import { misureLogoFv } from "./fvLogoPdf.ts";
import { statoMisureFv } from "./fvVerificaMisure.ts";
import { STILE_STAMPA_PAGINE_FV } from "./fvStampaPagina.ts";
import {flussiAnnoOrarioFv} from "./fvSimulazioneEnergetica.ts";
import {coverIndustrialeFv,copertinaIndustrialeAttiva} from "./fvCopertinaIndustriale.ts";
import {leggiAmbitoOffertaFv} from "./fvAmbitoOfferta.ts";
import {personalizzaDocumentoFv,contestoPersonalizzazioneFv,immaginiPersonalizzateFv} from "./fvPersonalizzazioneCompleta.ts";
import {htmlMonitoraggioFv,leggiMonitoraggioFv,IMMAGINE_MONITORAGGIO_FV} from "./fvMonitoraggio.ts";
import {htmlConfrontoFinanziamentoCasa} from "./fvConfrontoPagamento.ts";
import {svgIconaEditorialeFv} from "./fvIconeEditoriali.ts";
import {htmlRiepilogoCasa,spiegazioneComponenteCasa} from "./fvCasaSintesi.ts";
import {STILE_CASA_EDITORIALE,htmlBollettaCasa,htmlGiornoSeraCasa,htmlPercorsoCasa} from "./fvCasaEditoriale.ts";
import {htmlBilancioEnergia} from "./fvBilancioEnergia.ts";
import {pagineSimulazioneAzienda,renderSimulazioneAzienda} from "./fvSimulazioneAziendaHtml.ts";
import type {SnapshotEconomiaAzienda} from "./fvEconomiaAzienda.ts";
import {modelloAzienda,isFvPaginaAzienda,FV_AZIENDA_PAGINE_OBBLIGATORIE,verificaFormulaModelloAzienda} from "./fvModelliAzienda.ts";
import {calcolaEconomiaAzienda} from "./fvEconomiaAzienda.ts";
import {sezioniEconomiaAzienda,capitoliEconomiaAzienda} from "./fvEconomiaAziendaHtml.ts";
/**
 * Template HTML del preventivo Fotovoltaico v2 — pagine A4 configurabili.
 * Replica fedele del riferimento /Users/florinandriciuc/Downloads/preventivo-fv-mario-rossi-v2.html
 *
 * L'output è un singolo HTML self-contained (CSS inline, SVG inline)
 * stampabile direttamente come PDF dal browser via window.print() / Ctrl+P
 * grazie a @page A4 + print-color-adjust: exact.
 */

import { MODULO_RECESSO } from "./condizioniStandard.ts";
import { leggiDisegnoCommerciale, svgDisegnoCommerciale } from "./fvDisegnoCommerciale.ts";
import { geometriaTettoDocumento, svgTettoDocumento, tabellaFaldeDocumento } from "./fvTettoDocumento.ts";
import { vistePdfTetto } from "./fvVistePdf.ts";
import { inquadraturaSatellitePdf, svgSatelliteDocumento, type SatelliteDocumentoFv } from "./fvSatelliteDocumento.ts";
import { preventivoSenzaMappa } from "./fvModalitaProgettazione.ts";
import { substituteMergeTags } from './quoteTemplateComposer.ts';
import { contrattoInHtml, leggiTestoRiccoContratto, separaFirmeContratto, segmentaRigaContratto } from './testoRiccoContratto.ts';
import { isFvAccumulo, isFvLocalIntervention, fvInterventionLabel, FV_ACCUMULO_PAGINE_NON_APPLICABILI } from "./fvIntervento.ts";
import { eFotoDiSerie, leggiBlocco, leggiFotoPagina, PAGINE_BLOCCO, type PaginaBlocco } from "./blocchiPreventivo.ts";
import { iconaSvg } from "./iconePreventivo.ts";
import { eTavola } from "./proporzioniImmagine.ts";
import { misurePiede, personalizzazioneDocumento, urlFontPiede } from "./personalizzazioneDocumenti.ts";
import { leggiTestata, type PaginaConTestata, type TestataPagina } from "./testatePagine.ts";
import {
  ORO_STELLE, PUNTI_STELLA, indirizzoDaLeggere, leggiVotiOnline, recensioniScritte, stellePiene, votoScritto, type VotoOnline,
} from "./recensioniOnline.ts";
import { normalizeFvPdfPagesOrder, type FvPdfPageOrderItem } from "./fvPagine.ts";
import { PIANO_ALTEZZA, PIANO_LARGHEZZA, disponiPannelli, metriPerPunto, metriTesto, misureDelPiano, misureTesto, svgPannelli } from "./fvPianoTetto.ts";
export {
  FV_PDF_PAGES_DEFAULT, FV_PDF_PAGES_META, normalizeFvPdfPagesOrder,
  type FvPdfPageId, type FvPdfPageMeta, type FvPdfPageOrderItem,
} from "./fvPagine.ts";
import {
  fmtEur,
  fmtRata,
  fmtNum,
  fmtPct,
  fmtData,
  escHtml,
  calcolaProducibilitaMensile,
  calcolaCO2Equivalenze,
  calcolaCosti20Anni,
  type FvFlows,
} from "./fvCalcoli.ts";
import { normalizzaHex, fondoPerTestoBianco, scurisci, schiarisci, testoSuChiaro, testoSuScuro, rgbElenco } from "./temaColori.ts";
import {
  svgProducibilitaMensile,
  svgCosti20Anni,
  svgVistaSatellitareMock,
  svgVistaLayoutReale,
  svgProdottoIcona,
} from "./fvSvgCharts.ts";

// ─── Tipi del data context ────────────────────────────────────────────────

/** Le foto di serie del documento: file in public/pdf-stock/fotovoltaico del sito. */
export const FOTO_DI_SERIE_FV = {
  alberi: "co2-alberi.jpg",
  voli: "co2-voli.jpg",
  auto: "co2-auto.jpg",
  bosco: "ambientale/tetto-solare-verde-v1.webp",
  installatori: "fasi-installatori.jpg",
  impianto: "investimento-impianto.jpg",
} as const;

/**
 * I badge delle garanzie, uno per l'icona scelta nel modello: file in
 * public/pdf-stock/badge del sito. Prendono il posto delle sigle di testo
 * («PV», «kWh», «FER», «★») che facevano da icona.
 */
export const BADGE_GARANZIE_FV = {
  sun: "energia-solare.png",
  award: "durata-nel-tempo.png",
  clock: "tempi-rapidi.png",
  tools: "installatori-qualificati.png",
  battery: "energia-elettrica.png",
  shield: "qualita-verificata.png",
} as const;

/** Gli indirizzi dei badge a partire dall'origine del sito (anteprime dell'editor). */
export function badgeGaranzieDalSito(origine: string): Record<keyof typeof BADGE_GARANZIE_FV, string> {
  const base = `${origine.replace(/\/+$/, "")}/pdf-stock/badge`;
  return Object.fromEntries(
    Object.entries(BADGE_GARANZIE_FV).map(([icona, file]) => [icona, `${base}/${file}`]),
  ) as Record<keyof typeof BADGE_GARANZIE_FV, string>;
}

/** Gli indirizzi delle foto di serie a partire dall'origine del sito (anteprime dell'editor). */
export function fotoDiSerieDalSito(origine: string): Record<keyof typeof FOTO_DI_SERIE_FV, string> {
  const base = `${origine.replace(/\/+$/, "")}/pdf-stock/fotovoltaico`;
  return Object.fromEntries(
    Object.entries(FOTO_DI_SERIE_FV).map(([chiave, file]) => [chiave, `${base}/${file}`]),
  ) as Record<keyof typeof FOTO_DI_SERIE_FV, string>;
}

/**
 * Le foto dei blocchi accesi nell'ordine delle pagine, così come stanno nel
 * modello (foto di serie «/pdf-stock/…» o foto dell'azienda già firmate):
 * al massimo due per blocco. Il generatore le incorpora, le anteprime le
 * completano con l'origine del sito.
 */
export function fotoDeiBlocchiFv(template: FvPdfTemplateData["template"] | null | undefined): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const page of normalizeFvPdfPagesOrder(template?.pdf_pages_order)) {
    if (!page.visible || !(page.id in PAGINE_BLOCCO)) continue;
    const chiave = PAGINE_BLOCCO[page.id as PaginaBlocco];
    out[chiave] = leggiBlocco(chiave, "fotovoltaico", template?.pdf_blocchi).foto.slice(0, 2);
  }
  Object.assign(out,immaginiPersonalizzateFv(template?.pdf_blocchi));
  const cfg=leggiMonitoraggioFv(template?.pdf_blocchi);
  if(cfg.attivo&&cfg.mostraImmagine&&normalizeFvPdfPagesOrder(template?.pdf_pages_order).some(p=>p.id==="monitoraggio"&&p.visible))out.monitoraggio=[IMMAGINE_MONITORAGGIO_FV];
  return out;
}

/** Le pagine del documento che hanno una foto loro (di serie, cambiabile dall'azienda). */
export const PAGINE_CON_FOTO_FV = ["garanzie", "bollette", "decisione", "componenti", "costi", "cassa", "piano", "faq", "risparmio", "produzione", "recensioni"] as const;
export type PaginaConFotoFv = (typeof PAGINE_CON_FOTO_FV)[number];

/**
 * La foto di ogni pagina così come sta nel modello (foto di serie «/pdf-stock/…» o
 * foto dell'azienda già firmata), o null se l'azienda l'ha tolta.
 */
export function fotoDellePagineFv(template: FvPdfTemplateData["template"] | null | undefined): Record<PaginaConFotoFv, string | null> {
  return Object.fromEntries(
    PAGINE_CON_FOTO_FV.map((pagina) => [pagina, leggiFotoPagina(pagina, "fotovoltaico", template?.pdf_blocchi)]),
  ) as Record<PaginaConFotoFv, string | null>;
}

/** Le foto delle pagine con l'indirizzo completo del sito (anteprime dell'editor). */
export function fotoPagineDalSito(
  origine: string,
  template: FvPdfTemplateData["template"] | null | undefined,
): NonNullable<FvPdfTemplateData["foto_pagine"]> {
  const base = origine.replace(/\/+$/, "");
  return Object.fromEntries(
    Object.entries(fotoDellePagineFv(template)).map(([pagina, u]) => [pagina, u && u.startsWith("/") ? `${base}${u}` : u]),
  );
}

/** Le foto dei blocchi con l'indirizzo completo del sito (anteprime dell'editor). */
export function fotoBlocchiDalSito(
  origine: string,
  template: FvPdfTemplateData["template"] | null | undefined,
): NonNullable<FvPdfTemplateData["blocchi_foto"]> {
  const base = origine.replace(/\/+$/, "");
  return Object.fromEntries(
    Object.entries(fotoDeiBlocchiFv(template)).map(([chiave, foto]) => [
      chiave,
      foto.map((u) => ({ src: u.startsWith("/") ? `${base}${u}` : u, diSerie: eFotoDiSerie(u) })),
    ]),
  );
}

export interface FvPdfTemplateData {
  economia_azienda?:SnapshotEconomiaAzienda|null;
  economia_azienda_richiesta?:boolean;
  render_impianto?:{img:string;didascalia:string};
  simulazione_azienda?:boolean;
  /** Anteprima locale esplicita: nessuna offerta o pagina contrattuale nel campione. */
  anteprima_dimostrativa?:boolean;
  simulazione_azienda_compatta?:boolean;
  /** Unsaved configuration preview: never print stale/uncomputed finance. */
  configurationOnly?: boolean;
  azienda: {
    name: string;
    tagline?: string;
    pec?: string | null;
    phone?: string | null;
    email?: string | null;
    website?: string | null;
    vat_number?: string | null;
    /** Ragione sociale, sede, P.IVA, REA, capitale: il piè di pagina (09/11/2026). */
    righe_societarie?: string[];
    /** Per la veste propria dell'azienda, se ne ha una (personalizzazioneDocumenti). */
    company_id?: string | null;
  };
  cliente: {
    nome: string;
    cognome: string;
    cf?: string | null;
    /** «C.F. …», «P.IVA … · C.F. …» o i dati dell'ente pubblico (30/10/2026): se c'è, vale al posto di `cf`. */
    dati_fiscali?: string | null;
    /** Preventivo cointestato: «Anna Bianchi» e il suo codice fiscale. */
    cointestatario?: string | null;
    cointestatario_cf?: string | null;
    indirizzo: string;
    comune?: string | null;
    cap?: string | null;
    provincia?: string | null;
    tipologia_immobile?: string | null;
  };
  progetto: {
    numero: string;
    titolo: string;
    creato_il: string;
    valido_giorni: number;
    potenza_kwp: number;
    numero_pannelli: number;
    has_accumulo: boolean;
    capacita_accumulo_kwh: number;
    consumo_annuo_kwh: number;
    costo_kwh_attuale: number;
    /** Quote fisse separate dalla tariffa sui kWh; assente = non disponibili. */
    costi_fissi_annui_eur?: number | null;
    spesa_annua_bolletta_eur?: number | null;
    consumo_annuo_bolletta_kwh?: number | null;
    ipotesi_energetiche?: string[];
    profilo_consumo?: string | null;
    ore_sole_annue?: number | null;
    superficie_tetto_disponibile_mq?: number | null;
    azimut?: string | null; // es. "SE 28°"
    inclinazione_tetto?: number | null;
    fonte_dati_tetto?: string | null;
    layout_overlay?: unknown;
    qualita_dati_tetto?: string | null;
    imagery_date?: string | null;
    tetto_mock?: boolean | null;
    /** Layout reale pannelli (coordinate Google Solar API) — opzionale; se presente
     *  abilita la vista zenitale REALE al posto del mock. Da popolare in
     *  fv-genera-pdf quando il layout è persistito. */
    layout_pannelli?: Array<{
      centro_lat: number;
      centro_lng: number;
      orientamento?: "LANDSCAPE" | "PORTRAIT";
      segment_index?: number;
    }> | null;
  };
  /** Immagini satellitari reali come data:image/png;base64 — opzionale.
   *  Se presenti sostituiscono gli SVG mock nella pagina "Anteprima impianto". */
  /** Il piano di posa disegnato in Fase 5 (vedi _shared/fvPianoTetto.ts): vista satellitare in scala + moduli. */
  piano_tetto?: {
    img: string;
    piano: { x: number; y: number; rot: number; cols: number; unita: "m"; orient: "v" | "o"; modulo?: { corto: number; lungo: number; stimato: boolean } };
    latitudine: number;
    moduli: number;
    kwp?: number | null;
  } | null;
  satellite_tetto?: SatelliteDocumentoFv | null;
  map_images?: {
    close?: string;    // zoom 20 — zenitale ravvicinata
    medium?: string;   // zoom 18 — vista aerea
    overview?: string; // zoom 17 — via/strada
    wide?: string;     // zoom 15 — panoramica zona
  } | null;
  /** Foto cantieri installati (da cantieri_galleria del template) come data:image/...;base64 */
  cantieri_foto?: string[];
  /** Il voto su Google, Trustpilot… del Profilo azienda (companies.recensioni_online), com'è salvato. */
  voti_online?: unknown;
  /** Bundle/kit scelto — popolato quando kit_bundle_id è impostato sul progetto */
  bundle?: {
    nome: string;
    descrizione?: string | null;
    fv_kwp?: number | null;
    fv_accumulo_kwh?: number | null;
    cover_b64?: string | null;
    voci?: Array<{ categoria?: string; dettaglio?:string|null; unita?:string|null; descrizione: string; quantita: number; foto?: string | null }>;
  } | null;
  costi: {
    prezzo_vendita_iva_inclusa: number;
    iva_perc: number;
    /** Prezzo scritto a mano o del kit: nel PDF le righe non portano importi. */
    prezzo_a_corpo?: boolean;
    /** Sconto sul totale: i prezzi delle righe sarebbero quelli prima dello sconto. */
    sconto_applicato?: boolean;
    detrazione_eur: number;
    detrazione_perc: number;
    costo_netto_dopo_detrazione: number;
  };
  /** Solo con un finanziamento vero, cioè rata e durata salvate: senza, nel PDF
   *  non compaiono rata, TAN, TAEG né la pagina del piano economico. */
  finanziamento?: {
    finanziaria: string;
    durata_mesi: number;
    rata_mensile: number;
    /** null = non disponibile: si stampa «n.d.», mai un tasso inventato. */
    tan_perc: number | null;
    taeg_perc: number | null;
    importo_finanziato: number;
  } | null;
  /** Schema di pagamento — adattivo alla modalità. Importi già calcolati. */
  modalita_pagamento?:
    | { tipo: "diretto"; tranche: Array<{ label: string; pct: number; importo_eur: number }>; note: string | null }
    | { tipo: "finanziato"; anticipo_pct: number; anticipo_eur: number; finanziato_eur: number; rata_mensile: number; durata_mesi: number; tasso_zero: boolean; note: string | null }
    | { tipo: "noleggio"; canone_mensile: number; durata_mesi: number; note: string | null }
    | null;
  scenario: {
    risparmio_mensile_eur: number;
    risparmio_anno1_eur: number;
    risparmio_25_anni_eur: number;
    payback_anni: number | null;
    npv_25_anni: number;
    cassa_anno_per_anno: Array<{ anno: number; cumulato: number }>;
    /** Quello che il GSE paga per l'energia immessa, primo anno (fv_calcolo_finanziario.ricavi_rid_eur). */
    ricavi_rid_anno1_eur?: number | null;
    /** Inflazione annua dell'energia del calcolo, come frazione (0,025 = 2,5%). */
    inflazione_energia_pct?: number | null;
  };
  flows: FvFlows;
  /** Gli stessi flussi senza batteria, calcolati con lo stesso modello e gli stessi
   *  dati: servono a dire quanto cambia l'accumulo con numeri veri. Assenti nelle
   *  anteprime con dati finti: allora la frase non ne stampa. */
  flows_senza_accumulo?: FvFlows | null;
  /** Le foto delle pagine (garanzie, perché farlo ora, pagina finale): data URI nel
   *  generatore, indirizzi del sito nelle anteprime. Null o assente: la pagina è senza. */
  foto_pagine?: Partial<Record<PaginaConFotoFv, string | null>> | null;
  /** I badge delle garanzie per icona (BADGE_GARANZIE_FV): data URI nel generatore,
   *  indirizzi del sito nelle anteprime. Senza, la scheda usa la sigla di testo. */
  badge_garanzie?: Partial<Record<keyof typeof BADGE_GARANZIE_FV, string | null>> | null;
  /** Le foto dei blocchi accesi (come funziona, sicurezza sul tetto…), già pronte:
   *  data URI nel generatore, indirizzi del sito nelle anteprime. Una foto che non
   *  è arrivata non c'è, e il blocco esce senza. */
  blocchi_foto?: Record<string, Array<{ src: string; diSerie: boolean }>> | null;
  /** Le foto di serie del documento (public/pdf-stock/fotovoltaico), già incorporate
   *  dal generatore come data URI. Una che manca: quella pagina usa il disegno di prima. */
  foto_di_serie?: {
    alberi?: string | null;
    voli?: string | null;
    auto?: string | null;
    bosco?: string | null;
    installatori?: string | null;
    impianto?: string | null;
  } | null;
  componenti: Array<{
    unita?: string|null;
    articolo_id?: string | null;
    categoria: string;
    descrizione: string;
    marca?: string | null;
    modello?: string | null;
    quantita: number;
    potenza_w?: number | null;
    capacita_kwh?: number | null;
    garanzia_anni?: number | null;
    image_url?: string | null;
    /** Solo per campioni o immagini di categoria, mai una foto attribuita al prodotto reale. */
    image_illustrativa?: boolean;
    articolo_descrizione_estesa?: string | null;
    scheda_tecnica_url?: string | null;
  }>;
  servizi?: Array<{
    tipo?: string | null;
    descrizione: string;
    quantita?: number | null;
    prezzo_vendita?: number | null;
    note_operative?: string | null;
  }>;
  template?: {
    scadenza_validita_preventivo_giorni?: number | null;
    logo_url?: string | null;
    pdf_cover_hero?: string | null;
    pdf_cover_subhero?: string | null;
    pdf_cover_subhero_template?: string | null;
    pdf_cover_eyebrow?: string | null;
    pdf_cover_image_url?: string | null;
    pdf_cover_overlay_opacity?: number | null;
    pdf_cover_bg_color?: string | null;
    pdf_cover_text_color?: string | null;
    /** Colori del marchio scelti nell'editor. Fino al 20/09/2026 si salvavano e
     *  nessuno li leggeva: il documento usciva sempre blu e arancio. */
    colore_primario?: string | null;
    colore_accento?: string | null;
    pdf_cover_text_align?: string | null;
    pdf_cover_logo_position?: string | null;
    pdf_cover_show_client_card?: boolean | null;
    // Parità layout cover con l'editor (migration 20271109000000_fv_cover_parity).
    pdf_cover_show_decoration?: boolean | null;
    pdf_cover_text_vertical?: string | null;
    pdf_cover_overlay_style?: string | null;
    pdf_cover_title_size?: number | null;
    pdf_cover_subtitle_size?: number | null;
    pdf_cover_eyebrow_size?: number | null;
    presentazione_impresa_html?: string | null;
    foto_team_url?: string | null;
    foto_team_illustrativa?: boolean;
    chi_siamo_titolo?: string | null;
    recensioni?: Array<{
      quote?: string | null;
      autore?: string | null;
      citta?: string | null;
      intervento?: string | null;
      foto_url?: string | null;
    }> | null;
    certificazioni?: Array<{
      nome?: string | null;
      ente?: string | null;
    }> | null;
    render_disclaimer?: string | null;
    percorso_cliente_intro?: string | null;
    consulente_descrizione_default?: string | null;
    pdf_cta_finale_titolo?: string | null;
    pdf_cta_finale_testo?: string | null;
    pdf_pages_order?: Array<{
      id?: string | null;
      visible?: boolean | null;
    }> | null;
    /** I blocchi del preventivo: solo i campi che l'azienda ha cambiato (_shared/blocchiPreventivo.ts). */
    pdf_blocchi?: Record<string, unknown> | null;
    valore_proposta_html?: string | null;
    garanzie_conversione?: Array<{
      titolo?: string | null;
      descrizione?: string | null;
      icona?: string | null;
    }> | null;
    faq_items?: Array<{
      domanda?: string | null;
      risposta?: string | null;
    }> | null;
    usp?: Array<{
      titolo?: string | null;
      descrizione?: string | null;
    }> | null;
    cronoprogramma?: Array<{
      fase?: string | null;
      durata?: string | null;
      descrizione?: string | null;
    }> | null;
    condizioni_legali_attivo?: boolean | null;
    condizioni_legali_testo?: string | null;
    /** Il modulo di recesso, acceso dall'azienda nel modello (spento di serie). */
    modulo_recesso_attivo?: boolean | null;
    urgenza_attiva?: boolean | null;
    urgenza_titolo?: string | null;
    urgenza_descrizione?: string | null;
    noleggio_note_legali?: string | null;
    listino_macrocategorie_fv?: Array<{
      nome?: string | null;
      descrizione?: string | null;
      descrizione_estesa?: string | null;
      immagine_url?: string | null;
      categoria_tipo?: string | null;
      mostra_pagina_dedicata_pdf?: boolean | null;
    }> | null;
  };
}

// ─── Helpers stile ─────────────────────────────────────────────────────────

const STYLE = `
@page { size: A4; margin: 0; }
* { margin: 0; padding: 0; box-sizing: border-box; }
html, body {
  font-family: 'Inter Tight', -apple-system, BlinkMacSystemFont, sans-serif;
  font-size: 10pt;
  color: #0F172A;
  line-height: 1.45;
  -webkit-print-color-adjust: exact;
  print-color-adjust: exact;
}
h1, h2, h3, h4 { font-family: 'Outfit', -apple-system, sans-serif; letter-spacing: -0.02em; }

@media screen {
  body { background: #E2E8F0; padding: 74px 0 36px; }
  .page { margin: 0 auto 10mm; box-shadow: 0 18px 44px rgba(15, 23, 42, 0.18); }
}

@media print {
  body { background: white; padding: 0; }
  .pdf-action-bar { display: none !important; }
  .page { margin: 0; box-shadow: none; }
}

.pdf-action-bar {
  position: fixed; top: 12px; left: 50%; transform: translateX(-50%);
  z-index: 9999; width: min(1120px, calc(100vw - 24px));
  min-height: 50px; padding: 9px 12px;
  display: flex; align-items: center; justify-content: space-between; gap: 12px;
  background: rgba(255, 255, 255, 0.96); border: 1px solid #CBD5E1; border-radius: 8px;
  box-shadow: 0 12px 30px rgba(15, 23, 42, 0.18); backdrop-filter: blur(12px);
}
.pdf-action-meta { min-width: 0; display: flex; flex-direction: column; gap: 2px; font-size: 8.5pt; color: #64748B; }
.pdf-action-meta strong { color: #0F172A; font-size: 9.5pt; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.pdf-action-links { display: flex; align-items: center; gap: 8px; flex-shrink: 0; }
.pdf-action-links a, .pdf-action-links button {
  border: 1px solid #CBD5E1; border-radius: 6px; padding: 8px 10px;
  background: white; color: #1E3A5F; font: inherit; font-weight: 700; text-decoration: none; cursor: pointer;
}
.pdf-action-links button { background: #F97316; border-color: #F97316; color: white; }
@media screen and (max-width: 720px) {
  body { padding-top: 112px; }
  .pdf-action-bar { align-items: flex-start; flex-direction: column; }
  .pdf-action-links { width: 100%; flex-wrap: wrap; }
  .pdf-action-links a, .pdf-action-links button { flex: 1 1 130px; text-align: center; }
}

.page {
  width: 210mm; height: 297mm;
  page-break-after: always;
  position: relative; overflow: hidden;
  background: white;
}
.page:last-child { page-break-after: auto; }
${STILE_STAMPA_PAGINE_FV}

.page-header {
  position: absolute; top: 0; left: 0; right: 0;
  padding: 9mm 16mm 4mm;
  display: flex; align-items: center; justify-content: space-between;
  border-bottom: 1.2px solid #CBD5E1;
}
.page-header .brand { display: flex; align-items: center; gap: 7px; font-family: 'Outfit', sans-serif; font-weight: 700; font-size: 11pt; color: #1E3A5F; }
.page-header:has(.brand-logo) { padding: 4mm 16mm 3mm; }
.page-header .brand-logo { width: auto; height: 11mm; max-width: 54mm; object-fit: contain; object-position: left center; }
.page-header .ref { font-size: 9pt; color: #64748B; }
.page-header .ref strong { color: #0F172A; }

.page-footer {
  position: absolute; bottom: 0; left: 0; right: 0;
  padding: 4mm 16mm 5mm;
  display: flex; justify-content: space-between; align-items: center;
  font-size: 8.5pt; color: #94A3B8;
  border-top: 1.2px solid #CBD5E1;
}
.page-footer .pnum { font-weight: 700; color: #1E3A5F; }
.page-footer.societario { display: block; text-align: center; padding: 2.5mm 16mm 3mm; font-size: 7.5pt; line-height: 1.35; }
/* padding-top staccato dall'header (~18mm alto) così la linea non taglia l'eyebrow */
.content { padding: 23mm 16mm 21mm; height: 100%; display: flex; flex-direction: column; }
/* Un blocco non si accorcia mai per far posto agli altri: nella colonna flessibile
   il riquadro dell'offerta, su una pagina piena, si schiacciava e il prezzo spariva. */
.content > * { flex-shrink: 0; }
/* Il riquadro che chiude la pagina (la conclusione) sta in fondo: il bianco va fra
   il contenuto e la conclusione, non tutto sotto. Prima ogni pagina aveva un
   35-45% di bianco in fondo e sembrava lasciata a metà. Solo i riquadri di
   conclusione: una tabella o una scheda spinte giù lascerebbero un buco nel mezzo. */
.content > .callout:last-child:not(:first-child) { margin-top: auto; }

.eyebrow { font-size: 9pt; font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase; color: #F97316; margin-bottom: 4px; }
.page-title { font-size: 25pt; font-weight: 800; color: #1E3A5F; letter-spacing: -0.03em; line-height: 1.05; margin-bottom: 3mm; }
.page-subtitle { font-size: 10.5pt; color: #64748B; margin-bottom: 5mm; font-weight: 500; }
p { margin-bottom: 2mm; }

/* COVER */
.cover { background: linear-gradient(135deg, #0F2542 0%, #1E3A5F 60%, #2C5184 100%); color: white; height: 100%; position: relative; overflow: hidden; }
.cover::before { content: ""; position: absolute; top: -20%; right: -20%; width: 80%; height: 80%; background: radial-gradient(circle, rgba(249,115,22,0.4) 0%, transparent 60%); }
.cover--flat::after { content: none; }
.cover-bg-img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.cover-overlay { position: absolute; inset: 0; }
.cover-content { position: relative; padding: 24mm 22mm; height: 100%; display: flex; flex-direction: column; }
.cover-brand { display: flex; align-items: center; gap: 14px; margin-bottom: auto; }
.cover-brand .icon { width: 54px; height: 54px; border-radius: 13px; background: linear-gradient(135deg, #F97316 0%, #FBBF24 100%); display: flex; align-items: center; justify-content: center; color: white; font-size: 26px; }
.cover-brand .logo-img { width: auto; height: 26mm; max-width: 88mm; border-radius: 2mm; object-fit: contain; background: #fff; padding: 2mm 3mm; }
.cover-brand .name { font-family: 'Outfit', sans-serif; font-weight: 700; font-size: 20pt; }
.cover-brand .tagline { font-size: 10pt; opacity: 0.7; margin-top: 2px; }
.cover-main { margin-top: auto; }
.cover-eyebrow { font-size: 10pt; font-weight: 700; letter-spacing: 0.15em; text-transform: uppercase; color: #FBBF24; margin-bottom: 8mm; }
.cover h1 { font-size: 46pt; font-weight: 800; letter-spacing: -0.04em; line-height: 1; color: white; margin-bottom: 5mm; }
.cover .subtitle { font-size: 16pt; opacity: 0.85; line-height: 1.3; margin-bottom: 14mm; max-width: 75%; }
.cover-client { background: rgba(255,255,255,0.08); border: 1px solid rgba(255,255,255,0.15); border-radius: 12px; padding: 10mm 12mm; margin-bottom: 6mm; }
.cover-client .client-label { font-size: 9.5pt; letter-spacing: 0.15em; text-transform: uppercase; color: #FBBF24; margin-bottom: 4px; }
.cover-client .client-name { font-family: 'Outfit', sans-serif; font-size: 20pt; font-weight: 700; margin-bottom: 3px; }
.cover-client .client-meta { font-size: 10.5pt; opacity: 0.85; }
.cover-footer { display: flex; justify-content: space-between; align-items: flex-end; font-size: 10pt; opacity: 0.85; border-top: 1px solid rgba(255,255,255,0.15); padding-top: 5mm; }
.cover-footer .doc-meta strong { color: #FBBF24; }

.invest-hero { background: linear-gradient(135deg, #FEF3C7 0%, #FED7AA 100%); border-radius: 12px; padding: 9mm 11mm; margin-bottom: 4mm; position: relative; overflow: hidden; }
.invest-hero::after { content: "€"; position: absolute; right: 8mm; top: 50%; transform: translateY(-50%); font-size: 100pt; color: rgba(249,115,22,0.15); font-weight: 800; font-family: 'Outfit', sans-serif; }
.invest-hero .label { font-size: 9.5pt; font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase; color: #C2410C; margin-bottom: 2mm; }
.invest-hero .price { font-family: 'Outfit', sans-serif; font-size: 48pt; font-weight: 800; color: #C2410C; line-height: 1; letter-spacing: -0.04em; margin-bottom: 2mm; }
.invest-hero .desc { font-size: 10pt; color: #7C2D12; max-width: 70%; }

.kpi-row { display: grid; grid-template-columns: repeat(3, 1fr); gap: 2.5mm; margin: 3mm 0; }
.kpi-row.cols-2 { grid-template-columns: repeat(2, 1fr); }
.kpi-row.cols-4 { grid-template-columns: repeat(4, 1fr); }
.kpi-row.grandi .kpi-block { padding: 4mm; }
.kpi-row.grandi .kpi-value { font-size: 19pt; }
.kpi-block { background: white; border: 1px solid #E2E8F0; border-radius: 8px; padding: 3.5mm; }
.kpi-block .kpi-label { font-size: 8pt; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: #64748B; margin-bottom: 1px; }
.kpi-block .kpi-value { font-family: 'Outfit', sans-serif; font-size: 16pt; font-weight: 700; color: #1E3A5F; line-height: 1.05; }
.kpi-block .kpi-value .unit { font-size: 10pt; color: #64748B; font-weight: 500; }
.kpi-block.orange .kpi-value { color: #F97316; }
.kpi-block.green .kpi-value { color: #16A34A; }
.kpi-block .kpi-sub { font-size: 8.5pt; color: #64748B; margin-top: 0.5mm; }

.kpi-big { background: #DCFCE7; border: 1px solid #BBF7D0; border-radius: 10px; padding: 4mm 5mm; }
.kpi-big.orange { background: #FFEDD5; border-color: #FDBA74; }
.kpi-big.red { background: #FEE2E2; border-color: #FECACA; }
.kpi-big .kbig-label { font-size: 8pt; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: #166534; margin-bottom: 1mm; }
.kpi-big.orange .kbig-label { color: #C2410C; }
.kpi-big.red .kbig-label { color: #991B1B; }
.kpi-big .kbig-value { font-family: 'Outfit', sans-serif; font-size: 30pt; font-weight: 800; color: #166534; line-height: 1; letter-spacing: -0.02em; }
.kpi-big.orange .kbig-value { color: #C2410C; }
.kpi-big.red .kbig-value { color: #991B1B; }
.kpi-big .kbig-sub { font-size: 9pt; color: #166534; margin-top: 1.5mm; }
.kpi-big.orange .kbig-sub { color: #7C2D12; }
.kpi-big.red .kbig-sub { color: #7F1D1D; }

/* I blocchi della libreria: una o due foto, poi le voci con l'icona in un cerchio dell'accento.
   La fascia delle foto prende lo spazio che resta nella pagina: una foto a tutta
   larghezza fino a 150 mm, due affiancate fino a 110. Meglio una foto un po'
   tagliata che mezza pagina bianca (22/09/2026); la pagina non sborda mai. */
.blocco-titolo .accento { color: #C2410C; }
.content > .blocco-foto { flex: 1 1 0; min-height: 50mm; max-height: 150mm; display: flex; gap: 4mm; margin: 1mm 0 1.5mm; }
.content > .blocco-foto.due { max-height: 110mm; }
.blocco-foto img { flex: 1 1 0; min-width: 0; height: 100%; object-fit: cover; border-radius: 10px; display: block; }
.blocco-nota { font-size: 7.5pt; color: #94A3B8; margin-bottom: 4mm; }
.blocco-voci { display: grid; grid-template-columns: repeat(2, 1fr); gap: 3mm; margin-top: 2mm; }
.blocco-voci.tre { grid-template-columns: repeat(3, 1fr); }
.blocco-voce { display: flex; gap: 3mm; align-items: flex-start; break-inside: avoid; background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 8px; padding: 3mm 3.5mm; }
.blocco-icona { width: 8.5mm; height: 8.5mm; border-radius: 50%; background: #FFEDD5; display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
.blocco-voce-titolo { font-family: 'Outfit', sans-serif; font-size: 10.5pt; font-weight: 700; color: #1E3A5F; line-height: 1.25; padding-top: 0.6mm; }
.blocco-voci.tre .blocco-voce-titolo { font-size: 10pt; padding-top: 1.8mm; }
.blocco-voce-testo { font-size: 9.6pt; color: #475569; line-height: 1.45; margin-top: 0.8mm; }
.blocco-editoriale .blocco-voci { grid-template-columns: 1fr; gap: 4mm; margin-top: 8mm; }
.blocco-editoriale .blocco-voce { padding: 7mm; min-height: 33mm; align-items: center; background: linear-gradient(115deg, #F8FAFC, #FFFFFF); border-left: 1.5mm solid #F97316; }
.blocco-editoriale .blocco-icona { width: 17mm; height: 17mm; margin-right: 3mm; }
.blocco-editoriale .blocco-icona svg { width: 25px; height: 25px; }
.blocco-editoriale .blocco-voce-titolo { font-size: 14pt; padding: 0; }
.blocco-editoriale .blocco-voce-testo { font-size: 10.5pt; line-height: 1.5; margin-top: 2mm; }
/* La tavola: una grafica verticale intera, al centro, alta quanto lo spazio che
   lasciano titolo e voci (cqh), mai più larga della pagina (cqw). */
.content > .blocco-tavola { flex: 1 1 0; min-height: 0; container-type: size; display: flex; justify-content: center; margin: 1mm 0 2mm; }
.blocco-tavola figure { margin: 0; }
.blocco-tavola img { display: block; height: min(calc(100cqh - 6mm), calc(100cqw * 1.25)); width: auto; aspect-ratio: 4 / 5; object-fit: contain; border-radius: 10px; }
.blocco-tavola figcaption { margin-top: 1.5mm; margin-bottom: 0; }

.callout { border-radius: 8px; padding: 3.5mm 4.5mm; margin: 4mm 0; font-size: 10pt; display: flex; gap: 2.5mm; align-items: flex-start; }
.callout-icon { font-size: 12pt; line-height: 1; flex-shrink: 0; }
.callout-success { background: #DCFCE7; border-left: 3px solid #16A34A; color: #166534; }
.callout-tip { background: #FFEDD5; border-left: 3px solid #F97316; color: #C2410C; }
.callout-info { background: #DBEAFE; border-left: 3px solid #3B82F6; color: #1E3A8A; }
.callout > div > strong:first-child { display: block; margin-bottom: 0.5mm; font-size: 10pt; }
.page-title sub { font-size: 0.55em; line-height: 0; position: relative; bottom: -0.12em; vertical-align: baseline; letter-spacing: 0; }
.rich-text p { margin-bottom: 1.5mm; }
.rich-text ul, .rich-text ol { padding-left: 5mm; margin: 1.5mm 0; }
.rich-text li { margin-bottom: 0.8mm; }

.source-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 2mm; margin: 2.5mm 0; }
.source-cell { background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 7px; padding: 2.4mm 3mm; }
.source-cell .source-label { font-size: 7.8pt; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: #64748B; margin-bottom: 0.8mm; }
.source-cell .source-value { font-size: 10pt; font-weight: 700; color: #1E3A5F; line-height: 1.25; }

.service-list { display: grid; grid-template-columns: 1fr 1fr; gap: 2mm; margin: 2.5mm 0 3mm; }
.service-item { background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 8px; padding: 2.6mm 3mm; min-height: 18mm; }
.service-title { font-size: 9.6pt; font-weight: 700; color: #1E3A5F; margin-bottom: 0.8mm; }
.service-meta { font-size: 8.2pt; color: #64748B; line-height: 1.35; }

table { width: 100%; border-collapse: collapse; font-size: 10pt; margin: 2.5mm 0; }
table th { background: #1E3A5F; color: white; padding: 2mm 3mm; text-align: left; font-weight: 600; font-size: 9pt; text-transform: uppercase; letter-spacing: 0.04em; }
table th:first-child { border-top-left-radius: 6px; }
table th:last-child { border-top-right-radius: 6px; }
table td { padding: 1.8mm 3mm; border-bottom: 1px solid #E2E8F0; }
table tr:nth-child(even) td { background: #F8FAFC; }
table .num-cell { text-align: right; font-family: 'Outfit', sans-serif; font-weight: 600; }
table tr.row-total td { font-weight: 700; background: #F1F5F9 !important; border-top: 2px solid #1E3A5F; }
table .saving { color: #16A34A; font-weight: 700; }
table .saving-zero { color: #64748B; }

.bullets { padding-left: 4mm; }
.bullets li { position: relative; padding: 1mm 0 1mm 6mm; list-style: none; font-size: 10pt; }
.bullets li::before { content: "✓"; position: absolute; left: 0; color: #16A34A; font-weight: 700; font-size: 10pt; }

.chart-svg { width: 100%; height: auto; display: block; }
.chart-card { background: white; border: 1px solid #E2E8F0; border-radius: 10px; padding: 5mm; margin: 4mm 0; }
.chart-card .chart-title { font-size: 10pt; font-weight: 700; color: #1E3A5F; margin-bottom: 1mm; }
.chart-card .chart-sub { font-size: 8.5pt; color: #64748B; margin-bottom: 2mm; }

.split-3 { display: grid; grid-template-columns: repeat(3, 1fr); gap: 2.5mm; margin: 3mm 0; }
.split-3 .num-card { border-radius: 8px; padding: 3.5mm; text-align: center; }
.split-3 .num-card.navy { background: #DBEAFE; }
.split-3 .num-card.green { background: #DCFCE7; }
.split-3 .num-card.orange { background: #FFEDD5; border: 2px solid #F97316; }
.split-3 .num-card .nc-label { font-size: 7.5pt; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: #64748B; margin-bottom: 1.5mm; }
.split-3 .num-card .nc-value { font-family: 'Outfit', sans-serif; font-size: 20pt; font-weight: 800; line-height: 1; }
.split-3 .num-card.navy .nc-value { color: #1E3A5F; }
.split-3 .num-card.green .nc-value { color: #16A34A; }
.split-3 .num-card.orange .nc-value { color: #C2410C; }
.split-3 .num-card .nc-period { font-size: 8.5pt; color: #64748B; margin-top: 1.5mm; }

.tl { position: relative; padding-left: 24px; margin: 2.5mm 0; }
.tl::before { content: ""; position: absolute; left: 7px; top: 5px; bottom: 5px; width: 2px; background: #E2E8F0; }
.tl-item { position: relative; padding: 1.8mm 0; }
.tl-item::before { content: ""; position: absolute; left: -22px; top: 3mm; width: 9px; height: 9px; border-radius: 50%; background: white; border: 2.5px solid #F97316; }
.tl-item .tl-day { font-size: 8pt; font-weight: 700; color: #F97316; text-transform: uppercase; letter-spacing: 0.05em; }
.tl-item .tl-title { font-size: 10pt; font-weight: 700; color: #1E3A5F; margin: 0.5mm 0; }
.tl-item .tl-desc { font-size: 9.5pt; color: #64748B; }

.qa-item { margin-bottom: 2.5mm; padding-bottom: 2.5mm; border-bottom: 1px dashed #E2E8F0; }
/* «Dicono di noi»: il voto sulle piattaforme, le parole dei clienti, gli impianti. */
.voti-row { display: grid; gap: 3.5mm; margin: 1mm 0 1.5mm; }
.voto-card { background: #F8FAFC; border-top: 0.8mm solid #1E3A5F; border-radius: 0 0 8px 8px; padding: 3.5mm 4.5mm 4mm; }
.voto-nome { font-size: 8.5pt; font-weight: 700; letter-spacing: 0.14em; text-transform: uppercase; color: #1E3A5F; }
.voto-numero { font-family: 'Outfit', sans-serif; font-size: 27pt; font-weight: 800; color: #0F172A; line-height: 1; margin-top: 2mm; }
.voto-numero small { font-family: 'Inter Tight', sans-serif; font-size: 10pt; font-weight: 500; color: #64748B; margin-left: 1.5mm; }
.stelle { display: flex; gap: 0.9mm; margin-top: 2.2mm; }
.voto-conta { font-size: 9.5pt; font-weight: 600; color: #0F172A; margin-top: 2mm; }
.voto-link { font-size: 8.5pt; color: #64748B; margin-top: 0.4mm; }
.voti-nota { font-size: 8pt; color: #94A3B8; margin: 0 0 5mm; }
.citazioni { display: grid; grid-template-columns: 1fr 1fr; gap: 5mm 7mm; }
.citazione { border-left: 0.7mm solid #FED7AA; padding: 0.5mm 0 0.5mm 4mm; }
.citazione.larga { grid-column: 1 / -1; }
.citazione p { font-size: 10pt; font-style: italic; line-height: 1.5; color: #0F172A; margin: 0; }
.citazione.larga p { font-size: 11.5pt; }
.citazione .firma { font-size: 8pt; font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase; color: #1E3A5F; margin-top: 2mm; }
.impianti-titolo { font-size: 11pt; color: #1E3A5F; margin: 6mm 0 0; }
/* Tre foto affiancate: possono crescere più di una fascia sola, ma non diventare strisce verticali. */
.content > .foto-fascia.impianti-fascia { max-height: 100mm; }
.foto-fascia .impianti { display: grid; gap: 2.5mm; height: calc(100% - 5mm); margin-top: 3mm; }
.foto-fascia .impianti img { height: 100%; margin-top: 0; border-radius: 8px; }
.qa-item:last-child { border-bottom: none; }
.qa-q { font-weight: 700; color: #1E3A5F; font-size: 10pt; margin-bottom: 1mm; display: flex; gap: 2mm; align-items: flex-start; }
.qa-q::before { content: "Q"; background: #F97316; color: white; width: 4.5mm; height: 4.5mm; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center; font-size: 9pt; flex-shrink: 0; margin-top: 1px; }
.qa-a { color: #475569; font-size: 9.5pt; padding-left: 6.5mm; }

/* La firma del contratto: che cosa si accetta, poi luogo e data e le firme delle due parti. */
.sig-box { border: 2px dashed #1E3A5F; border-radius: 10px; padding: 5mm; margin-top: 4mm; background: #F8FAFC; }
.sig-box .sig-dich { font-size: 9.5pt; line-height: 1.5; color: #334155; margin: 0 0 2mm; }
.sig-box .sig-grid { display: grid; grid-template-columns: 0.8fr 1fr 1.2fr; gap: 6mm; align-items: start; }
.sig-box .sig-line { height: 13mm; border-bottom: 1px solid #94A3B8; margin-bottom: 1.5mm; }
.sig-box .sig-label { font-size: 8pt; text-transform: uppercase; letter-spacing: 0.1em; color: #64748B; font-weight: 700; }
.sig-box .sig-name { font-size: 10pt; color: #1E3A5F; font-weight: 700; margin-top: 0.5mm; }
.sig-box .sig-sub { font-size: 8.5pt; line-height: 1.35; color: #64748B; margin-top: 0.5mm; }
.firma-righe { border: 1px solid #E2E8F0; border-radius: 10px; background: #F8FAFC; padding: 1mm 5mm; margin: 2mm 0 1mm; }
.firma-riga { display: grid; grid-template-columns: 38mm 1fr; gap: 4mm; padding: 2.3mm 0; border-bottom: 1px solid #E2E8F0; font-size: 10pt; line-height: 1.4; color: #0F172A; }
.firma-riga:last-child { border-bottom: none; }
.firma-riga > span:first-child { font-size: 8pt; font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase; color: #64748B; padding-top: 0.7mm; }
.firma-riga.importo > span:last-child { font-family: 'Outfit', sans-serif; font-size: 12pt; font-weight: 800; color: #1E3A5F; }
.cond-clausole.due-colonne { column-count: 2; column-gap: 8mm; }
.cond-testo { column-count: 2; column-gap: 7mm; font-size: 8.2pt; color: #475569; line-height: 1.5; margin-top: 3mm; }
.cond-testo h1 { font-size:14pt; break-after:avoid; margin:2mm 0 1mm; }
.cond-testo h2 { font-size:11pt; break-after:avoid; margin:2mm 0 1mm; }
.cond-testo .cond-art { font-size: 8.6pt; color: #1E3A5F; font-weight: 700; margin: 2.5mm 0 1mm; break-after: avoid; }
.cond-testo p { margin-bottom: 1.5mm; }
.cond-testo ul { margin: 0 0 1.5mm 4mm; }
.cond-firma { border: 1px solid #1E3A5F; border-radius: 8px; padding: 4mm; margin-top: 4mm; }
.cond-firma-titolo { font-size: 7.5pt; text-transform: uppercase; letter-spacing: 0.08em; font-weight: 700; color: #1E3A5F; margin-bottom: 1.5mm; }
.cond-clausole { margin: 0 0 3mm 4mm; font-size: 8pt; color: #334155; }
.cond-righe { display: grid; grid-template-columns: 1fr 1.4fr; gap: 6mm; margin-top: 8mm; }
.cond-righe .cond-riga { border-bottom: 1px solid #94A3B8; height: 8mm; }
.cond-righe span { font-size: 7pt; color: #94A3B8; text-transform: uppercase; letter-spacing: 0.06em; }
.recesso-box { border: 1px solid #1E3A5F; border-radius: 8px; padding: 6mm; font-size: 9pt; color: #334155; line-height: 1.55; }
.recesso-campo { margin-top: 7mm; }
.recesso-campo span { font-size: 7pt; color: #94A3B8; text-transform: uppercase; letter-spacing: 0.06em; }
.recesso-riga { border-bottom: 1px solid #CBD5E1; height: 7mm; }
.legal-box { margin-top: 3mm; padding: 3mm 4mm; background: #F8FAFC; border: 1px solid #CBD5E1; border-radius: 8px; font-size: 7.8pt; color: #475569; }

.two-col { display: grid; grid-template-columns: 1fr 1fr; gap: 4mm; }

.offer-box { background: linear-gradient(135deg, #1E3A5F 0%, #2C5184 100%); color: white; border-radius: 12px; padding: 6mm; margin: 3mm 0; position: relative; overflow: hidden; }
.offer-box::after { content: ""; position: absolute; right: -20%; top: -50%; width: 60%; height: 200%; background: radial-gradient(circle, rgba(249,115,22,0.3) 0%, transparent 60%); }
.offer-box .offer-eyebrow { font-size: 8.5pt; font-weight: 700; letter-spacing: 0.15em; text-transform: uppercase; color: #FBBF24; margin-bottom: 2mm; }
.offer-box h3 { font-size: 15pt; margin-bottom: 2.5mm; position: relative; }
.offer-box .offer-num { font-family: 'Outfit', sans-serif; font-size: 32pt; font-weight: 800; color: #FBBF24; line-height: 1; letter-spacing: -0.03em; position: relative; }

.sat-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 2.5mm; margin: 2.5mm 0; }
.sat-view { position: relative; border-radius: 8px; overflow: hidden; aspect-ratio: 4/3; border: 1px solid #E2E8F0; }
.sat-view svg { width: 100%; height: 100%; display: block; }
.sat-view .sat-label { position: absolute; bottom: 2mm; left: 2mm; background: rgba(15,23,42,0.72); backdrop-filter: blur(2px); padding: 0.8mm 2.2mm; border-radius: 4px; font-size: 8pt; font-weight: 600; color: white; letter-spacing: 0.02em; }

.product-card { display: grid; grid-template-columns: 42mm 1fr; gap: 4mm; background: white; border: 1px solid #E2E8F0; border-radius: 8px; padding: 3mm; margin-bottom: 2.5mm; }
.product-img { background: linear-gradient(135deg, #F8FAFC 0%, #E2E8F0 100%); border-radius: 6px; aspect-ratio: 1/1; display: flex; align-items: center; justify-content: center; position: relative; overflow: hidden; }
.product-img svg, .product-img img { width: 75%; height: 75%; object-fit: contain; }
.product-info h3 { font-size: 10pt; color: #1E3A5F; margin-bottom: 0.5mm; line-height: 1.2; }
.product-info .product-brand { font-size: 8.5pt; color: #64748B; font-weight: 600; margin-bottom: 1mm; text-transform: uppercase; letter-spacing: 0.05em; }
.product-info p { font-size: 9pt; color: #475569; margin-bottom: 0.8mm; line-height: 1.3; }
.product-info .product-specs { display: flex; gap: 1.2mm; flex-wrap: wrap; margin-top: 1.2mm; }
.product-info .spec-chip { background: #F1F5F9; color: #475569; font-size: 8pt; font-weight: 600; padding: 0.4mm 1.8mm; border-radius: 3px; }
.product-info .spec-chip.green { background: #DCFCE7; color: #166534; }
.product-card.featured { margin-top: 8mm; grid-template-columns: 1fr; padding: 7mm; gap: 6mm; }
.product-card.featured .product-img { height: 82mm; aspect-ratio: auto; }
.product-card.featured .product-img svg, .product-card.featured .product-img img { height: 90%; width: 80%; }
.product-card.featured .product-info h3 { font-size: 17pt; line-height: 1.2; }
.product-card.featured .product-info p { font-size: 10pt; line-height: 1.5; margin: 4mm 0; }
.product-card.featured .spec-chip { font-size: 10pt; padding: 2mm 4mm; }
/* Composizione della fornitura: tabella prodotti (foto · descrizione · specifiche · q.tà) */
.forn-caption { margin-top: 8mm; font-size: 9pt; font-weight: 800; letter-spacing: .10em; text-transform: uppercase; color: #1E3A5F; }
.forn-tabella { width: 100%; border-collapse: collapse; margin-top: 4mm; }
.forn-tabella thead th { font-size: 8pt; font-weight: 800; letter-spacing: .09em; text-transform: uppercase; color: #94A3B8; text-align: left; padding: 0 4mm 2.5mm; border-bottom: 1.5px solid #1E3A5F; }
.forn-h-qta { text-align: right; }
.forn-desc { overflow-wrap: anywhere; }
.forn-tabella tbody td { padding: 3mm 4mm; border-bottom: 1px solid #EEF2F6; vertical-align: middle; }
.forn-idx { font-family: Georgia, 'Times New Roman', serif; font-size: 15pt; font-weight: 700; color: #CBD5E1; width: 9mm; }
.forn-thumb { width: 20mm; }
.forn-thumb img { display: block; width: 18mm; height: 18mm; object-fit: contain; background: #F8FAFC; border: 1px solid #E7EDF3; border-radius: 9px; padding: 1.5mm; box-sizing: border-box; }
.forn-thumb .ph { width: 18mm; height: 18mm; border-radius: 9px; background: #F1F5F9; display: flex; align-items: center; justify-content: center; color: #94A3B8; }
.forn-thumb .ph svg { width: 11mm; height: 11mm; }
.forn-cat { font-size: 8.5pt; font-weight: 800; letter-spacing: .06em; text-transform: uppercase; color: #F97316; margin-bottom: 1mm; }
.forn-t { font-size: 11pt; font-weight: 700; color: #0F172A; line-height: 1.2; }
.forn-specs { margin-top: 1mm; font-size: 9pt; line-height: 1.32; color: #475569; }
.forn-qta { text-align: right; font-size: 14pt; font-weight: 800; color: #1E3A5F; white-space: nowrap; }
.forn-qta-u { font-size: 9pt; font-weight: 600; color: #94A3B8; margin-left: 1.5mm; }
.forn-tot { margin-top: 6mm; display: flex; justify-content: space-between; align-items: flex-end; border-top: 2.5px solid #1E3A5F; padding-top: 4mm; }
.forn-tot-l { font-size: 10pt; font-weight: 800; letter-spacing: .04em; text-transform: uppercase; color: #1E3A5F; display: flex; flex-direction: column; gap: 1.5mm; }
.forn-tot-l span { font-size: 8.5pt; font-weight: 500; letter-spacing: 0; text-transform: none; color: #94A3B8; }
.forn-tot-v { white-space: nowrap; font-size: 22pt; font-weight: 800; color: #1E3A5F; letter-spacing: -.01em; }
.macro-hero { display: grid; grid-template-columns: 1fr 1.1fr; gap: 7mm; align-items: center; margin: 5mm 0; }
.macro-hero-img { height: 92mm; border-radius: 12px; overflow: hidden; background: linear-gradient(135deg, #F8FAFC 0%, #E2E8F0 100%); border: 1px solid #E2E8F0; display: flex; align-items: center; justify-content: center; }
.macro-hero-img img { width: 100%; height: 100%; object-fit: cover; }
.macro-hero-img svg { width: 54%; height: 54%; }
.macro-copy { border-left: 4px solid #F97316; padding-left: 5mm; }
.macro-copy h2 { font-size: 19pt; line-height: 1.08; color: #1E3A5F; margin-bottom: 3mm; }
.macro-copy p { font-size: 10pt; color: #475569; line-height: 1.55; }
.macro-pill-row { display: flex; gap: 2mm; flex-wrap: wrap; margin-top: 4mm; }
.macro-pill { border-radius: 999px; background: #FFEDD5; color: #C2410C; font-size: 8.5pt; font-weight: 700; padding: 1.2mm 2.6mm; }

/* La CO₂ con le foto: la fascia del bosco con le tonnellate, poi tre riquadri. */
.co2-foto { position: relative; border-radius: 12px; overflow: hidden; height: 60mm; margin: 4mm 0 3mm; }
.co2-foto img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.co2-foto::after { content: ""; position: absolute; inset: 0; background: linear-gradient(90deg, rgba(8,28,18,0.78) 0%, rgba(8,28,18,0.42) 55%, rgba(8,28,18,0.08) 100%); }
.co2-foto-testo { position: relative; z-index: 1; height: 100%; display: flex; flex-direction: column; justify-content: center; padding: 0 9mm; color: #FFFFFF; }
.co2-foto-testo .etichetta { font-size: 8.5pt; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; opacity: 0.92; }
.co2-foto-testo .valore { font-family: 'Outfit', sans-serif; font-size: 40pt; font-weight: 800; line-height: 1; letter-spacing: -0.02em; margin: 2mm 0 2.5mm; }
.co2-foto-testo .sub { font-size: 10pt; opacity: 0.92; max-width: 100mm; line-height: 1.45; }
.co2-carte { display: grid; grid-template-columns: repeat(3, 1fr); gap: 4mm; }
.co2-carta { border: 1px solid #E2E8F0; border-radius: 10px; overflow: hidden; background: #FFFFFF; }
.co2-carta img { display: block; width: 100%; aspect-ratio: 4 / 3; object-fit: cover; }
.co2-carta .corpo { padding: 3mm 3.5mm 3.5mm; }
.co2-carta .num { font-family: 'Outfit', sans-serif; font-size: 20pt; font-weight: 800; color: #16A34A; line-height: 1; }
.co2-carta .cosa { font-size: 8.5pt; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: #64748B; margin-top: 1mm; }
.co2-carta .desc { font-size: 9pt; color: #475569; margin-top: 1.2mm; line-height: 1.4; }
/* La fascia foto delle pagine con i contenuti variabili (fasi, investimento):
   prende solo lo spazio che resta, fino a 64 mm; sotto i 34 mm la foto non esce.
   Così una pagina piena non sborda mai per colpa di una foto. */
/* Lo stacco sopra la foto sta dentro la fascia: a zero, la fascia non occupa niente. */
.content > .foto-fascia { flex: 1 1 0; min-height: 0; max-height: 69mm; container-type: size; }
.foto-fascia { position: relative; }
.fv-photo-caption { position:absolute;right:3mm;bottom:2mm;max-width:90%;padding:1mm 2mm;border-radius:1.5mm;background:rgba(255,255,255,.92);color:#536d76;font-size:7.5pt;line-height:1.3; }
.foto-fascia img { display: block; width: 100%; height: calc(100% - 5mm); margin-top: 4mm; object-fit: cover; border-radius: 12px; }
@container (max-height: 39mm) { .foto-fascia img, .fv-photo-caption { display: none; } }
/* La foto di una pagina che ha poco altro (le garanzie): può crescere di più. */
.content > .foto-fascia.alta { max-height: 125mm; }
.eq-row { display: grid; grid-template-columns: 26mm 1fr; gap: 4mm; align-items: center; padding: 3mm 4mm; background: white; border: 1px solid #E2E8F0; border-radius: 8px; margin-bottom: 2.2mm; }
.eq-row .eq-num { font-family: 'Outfit', sans-serif; font-size: 20pt; font-weight: 800; color: #16A34A; line-height: 1; text-align: center; }
.eq-row .eq-num small { display: block; font-size: 8.5pt; color: #64748B; font-weight: 600; margin-top: 0.5mm; text-transform: uppercase; letter-spacing: 0.05em; }
.eq-row .eq-icons { line-height: 1; min-height: 15px; }
.eq-row .eq-desc { font-size: 9pt; color: #64748B; margin-top: 0.5mm; }

.guarantee-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 3mm; margin: 3mm 0; }
.guarantee-card { background: white; border: 2px solid #16A34A; border-radius: 10px; padding: 4mm 5mm; }
.guarantee-card .g-num { font-family: 'Outfit', sans-serif; font-size: 18pt; font-weight: 800; color: #16A34A; line-height: 1; margin-bottom: 1.5mm; }
.guarantee-card .g-title { font-size: 10pt; font-weight: 700; color: #1E3A5F; margin-bottom: 1.5mm; }
.guarantee-card .g-desc { font-size: 9pt; color: #475569; line-height: 1.4; }
.guarantee-card.con-badge { display: grid; grid-template-columns: 13mm 1fr; column-gap: 3.5mm; align-items: start; }
.guarantee-card .g-badge { width: 13mm; height: 13mm; object-fit: contain; display: block; }
`;

// ─── Page header/footer comuni ────────────────────────────────────────────

// Nell'intestazione di ogni pagina: l'azienda e il numero del preventivo. Il nome del cliente no
// (richiesta di Renova, 05/10/2026, per tutti i PDF: è già in copertina e nella pagina della firma).
function cssLogoFv(d: FvPdfTemplateData): string {
  const b = d.template?.pdf_blocchi;
  const m = misureLogoFv(b);
  const personalizzato = personalizzazioneDocumento(d.azienda.company_id).piedeFont && b?.logo_copertina_mm == null;
  return `
    .page-header:has(.brand-logo) { height: 19mm; }
    .page-header .brand-logo { height: ${m.testata}mm; }
    ${personalizzato ? "" : `.page .cover-brand .logo-img { height: ${m.copertina}mm; }
    .page .ic-brand .logo-img { height: ${Math.min(22,m.copertina)}mm; }`}
  `;
}

function header(d: FvPdfTemplateData): string {
  const logo = imageHref(d.template?.logo_url);
  const brand = escHtml(d.azienda.name);
  const numero = d.progetto.numero;
  return `<div class="page-header">
    <div class="brand">${logo ? `<img class="brand-logo" src="${escHtml(logo)}" alt="${brand}"/>` : `<span>${brand}</span>`}</div>
    <div class="ref">Preventivo <strong>${escHtml(numero)}</strong></div>
  </div>`;
}

/** Il piè delle pagine di firma: i dati societari come nel resto del documento; senza, il riferimento di prima. */
function footerDocumento(d: FvPdfTemplateData, riferimento: string, pageN: number, total: number): string {
  if (d.azienda.righe_societarie?.length) return footer(d, pageN, total);
  return `<div class="page-footer"><span>${escHtml(riferimento)}</span><span class="pnum">${pageN} / ${total}</span></div>`;
}

function footer(d: FvPdfTemplateData, pageN: number, total: number): string {
  // Il piè proprio (Vulcano, 10/11/2026): le righe dell'esempio del titolare al posto dei dati societari.
  const veste = personalizzazioneDocumento(d.azienda.company_id);
  if (d.azienda.righe_societarie?.length && veste.piedeRighe) {
    const righe = veste.piedeRighe.map((r) => `<div class="${r.titolo ? "titolo" : "riga"}">${r.parti.map((p) =>
      p.colore || p.sottolineato ? `<span style="${p.colore ? `color:${p.colore};` : ""}${p.sottolineato ? "text-decoration:underline;" : ""}">${escHtml(p.testo)}</span>` : escHtml(p.testo)).join("")}</div>`).join("");
    return `<div class="page-footer societario proprio">${righe}<div class="pnum">${pageN} / ${total}</div></div>`;
  }
  // I dati societari, centrati, e sotto il numero di pagina (09/11/2026): uguale in tutti i documenti.
  if (d.azienda.righe_societarie?.length) {
    return `<div class="page-footer societario">${d.azienda.righe_societarie.map((r) => `<div>${escHtml(r)}</div>`).join("")}<div class="pnum">${pageN} / ${total}</div></div>`;
  }
  const contatti = [d.azienda.website, d.azienda.phone].filter(Boolean).join(" · ");
  return `<div class="page-footer"><span>${escHtml(d.azienda.name)} · ${escHtml(contatti)}</span><span class="pnum">${pageN} / ${total}</span></div>`;
}

function safeRichText(value: string | null | undefined): string {
  return String(value ?? "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/\s+on[a-z]+\s*=\s*"[^"]*"/gi, "")
    .replace(/\s+on[a-z]+\s*=\s*'[^']*'/gi, "")
    .replace(/javascript:/gi, "")
    .replace(/<(?!\/?(p|br|strong|em|ul|ol|li|b|i)\b)[^>]*>/gi, "")
    .trim();
}

function plainText(value: string | null | undefined): string {
  return safeRichText(value)
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function websiteHref(value: string | null | undefined): string | null {
  const raw = plainText(value);
  if (!raw) return null;
  const href = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  try {
    const url = new URL(href);
    if (!["http:", "https:"].includes(url.protocol)) return null;
    return url.toString();
  } catch {
    return null;
  }
}

function phoneHref(value: string | null | undefined): string | null {
  const raw = plainText(value).replace(/[^\d+]/g, "");
  return raw.length >= 6 ? `tel:${raw}` : null;
}

function emailHref(value: string | null | undefined): string | null {
  const raw = plainText(value).replace(/\s+/g, "");
  if (!/^[^@]+@[^@]+\.[^@]+$/.test(raw)) return null;
  return `mailto:${raw}`;
}

function imageHref(value: string | null | undefined): string | null {
  const raw = plainText(value);
  if (!raw) return null;
  // Le foto articolo arrivano dall'edge come data URI base64 (così il PDF è
  // self-contained anche nel download browser): vanno accettate, non scartate.
  if (raw.startsWith("data:image/")) return raw;
  // Public artwork bundled with this site is valid in local previews too.
  if (/^\/(?:module-art|cover-stock|pdf-stock|templates\/fotovoltaico\/products)\/[a-zA-Z0-9_./-]+$/.test(raw) && !raw.includes("..")) return raw;
  try {
    const url = new URL(raw);
    if (!["http:", "https:"].includes(url.protocol)) return null;
    return url.toString();
  } catch {
    return null;
  }
}

function renderPdfActionBar(d: FvPdfTemplateData): string {
  const contatti = [
    d.azienda.phone && phoneHref(d.azienda.phone)
      ? `<a href="${escHtml(phoneHref(d.azienda.phone)!)}">${escHtml(d.azienda.phone)}</a>`
      : "",
    d.azienda.email && emailHref(d.azienda.email)
      ? `<a href="${escHtml(emailHref(d.azienda.email)!)}">Email</a>`
      : "",
    d.azienda.website && websiteHref(d.azienda.website)
      ? `<a href="${escHtml(websiteHref(d.azienda.website)!)}" target="_blank" rel="noopener">Sito</a>`
      : "",
  ].filter(Boolean).join("");
  const cliente = nomeCommittenti(d.cliente);
  return `<div class="pdf-action-bar" role="region" aria-label="Azioni preventivo fotovoltaico">
    <div class="pdf-action-meta">
      <strong>${escHtml(d.progetto.numero)} · ${escHtml(cliente || d.progetto.titolo)}</strong>
      <span>${escHtml(d.azienda.name)} · ${d.simulazione_azienda?"simulazione non impegnativa":`valido ${d.progetto.valido_giorni} giorni`} · apri la stampa per salvare il PDF definitivo</span>
    </div>
    <div class="pdf-action-links">
      ${contatti}
      <button type="button" onclick="if(document.querySelector('[data-fv-google-pdf]:not([data-fv-google-ready])')){alert('Apri il preventivo dall’app e attendi il caricamento della mappa Google prima di stampare.')}else{window.print()}">Stampa / Salva PDF</button>
    </div>
  </div>`;
}

function roofSourceLabel(source: string | null | undefined, qualita?: string | null): string {
  switch (source) {
    case "solar_api":
      return "Google Solar API";
    case "pvgis":
      return fontePvgis(qualita);
    case "manuale":
      return "dato manuale";
    default:
      return "stima tecnica";
  }
}

function roofQualityLabel(quality: string | null | undefined): string {
  switch (quality) {
    case "high":
      return "alta";
    case "medium":
      return "media";
    case "low":
      return "bassa";
    case "manual":
      return "manuale";
    case "mock":
      return "stimata";
    default:
      return "non indicata";
  }
}

function hasEstimatedRoofData(d: FvPdfTemplateData): boolean {
  const quality = String(d.progetto.qualita_dati_tetto ?? "").toLowerCase();
  return Boolean(d.progetto.tetto_mock) || ["mock", "estimated", "stimata", "stimato"].includes(quality);
}

function renderRoofSourcePanel(d: FvPdfTemplateData): string {
  const source = roofSourceLabel(d.progetto.fonte_dati_tetto, d.progetto.qualita_dati_tetto);
  const quality = roofQualityLabel(d.progetto.qualita_dati_tetto);
  // Con PVGIS non c'è un'immagine del tetto né una qualità del rilievo: prima le due
  // caselle dicevano «non indicata», in 14 preventivi su 38. Si scrive cosa c'è.
  const pvgis = d.progetto.fonte_dati_tetto === "pvgis";
  const celle: Array<[string, string]> = [["Fonte dati tetto", source]];
  if (pvgis) celle.push(["Dati usati", "irraggiamento medio della tua zona"]);
  else if (quality !== "non indicata") celle.push(["Qualità dati", quality]);
  if (d.progetto.imagery_date) celle.push(["Immagine satellitare", fmtData(d.progetto.imagery_date)]);
  else if (d.progetto.inclinazione_tetto) celle.push(["Inclinazione del tetto", `${fmtNum(d.progetto.inclinazione_tetto)}°`]);
  const warning = hasEstimatedRoofData(d)
    ? `<div class="callout callout-tip">
        <span class="callout-icon">!</span>
        <div><strong>Dati tetto stimati.</strong> La produzione è una stima commerciale: confermare con sopralluogo tecnico, verifica ombre e misure reali prima dell'ordine.</div>
      </div>`
    : "";
  return `<div class="source-grid">
    ${celle.map(([etichetta, valore]) => `<div class="source-cell"><div class="source-label">${escHtml(etichetta)}</div><div class="source-value">${escHtml(valore)}</div></div>`).join("")}
  </div>${warning}`;
}

function renderServiziInclusi(d: FvPdfTemplateData): string {
  const servizi = (d.servizi ?? [])
    .filter((s) => plainText(s.descrizione).length > 0)
    .slice(0, 4);
  if (servizi.length === 0) return "";
  // Col prezzo a corpo, col kit o con uno sconto le cifre delle singole voci
  // non sommano al totale: si elencano come incluse, senza importo. Negli altri
  // casi l'importo è imponibile, e lo si dice.
  const mostraPrezzi = !d.costi.prezzo_a_corpo && !d.costi.sconto_applicato;
  return `<h3 style="font-size:11pt;color:#1E3A5F;margin:4mm 0 2mm;">Servizi inclusi nella proposta</h3>
    <div class="service-list">
      ${servizi.map((s) => {
        const descrizione = plainText(s.descrizione);
        const note = plainText(s.note_operative);
        const qty = Number(s.quantita ?? 1);
        const price = Number(s.prezzo_vendita ?? 0);
        const meta = [
          Number.isFinite(qty) && qty > 0 && qty !== 1 ? `Quantità ${qty.toLocaleString("it-IT")}` : null,
          note || null,
          mostraPrezzi && Number.isFinite(price) && price > 0 ? `${fmtEur(price * qty, 2)} + IVA` : null,
        ].filter(Boolean).join(" · ");
        return `<div class="service-item">
          <div class="service-title">${escHtml(descrizione)}</div>
          ${meta ? `<div class="service-meta">${escHtml(meta)}</div>` : ""}
        </div>`;
      }).join("")}
    </div>`;
}

const FV_PRODUCT_CATEGORY_LABELS: Record<string, string> = {
  pannello: "Pannelli fotovoltaici",
  inverter: "Inverter",
  accumulo: "Batteria di accumulo",
  wallbox: "Wallbox",
  ottimizzatore: "Ottimizzatori",
  struttura: "Strutture e fissaggi",
};

function productIconType(categoria: string): "pannello" | "inverter" | "accumulo" {
  if (categoria === "inverter") return "inverter";
  if (categoria === "accumulo" || categoria === "wallbox") return "accumulo";
  return "pannello";
}

type FvListinoMacroPdf = NonNullable<NonNullable<FvPdfTemplateData["template"]>["listino_macrocategorie_fv"]>[number];

function inferFvCategoryFromText(value: string | null | undefined): string {
  const text = plainText(value).toLowerCase();
  if (/pannell|modul|fotovolta/.test(text)) return "pannello";
  if (/inverter/.test(text)) return "inverter";
  if (/accumul|batter/.test(text)) return "accumulo";
  if (/wallbox|ricaric/.test(text)) return "wallbox";
  if (/ottimizz/.test(text)) return "ottimizzatore";
  if (/struttur|fissagg/.test(text)) return "struttura";
  return "";
}

function productCategoryMedia(
  d: FvPdfTemplateData,
  categoria: string,
): { label: string; description: string; imageUrl: string | null } {
  const macro = (d.template?.listino_macrocategorie_fv ?? []).find(
    (item) => inferFvCategoryFromText(item.nome) === categoria,
  );
  return {
    label: plainText(macro?.nome) || FV_PRODUCT_CATEGORY_LABELS[categoria] || categoria,
    description: plainText(macro?.descrizione_estesa) || plainText(macro?.descrizione),
    imageUrl: imageHref(macro?.immagine_url),
  };
}

function dedicatedMacroPages(d: FvPdfTemplateData): Array<FvListinoMacroPdf & { categoria: string }> {
  const categoriesInProject = new Set(d.componenti.map((c) => c.categoria));
  return (d.template?.listino_macrocategorie_fv ?? [])
    .map((macro) => ({
      ...macro,
      categoria: inferFvCategoryFromText(macro.nome),
    }))
    .filter((macro) =>
      Boolean(macro.mostra_pagina_dedicata_pdf) &&
      categoriesInProject.has(macro.categoria) &&
      (
        plainText(macro.nome).length > 0 ||
        plainText(macro.descrizione_estesa).length > 0 ||
        plainText(macro.descrizione).length > 0 ||
        Boolean(imageHref(macro.immagine_url))
      ),
    );
}

function cssColor(value: string | null | undefined, fallback: string): string {
  const raw = plainText(value);
  if (/^#[0-9a-f]{3,8}$/i.test(raw)) return raw;
  if (/^(white|black|transparent)$/i.test(raw)) return raw.toLowerCase();
  return fallback;
}

function clampPct(value: number | null | undefined, fallback: number): number {
  const parsed = Number(value ?? fallback);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(100, Math.max(0, parsed));
}

function coverText(value: string | null | undefined, fallback: string): string {
  const text = String(value ?? "").split(/\r?\n/).map(line => plainText(line)).join("\n").trim();
  return text || fallback;
}

function renderCoverLines(value: string): string {
  return escHtml(value).replace(/\n/g, "<br/>");
}

/**
 * Indirizzo, CAP, comune e provincia, senza ripetere quello che l'indirizzo già
 * contiene: dalla ricerca dell'indirizzo arriva «Via Roma, 12, 20121 Milano MI,
 * Italia», e il PDF aggiungeva di nuovo «20121 Milano, (MI)».
 */
/** La veste propria dell'azienda, se ne ha una: logo di copertina più grande e carattere del piè (09/11/2026). */
function cssVesteAzienda(companyId: string | null | undefined): string {
  const v = personalizzazioneDocumento(companyId);
  if (!v.piedeFont) return "";
  return `
@font-face { font-family: '${v.piedeFont}'; src: url('${urlFontPiede()}') format('truetype'); }
.cover-brand .logo-img { width: auto; height: ${v.logoCopertinaAltezza}pt; max-width: ${v.logoCopertinaLarghezzaMax}pt; border-radius: 2px; background: #fff; padding: 6px; }
.page-footer.societario, .page-footer.societario .pnum { font-family: '${v.piedeFont}', 'Times New Roman', serif; color: ${v.piedeColore}; }
${cssPiedeProprio(v)}`;
}

/** Il piè proprio: senza filetto, il titolo più grande, ogni riga su una riga sola (spazi tenuti), più spazio sotto il contenuto. */
function cssPiedeProprio(v: ReturnType<typeof personalizzazioneDocumento>): string {
  // Larghezza utile del piè: 210 mm meno 16 per lato.
  const m = misurePiede(v, ((210 - 32) * 72) / 25.4);
  if (!m) return "";
  return `.page-footer.societario.proprio { border-top: 0; padding: 0 16mm ${m.cimaPaginaDalFondo - m.corpoPagina * 1.2}pt; font-weight: 400; }
.page-footer.societario.proprio .titolo { font-size: ${m.corpoTitolo}pt; line-height: 1.15; white-space: pre; }
.page-footer.societario.proprio .riga { font-size: ${m.corpo}pt; line-height: 1.3; white-space: pre; }
.page-footer.societario.proprio .pnum { font-size: ${m.corpoPagina}pt; line-height: 1.2; font-weight: 400; margin-top: 1pt; }
.page:has(.page-footer.societario.proprio) .content { padding-bottom: ${Math.ceil(m.ingombro + 8)}pt; }
`;
}

export function indirizzoCompleto(c: FvPdfTemplateData["cliente"]): string {
  const via = plainText(c.indirizzo).replace(/,?\s*Italia\s*$/i, "").trim();
  const comune = plainText(c.comune);
  const giaDentro = Boolean(comune) && via.toLowerCase().includes(comune.toLowerCase());
  return [
    via || null,
    giaDentro ? null : c.cap && comune ? `${c.cap} ${comune}` : comune || null,
    giaDentro || !c.provincia ? null : `(${c.provincia})`,
  ].filter(Boolean).join(", ").replace(/, \(/g, " (");
}

function nomeCommittenti(cliente: FvPdfTemplateData["cliente"]): string {
  return [`${cliente.nome} ${cliente.cognome}`.trim(), cliente.cointestatario?.trim()]
    .filter(Boolean).join(" e ");
}

function renderCoverSubtitle(d: FvPdfTemplateData, fallback: string): string {
  const template = plainText(d.template?.pdf_cover_subhero_template);
  const staticText = plainText(d.template?.pdf_cover_subhero);
  let value = template || staticText || fallback;
  const replacements: Record<string, string> = {
    cliente_nome: nomeCommittenti(d.cliente),
    potenza_kwp: `${fmtNum(d.progetto.potenza_kwp, 1)} kWp`,
    accumulo_kwh: d.progetto.has_accumulo ? `${fmtNum(d.progetto.capacita_accumulo_kwh, 1)} kWh` : "senza accumulo",
    indirizzo: plainText(d.cliente.indirizzo).replace(/,?\s*Italia\s*$/i, "").trim(),
    comune: d.cliente.comune ?? "",
    numero_pannelli: String(d.progetto.numero_pannelli),
  };
  // L'indirizzo è facoltativo: senza, «… per {indirizzo}.» finirebbe con un «per» appeso.
  for (const luogo of ["indirizzo", "comune"]) {
    if (!replacements[luogo]) value = value.replace(new RegExp(`[\\s,·–-]*(?:(?<![\\p{L}])(?:per|in|a|presso|di)\\s+)?\\{${luogo}\\}`, "giu"), "");
  }
  // «{potenza_kwp} {accumulo_kwh}» (il testo di serie dell'editor) usciva «6,0 kWp 5,0 kWh»:
  // la batteria si dice, a meno che il testo non la nomini già («accumulo da {accumulo_kwh}»).
  return value.replace(/\{([a-z_]+)\}/gi, (_match, key: string, pos: number) => {
    if (key === "accumulo_kwh" && d.progetto.has_accumulo && !/accumulo(\s+da)?\s*$/i.test(value.slice(0, pos))) {
      return `con accumulo da ${replacements.accumulo_kwh}`;
    }
    return replacements[key] ?? "";
  });
}

// ─── Pagine ────────────────────────────────────────────────────────────────

function pageCover(d: FvPdfTemplateData): string {
  const cliente = nomeCommittenti(d.cliente);
  const indirizzoCliente = indirizzoCompleto(d.cliente);
  const tipologia = d.cliente.tipologia_immobile ?? "Abitazione";
  const defaultSubtitle = `Impianto fotovoltaico ${fmtNum(d.progetto.potenza_kwp, 1)} kWp${d.progetto.has_accumulo ? ` con accumulo ${fmtNum(d.progetto.capacita_accumulo_kwh, 1)} kWh` : ""}${d.cliente.indirizzo ? `\nper ${d.cliente.indirizzo}.` : ""}`;
  const eyebrow = coverText(d.template?.pdf_cover_eyebrow, "La tua proposta personalizzata");
  const hero = coverText(d.template?.pdf_cover_hero, "Il sole\ndiventa tuo.");
  const subtitle = renderCoverSubtitle(d, defaultSubtitle);
  const bgColor = cssColor(d.template?.pdf_cover_bg_color, "#0F2542");
  const textColor = cssColor(d.template?.pdf_cover_text_color, "#FFFFFF");
  const imageUrl = imageHref(d.template?.pdf_cover_image_url);
  const logoUrl = imageHref(d.template?.logo_url);
  const overlayOpacity = clampPct(d.template?.pdf_cover_overlay_opacity, imageUrl ? 62 : 0) / 100;
  const align = d.template?.pdf_cover_text_align === "center" ? "center" : "left";
  const logoPosition = plainText(d.template?.pdf_cover_logo_position) || "top_left";
  const brandJustify = logoPosition === "top_right" ? "flex-end" : logoPosition === "top_center" ? "center" : "flex-start";
  const showBrand = logoPosition !== "hidden";
  const showClientCard = d.template?.pdf_cover_show_client_card !== false;
  // ─── Parità layout cover con l'editor: posizione verticale, overlay style,
  // il toggle "Mostra" la accende/spegne (classe .cover--flat). Lo stile decoro
  // (anelli/linea…) NON si applica al PDF FV per scelta — vedi memoria
  // project_cover_template_system.
  const showDecoration = d.template?.pdf_cover_show_decoration !== false;
  const overlayStyle = plainText(d.template?.pdf_cover_overlay_style) || "flat";
  const textVertical = plainText(d.template?.pdf_cover_text_vertical) || "bottom";
  const clampSize = (v: unknown, lo: number, hi: number, def: number) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : def;
  };
  const industrialCover = !!modelloAzienda(d.template) && copertinaIndustrialeAttiva(d.template?.pdf_blocchi);
  const titleSize = clampSize(d.template?.pdf_cover_title_size, 28, industrialCover ? 44 : 64, industrialCover ? 40 : 46);
  const subtitleSize = clampSize(d.template?.pdf_cover_subtitle_size, 10, 18, 16);
  const eyebrowSize = clampSize(d.template?.pdf_cover_eyebrow_size, 8, 14, 10);
  const overlayBg = overlayStyle === "gradient"
    ? `linear-gradient(to bottom, rgba(15,37,66,${(overlayOpacity * (isFvLocalIntervention(d.template) ? 0.7 : 0.15)).toFixed(2)}) 0%, rgba(15,37,66,${(overlayOpacity * 0.55).toFixed(2)}) 55%, rgba(15,37,66,${overlayOpacity.toFixed(2)}) 100%)`
    : overlayStyle === "gradient_diag"
      ? `linear-gradient(135deg, rgba(15,37,66,${(overlayOpacity * 0.2).toFixed(2)}) 0%, rgba(15,37,66,${overlayOpacity.toFixed(2)}) 100%)`
      : overlayStyle === "vignette"
        ? `radial-gradient(ellipse at center, rgba(15,37,66,${(overlayOpacity * 0.1).toFixed(2)}) 0%, rgba(15,37,66,${(overlayOpacity * 0.5).toFixed(2)}) 70%, rgba(15,37,66,${(overlayOpacity * 0.95).toFixed(2)}) 100%)`
        : `rgba(15,37,66,${overlayOpacity.toFixed(2)})`;
  const mainMargin = textVertical === "top"
    ? "margin-top:0;margin-bottom:auto;"
    : textVertical === "center"
      ? "margin-top:auto;margin-bottom:auto;"
      : "margin-top:auto;margin-bottom:0;";
  const brandMb = textVertical === "bottom" ? "auto" : "0";
  // Col logo il nome dell'azienda non si ripete accanto (il logo lo porta già: richiesta di Renova,
  // 05/10/2026, per tutti i PDF): resta solo quando al posto del logo c'è l'icona. Lo slogan, se
  // l'azienda l'ha scritto, resta.
  const nomeAccantoAlLogo = logoUrl ? "" : `<div class="name">${escHtml(d.azienda.name)}</div>`;
  const sloganAccantoAlLogo = d.azienda.tagline ? `<div class="tagline">${escHtml(d.azienda.tagline)}</div>` : "";

  if(industrialCover){
    return coverIndustrialeFv(d,{cliente,indirizzo:indirizzoCliente,tipologia,eyebrow,hero,subtitle,bgColor,textColor,imageUrl,logoUrl,showBrand,brandJustify,align,showClientCard,titleSize,subtitleSize,eyebrowSize,fotoIllustrativa:eFotoDiSerie(d.template?.pdf_cover_image_url)||(d.template?.pdf_blocchi?.copertina_industriale as {foto_illustrativa?:boolean})?.foto_illustrativa===true});
  }

  return `<div class="page"><div class="cover${showDecoration ? "" : " cover--flat"}" style="background:${escHtml(bgColor)};color:${escHtml(textColor)};">
    ${imageUrl ? `<img class="cover-bg-img" src="${escHtml(imageUrl)}" alt="Copertina fotovoltaico"/>` : ""}
    ${imageUrl ? `<div class="cover-overlay" style="background:${overlayBg};"></div>` : ""}
    <div class="cover-content" style="color:${escHtml(textColor)};text-align:${align};align-items:${align === "center" ? "center" : "stretch"};">
    ${showBrand ? `<div class="cover-brand" style="justify-content:${brandJustify};width:100%;margin-bottom:${brandMb};">
      ${logoUrl ? `<img class="logo-img" src="${escHtml(logoUrl)}" alt="${escHtml(d.azienda.name)}"/>` : `<div class="icon">☀</div>`}
      ${nomeAccantoAlLogo || sloganAccantoAlLogo ? `<div>${nomeAccantoAlLogo}${sloganAccantoAlLogo}</div>` : ""}
    </div>` : `<div style="margin-bottom:${brandMb};"></div>`}
    <div class="cover-main" style="max-width:${align === "center" ? "150mm" : "165mm"};${mainMargin}">
      <div class="cover-eyebrow" style="font-size:${eyebrowSize}pt;">${escHtml(eyebrow)}</div>
      <h1 style="color:${escHtml(textColor)};font-size:${titleSize}pt;">${renderCoverLines(hero)}</h1>
      <div class="subtitle" style="max-width:${align === "center" ? "100%" : "75%"};font-size:${subtitleSize}pt;">${renderCoverLines(subtitle)}</div>
    </div>
    ${showClientCard ? `<div class="cover-client">
      <div class="client-label">Preparato per</div>
      <div class="client-name">${escHtml(cliente)}</div>
      <div class="client-meta">${[indirizzoCliente, tipologia].filter(Boolean).map(escHtml).join(" · ")}</div>
    </div>` : ""}
    <div class="cover-footer">
      <div class="doc-meta">Preventivo <strong>${escHtml(d.progetto.numero)}</strong><br/>${escHtml(fmtData(d.progetto.creato_il))} · ${d.simulazione_azienda?"Simulazione non impegnativa":`valido ${d.progetto.valido_giorni} giorni`}</div>
    </div>
  </div></div></div>`;
}

function propostaConCanoniAzienda(d:FvPdfTemplateData){return d.economia_azienda?.input.parametri.modo==="noleggio"||d.economia_azienda?.input.parametri.modo==="leasing";}

function gruppiInclusi(d: FvPdfTemplateData): string[][] {
  const inclusi: string[] = [];
  const pannello = d.componenti.find((c) => c.categoria === "pannello");
  const inverter = d.componenti.find((c) => c.categoria === "inverter");
  const accumulo = d.componenti.find((c) => c.categoria === "accumulo");
  // Solo quello che c'è nel preventivo: componenti e servizi scelti. Prima si
  // aggiungevano garanzie di 25 e 10 anni, «3 giornate» di posa, pratiche e app
  // di monitoraggio anche a chi non le offriva.
  const nomeProdotto = (c: { marca?: string | null; modello?: string | null }) =>
    [...new Set([c.marca, c.modello].filter(Boolean))].join(" ");
  const conGaranzia = (testo: string, anni: number | null | undefined) =>
    anni && anni > 0 ? `${testo} · garanzia ${anni} anni` : testo;
  if (pannello) inclusi.push(conGaranzia([`${pannello.quantita} pannelli`, nomeProdotto(pannello)].filter(Boolean).join(" "), pannello.garanzia_anni));
  if (inverter) inclusi.push(conGaranzia([inverter.quantita > 1 ? `${inverter.quantita} × Inverter` : "Inverter", nomeProdotto(inverter)].filter(Boolean).join(" "), inverter.garanzia_anni));
  if (accumulo) inclusi.push(conGaranzia(`${[accumulo.quantita > 1 ? `${accumulo.quantita} × Accumulo` : "Accumulo", nomeProdotto(accumulo)].filter(Boolean).join(" ")} (${accumulo.quantita > 1 ? `${fmtNum(accumulo.capacita_kwh ?? d.progetto.capacita_accumulo_kwh / accumulo.quantita, 1)} kWh ciascuno` : `${fmtNum(accumulo.capacita_kwh ?? d.progetto.capacita_accumulo_kwh, 1)} kWh`})`, accumulo.garanzia_anni));
  for (const c of d.componenti) {
    if (c === pannello || c === inverter || c === accumulo) continue;
    const testo = plainText(c.descrizione) || nomeProdotto(c);
    const breve = c.categoria==="altro" && testo.length>100 ? testo.split(" — ")[0] : testo;
    if (breve) inclusi.push(unitaFv(c.unita)==="m" ? `${c.quantita.toLocaleString("it-IT")} m · ${breve}` : c.quantita>1 ? `${fmtNum(c.quantita)} × ${breve}` : breve);
  }
  for (const s of d.servizi ?? []) {
    const testo = plainText(s.descrizione);
    if (testo) inclusi.push(s.note_operative?.startsWith("Unità di misura: ") ? `${Number(s.quantita??1).toLocaleString("it-IT")} ${s.note_operative.split(": ")[1]} · ${testo}` : testo);
  }
  // Riserviamo spazio al prezzo e alle condizioni nella pagina principale.
  const gruppi: string[][] = [[]];
  let peso = 0;
  for (const voce of inclusi) {
    const righe = 1 + Math.ceil(voce.length / 72);
    if (peso + righe > (gruppi.length === 1 ? 10 : 30)) {
      gruppi.push([]);
      peso = 0;
    }
    gruppi[gruppi.length - 1].push(voce);
    peso += righe;
  }
  return gruppi;
}

function pageInvestimento(d: FvPdfTemplateData, pageN: number, total: number, inclusi: string[], parte: number, pagine: number): string {
  const valoreProposta = safeRichText(d.template?.valore_proposta_html);
  const lista = `<ul class="bullets" style="margin-bottom:3mm;overflow-wrap:anywhere">
    ${inclusi.map(i => `<li>${escHtml(i)}</li>`).join("")}
  </ul>`;
  if (parte > 0) return `<div class="page">
    ${header(d)}
    <div class="content">
      <div class="eyebrow">L’investimento · ${parte + 1} / ${pagine}</div>
      <h1 class="page-title">Forniture e servizi inclusi</h1>
      <p class="page-subtitle">Queste voci sono già comprese nell’importo della proposta.</p>
      ${lista}
    </div>
    ${footer(d, pageN, total)}
  </div>`;

  return `<div class="page">
    ${header(d)}
    <div class="content">
      <div class="eyebrow">L'investimento</div>
      <h1 class="page-title">${isFvLocalIntervention(d.template) ? "La tua proposta,<br/>voce per voce." : propostaConCanoniAzienda(d)?"La fornitura,<br/>base del canone.":modelloAzienda(d.template)?"Il valore<br/>della fornitura.":"Il tuo impianto,<br/>tutto compreso."}</h1>
      <p class="page-subtitle">${isFvLocalIntervention(d.template) ? "Il prezzo delle sole componenti e attività elencate. Eventuali servizi aggiuntivi si concordano separatamente." : d.economia_azienda?"Il valore del bene e la fornitura. Canoni, rate e ipotesi sono descritti nel prospetto economico aziendale.":"Il prezzo, cosa comprende e quanto recuperi con la detrazione."}</p>
      ${valoreProposta ? `<div class="callout callout-info">
        <span class="callout-icon">i</span>
        <div><strong>Perché questa proposta è costruita su misura</strong><div class="rich-text">${valoreProposta}</div></div>
      </div>` : ""}
      <div class="invest-hero">
        <div class="label">${isFvLocalIntervention(d.template) ? "Importo della proposta" : propostaConCanoniAzienda(d)?"Valore della fornitura · riferimento per i canoni":modelloAzienda(d.template)?"Valore della fornitura":"Prezzo chiavi in mano"}</div>
        <div class="price">${fmtEur(d.costi.prezzo_vendita_iva_inclusa, 2)}</div>
        <div class="desc">IVA ${d.costi.iva_perc}% inclusa${inclusi.length > 0 ? " · componenti e servizi elencati qui sotto." : "."}</div>
      </div>
      ${inclusi.length > 0 ? `<h3 style="font-size:12pt;color:#1E3A5F;margin-bottom:2mm;">Cosa è incluso</h3>
      ${lista}` : ""}
      ${pagine > 1 ? "<p>Il dettaglio delle voci incluse prosegue nella pagina seguente.</p>" : ""}
      ${d.foto_di_serie?.impianto ? fasciaImmagineFv(d.foto_di_serie.impianto,"center",false,true) : ""}
      ${d.costi.detrazione_eur > 0 ? `<div class="callout callout-success">
        <span class="callout-icon">✓</span>
        <div><strong>Beneficio fiscale ipotizzato ${d.costi.detrazione_perc}% — ${fmtEur(d.costi.detrazione_eur, 2)} in 10 anni.</strong>
        Costo netto al pieno utilizzo del beneficio: <strong>${fmtEur(d.costi.costo_netto_dopo_detrazione, 2)}</strong>.
        Requisiti, condizioni e capienza fiscale da verificare sul caso concreto.</div>
      </div>` : ""}
      ${(() => {
        const mp = d.modalita_pagamento;
        if (!mp) return "";
        const tot = d.costi.prezzo_vendita_iva_inclusa;
        const h3 = `<h3 style="font-size:12pt;color:#1E3A5F;margin:4mm 0 2mm;">Modalità di pagamento</h3>`;
        const noteP = mp.note ? `<p style="font-size:9.5pt;color:#64748B;margin-top:2mm;">${escHtml(mp.note)}</p>` : "";

        // ── Finanziato: anticipo + resto a rate ──
        if (mp.tipo === "finanziato") {
          const r2 = (l: string, v: string, hl = false) => `<tr style="border-bottom:1px solid #F1F5F9;">
            <td style="padding:1.8mm 0;color:${hl ? "#C2410C" : "#1E293B"};font-weight:${hl ? 700 : 400};">${l}</td>
            <td style="padding:1.8mm 0;text-align:right;font-weight:${hl ? 700 : 600};color:${hl ? "#C2410C" : "#1E3A5F"};">${v}</td></tr>`;
          return `${h3}
          <table style="width:100%;border-collapse:collapse;font-size:10pt;">
            <tbody>
              ${mp.anticipo_eur > 0 ? r2(`Anticipo alla firma (${percentuale(mp.anticipo_pct)}%)`, fmtEur(mp.anticipo_eur, 2)) : r2("Anticipo alla firma", "Nessun anticipo")}
              ${r2(`Importo finanziato${mp.tasso_zero ? " · tasso zero" : ""}`, fmtEur(mp.finanziato_eur, 2))}
              ${r2(`Rata mensile · ${mp.durata_mesi} rate`, `${fmtRata(mp.rata_mensile)}/mese`, true)}
            </tbody>
            <tfoot><tr style="border-top:2px solid #1E3A5F;font-weight:700;">
              <td style="padding:1.8mm 0;color:#1E3A5F;">${isFvLocalIntervention(d.template) ? "Totale proposta" : "Totale chiavi in mano"}</td>
              <td style="padding:1.8mm 0;text-align:right;color:#1E3A5F;">${fmtEur(tot, 2)}</td>
            </tr></tfoot>
          </table>${noteP}`;
        }

        // ── Noleggio: zero anticipo, canone mensile ──
        if (mp.tipo === "noleggio") {
          const r2 = (l: string, v: string, hl = false) => `<tr style="border-bottom:1px solid #F1F5F9;">
            <td style="padding:1.8mm 0;color:${hl ? "#C2410C" : "#1E293B"};font-weight:${hl ? 700 : 400};">${l}</td>
            <td style="padding:1.8mm 0;text-align:right;font-weight:${hl ? 700 : 600};color:${hl ? "#C2410C" : "#1E3A5F"};">${v}</td></tr>`;
          return `${h3}
          <table style="width:100%;border-collapse:collapse;font-size:10pt;">
            <tbody>
              ${r2("Anticipo iniziale", "€ 0 · zero anticipo")}
              ${r2(`Canone mensile · ${mp.durata_mesi} mesi`, `${fmtRata(mp.canone_mensile)}/mese`, true)}
            </tbody>
          </table>${noteP}`;
        }

        // ── Diretto (cash): tranche acconto/SAL/saldo ──
        if (!mp.tranche.length) return "";
        const sumPct = mp.tranche.reduce((s, t) => s + (Number(t.pct) || 0), 0);
        const sumImp = mp.tranche.reduce((s, t) => s + (Number(t.importo_eur) || 0), 0);
        const th = "padding:1.5mm 0;color:#94A3B8;font-weight:600;font-size:9pt;text-transform:uppercase;letter-spacing:.04em;";
        const rows = mp.tranche.map((t) => `
          <tr style="border-bottom:1px solid #F1F5F9;">
            <td style="padding:1.8mm 0;color:#1E293B;">${escHtml(t.label)}</td>
            <td style="padding:1.8mm 0;text-align:center;color:#64748B;">${percentuale(t.pct)}%</td>
            <td style="padding:1.8mm 0;text-align:right;font-weight:600;color:#1E3A5F;">${fmtEur(t.importo_eur, 2)}</td>
          </tr>`).join("");
        return `${h3}
        <table style="width:100%;border-collapse:collapse;font-size:10pt;">
          <thead><tr style="border-bottom:1.5px solid #E2E8F0;text-align:left;">
            <th style="${th}text-align:left;">Fase</th>
            <th style="${th}text-align:center;">Quota</th>
            <th style="${th}text-align:right;">Importo</th>
          </tr></thead>
          <tbody>${rows}</tbody>
          <tfoot><tr style="border-top:2px solid #1E3A5F;font-weight:700;">
            <td style="padding:1.8mm 0;color:#1E3A5F;">${isFvLocalIntervention(d.template) ? "Totale proposta" : "Totale chiavi in mano"}</td>
            <td style="padding:1.8mm 0;text-align:center;color:#1E3A5F;">${percentuale(sumPct)}%</td>
            <td style="padding:1.8mm 0;text-align:right;color:#1E3A5F;">${fmtEur(sumImp, 2)}</td>
          </tr></tfoot>
        </table>${noteP}`;
      })()}
    </div>
    ${footer(d, pageN, total)}
  </div>`;
}

function pageAnteprima(d: FvPdfTemplateData, pageN: number, total: number): string {
  const np = d.progetto.numero_pannelli;
  const renderDisclaimer = plainText(d.template?.render_disclaimer);
  return `<div class="page">
    ${header(d)}
    <div class="content">
      <div class="eyebrow">Anteprima dell'impianto</div>
      <h1 class="page-title">La tua casa,<br/>con i pannelli.</h1>
      <p class="page-subtitle">Vista dall'alto del tuo tetto in ${escHtml(d.cliente.indirizzo)}. Disposizione indicativa dei ${np} pannelli sulla falda rilevata.</p>
      <div class="sat-grid">
        ${(() => {
          const mi = d.map_images;
          const s = 'style="width:100%;height:100%;object-fit:cover;display:block;"';
          const lp = d.progetto.layout_pannelli;
          return `
        <div class="sat-view">${mi?.close ? `<img src="${mi.close}" ${s} alt="Vista zenitale ravvicinata">` : (lp && lp.length ? svgVistaLayoutReale(lp) : svgVistaSatellitareMock("zenitale", np))}<div class="sat-label">Vista zenitale</div></div>
        <div class="sat-view">${mi?.medium ? `<img src="${mi.medium}" ${s} alt="Vista aerea">` : svgVistaSatellitareMock("nord", np)}<div class="sat-label">Vista aerea</div></div>
        <div class="sat-view">${mi?.overview ? `<img src="${mi.overview}" ${s} alt="Vista via">` : svgVistaSatellitareMock("3d", np)}<div class="sat-label">Vista via</div></div>
        <div class="sat-view">${mi?.wide ? `<img src="${mi.wide}" ${s} alt="Panoramica zona">` : svgVistaSatellitareMock("panoramica", np)}<div class="sat-label">Panoramica zona</div></div>
          `;
        })()}
      </div>
      <div class="callout callout-tip">
        <span class="callout-icon">★</span>
        <div><strong>Dimensionato sulla tua falda specifica.</strong>
        Numero moduli e potenza sono calcolati sull'esposizione${d.progetto.azimut ? ` ${escHtml(d.progetto.azimut)}` : ""} e sulla superficie del tuo tetto per massimizzare la produzione annuale. Il posizionamento definitivo dei pannelli viene definito nello studio di fattibilità tecnico successivo alla sottoscrizione.</div>
      </div>
      ${renderDisclaimer ? `<div class="callout callout-info">
        <span class="callout-icon">i</span>
        <div><strong>Nota anteprima impianto</strong>${escHtml(renderDisclaimer)}</div>
      </div>` : ""}
    </div>
    ${footer(d, pageN, total)}
  </div>`;
}

/** Il piano di posa: i moduli disegnati in scala sulla vista satellitare, con scala, nord e numeri. */
function pagePianoTetto(d: FvPdfTemplateData, pageN: number, total: number): string {
  const commerciale = leggiDisegnoCommerciale(d.progetto.layout_overlay);
  const tetto = commerciale && geometriaTettoDocumento(commerciale);
  if (tetto) return `<div class="page">
    ${header(d)}
    <div class="content"><div class="eyebrow">Il tuo tetto · disegno dalla mappa</div>
      <h1 class="page-title">Il tetto e i pannelli,<br/>come li hai disegnati.</h1>
      <p class="page-subtitle">${indirizzoCompleto(d.cliente) ? `${escHtml(indirizzoCompleto(d.cliente))} · ` : ""}${tetto.falde.length} ${tetto.falde.length === 1 ? "falda" : "falde"} · ${commerciale!.pannelli.length} moduli · ${fmtNum(d.progetto.potenza_kwp, 2)} kWp.</p>
      ${tavolaConFoto(d, commerciale!, svgTettoDocumento(tetto, "pianta"), "125mm")}
      <div style="display:flex;gap:5mm;font-size:9pt;color:#475569;margin:3mm 0"><span><b style="color:#182f43">■</b> Moduli</span><span><b style="color:#9aaeb9">■</b> Falde</span><span><b style="color:#c18643">■</b> Ostacoli inseriti</span></div>
      <div class="callout callout-info"><span class="callout-icon">i</span><div><strong>Il contorno salvato nel progetto.</strong>Posizione e orientamento delle falde provengono dal disegno sulla mappa. Le quote di questa vista sono in pianta. Misure e posa da confermare nel sopralluogo; questa tavola non costituisce un progetto tecnico dell’impianto.</div></div>
    </div>${footer(d, pageN, total)}</div>`;
  if (commerciale) return `<div class="page">
    ${header(d)}
    <div class="content"><div class="eyebrow">Il tuo impianto, in pianta</div>
      <h1 class="page-title">Disposizione proposta<br/>dei pannelli.</h1>
      <p class="page-subtitle">Schema del tetto${indirizzoCompleto(d.cliente) ? ` in ${escHtml(indirizzoCompleto(d.cliente))}` : ""}. ${commerciale.pannelli.length} moduli · ${fmtNum(d.progetto.potenza_kwp, 2)} kWp.</p>
      <style>.fv-commercial-plan{border:1px solid #DCE5EB;border-radius:12px;overflow:hidden;margin:4mm 0;height:150mm}.fv-commercial-plan svg{display:block;width:100%;height:100%!important}</style><div class="fv-commercial-plan">${svgDisegnoCommerciale(commerciale)}</div>
      <div class="callout callout-info"><span class="callout-icon">i</span><div><strong>Disposizione commerciale indicativa.</strong>Quantità collegate alla composizione della fornitura. Misure, posa e condizioni del tetto saranno confermate nel sopralluogo. Questa tavola non costituisce un progetto tecnico dell’impianto.</div></div>
    </div>${footer(d, pageN, total)}</div>`;
  const pt = d.piano_tetto!;
  const mpp = metriPerPunto(pt.latitudine);
  const disegno = disponiPannelli({ moduli: pt.moduli, piano: pt.piano, metriPerPuntoVista: mpp });
  const barraM = 5;
  const barraPx = barraM / mpp;
  const kwp = pt.kwp != null && pt.kwp > 0 ? `${fmtNum(pt.kwp, 1)} kWp` : null;
  const spec = (etichetta: string, valore: string) => `<div style="flex:1;min-width:30mm;padding:2.5mm 3mm;border:1px solid #E2E8F0;border-radius:8px;background:#F8FAFC;">
      <div style="font-size:7.5pt;text-transform:uppercase;letter-spacing:0.08em;color:#64748B;">${escHtml(etichetta)}</div>
      <div style="font-size:12pt;font-weight:700;color:#1E3A5F;margin-top:0.5mm;">${escHtml(valore)}</div></div>`;
  const specs = [
    spec("Moduli", `${pt.moduli}${kwp ? ` · ${kwp}` : ""}`),
    spec("Ingombro", `${metriTesto(disegno.larghezzaM)} × ${metriTesto(disegno.altezzaM)}`),
    spec("Superficie moduli", `${fmtNum(disegno.areaM2, 0)} m²`),
    ...(d.progetto.azimut ? [spec("Esposizione", `${d.progetto.azimut}${d.progetto.inclinazione_tetto != null ? ` · ${d.progetto.inclinazione_tetto}°` : ""}`)] : []),
  ].join("");
  return `<div class="page">
    ${header(d)}
    <div class="content">
      <div class="eyebrow">Piano di posa</div>
      <h1 class="page-title">Dove vanno<br/>i tuoi pannelli.</h1>
      <p class="page-subtitle">I ${pt.moduli} moduli disegnati in scala sulla vista dall'alto del tetto in ${escHtml(d.cliente.indirizzo)}.</p>
      <div style="position:relative;width:100%;border-radius:10px;overflow:hidden;border:1px solid #CBD5E1;margin:3mm 0;">
        <svg viewBox="0 0 ${PIANO_LARGHEZZA} ${PIANO_ALTEZZA}" style="display:block;width:100%;height:auto;" role="img" aria-label="Piano di posa dei pannelli sul tetto">
          <image href="${pt.img}" x="0" y="0" width="${PIANO_LARGHEZZA}" height="${PIANO_ALTEZZA}" preserveAspectRatio="xMidYMid slice"/>
          ${svgPannelli(disegno)}
          <g transform="translate(${PIANO_LARGHEZZA - 40} 36)"><circle r="17" fill="rgba(2,6,23,0.6)"/><path d="M0 -12 L5 5 L0 2 L-5 5 Z" fill="#fff"/><text y="-17" text-anchor="middle" font-size="9" font-weight="700" fill="#fff" font-family="Helvetica,Arial,sans-serif">N</text></g>
          <g transform="translate(16 ${PIANO_ALTEZZA - 18})"><rect x="-6" y="-12" width="${Math.round(barraPx + 40)}" height="24" rx="5" fill="rgba(2,6,23,0.6)"/><rect x="0" y="-2" width="${Math.round(barraPx)}" height="4" fill="#fff"/><text x="${Math.round(barraPx + 6)}" y="3" font-size="10" font-weight="700" fill="#fff" font-family="Helvetica,Arial,sans-serif">${barraM} m</text></g>
        </svg>
      </div>
      <div style="display:flex;gap:2.5mm;flex-wrap:wrap;margin:3mm 0;">${specs}</div>
      <div class="callout callout-info">
        <span class="callout-icon">i</span>
        <div><strong>Disposizione in scala, da confermare.</strong>
        Moduli da ${misureTesto(misureDelPiano(pt.piano))}${misureDelPiano(pt.piano).stimato ? ", misure stimate dalla potenza" : ""}. Il posizionamento definitivo, con ombre, ostacoli e distanze di sicurezza, si conferma nel sopralluogo e nello studio di fattibilità.</div>
      </div>
    </div>
    ${footer(d, pageN, total)}
  </div>`;
}

function quantePagineTetto(d: FvPdfTemplateData) {
  return visteTettoDocumento(d).length;
}

function visteTettoDocumento(d: FvPdfTemplateData): Array<{ tipo: "satellite" | "pianta" | "3d"; da: number }> {
  const piano = leggiDisegnoCommerciale(d.progetto.layout_overlay);
  const tetto = piano && geometriaTettoDocumento(piano);
  if (!piano) return [{ tipo: "pianta", da: 0 }];
  const v = vistePdfTetto(piano);
  return [
    ...(tetto && v.satellite ? [{ tipo: "satellite" as const, da: 0 }] : []),
    ...(v.pianta ? [{ tipo: "pianta" as const, da: 0 }] : []),
    ...(tetto && v.treD ? Array.from({length:Math.ceil(tetto.falde.length / 6)}, (_, i) => ({tipo:"3d" as const, da:i*6})) : []),
  ];
}

function corniceTetto(piano: NonNullable<ReturnType<typeof leggiDisegnoCommerciale>>, foto: SatelliteDocumentoFv, altezza: string) {
  return `<div style="height:${altezza};position:relative;border:1px solid #DCE5EB;border-radius:10px;overflow:hidden;margin:0" ${!foto.img ? `data-fv-google-pdf="${escHtml(encodeURIComponent(JSON.stringify({centro:foto.centro,zoom:foto.zoom,w:foto.w,h:foto.h})))}"` : ""}>
      ${foto.img ? svgSatelliteDocumento(piano,foto) : `<div data-fv-google-frame style="position:absolute;width:${foto.w}px;height:${foto.h}px;left:50%;top:50%;transform:translate(-50%,-50%)"><div data-fv-google-map style="position:absolute;inset:0;width:100%;height:100%"></div><div style="position:absolute;inset:0;pointer-events:none">${svgSatelliteDocumento(piano,foto)}</div></div><p data-fv-google-status style="position:absolute;left:4mm;top:4mm;right:4mm;padding:3mm;background:white;font-size:9pt">Apri questo documento dall’app per caricare la vista Google prima di stampare.</p>`}
    </div>`;
}

// Nei contratti FV il campo IVA indica l’aliquota, anche prima del calcolo economico.
export function contestoCondizioniFv(ctx: Parameters<typeof substituteMergeTags>[1], percentuale: number) {
  return {...ctx, preventivo: {...ctx.preventivo, iva: aliquotaContrattoFv(percentuale)}};
}
function aliquotaContrattoFv(percentuale:number) {
  return String(percentuale).replace(".",",") + "%";
}

function tavolaConFoto(d: FvPdfTemplateData, piano: NonNullable<ReturnType<typeof leggiDisegnoCommerciale>>, grafico: string, altezza: string) {
  const box = (h: string) => `<div style="border:1px solid #DCE5EB;border-radius:12px;overflow:hidden;height:${h}">${grafico}</div>`;
  const camera = vistePdfTetto(piano).satellite && inquadraturaSatellitePdf(piano);
  if (!camera) return `<div style="margin:3mm 0">${box(altezza)}</div>`;
  const foto: SatelliteDocumentoFv = d.satellite_tetto ?? {...camera, provider:"google"};
  const spazio = altezza === "96mm" && piano.falde.length <= 2 ? "84mm" : "64mm";
  return `<div style="display:grid;grid-template-columns:45fr 55fr;gap:3mm;margin:3mm 0;font-size:8pt;color:#475569">
    <div>Google Maps · posa sul tetto${corniceTetto(piano,foto,spazio)}</div>
    <div>Ricostruzione dalla mappa${box(spazio)}</div>
  </div>`;
}

function pageSatelliteTetto(d: FvPdfTemplateData, pageN: number, total: number) {
  const piano = leggiDisegnoCommerciale(d.progetto.layout_overlay)!;
  const foto: SatelliteDocumentoFv = d.satellite_tetto ?? { ...inquadraturaSatellitePdf(piano)!, provider: "google" };
  return `<div class="page">${header(d)}<div class="content">
    <div class="eyebrow">Il tuo tetto · vista satellitare</div><h1 class="page-title">I pannelli,<br/>sul tuo tetto.</h1>
    <p class="page-subtitle">${indirizzoCompleto(d.cliente) ? `${escHtml(indirizzoCompleto(d.cliente))} · ` : ""}${piano.pannelli.length} moduli · ${fmtNum(d.progetto.potenza_kwp,2)} kWp.</p>
    <div style="margin:3mm 0">${corniceTetto(piano,foto,"130mm")}</div>
    <p style="font-size:8pt;color:#64748b">${foto.solar ? `Foto Google Solar del ${escHtml(foto.solar.data)} · ${fmtNum(foto.solar.risoluzione*100,0)} cm/pixel. Source: Includes solar data from Google.` : "Vista satellitare Google Maps."} Contorni e pannelli nella posizione geografica salvata nel progetto.</p>
    <div class="callout callout-info"><span class="callout-icon">i</span><div><strong>La disposizione salvata sulla mappa.</strong>Foto e disegno condividono coordinate, orientamento e scala. Le immagini aeree possono essere precedenti allo stato attuale: misure, ostacoli e posa si confermano nel sopralluogo.</div></div>
  </div>${footer(d,pageN,total)}</div>`;
}

function pageTetto3D(d: FvPdfTemplateData, pageN: number, total: number, da: number): string {
  const piano = leggiDisegnoCommerciale(d.progetto.layout_overlay)!;
  const tetto = geometriaTettoDocumento(piano)!;
  return `<div class="page">${header(d)}<div class="content">
    <div class="eyebrow">Il tuo tetto · volume e misure</div>
    <h1 class="page-title">Le tue falde,<br/>anche in 3D.</h1>
    <p class="page-subtitle">Stessi contorni e stessi ${tetto.pannelli.length} pannelli del progetto. ${da ? `Dettaglio falde ${da + 1}–${Math.min(da + 6, tetto.falde.length)}.` : ""}</p>
      ${tavolaConFoto(d, piano, svgTettoDocumento(tetto, "3d", 0, !!piano.industriale || d.cliente.tipologia_immobile === "capannone", d.satellite_tetto, da), "96mm")}
      ${d.satellite_tetto?.solar ? '<p style="font-size:8pt;color:#475569">Google Maps · Source: Includes solar data from Google. Ortofoto sulle falde coperte. Facciate illustrative.</p>' : ''}
    <style>.fv-roof-table{width:100%;border-collapse:collapse;font-size:8pt;line-height:1.3;table-layout:fixed;margin:3mm 0}.fv-roof-table th,.fv-roof-table td{padding:2mm 1.5mm;text-align:left;border-bottom:1px solid #dce5eb;overflow-wrap:anywhere}.fv-roof-table th{color:#fff;font-size:7.5pt}.fv-roof-table th:first-child{width:29%}</style>
    ${tabellaFaldeDocumento(tetto, da)}
    <p style="font-size:8pt;line-height:1.4;color:#64748b">Superficie = area sulla falda inclinata. Azimut: nord 0°, est 90°, sud 180°. * Pendenza stimata, da verificare. Altezza alla gronda ${fmtNum(tetto.altezza, 1)} m${piano.schema3d ? ", inserita nel modello" : ", illustrativa"}. ${escHtml(statoMisureFv(piano).testo)}</p>
    <div class="callout callout-info" style="font-size:9pt"><span class="callout-icon">i</span><div><strong>Ricostruzione geometrica del tetto.</strong>La vista usa le falde tracciate e le pendenze indicate nel progetto; pareti e altezza sono illustrative. La superficie disponibile e la posa si confermano con il rilievo.</div></div>
  </div>${footer(d, pageN, total)}</div>`;
}

function pageBundleKit(d: FvPdfTemplateData, pageN: number, total: number): string {
  const b = d.bundle!;
  const kwp = b.fv_kwp ? `${fmtNum(b.fv_kwp, 1)} kWp` : null;
  const kwh = b.fv_accumulo_kwh ? `${fmtNum(b.fv_accumulo_kwh, 1)} kWh` : null;
  const chips = [kwp, kwh].filter(Boolean).map((v) => `<span class="spec-chip">${escHtml(v!)}</span>`).join("");
  const voceRows = (b.voci ?? [])
    .slice(0, 8)
    .map((v) => `<div style="display:flex;align-items:center;gap:3mm;padding:2mm 2.5mm;margin-bottom:1.5mm;border:1px solid #EEF2F7;border-radius:8px;font-size:9.5pt;background:#FCFDFE;">
      ${v.foto
        ? `<img src="${escHtml(v.foto)}" alt="" style="width:12mm;height:12mm;border-radius:6px;object-fit:contain;background:#F8FAFC;border:1px solid #E2E8F0;flex-shrink:0;padding:1mm;"/>`
        : `<div style="width:12mm;height:12mm;border-radius:6px;background:#F1F5F9;display:flex;align-items:center;justify-content:center;flex-shrink:0;color:#94A3B8;font-size:14px;">☀</div>`}
      <span style="flex:1;font-weight:600;color:#1E3A5F;">${escHtml(v.descrizione)}</span>
      <span style="color:#64748B;">× ${v.quantita} ${escHtml(unitaFv(v.unita))}</span>
    </div>`)
    .join("");
  return `<div class="page">
    ${header(d)}
    <div class="content">
      <div class="eyebrow">Il tuo kit</div>
      <h1 class="page-title">${escHtml(b.nome)}</h1>
      ${b.descrizione ? `<p class="page-subtitle">${escHtml(b.descrizione)}</p>` : ""}
      ${b.cover_b64 ? `<div style="width:100%;height:60mm;border-radius:10px;overflow:hidden;margin:4mm 0;background:linear-gradient(135deg,#F8FAFC 0%,#E2E8F0 100%);display:flex;align-items:center;justify-content:center;padding:4mm;">
        <img src="${escHtml(b.cover_b64)}" alt="Kit ${escHtml(b.nome)}" style="max-width:100%;max-height:100%;object-fit:contain;"/>
      </div>` : ""}
      ${chips ? `<div class="product-specs" style="margin:3mm 0;">${chips}</div>` : ""}
      ${voceRows ? `<div style="margin-top:4mm;"><p style="font-size:9pt;font-weight:700;text-transform:uppercase;letter-spacing:0.08em;color:#F97316;margin-bottom:2mm;">${b.voci?.some(v=>v.dettaglio?.startsWith("Stima da verificare"))?"Composizione stimata · da verificare":"Componenti inclusi"}</p>${voceRows}</div>` : ""}
    </div>
    ${footer(d, pageN, total)}
  </div>`;
}

/** Full intervention documents never silently drop components beyond the first four. */
function gruppiComponenti(d: FvPdfTemplateData): FvPdfTemplateData["componenti"][] {
  if (!isFvLocalIntervention(d.template)) return [d.componenti.filter(c => ["pannello", "inverter", "accumulo", "wallbox", "ottimizzatore", "struttura"].includes(c.categoria)).slice(0, 4)];
  const groups: FvPdfTemplateData["componenti"][] = [[]];
  let size = 0;
  for (const component of d.componenti) {
    const text = [component.modello, component.descrizione, component.articolo_descrizione_estesa].filter(Boolean).join(" ");
    const estimate = Math.max(50, 22 + Math.ceil(text.length / 58) * 3.8);
    if (groups[groups.length - 1].length && (size + estimate > 175 || groups[groups.length - 1].length >= 3)) { groups.push([]); size = 0; }
    groups[groups.length - 1].push(component); size += estimate;
  }
  return groups;
}

function pageComponenti(d: FvPdfTemplateData, pageN: number, total: number, componenti = gruppiComponenti(d)[0], parte = 0): string {
  const cards = componenti
    .map((c) => {
      const media = productCategoryMedia(d, c.categoria);
      const imageUrl = imageHref(c.image_url) ?? media.imageUrl;
      const icon = imageUrl
        ? `<img src="${escHtml(imageUrl)}" alt="${escHtml(media.label)}"/>`
        : isFvAccumulo(d.template) ? `<svg viewBox="0 0 240 280" xmlns="http://www.w3.org/2000/svg" aria-label="Schema illustrativo, non immagine del prodotto"><rect x="63" y="25" width="114" height="225" rx="10" fill="#FFFFFF" stroke="#1E3A5F" stroke-width="3"/><path d="M63 90h114M63 155h114M63 220h114" stroke="#CBD5E1" stroke-width="2"/><circle cx="120" cy="235" r="4" fill="#F97316"/></svg>` : svgProdottoIcona(productIconType(c.categoria));
      const chips: string[] = [];
      if (c.potenza_w) chips.push(`<span class="spec-chip">${c.potenza_w} Wp</span>`);
      if (c.capacita_kwh) chips.push(`<span class="spec-chip">${fmtNum(c.capacita_kwh, 1)} kWh</span>`);
      if (c.garanzia_anni) chips.push(`<span class="spec-chip green">${c.garanzia_anni} anni</span>`);
      const titolo = c.modello ?? c.descrizione;
      const articleDescription = plainText(c.articolo_descrizione_estesa);
      const description = articleDescription || media.description;
      return `<div class="product-card${isFvAccumulo(d.template) && componenti.length === 1 ? " featured" : ""}">
        <div class="product-img">${icon}</div>
        <div class="product-info">
          <div class="product-brand">${escHtml([media.label, c.marca].filter(Boolean).join(" · "))}</div>
          <h3>${escHtml(titolo)}${c.descrizione !== titolo ? ` — ${escHtml(c.descrizione)}` : ""}</h3>
          ${description ? `<p>${escHtml(description)}</p>` : ""}
          ${c.quantita > 1 ? `<p>Quantità: <strong>${c.quantita} ${escHtml(unitaFv(c.unita))}</strong></p>` : ""}
          ${chips.length > 0 ? `<div class="product-specs">${chips.join("")}</div>` : ""}
          ${isFvAccumulo(d.template) && !imageUrl ? `<p style="color:#64748B;font-size:9pt;">Schema illustrativo. Per identificare il prodotto fanno fede il modello e la scheda tecnica della fornitura.</p>` : ""}
        </div>
      </div>`;
    })
    .join("");

  return `<div class="page">
    ${header(d)}
    <div class="content">
      <div class="eyebrow">I componenti${parte ? ` · continua ${parte + 1}` : ""}</div>
      <h1 class="page-title">I componenti,<br/>uno per uno.</h1>
      <p class="page-subtitle">${isFvLocalIntervention(d.template) ? "I prodotti elencati nella proposta. Modelli, prestazioni e condizioni sono quelli delle schede confermate." : "Marca, modello e garanzia di ogni componente che installiamo sul tuo tetto."}</p>
      ${cards || "<p>Nessun componente configurato.</p>"}
      ${fasciaFotoPagina(d, "componenti", "center 45%", true)}
    </div>
    ${footer(d, pageN, total)}
  </div>`;
}

function gruppiSchedeProdotti(d:FvPdfTemplateData){
 const gruppi:FvPdfTemplateData["componenti"][]=[];let h=0;
 for(const c of d.componenti){
  const testo=[c.marca,c.modello,c.descrizione].filter(Boolean).join(" ");
  const estesa=plainText(c.articolo_descrizione_estesa).slice(0,320);
  const altezza=Math.max(52,28+Math.ceil(testo.length/42)*4+Math.ceil(estesa.length/65)*3.8)+4;
  if(!gruppi.length||h+altezza>178||gruppi.at(-1)!.length>=3){gruppi.push([]);h=0;}
  gruppi.at(-1)!.push(c);h+=altezza;
 }return gruppi;
}
function pageSchedeProdotti(d:FvPdfTemplateData,componenti:FvPdfTemplateData["componenti"],pageN:number,total:number,parte:number){
 const cards=componenti.map(c=>{
  const ruolo=spiegazioneComponenteCasa(c.categoria),media=productCategoryMedia(d,c.categoria),foto=imageHref(c.image_url),estesa=plainText(c.articolo_descrizione_estesa),testo=estesa.length>320?`${estesa.slice(0,317)}…`:estesa;
  const specifiche=[`Quantità ${fmtNum(c.quantita)}`,c.potenza_w?`${fmtNum(c.potenza_w)} Wp`:null,c.capacita_kwh?`${fmtNum(c.capacita_kwh,1)} kWh`:null,c.garanzia_anni?`Garanzia ${fmtNum(c.garanzia_anni)} anni`:null].filter(Boolean);
  return `<article class="fc-product"><div class="fc-product-media">${foto?`<img src="${escHtml(foto)}" alt="${escHtml(c.descrizione)}"/>`:svgProdottoIcona(productIconType(c.categoria)).replace(/<text\b[^>]*>[\s\S]*?<\/text>/g,"")}<small>${foto?(c.image_illustrativa?"Immagine illustrativa della categoria":"Immagine associata all’articolo"):"Schema illustrativo della categoria"}</small></div><div class="fc-product-copy"><div class="fc-kicker">${escHtml(media.label||c.categoria)}</div><h2>${escHtml([c.marca,c.modello].filter(v=>v&&v!=="—").join(" · ")||c.descrizione)}</h2>${c.descrizione!==c.modello?`<p>${escHtml(c.descrizione)}</p>`:""}${testo?`<p>${escHtml(testo)}</p>`:""}<div class="fc-product-purpose"><strong>${escHtml(ruolo.titolo)}</strong><p>${escHtml(ruolo.testo)}</p></div><div class="fc-specs">${specifiche.map(v=>`<span>${escHtml(v!)}</span>`).join("")}</div>${!c.garanzia_anni?'<p>Garanzia da confermare nella scheda prodotto.</p>':""}${imageHref(c.scheda_tecnica_url)?`<p><a href="${escHtml(imageHref(c.scheda_tecnica_url)!)}" style="color:#188569">Consulta la scheda tecnica</a></p>`:""}</div></article>`;
 }).join("");
 return `<div class="page">${header(d)}<div class="content">${STILE_CASA_EDITORIALE}<style>.fc .fc-product{min-height:52mm}.fc .fc-product-media img{height:36mm}.fc-product-purpose{padding-top:2mm;margin-top:2mm;border-top:1px solid #E4EBE5;font-size:8pt;color:#376B58}.fc-product-purpose p{font-size:7.5pt;line-height:1.35;margin:1mm 0}.fc-product-purpose strong{font-weight:650}</style><section class="fc"><div class="eyebrow">La tecnologia scelta${parte?` · continua ${parte+1}`:""}</div><h1>Ogni componente,<br/><em>una scelta riconoscibile.</em></h1><p class="fc-lead">I prodotti previsti, il loro ruolo e le dotazioni comprese nella proposta.</p>${cards}<p class="fc-note">Le immagini illustrative non identificano il prodotto fornito. Modello, caratteristiche e garanzie valgono come indicati nelle schede e nelle condizioni confermate. Le descrizioni estese sono presentate in sintesi.</p></section></div>${footer(d,pageN,total)}</div>`;
}

/**
 * «Composizione della fornitura»: la pagina tabellare (come serramenti e
 * ristrutturazioni) con foto del prodotto, categoria, descrizione, specifiche e
 * quantità, e il totale chiavi in mano in fondo. La FOTO è quella caricata sul
 * prodotto (image_url), diversa dalla scheda tecnica PDF da allegare. Se il
 * progetto usa un kit/bundle, le righe sono le voci del kit inserito.
 */
type RigaFornitura = { continua?:boolean; indice?:number; foto: string | null; cat: string; titolo: string; specs: string[]; unita:string; qta: number };

/** Le righe della tabella: le voci del kit se c'è, altrimenti i componenti del preventivo. */
function righeFornitura(d: FvPdfTemplateData): RigaFornitura[] {
  const kit = d.bundle && (d.bundle.voci ?? []).length > 0 ? d.bundle : null;
  return kit
    ? (kit.voci ?? []).map((v) => ({ foto: imageHref(v.foto) ?? null, cat: v.categoria?.trim() || kit.nome || "Kit", titolo: v.descrizione, specs: [plainText(v.dettaglio)].filter(t=>t && t!==v.descrizione), unita:unitaFv(v.unita), qta: v.quantita }))
    : d.componenti.map((c) => {
        const media = productCategoryMedia(d, c.categoria);
        const specs: string[] = [];
        if (c.potenza_w) specs.push(`${fmtNum(c.potenza_w, 0)} Wp`);
        if (c.capacita_kwh) specs.push(`${fmtNum(c.capacita_kwh, 1)} kWh`);
        if (c.garanzia_anni) specs.push(`Garanzia ${c.garanzia_anni} anni`);
        const estesa = plainText(c.articolo_descrizione_estesa) || media.description;
        if (estesa && estesa!==c.descrizione) specs.push(estesa);
        return {
          foto: imageHref(c.image_url) ?? media.imageUrl,
          cat: media.label || c.categoria,
          titolo: [c.marca, c.modello, c.descrizione !== c.modello ? c.descrizione : null].filter(Boolean).join(" ") || c.descrizione,
          specs,
          unita:unitaFv(c.unita), qta: c.quantita,
        };
      });
}

// La pagina A4 ha altezza fissa e quello che sborda si taglia (misurato in un browser vero): le righe
// della fornitura, stimate a 28,2 mm (foto 18 mm + 6 mm di margini + riserva per il piè), partono a 83,9 mm
// dall'alto e hanno posto fino al piè di pagina, a 283,9 mm; il totale chiavi in mano vuole altri ~26 mm.
// Con sei righe il totale entra, con sette no (usciva tagliato), da otto spariva anche l'ultima riga.
const FORNITURA_ALTEZZA_UTILE_MM = 198;
const FORNITURA_ALTEZZA_TOTALE_MM = 26;

/** Altezza stimata di una riga: quella di base, più una riga di testo (~4,7 mm il titolo, ~3,6 mm le specifiche) per ogni a capo. */
function altezzaRigaFornitura(r: RigaFornitura): number {
  const righeTitolo = Math.max(1, Math.ceil(r.titolo.length / 50));
  const testoSpecifiche = r.specs.join(" · ");
  const righeSpecifiche = testoSpecifiche ? Math.max(1, Math.ceil(testoSpecifiche.length / 53)) : 0;
  return 28.2 + Math.max(0, Math.ceil(r.cat.length / 45) - 1) * 4 + (righeTitolo - 1) * 4.7 + Math.max(0, righeSpecifiche - 1) * 4.5;
}

/** Le righe divise in pagine: ognuna riempie lo spazio utile, e l'ultima lascia posto al totale. Mai una pagina vuota, mai righe perse. */
function pagineFornitura(d: FvPdfTemplateData): RigaFornitura[][] {
  const righe = righeFornitura(d);
  const pagine: Array<{ righe: RigaFornitura[]; altezza: number }> = [{ righe: [], altezza: 0 }];
  // Una descrizione estesa può superare la pagina. La continuazione non è una seconda quantità.
  const parti = righe.flatMap((r, i) => {
    const [titolo] = r.titolo.split(" — ");
    const separa = r.titolo.length > 100 || r.titolo.includes(" — ");
    const nome = separa ? (titolo.length > 100 ? titolo.slice(0,100) : titolo) : r.titolo;
    const coda = separa ? r.titolo.slice(nome.length).replace(/^ — /,"").trim() : "";
    let testo = [...new Set([coda, ...r.specs].filter(Boolean))].join(" · ");
    const pezzi: RigaFornitura[] = [];
    do {
      const spazio = testo.lastIndexOf(" ", 1250);
      const n = testo.length <= 1250 ? testo.length : spazio > 1100 ? spazio : 1250;
      const continua = pezzi.length > 0;
      pezzi.push({...r, indice:i+1, continua, titolo:continua ? nome+" · continua" : nome, specs:testo ? [testo.slice(0,n)] : []});
      testo = testo.slice(n).trimStart();
    } while (testo);
    return pezzi;
  });
  for (const r of parti) {
    const h = altezzaRigaFornitura(r);
    const ultima = pagine[pagine.length - 1];
    if (ultima.righe.length > 0 && ultima.altezza + h > FORNITURA_ALTEZZA_UTILE_MM) pagine.push({ righe: [], altezza: 0 });
    const corrente = pagine[pagine.length - 1];
    corrente.righe.push(r);
    corrente.altezza += h;
  }
  // L'ultima pagina porta anche il totale: se non ci sta, l'ultima riga passa in una pagina sua.
  for (;;) {
    const ultima = pagine[pagine.length - 1];
    if (ultima.righe.length <= 1 || ultima.altezza + FORNITURA_ALTEZZA_TOTALE_MM <= FORNITURA_ALTEZZA_UTILE_MM) break;
    const spostata = ultima.righe.pop() as RigaFornitura;
    const h = altezzaRigaFornitura(spostata);
    ultima.altezza -= h;
    pagine.push({ righe: [spostata], altezza: h });
  }
  return pagine.map((p) => p.righe);
}

/** Una pagina della tabella: `righe` sono le sue, `prima` quante ne sono già uscite nelle pagine di prima (la numerazione continua). */
function pageComposizioneFornitura(d: FvPdfTemplateData, pageN: number, total: number, righe: RigaFornitura[], ultima: boolean, parte: number, prima: number): string {
  const local = isFvLocalIntervention(d.template)||!!modelloAzienda(d.template);

  // I pezzi sono quelli di tutta la fornitura, non solo quelli di questa pagina.
  const tutte = righeFornitura(d);
  const pezzi = tutte.reduce((s, r) => s + (Number(r.qta) || 0), 0);
  const rows = righe.map((r, i) => `
      <tr>
        <td class="forn-idx">${String(r.indice ?? prima + i + 1).padStart(2, "0")}</td>
        <td class="forn-thumb">${r.foto ? `<img src="${escHtml(r.foto)}" alt=""/>` : `<div class="ph">${svgProdottoIcona("pannello")}</div>`}</td>
        <td class="forn-desc">
          <div class="forn-cat">${escHtml(r.cat)}</div>
          <div class="forn-t">${escHtml(r.titolo)}</div>
          ${r.specs.length ? `<div class="forn-specs">${r.specs.map(escHtml).join("&nbsp;·&nbsp;")}</div>` : ""}
        </td>
        <td class="forn-qta">${r.continua ? "" : `${r.qta.toLocaleString("it-IT")}<span class="forn-qta-u">${escHtml(r.unita)}</span>` }</td>
      </tr>`).join("");

  return `<div class="page">
    ${header(d)}
    <div class="content">
      <div class="eyebrow">La fornitura${parte ? ` · continua ${parte + 1}` : ""}</div>
      <h1 class="page-title">Cosa installiamo,<br/>in dettaglio.</h1>
      <p class="page-subtitle">${local ? "I prodotti della proposta, con quantità e caratteristiche principali." : "Prodotti, quantità e caratteristiche della fornitura prevista, chiavi in mano."}</p>
      <div class="forn-caption">Composizione della fornitura&nbsp;·&nbsp;${tutte.every(r=>r.unita==="pz") ? pezzi + (pezzi===1?" pezzo":" pezzi") : (tutte.length===1?"1 voce":tutte.length+" voci")}</div>
      <table class="forn-tabella">
        <thead><tr><th style="width:9mm">#</th><th colspan="2">Descrizione &amp; specifiche tecniche</th><th class="forn-h-qta">Q.tà</th></tr></thead>
        <tbody>${rows || `<tr><td colspan="4" style="padding:6mm;color:#94A3B8;">Nessun prodotto configurato.</td></tr>`}</tbody>
      </table>
      ${ultima ? `<div class="forn-tot">
        <div class="forn-tot-l">${local ? "Totale della proposta" : propostaConCanoniAzienda(d)?"Valore della fornitura":"Fornitura chiavi in mano"}<span>IVA ${fmtNum(d.costi.iva_perc, 0)}% inclusa · ${modelloAzienda(d.template)?"componenti e servizi elencati":"installazione e collaudo compresi"}</span></div>
        <div class="forn-tot-v">${fmtEur(d.costi.prezzo_vendita_iva_inclusa, 2)}</div>
      </div>` : ""}
    </div>
    ${footer(d, pageN, total)}
  </div>`;
}

function pageMacroCategoriaDedicata(
  d: FvPdfTemplateData,
  macro: FvListinoMacroPdf & { categoria: string },
  pageN: number,
  total: number,
): string {
  const title = plainText(macro.nome) || FV_PRODUCT_CATEGORY_LABELS[macro.categoria] || "Linea prodotto";
  const description = plainText(macro.descrizione_estesa) || plainText(macro.descrizione);
  const imageUrl = imageHref(macro.immagine_url);
  const componentiCategoria = d.componenti.filter((c) => c.categoria === macro.categoria);
  const details = componentiCategoria
    .flatMap((c) => [
      c.quantita > 1 && c.categoria !== "pannello" ? `Quantità ${c.quantita}` : null,
      c.marca ? `Marca ${c.marca}` : null,
      c.modello ? `Modello ${c.modello}` : null,
      c.garanzia_anni ? `Garanzia ${c.garanzia_anni} anni` : null,
      c.potenza_w ? `${c.potenza_w} Wp` : null,
      c.capacita_kwh ? `${fmtNum(c.capacita_kwh, 1)} kWh` : null,
    ])
    .filter((v): v is string => Boolean(v))
    .slice(0, 5);

  return `<div class="page">
    ${header(d)}
    <div class="content">
      <div class="eyebrow">Pagina dedicata · Linea prodotto</div>
      <h1 class="page-title">Pagina dedicata<br/>${escHtml(title)}.</h1>
      <p class="page-subtitle">Approfondimento dal listino prodotti aziendale, sincronizzato con le macro-categorie configurate nelle impostazioni.</p>
      <div class="macro-hero">
        <div class="macro-hero-img">
          ${imageUrl ? `<img src="${escHtml(imageUrl)}" alt="${escHtml(title)}"/>` : svgProdottoIcona(productIconType(macro.categoria))}
        </div>
        <div class="macro-copy">
          <h2>${escHtml(title)}</h2>
          ${description ? `<p>${escHtml(description)}</p>` : "<p>Completa la descrizione estesa nel listino prodotti per rendere questa pagina piu' convincente.</p>"}
          ${details.length > 0 ? `<div class="macro-pill-row">${details.map((detail) => `<span class="macro-pill">${escHtml(detail)}</span>`).join("")}</div>` : ""}
        </div>
      </div>
      <div class="callout callout-info">
        <span class="callout-icon">i</span>
        <div><strong>Contenuto collegato al listino.</strong> Foto, nome e descrizione non sono duplicati nel template PDF: vengono letti dalla macrocategoria prodotto.</div>
      </div>
    </div>
    ${footer(d, pageN, total)}
  </div>`;
}

function pageProduzione(d: FvPdfTemplateData, pageN: number, total: number): string {
  const mensili = d.economia_azienda&&modelloAzienda(d.template)?d.economia_azienda.input.parametri.produzionePesiMensili.map(p=>p*d.economia_azienda!.input.produzioneAnnua):calcolaProducibilitaMensile(d.flows.produzione_kwh);
  const source = roofSourceLabel(d.progetto.fonte_dati_tetto, d.progetto.qualita_dati_tetto);
  return `<div class="page">
    ${header(d)}
    <div class="content">
      <div class="eyebrow">La produzione</div>
      <h1 class="page-title">Quanta energia<br/>produrrai.</h1>
      <p class="page-subtitle">${fmtNum(d.flows.produzione_kwh)} kWh/anno · calcolato da ${escHtml(source)}${d.progetto.azimut ? ` sulla tua esposizione ${escHtml(d.progetto.azimut)}` : ""}.</p>
      ${renderRoofSourcePanel(d)}
      <div class="chart-card">
        <div class="chart-title">Producibilità mensile attesa (kWh)</div>
        <div class="chart-sub">${d.economia_azienda?"Profilo mensile della simulazione":"Picchi maggio-luglio"} · ${escHtml(d.cliente.comune ?? "Italia")}${d.progetto.azimut ? ` · azimut ${escHtml(d.progetto.azimut)}` : ""}${d.progetto.inclinazione_tetto ? ` · inclinazione ${d.progetto.inclinazione_tetto}°` : ""}</div>
        ${svgProducibilitaMensile(mensili)}
      </div>
      <div class="kpi-row">
        <div class="kpi-block green"><div class="kpi-label">Producibilità totale</div><div class="kpi-value">${fmtNum(d.flows.produzione_kwh)} <span class="unit">kWh</span></div><div class="kpi-sub">Primo anno</div></div>
        <div class="kpi-block orange"><div class="kpi-label">Autoconsumato</div><div class="kpi-value">${fmtNum(d.flows.autoconsumo_kwh)} <span class="unit">kWh</span></div><div class="kpi-sub">${d.progetto.has_accumulo?"Diretto + da accumulo":"Utilizzo diretto"}</div></div>
        <div class="kpi-block"><div class="kpi-label">Ceduto in rete</div><div class="kpi-value">${fmtNum(d.flows.ceduto_rete_kwh)} <span class="unit">kWh</span></div><div class="kpi-sub">Energia non autoconsumata</div></div>
      </div>
      ${fasciaFotoPagina(d, "produzione", "center 45%")}
      ${d.progetto.has_accumulo ? calloutAccumulo(d) : ""}
    </div>
    ${footer(d, pageN, total)}
  </div>`;
}

/**
 * «L'accumulo cambia tutto», con i numeri del preventivo: quanta dell'energia
 * prodotta resta in casa senza batteria e con la batteria, calcolate con lo stesso
 * modello. Prima la frase diceva «~35%» a tutti (è la base del solo profilo
 * misto: chi consuma di giorno parte dal 45%, di sera dal 25%), «il doppio» e un
 * risparmio pari al 40% di quello annuo: numeri che nessun calcolo aveva prodotto.
 */
function calloutAccumulo(d: FvPdfTemplateData): string {
  const senza = d.flows_senza_accumulo;
  const inPiu = senza ? d.flows.autoconsumo_kwh - senza.autoconsumo_kwh : 0;
  const testo = senza && inPiu > 0 && senza.autoconsumo_pct < d.flows.autoconsumo_pct
    ? `Senza batteria useresti in casa il ${fmtPct(senza.autoconsumo_pct, 0)} dell'energia che produci; con la batteria arrivi al ${fmtPct(d.flows.autoconsumo_pct, 0)}. Sono <strong>${fmtNum(inPiu)} kWh all'anno</strong> che restano a te invece di andare in rete.`
    : `La batteria conserva l'energia prodotta di giorno per usarla la sera: con l'accumulo usi in casa il ${fmtPct(d.flows.autoconsumo_pct, 0)} dell'energia che produci.`;
  return `<div class="callout callout-info">
        <span class="callout-icon">i</span>
        <div><strong>L'accumulo cambia tutto.</strong>
        ${testo}</div>
      </div>`;
}

function pageFlussi(d: FvPdfTemplateData, pageN: number, total: number): string {
  const opzioni={tipo:modelloAzienda(d.template)?"azienda" as const:"casa" as const,hasAccumulo:d.progetto.has_accumulo};
  const bolletta = d.progetto.spesa_annua_bolletta_eur != null
    ? `<div style="padding:3mm 4mm;border:1px solid #dce5df;border-radius:2mm;font-size:9pt;margin-bottom:4mm"><strong>Bolletta confermata</strong> · Consumo annuo: ${fmtNum(d.progetto.consumo_annuo_bolletta_kwh ?? d.progetto.consumo_annuo_kwh)} kWh · Spesa annua letta: ${fmtEur(d.progetto.spesa_annua_bolletta_eur, 2)}</div>`
    : "";
  return `<div class="page">${header(d)}<div class="content">${bolletta}${htmlBilancioEnergia(d.flows,d.progetto.consumo_annuo_kwh,opzioni)}</div>${footer(d,pageN,total)}</div>`;
}

function pageRisparmio(d: FvPdfTemplateData, pageN: number, total: number): string {
 return `<div class="page">${header(d)}<div class="content">${htmlBollettaCasa(d)}</div>${footer(d,pageN,total)}</div>`;
}

function pageCostiFuturi(d: FvPdfTemplateData, pageN: number, total: number): string {
  // L'inflazione dell'energia del calcolo finanziario (2,5% di serie): prima qui era 3%,
  // e i 20 anni non tornavano con la cassa a 25 anni.
  const inflazione = Number(d.scenario.inflazione_energia_pct) > 0 ? Number(d.scenario.inflazione_energia_pct) * 100 : 2.5;
  const costi = calcolaCosti20Anni({
    consumo_annuo_kwh: d.progetto.consumo_annuo_kwh,
    prelievo_rete_kwh: d.flows.prelievo_rete_kwh,
    prezzo_kwh_attuale: d.progetto.costo_kwh_attuale,
    inflazione_perc: inflazione,
    orizzonte_anni: 20,
    costi_fissi_annui_eur: d.progetto.costi_fissi_annui_eur ?? 0,
  });
  return `<div class="page">
    ${header(d)}
    <div class="content">
      <div class="eyebrow">Costi energetici futuri</div>
      <h1 class="page-title">Quanto pagherai<br/>nei prossimi 20 anni.</h1>
      <p class="page-subtitle">La bolletta di ogni anno, senza il fotovoltaico e con il tuo impianto. Ipotesi: prezzo dell'energia in crescita del ${escHtml(fmtNum(inflazione, 1))}% l'anno.</p>
      <div class="chart-card">
        <div class="chart-title">Spesa annuale per l'elettricità — anno per anno</div>
        <div class="chart-sub">Senza FV (arancione) vs con il tuo impianto (verde) · scala in € all'anno</div>
        ${svgCosti20Anni(costi)}
      </div>
      <div class="kpi-row cols-2">
        <div class="kpi-big red"><div class="kbig-label">Senza fotovoltaico</div><div class="kbig-value">~${fmtEur(costi.totale_senza_fv_eur)}</div><div class="kbig-sub">spesi in 20 anni di bollette</div></div>
        <div class="kpi-big"><div class="kbig-label">Con fotovoltaico</div><div class="kbig-value">~${fmtEur(costi.totale_con_fv_eur)}</div><div class="kbig-sub">spesi in 20 anni · ${fmtEur(costi.totale_risparmio_eur)} in meno in bolletta</div></div>
      </div>
      ${fasciaFotoPagina(d, "costi", "center 42%", true)}
    </div>
    ${footer(d, pageN, total)}
  </div>`;
}

/** L'ultimo giorno valido, contato sul calendario italiano dalla data del documento. */
function scadenzaDocumento(data: string, giorni: number): string | null {
  const inizio = new Date(data);
  if (Number.isNaN(inizio.getTime())) return null;
  const mezzogiorno = new Date(`${inizio.toLocaleDateString("sv-SE", { timeZone: "Europe/Rome" })}T12:00:00Z`);
  mezzogiorno.setUTCDate(mezzogiorno.getUTCDate() + giorni);
  return fmtData(mezzogiorno);
}

/** Una percentuale coi decimali solo quando ci sono: 30, 33,33, 12,5. */
function percentuale(n: number): string {
  const p = Math.round(n * 100) / 100;
  return fmtNum(p, Number.isInteger(p) ? 0 : Number.isInteger(Math.round(p * 1000) / 100) ? 1 : 2);
}

type FvFinanziamentoPdf = NonNullable<FvPdfTemplateData["finanziamento"]>;

// Esce solo con un finanziamento vero (vedi pagineDaDisegnare). Prima, senza,
// stampava una rata pari al 120% del prezzo in 84 mesi con TAN 4,75% e TAEG 5,4%.
function pagePiano(d: FvPdfTemplateData, _fin: FvFinanziamentoPdf, pageN: number, total: number): string {
  const html=htmlConfrontoFinanziamentoCasa(d);
  return html?`<div class="page">${header(d)}<div class="content">${html}</div>${footer(d,pageN,total)}</div>`:"";
}

// «Perché farlo ora»: solo i dati del preventivo. Prima portava percentuali nazionali
// (2012-2022) non verificabili e una spesa a 25 anni con un fattore fisso.
function pageBollette240(d: FvPdfTemplateData, pageN: number, total: number): string {
  const aumento = Number(d.scenario.inflazione_energia_pct) > 0 ? Number(d.scenario.inflazione_energia_pct) * 100 : 2.5;
  const costi = calcolaCosti20Anni({
    consumo_annuo_kwh: d.progetto.consumo_annuo_kwh,
    prelievo_rete_kwh: d.flows.prelievo_rete_kwh,
    prezzo_kwh_attuale: d.progetto.costo_kwh_attuale,
    inflazione_perc: aumento,
    orizzonte_anni: 20,
    costi_fissi_annui_eur: d.progetto.costi_fissi_annui_eur ?? 0,
  });
  const anno = (n: number) => fmtEur(costi.per_anno[n - 1].costo_senza_fv_eur);
  return `<div class="page">
    ${header(d)}
    <div class="content">
      <div class="eyebrow">Perché farlo adesso</div>
      <h1 class="page-title">La tua energia,<br/>oggi e nei prossimi anni.</h1>
      <p class="page-subtitle">Una stima fatta con i tuoi consumi e con il prezzo che paghi oggi.</p>
      <div class="kpi-row">
        <div class="kpi-big orange"><div class="kbig-label">Prezzo dell'energia</div><div class="kbig-value">${escHtml(fmtNum(d.progetto.costo_kwh_attuale, Number.isInteger(Math.round(d.progetto.costo_kwh_attuale * 1000) / 10) ? 2 : 3))} €</div><div class="kbig-sub">per kWh, oggi</div></div>
        <div class="kpi-big orange"><div class="kbig-label">Aumento ipotizzato</div><div class="kbig-value">${escHtml(percentuale(aumento))}%</div><div class="kbig-sub">all'anno</div></div>
        <div class="kpi-big red"><div class="kbig-label">Spesa stimata oggi</div><div class="kbig-value">${anno(1)}</div><div class="kbig-sub">all'anno, senza fotovoltaico</div></div>
      </div>
      <div class="chart-card">
        <div class="chart-title">Quanto spenderesti all'anno senza fotovoltaico</div>
        <div class="chart-sub">Stesso consumo (${escHtml(fmtNum(d.progetto.consumo_annuo_kwh))} kWh all'anno), prezzo dell'energia in crescita del ${escHtml(percentuale(aumento))}% l'anno</div>
        <div class="kpi-row">
          ${[5, 10, 20].map((n) => `<div class="kpi-big"><div class="kbig-label">Anno ${n}</div><div class="kbig-value">${anno(n)}</div><div class="kbig-sub">stima</div></div>`).join("")}
        </div>
      </div>
      ${fasciaFotoPagina(d, "bollette", "center 40%")}
      <div class="callout callout-tip">
        <span class="callout-icon">i</span>
        <div><strong>In 20 anni la spesa stimata senza fotovoltaico è di circa ${fmtEur(costi.totale_senza_fv_eur)}.</strong>
        Con l'impianto paghi solo l'energia che prendi ancora dalla rete. È un'ipotesi: il prezzo dell'energia può salire o scendere.</div>
      </div>
    </div>
    ${footer(d, pageN, total)}
  </div>`;
}

function pageCassa25(d: FvPdfTemplateData, pageN: number, total: number): string {
 return `<div class="page">${header(d)}<div class="content">${htmlPercorsoCasa(d)}</div>${footer(d,pageN,total)}</div>`;
}

/**
 * Pittogrammi disegnati, non emoji. Le emoji le disegna il computer che stampa:
 * su un Mac sono quelle colorate di Apple, su un server Linux quadratini vuoti.
 * E una fila di venti alberelli a colori non sta in un documento da consegnare.
 * Questi sono tracciati in tinta unita, nel colore dell'azienda (il blu di serie
 * qui sotto lo cambia `applicaTemaFv`, come nel resto del documento).
 */
const PITTOGRAMMI = {
  albero: "M12 2 5.5 11H9l-4 6h6v5h2v-5h6l-4-6h3.5z",
  volo: "M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5z",
  auto: "M18.9 6a1.5 1.5 0 0 0-1.4-1h-11a1.5 1.5 0 0 0-1.4 1L3 12v8a1 1 0 0 0 1 1h1a1 1 0 0 0 1-1v-1h12v1a1 1 0 0 0 1 1h1a1 1 0 0 0 1-1v-8zM6.5 16a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3zm11 0a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3zM5 11l1.5-4.5h11L19 11z",
} as const;

/** «TELEFONO  02 1234567»: un'etichetta piccola al posto dell'emoji della cornetta. */
function etichettaContatto(nome: string): string {
  return `<span style="display:inline-block;min-width:17mm;font-size:8pt;letter-spacing:0.08em;text-transform:uppercase;color:#94A3B8;font-weight:600;">${nome}</span>`;
}

function pageCO2(d: FvPdfTemplateData, pageN: number, total: number): string {
  const co2 = calcolaCO2Equivalenze({ produzione_kwh_anno: d.flows.produzione_kwh });
  const foto = imageHref(d.foto_di_serie?.bosco) || "/pdf-stock/fotovoltaico/ambientale/tetto-solare-verde-v1.webp";
  const viaggiMilanoRoma = Math.round(co2.km_auto_anno / 575);
  const paragoneKm = viaggiMilanoRoma >= 1 ? ` Come ${fmtNum(viaggiMilanoRoma)} ${viaggiMilanoRoma === 1 ? "viaggio" : "viaggi"} Milano–Roma.` : "";
  const card = (tipo: keyof typeof PITTOGRAMMI, valore: number, titolo: string, testo: string) => `<article class="fe-equivalent"><svg viewBox="0 0 24 24" width="23" height="23" aria-hidden="true"><path d="${PITTOGRAMMI[tipo]}" fill="#188569"/></svg><strong>${fmtNum(valore)}</strong><h2>${titolo}</h2><p>${testo}</p></article>`;
  return `<div class="page">${header(d)}<div class="content"><style>
.fe{color:#203d50}.fe h1{font-size:29pt;line-height:1.08;letter-spacing:-1px;margin:3mm 0}.fe h1 em{color:#188569;font-style:normal}.fe-lead{font-size:10pt;line-height:1.5;color:#647986;margin:3mm 0 5mm}.fe-hero{margin:0;border:1px solid #dbe5de;border-radius:4mm;overflow:hidden;background:#edf4ee}.fe-hero:not(:has(img)){display:none}.fe-hero img{display:block;width:100%;height:83mm;object-fit:cover;object-position:center 45%}.fe-hero figcaption{font-size:7.5pt;line-height:1.4;color:#647986;padding:2mm 4mm;background:#f7faf5}.fe-impact{display:grid;grid-template-columns:1fr 1fr;gap:5mm;background:#203d50;color:white;padding:5mm 6mm;border-radius:3mm;margin:4mm 0 5mm}.fe-impact>div+div{border-left:1px solid #6c8e89;padding-left:6mm}.fe-impact small{display:block;font-size:7.5pt;letter-spacing:.4px;color:#d0e0d7}.fe-impact strong{display:block;font-size:29pt;letter-spacing:-.7px;line-height:1.2;margin:1.5mm 0}.fe-impact strong span{font-size:12pt;letter-spacing:0}.fe-impact p{font-size:8pt;line-height:1.4;margin:0;color:#d0e0d7}.fe-kicker{font-size:8pt;color:#647986;margin:0 0 3mm}.fe-equivalents{display:grid;grid-template-columns:repeat(3,1fr);gap:3mm}.fe-equivalent{padding:4mm;border:1px solid #dbe5de;border-radius:3mm;background:#f7faf5}.fe-equivalent svg{display:block;margin-bottom:2mm}.fe-equivalent strong{display:block;font-size:22pt;line-height:1.2;letter-spacing:-.6px;color:#188569}.fe-equivalent h2{font-size:9pt;line-height:1.35;margin:1mm 0 2mm}.fe-equivalent p{font-size:7.5pt;line-height:1.45;color:#647986;margin:0}.fe-method{font-size:7.5pt;line-height:1.45;color:#647986;border-top:1px solid #dbe5de;margin-top:4mm;padding-top:3mm}
</style><section class="fe"><div class="eyebrow">L'impatto sul pianeta</div><h1>La tua energia.<br/><em>Un’impronta più leggera.</em></h1><p class="fe-lead">Il valore del tuo tetto si vede anche nell’energia che produci e nelle emissioni che puoi contribuire a evitare.</p><figure class="fe-hero"><img src="${escHtml(foto)}" alt="Immagine illustrativa di un tetto fotovoltaico immerso nel verde"/><figcaption>Immagine illustrativa · non rappresenta il sito del cliente.</figcaption></figure><div class="fe-impact"><div><small>RIDUZIONE STIMATA · PRIMO ANNO</small><strong>${fmtNum(co2.ton_co2_anno,2)} <span>t di CO₂</span></strong><p>${fmtNum(co2.kg_co2_anno)} kg secondo il fattore del modello.</p></div><div><small>PROIEZIONE CONVENZIONALE · 25 ANNI</small><strong>${fmtNum(co2.ton_co2_totale,1)} <span>tonnellate</span></strong><p>Scenario a produzione costante.</p></div></div><p class="fe-kicker">Per dare una misura al beneficio annuo · equivalenze indicative</p><div class="fe-equivalents">${card("albero",co2.alberi_anno,"Alberi · equivalenza CO₂","Assorbimento convenzionale di 25 kg di CO₂ per albero all’anno.")}${card("volo",co2.voli_anno,"Voli brevi · equivalenza CO₂","Confronto su 200 kg di CO₂ per volo: non indica voli realmente evitati.")}${card("auto",co2.km_auto_anno,"Km in auto · equivalenza CO₂",`Confronto su 150 g di CO₂/km.${paragoneKm}`)}</div><p class="fe-method">Stima convenzionale su ${fmtNum(d.flows.produzione_kwh)} kWh/anno con fattore 0,40 kg CO₂/kWh. La proiezione a 25 anni mantiene la produzione costante e non considera il ciclo di vita. Equivalenze illustrative, non un bilancio certificato delle emissioni.</p></section></div>${footer(d,pageN,total)}</div>`;
}

// ─── I blocchi della libreria: come funziona, sicurezza sul tetto… ──────────
// Testi e foto di serie per il fotovoltaico (_shared/blocchiPreventivo.ts), con
// sopra quello che l'azienda ha cambiato. Le foto arrivano già pronte in
// `blocchi_foto`; senza, il blocco esce con i soli testi.

function bloccoFv(d: FvPdfTemplateData, id: PaginaBlocco) {
  const chiave = PAGINE_BLOCCO[id];
  const blocco = leggiBlocco(chiave, "fotovoltaico", d.template?.pdf_blocchi);
  const foto = (d.blocchi_foto?.[chiave] ?? []).filter((f) => imageHref(f.src)).slice(0, 2);
  return { blocco, foto };
}

/** Un blocco esce solo se ha qualcosa da mostrare. */
function bloccoHaContenuto(d: FvPdfTemplateData, id: PaginaBlocco): boolean {
  const { blocco, foto } = bloccoFv(d, id);
  return blocco.voci.length > 0 || foto.length > 0;
}

/**
 * La foto di una pagina, nella fascia che prende solo lo spazio libero (.foto-fascia):
 * con la pagina piena si restringe o sparisce, mai una pagina che sborda.
 */
function fasciaImmagineFv(src: string, posizione: string, alta: boolean, illustrativa: boolean) {
  return `<div class="foto-fascia${alta ? " alta" : ""}"><img src="${escHtml(src)}" alt="${illustrativa?"Immagine illustrativa di un impianto fotovoltaico o delle lavorazioni":"Immagine scelta per la proposta"}" style="object-position:${posizione};"/>${illustrativa?'<span class="fv-photo-caption">Immagine illustrativa · non è un lavoro attribuito all’installatore.</span>':""}</div>`;
}
function fasciaFotoPagina(d: FvPdfTemplateData, pagina: PaginaConFotoFv, posizione = "center", alta = false): string {
  const src = imageHref(d.foto_pagine?.[pagina] ?? null);
  const illustrativa = eFotoDiSerie(src ?? "") || eFotoDiSerie(leggiFotoPagina(pagina,"fotovoltaico",d.template?.pdf_blocchi) ?? "");
  return src ? fasciaImmagineFv(src,posizione,alta,illustrativa) : "";
}

/** «Dal tuo tetto *alla tua presa*.»: la parola fra asterischi nel colore dell'accento. */
function titoloConAccento(titolo: string): string {
  return escHtml(titolo).replace(/\*([^*]+)\*/g, '<span class="accento">$1</span>').replace(/\n/g, "<br/>");
}

function pageBlocco(d: FvPdfTemplateData, id: PaginaBlocco, pageN: number, total: number): string {
  const { blocco, foto } = bloccoFv(d, id);
  // Con una spiegazione le voci stanno su due colonne; solo titoli, su tre.
  const tre = !blocco.voci.some((v) => v.testo);
  const voce = (v: (typeof blocco.voci)[number]) => `<div class="blocco-voce">
          <span class="blocco-icona">${v.icona ? iconaSvg(v.icona, "#C2410C", 15) : ""}</span>
          <div><div class="blocco-voce-titolo">${escHtml(v.titolo)}</div>${v.testo ? `<div class="blocco-voce-testo">${escHtml(v.testo)}</div>` : ""}</div>
        </div>`;
  // Una foto sola e verticale (una tavola, 22/09/2026): intera, al centro, alta quanto
  // lo spazio che lasciano titolo e voci. La pagina del Fotovoltaico è stretta e alta:
  // con le voci accanto, come nel Piano dei lavori, sotto restavano 6 cm bianchi.
  if (foto.length === 1 && eTavola(foto[0].src) != null) {
    return `<div class="page">
    ${header(d)}
    <div class="content">
      <div class="eyebrow">${escHtml(blocco.occhiello)}</div>
      <h1 class="page-title blocco-titolo">${titoloConAccento(blocco.titolo)}</h1>
      ${blocco.intro ? `<p class="page-subtitle">${escHtml(blocco.intro)}</p>` : ""}
      <div class="blocco-tavola">
        <figure><img src="${escHtml(imageHref(foto[0].src) ?? "")}" alt="" />${blocco.nota && foto[0].diSerie ? `<figcaption class="blocco-nota">${escHtml(blocco.nota)}</figcaption>` : ""}</figure>
      </div>
      <div class="blocco-voci${tre ? " tre" : ""}">${blocco.voci.map(voce).join("")}</div>
    </div>
    ${footer(d, pageN, total)}
  </div>`;
  }
  return `<div class="page">
    ${header(d)}
    <div class="content${isFvAccumulo(d.template) && foto.length === 0 && blocco.voci.length <= 4 ? " blocco-editoriale" : ""}">
      <div class="eyebrow">${escHtml(blocco.occhiello)}</div>
      <h1 class="page-title blocco-titolo">${titoloConAccento(blocco.titolo)}</h1>
      ${blocco.intro ? `<p class="page-subtitle">${escHtml(blocco.intro)}</p>` : ""}
      ${foto.length > 0 ? `<div class="blocco-foto${foto.length > 1 ? " due" : ""}">${foto.map((f) => `<img src="${escHtml(imageHref(f.src) ?? "")}" alt="" />`).join("")}</div>
      ${blocco.nota && foto.some((f) => f.diSerie) ? `<div class="blocco-nota">${escHtml(blocco.nota)}</div>` : ""}` : ""}
      <div class="blocco-voci${tre ? " tre" : ""}">
        ${blocco.voci.map(voce).join("")}
      </div>
    </div>
    ${footer(d, pageN, total)}
  </div>`;
}

/**
 * Occhiello, titolo e introduzione di «Dicono di noi», domande e garanzie: di
 * serie, o riscritti dall'azienda nell'editor (vedi _shared/testatePagine.ts).
 */
function testataFv(d: FvPdfTemplateData, pagina: PaginaConTestata): TestataPagina {
  return leggiTestata(pagina, "fotovoltaico", d.template?.pdf_blocchi);
}

/** Un titolo scritto con gli a capo (\n): sicuro per l'HTML, e le righe restano quelle. */
const titoloHtml = (titolo: string): string => escHtml(titolo).replace(/\n/g, "<br/>");

type RigaEditorialeFv = { titolo: string; testo: string; tipo: string };
function spezzaTestoEditorialeFv(testo: string): string[] {
  const parole = testo.split(/\s+/).filter(Boolean), righe: string[] = []; let parte = "";
  for (const parola of parole) {
    if (parte && parte.length + parola.length > 480) { righe.push(parte); parte = ""; }
    parte += (parte ? " " : "") + parola;
  }
  if (parte) righe.push(parte);
  return righe;
}
function gruppiEditorialiFv(righe: RigaEditorialeFv[], budget: number): RigaEditorialeFv[][] {
  const gruppi: RigaEditorialeFv[][] = [[]]; let altezza = 0;
  for (const r of righe) {
    const h = 12 + Math.ceil((r.testo.length + r.titolo.length) / 82) * 4.8;
    if (altezza + h > budget && gruppi.at(-1)!.length) { gruppi.push([]); altezza = 0; }
    gruppi.at(-1)!.push(r); altezza += h;
  }
  return gruppi;
}
const STILE_OFFERTA_FV = `<style>.fo{color:#203d50}.fo h1{overflow-wrap:anywhere;font-size:29pt;line-height:1.1;letter-spacing:-.9px;margin:3mm 0 5mm}.fo h1 em{color:#188569;font-style:normal}.fo-lead{font-size:10pt;line-height:1.5;color:#647986;margin:3mm 0 5mm}.fo-team{width:100%;height:62mm;object-fit:cover;border-radius:4mm;margin:2mm 0 5mm}.fo-row{padding:3mm 4mm;margin:0 0 3mm;border:1px solid #dfe7e1;border-radius:3mm;break-inside:avoid;overflow-wrap:anywhere}.fo-row h2{font-size:10pt;line-height:1.3;color:#188569;margin:0 0 1.5mm}.fo-row p{font-size:9pt;line-height:1.45;margin:0;color:#405b69}.fo-row.esclusioni{background:#faf8f3}.fo-row.verifiche{background:#f3f6f7}.fo-contact{font-size:8pt;line-height:1.5;color:#647986;padding-top:4mm;margin-top:4mm;border-top:1px solid #dfe7e1;overflow-wrap:anywhere}.fo-note{font-size:8pt;line-height:1.5;color:#647986;margin:3mm 0}</style>`;
function righeChiSiamoFv(d: FvPdfTemplateData): RigaEditorialeFv[] {
  const righe = spezzaTestoEditorialeFv(plainText(d.template?.presentazione_impresa_html)).map(testo => ({ titolo: "", testo, tipo: "presentazione" }));
  for (const u of d.template?.usp ?? []) if (plainText(u.titolo)) {
    const parti = spezzaTestoEditorialeFv(plainText(u.descrizione));
    for (const [i, testo] of (parti.length ? parti : [""]).entries()) righe.push({ titolo: plainText(u.titolo) + (i ? " · continua" : ""), testo, tipo: "usp" });
  }
  for (const c of d.template?.certificazioni ?? []) if (plainText(c.nome)) righe.push({ titolo: "Certificazione indicata dall’installatore", testo: [plainText(c.nome), plainText(c.ente)].filter(Boolean).join(" · "), tipo: "certificazione" });
  return righe;
}
function gruppiChiSiamoFv(d: FvPdfTemplateData) {
  return gruppiEditorialiFv(righeChiSiamoFv(d), imageHref(d.template?.foto_team_url) ? 94 : 155);
}
function pageChiSiamoFv(d: FvPdfTemplateData, righe: RigaEditorialeFv[], parte: number, pageN: number, total: number) {
  const foto = imageHref(d.template?.foto_team_url), contatti = [d.azienda.phone, d.azienda.email, d.azienda.website].filter(Boolean);
  const titolo = String(d.template?.chi_siamo_titolo || d.azienda.name).split(/\n/).map(plainText).filter(Boolean).map((r,i) => i ? `<em>${escHtml(r)}</em>` : escHtml(r)).join("<br/>");
  return `<div class="page">${header(d)}<div class="content">${STILE_OFFERTA_FV}<section class="fo"><div class="eyebrow">L’INSTALLATORE · CHI SIAMO${parte ? " · CONTINUA" : ""}</div><h1>${titolo}</h1><p class="fo-lead">${escHtml(d.azienda.name)}</p>${foto ? `<img class="fo-team" src="${escHtml(foto)}" alt="${(d.template?.foto_team_illustrativa||eFotoDiSerie(d.template?.foto_team_url))?"Immagine illustrativa di un impianto fotovoltaico":"Foto azienda o squadra dell’installatore"}"/>${(d.template?.foto_team_illustrativa||eFotoDiSerie(d.template?.foto_team_url))?'<p class="fo-note">Immagine illustrativa · non è un lavoro attribuito all’installatore.</p>':""}` : ""}${righe.map(r => `<article class="fo-row">${r.titolo ? `<h2>${escHtml(r.titolo)}</h2>` : ""}<p>${escHtml(r.testo)}</p></article>`).join("")}<div class="fo-contact"><strong>Parliamone con un referente.</strong><br/>${contatti.map(escHtml).join(" · ")}${d.azienda.vat_number ? `<br/>P. IVA ${escHtml(d.azienda.vat_number)}` : ""}</div></section></div>${footer(d,pageN,total)}</div>`;
}
function gruppiAmbitoOffertaFv(d: FvPdfTemplateData) {
  const c = leggiAmbitoOffertaFv(d.template?.pdf_blocchi), righe: RigaEditorialeFv[] = [];
  for (const [tipo, titolo] of [["inclusioni", "Incluso nella proposta"], ["esclusioni", "Escluso dalla proposta"], ["verifiche", "Da verificare o confermare"]] as const) {
    for (const testo of c[tipo]) for (const parte of spezzaTestoEditorialeFv(testo)) righe.push({ tipo, titolo, testo: parte });
  }
  return righe.length ? gruppiEditorialiFv(righe, 156) : [];
}
function pageAmbitoOffertaFv(d: FvPdfTemplateData, righe: RigaEditorialeFv[], parte: number, pageN: number, total: number) {
  return `<div class="page">${header(d)}<div class="content">${STILE_OFFERTA_FV}<section class="fo"><div class="eyebrow">IL PERIMETRO DELLA PROPOSTA${parte ? " · CONTINUA" : ""}</div><h1>Cosa comprende.<br/><em>Cosa concordiamo.</em></h1><p class="fo-lead">Componenti e prezzi restano nella fornitura. Qui trovi attività, esclusioni e condizioni indicate dall’installatore.</p>${righe.map(r => `<article class="fo-row ${r.tipo}"><h2>${escHtml(r.titolo)}</h2><p>${escHtml(r.testo)}</p></article>`).join("")}<p class="fo-note">I tempi delle lavorazioni sono nel percorso cliente. Connessione, autorizzazioni e approvazioni di terzi seguono le rispettive procedure.</p></section></div>${footer(d,pageN,total)}</div>`;
}

function pageGaranzie(d: FvPdfTemplateData, pageN: number, total: number): string {
  const chiSiamoTitolo = plainText(d.template?.chi_siamo_titolo) || "L'azienda dietro al tuo impianto";
  const presentazioneSeparata = pagineDaDisegnare(d).some(p => p.id === "chi_siamo");
  const presentazione = presentazioneSeparata ? "" : safeRichText(d.template?.presentazione_impresa_html);
  const teamImage = presentazioneSeparata ? null : imageHref(d.template?.foto_team_url);
  // Con la pagina «Dicono di noi» le recensioni e i cantieri stanno lì, non qui.
  const provaAltrove = pagineDaDisegnare(d).some((pg) => pg.id === "recensioni");
  const recensioni = provaAltrove ? [] : recensioniFv(d).slice(0, 2);
  const cantieriQui = provaAltrove ? [] : (d.cantieri_foto ?? []);
  const certificazioni = (presentazioneSeparata ? [] : d.template?.certificazioni ?? [])
    .filter((cert) => plainText(cert.nome).length > 0)
    .slice(0, 4);
  // Senza garanzie scritte nel modello si parla solo di ciò che è certo: la
  // garanzia del produttore dei componenti scelti (con gli anni, se il listino
  // li ha) e quella di legge sui lavori. Prima si promettevano intervento entro
  // 48 ore, estensioni a 15 anni e una polizza RC a nome dell'azienda.
  const perCategoria = (categoria: string) => d.componenti.find((c) => c.categoria === categoria);
  const garanziaProduttore = (anni: number | null | undefined) =>
    anni && anni > 0
      ? `Garanzia del produttore di ${anni} anni, alle condizioni della scheda tecnica.`
      : "Garanzia del produttore, alle condizioni della scheda tecnica.";
  const anniPannelli = perCategoria("pannello")?.garanzia_anni || null;
  const contatti = [d.azienda.phone, d.azienda.email].filter(Boolean).join(" · ");
  const defaultGaranzie = [
    perCategoria("pannello") ? { icona: "sun", titolo: "Pannelli", descrizione: garanziaProduttore(anniPannelli) } : null,
    perCategoria("inverter") ? { icona: "award", titolo: "Inverter", descrizione: garanziaProduttore(perCategoria("inverter")?.garanzia_anni) } : null,
    perCategoria("accumulo") ? { icona: "battery", titolo: "Accumulo", descrizione: garanziaProduttore(perCategoria("accumulo")?.garanzia_anni) } : null,
    { icona: "tools", titolo: "Lavori di installazione", descrizione: `I lavori eseguiti da ${d.azienda.name} sono coperti dalla garanzia di legge.` },
    contatti ? { icona: "shield", titolo: "Assistenza", descrizione: `Per qualsiasi necessità: ${contatti}.` } : null,
  ].filter((g): g is { icona: string; titolo: string; descrizione: string } => g !== null);
  const customGaranzie = (d.template?.garanzie_conversione ?? [])
    .filter((g) => plainText(g.titolo).length > 0 && plainText(g.descrizione).length > 0)
    .map((g) => ({
      icona: g.icona ?? "shield",
      titolo: plainText(g.titolo),
      descrizione: plainText(g.descrizione),
    }));
  const garanzie = (customGaranzie.length > 0 ? customGaranzie : defaultGaranzie).slice(0, 4);
  const testata = testataFv(d, "garanzie");
  const customUsp = (presentazioneSeparata ? [] : d.template?.usp ?? [])
    .filter((u) => plainText(u.titolo).length > 0)
    .map((u) => ({ titolo: plainText(u.titolo), descrizione: plainText(u.descrizione) }))
    .slice(0, 6);
  return `<div class="page">
    ${header(d)}
    <div class="content">
      <div class="eyebrow">${escHtml(testata.occhiello)}</div>
      <h1 class="page-title">${testata.titolo ? titoloHtml(testata.titolo) : anniPannelli ? `${anniPannelli} anni di garanzia<br/>sui pannelli.` : "Garanzie e<br/>assistenza."}</h1>
      ${testata.intro ? `<p class="page-subtitle">${escHtml(testata.intro)}</p>` : ""}
      ${presentazione || teamImage ? `<div class="callout callout-info">
        <span class="callout-icon">i</span>
        <div><strong>${escHtml(chiSiamoTitolo)}</strong>
          ${teamImage ? `<div style="float:right;width:60mm;height:39mm;margin:0 0 2mm 4mm;border-radius:7px;overflow:hidden;border:1px solid #CBD5E1;"><img src="${escHtml(teamImage)}" alt="${escHtml(chiSiamoTitolo)}" style="width:100%;height:100%;object-fit:cover;"/></div>` : ""}
          ${presentazione ? `<div class="rich-text">${presentazione}</div>` : ""}
        </div>
      </div>` : ""}
      <div class="guarantee-grid">
        ${garanzie.map((g) => {
          const badge = imageHref(d.badge_garanzie?.[g.icona as keyof typeof BADGE_GARANZIE_FV] ?? d.badge_garanzie?.shield);
          return badge
            ? `<div class="guarantee-card con-badge"><img class="g-badge" src="${escHtml(badge)}" alt="" /><div><div class="g-title">${escHtml(g.titolo)}</div><div class="g-desc">${escHtml(g.descrizione)}</div></div></div>`
            : `<div class="guarantee-card"><div class="g-num">${svgIconaEditorialeFv(g.icona,{colore:d.template?.colore_accento,dimensione:24})}</div><div class="g-title">${escHtml(g.titolo)}</div><div class="g-desc">${escHtml(g.descrizione)}</div></div>`;
        }).join("")}
      </div>
      <h3 style="font-size:11pt;color:#1E3A5F;margin:4mm 0 2mm;">${customUsp.length > 0 ? "Perché scegliere noi" : "L'azienda"}</h3>
      <ul class="bullets">
        ${customUsp.length > 0
          ? customUsp.map((u) => `<li><strong>${escHtml(u.titolo)}</strong>${u.descrizione ? ` — ${escHtml(u.descrizione)}` : ""}</li>`).join("")
          : `<li><strong>${escHtml(d.azienda.name)}</strong></li>${d.azienda.website ? `<li>${escHtml(d.azienda.website)}</li>` : ""}${d.azienda.vat_number ? `<li>P.IVA ${escHtml(d.azienda.vat_number)}</li>` : ""}`}
        ${certificazioni.map((cert) => `<li>${escHtml(plainText(cert.nome))}${plainText(cert.ente) ? ` · ${escHtml(plainText(cert.ente))}` : ""}</li>`).join("")}
      </ul>
      ${recensioni.length > 0 ? `<h3 style="font-size:11pt;color:#1E3A5F;margin:3mm 0 2mm;">Cosa dicono i clienti</h3>
        <div class="kpi-row cols-2">
          ${recensioni.map((rec) => {
            const fotoRec = imageHref(rec.foto_url);
            return `<div class="kpi-block">${fotoRec ? `<div style="height:26mm;border-radius:6px;overflow:hidden;border:1px solid #E2E8F0;margin-bottom:2mm;"><img src="${escHtml(fotoRec)}" alt="Impianto installato" style="width:100%;height:100%;object-fit:cover;"/></div>` : ""}<div class="kpi-label">${escHtml([plainText(rec.citta), plainText(rec.intervento)].filter(Boolean).join(" · ") || "Recensione")}</div><div class="kpi-sub" style="font-size:9pt;color:#475569;">"${escHtml(plainText(rec.quote))}"</div><div class="kpi-value" style="font-size:11pt;margin-top:2mm;">${escHtml(plainText(rec.autore))}</div></div>`;
          }).join("")}
        </div>` : ""}
      ${cantieriQui.length > 0 ? `<h3 style="font-size:11pt;color:#1E3A5F;margin:3mm 0 2mm;">I nostri cantieri</h3>
        <div style="display:grid;grid-template-columns:repeat(${Math.min(cantieriQui.length, 3)},1fr);gap:2mm;">
          ${cantieriQui.slice(0, 3).map((src) => `<div style="height:28mm;border-radius:6px;overflow:hidden;border:1px solid #E2E8F0;"><img src="${escHtml(src)}" alt="Cantiere installato" style="width:100%;height:100%;object-fit:cover;"/></div>`).join("")}
        </div>` : ""}
      ${fasciaFotoPagina(d, "garanzie", "center 60%", true)}
    </div>
    ${footer(d, pageN, total)}
  </div>`;
}

function pageIter(d: FvPdfTemplateData, pageN: number, total: number): string {
  const intro = safeRichText(d.template?.percorso_cliente_intro);
  const customCrono = (d.template?.cronoprogramma ?? [])
    .filter((c) => plainText(c.fase).length > 0)
    .map((c) => ({
      fase: plainText(c.fase),
      durata: plainText(c.durata),
      descrizione: plainText(c.descrizione),
    }))
    .slice(0, 8);
  // Fasi senza tempi né promesse: settimane, squadre da 3 tecnici e «Scambio Sul
  // Posto» non si stampano a nome dell'azienda se non li ha scritti lei.
  const fasiStandard = [
    d.finanziamento
      ? { fase: "Firma e richiesta di finanziamento", descrizione: "Firmi la proposta e presenti la richiesta alla finanziaria." }
      : { fase: "Firma della proposta", descrizione: "Firmi la proposta e fissiamo il sopralluogo tecnico." },
    { fase: "Pratiche e richiesta di connessione", descrizione: `Comunicazioni al Comune${d.cliente.comune ? ` di ${d.cliente.comune}` : ""} e domanda di connessione al distributore di rete.` },
    { fase: "Ordine dei componenti", descrizione: `Pannelli, inverter${d.progetto.has_accumulo ? " e accumulo" : ""} scelti in questa proposta.` },
    { fase: "Installazione", descrizione: "Montaggio della struttura e dei pannelli, cablaggio e prove di funzionamento." },
    { fase: "Allaccio alla rete", descrizione: "Il distributore attiva la connessione: da qui l'impianto produce per te." },
    { fase: "Documentazione finale", descrizione: d.costi.detrazione_eur > 0 ? "Dichiarazione di conformità, manuali e documenti per la detrazione." : "Dichiarazione di conformità e manuali." },
  ];
  const defaultTimeline = fasiStandard
    .map((f, i) => `<div class="tl-item"><div class="tl-day">Fase ${i + 1}</div><div class="tl-title">${escHtml(f.fase)}</div><div class="tl-desc">${escHtml(f.descrizione)}</div></div>`)
    .join("");
  const customTimeline = customCrono
    .map((c) => `<div class="tl-item"><div class="tl-day">${escHtml(c.durata || "—")}</div><div class="tl-title">${escHtml(c.fase)}</div>${c.descrizione ? `<div class="tl-desc">${escHtml(c.descrizione)}</div>` : ""}</div>`)
    .join("");
  // Con più di sei fasi i servizi non stanno anche qui: la pagina sbordava e il
  // fondo si tagliava. Restano elencati nella pagina dell'investimento («Cosa è incluso»).
  const quanteFasi = customCrono.length > 0 ? customCrono.length : fasiStandard.length;
  return `<div class="page">
    ${header(d)}
    <div class="content">
      <div class="eyebrow">${(isFvLocalIntervention(d.template)||!!modelloAzienda(d.template)) ? "Il percorso dell'intervento" : "Iter pratiche"}</div>
      <h1 class="page-title">${(isFvLocalIntervention(d.template)||!!modelloAzienda(d.template)) ? "Dalla verifica<br/>alla consegna." : "Pensiamo a<br/>tutto noi."}</h1>
      <p class="page-subtitle">${(isFvLocalIntervention(d.template)||!!modelloAzienda(d.template)) ? escHtml(fvInterventionLabel(d.template)) + ": attività e tempi da concordare." : "Tu firmi una sola volta. Ecco i passaggi fino all'accensione dell'impianto."}</p>
      ${intro ? `<div class="callout callout-info"><span class="callout-icon">i</span><div><strong>Il percorso cliente</strong><div class="rich-text">${intro}</div></div></div>` : ""}
      <div class="tl">
        ${customCrono.length > 0 ? customTimeline : defaultTimeline}
      </div>
      ${quanteFasi <= 6 ? renderServiziInclusi(d) : ""}
      ${d.foto_di_serie?.installatori ? fasciaImmagineFv(d.foto_di_serie.installatori,"center 55%",false,true) : ""}
      <div class="callout callout-success">
        <span class="callout-icon">✓</span>
        <div>${(isFvLocalIntervention(d.template)||!!modelloAzienda(d.template)) ? "<strong>Prima si conferma il perimetro.</strong> Tempi, attività e documentazione si concordano sul caso concreto. Servizi e funzioni aggiuntive devono essere esplicitamente inclusi." : "<strong>Tu firmi una volta sola.</strong> Le pratiche comprese nella proposta le seguiamo noi. I tempi dipendono anche dal Comune e dal distributore di rete."}</div>
      </div>
    </div>
    ${footer(d, pageN, total)}
  </div>`;
}

/** Le domande frequenti scritte dall'azienda nel modello. Senza, la pagina non
 *  esce: le risposte di prima («il finanziamento si estingue senza penali»,
 *  «la casa vale l'8-12% in più») erano promesse che nessuno aveva fatto. */
function faqDellAzienda(d: FvPdfTemplateData): Array<{ q: string; a: string }> {
  return (d.template?.faq_items ?? [])
    .filter((f) => plainText(f.domanda).length > 0 && plainText(f.risposta).length > 0)
    .map((f) => ({ q: plainText(f.domanda), a: plainText(f.risposta) }))
    .slice(0, isFvLocalIntervention(d.template)||modelloAzienda(d.template) ? undefined : 8);
}

function gruppiFaq(d: FvPdfTemplateData): Array<Array<{ q: string; a: string }>> {
  const faqs = faqDellAzienda(d);
  if (!isFvLocalIntervention(d.template)&&!modelloAzienda(d.template)) return [faqs];
  const groups: typeof faqs[] = [[]];
  let used = 0;
  for (const faq of faqs) {
    const estimate = 13 + Math.ceil(faq.q.length / 80) * 4 + Math.ceil(faq.a.length / 95) * 4;
    if (groups[groups.length - 1].length && used + estimate > 200) { groups.push([]); used = 0; }
    groups[groups.length - 1].push(faq); used += estimate;
  }
  return groups;
}

/** Le recensioni scritte nel modello: con le parole e con chi le ha dette. */
function recensioniFv(d: FvPdfTemplateData) {
  return (d.template?.recensioni ?? [])
    .filter((rec) => plainText(rec.quote).length > 0 && plainText(rec.autore).length > 0);
}

function votiFv(d: FvPdfTemplateData): VotoOnline[] {
  return leggiVotiOnline(d.voti_online);
}

/** «Dicono di noi» esce se c'è qualcosa da mostrare: un voto, una recensione, una foto di impianto. */
function haPaginaRecensioni(d: FvPdfTemplateData): boolean {
  return votiFv(d).length > 0 || recensioniFv(d).length > 0 || (d.cantieri_foto ?? []).length > 0;
}

let contatoreStelle = 0;
/** Le cinque stelle in SVG, piene quanto il voto (l'ultima a metà, se serve). */
function stelleSvg(voto: number, lato = 13): string {
  return stellePiene(voto).map((pieno) => {
    const id = `st${++contatoreStelle}`;
    return `<svg width="${lato}" height="${lato}" viewBox="0 0 24 24" aria-hidden="true"><defs><linearGradient id="${id}"><stop offset="${pieno}" stop-color="${ORO_STELLE}"/><stop offset="${pieno}" stop-color="#D5D9DF"/></linearGradient></defs><polygon points="${PUNTI_STELLA}" fill="url(#${id})"/></svg>`;
  }).join("");
}

const meseAnno = (iso: string | null): string | null => {
  if (!iso) return null;
  const data = new Date(iso);
  return Number.isNaN(data.getTime()) ? null : data.toLocaleDateString("it-IT", { month: "long", year: "numeric" });
};

function pageRecensioni(d: FvPdfTemplateData, pageN: number, total: number): string {
  const voti = votiFv(d);
  // La pagina ha altezza fissa (quello che sborda si taglia): le recensioni in ordine
  // finché stanno in circa 900 caratteri, almeno una, al massimo quattro.
  const recensioni = recensioniFv(d).slice(0, 4).reduce<ReturnType<typeof recensioniFv>>((prese, rec) => {
    const usati = prese.reduce((t, r) => t + plainText(r.quote).length, 0);
    return prese.length === 0 || usati + plainText(rec.quote).length <= 900 ? [...prese, rec] : prese;
  }, []);
  const impianti = (d.cantieri_foto ?? []).slice(0, 3);
  const quando = meseAnno([...voti.map((v) => v.aggiornato).filter((x): x is string => Boolean(x))].sort()[0] ?? null);
  const testata = testataFv(d, "recensioni");
  const sottotitolo = testata.intro ?? (voti.length > 0 && recensioni.length > 0
    ? "Il nostro voto sulle piattaforme di recensioni e le parole di chi ha già scelto un nostro impianto."
    : voti.length > 0
      ? "Il nostro voto sulle piattaforme di recensioni: le recensioni si leggono tutte sulle nostre schede."
      : recensioni.length > 0 ? "Le parole di chi ha già scelto un nostro impianto." : "Alcuni impianti che abbiamo già installato.");
  // Con un numero dispari di recensioni la prima prende tutta la riga.
  const larga = (i: number) => recensioni.length % 2 === 1 && i === 0;
  return `<div class="page">
    ${header(d)}
    <div class="content">
      <div class="eyebrow">${escHtml(testata.occhiello)}</div>
      <h1 class="page-title">${titoloHtml(testata.titolo ?? "")}</h1>
      <p class="page-subtitle">${escHtml(sottotitolo)}</p>
      ${voti.length > 0 ? `<div class="voti-row" style="grid-template-columns:repeat(${voti.length},1fr);">
        ${voti.map((v) => {
          const conta = recensioniScritte(v.numero);
          const indirizzo = indirizzoDaLeggere(v.link, voti.length === 1 ? 60 : 30);
          return `<div class="voto-card"><div class="voto-nome">${escHtml(v.nome)}</div><div class="voto-numero">${votoScritto(v.voto)}<small>su 5</small></div><div class="stelle">${stelleSvg(v.voto)}</div>${conta ? `<div class="voto-conta">${escHtml(conta)}</div>` : ""}${indirizzo ? `<div class="voto-link">${escHtml(indirizzo)}</div>` : ""}</div>`;
        }).join("")}
      </div>
      <p class="voti-nota">Voti e numero di recensioni come compaiono sulle piattaforme${quando ? `, a ${escHtml(quando)}` : ""}.</p>` : ""}
      ${recensioni.length > 0 ? `<div class="citazioni">
        ${recensioni.map((rec, i) => `<div class="citazione${larga(i) ? " larga" : ""}"><p>«${escHtml(plainText(rec.quote).replace(/^[«"“]+|[»"”]+$/g, ""))}»</p><div class="firma">${escHtml([plainText(rec.autore), plainText(rec.citta), plainText(rec.intervento)].filter(Boolean).join("  ·  "))}</div></div>`).join("")}
      </div>` : ""}
      ${impianti.length > 0
        // Gli impianti dell'azienda riempiono il fondo della pagina, come le fasce foto.
        // Una foto di serie sotto «I nostri impianti» sembrerebbe un impianto loro.
        ? `<h3 class="impianti-titolo">I nostri impianti</h3>
        <div class="foto-fascia impianti-fascia"><div class="impianti" style="grid-template-columns:repeat(${impianti.length},1fr);">
          ${impianti.map((src) => `<img src="${escHtml(src)}" alt="Impianto installato"/>`).join("")}
        </div></div>`
        : fasciaFotoPagina(d, "recensioni", "center 55%", true)}
    </div>
    ${footer(d, pageN, total)}
  </div>`;
}

function pageFAQ(d: FvPdfTemplateData, pageN: number, total: number, faqs = faqDellAzienda(d)): string {
  const testata = testataFv(d, "domande");
  return `<div class="page">
    ${header(d)}
    <div class="content">
      <div class="eyebrow">${escHtml(testata.occhiello)}</div>
      <h1 class="page-title">${titoloHtml(testata.titolo ?? "")}</h1>
      ${testata.intro ? `<p class="page-subtitle">${escHtml(testata.intro)}</p>` : ""}
      <div style="margin-top:4mm;">
        ${faqs.map((f) => `<div class="qa-item"><div class="qa-q">${escHtml(f.q)}</div><div class="qa-a">${escHtml(f.a)}</div></div>`).join("")}
      </div>
      ${fasciaFotoPagina(d, "faq", "center 40%", true)}
    </div>
    ${footer(d, pageN, total)}
  </div>`;
}

/**
 * I numeri che giustificano la decisione, presi dai calcoli del preventivo: solo
 * quelli che ci sono davvero (niente zeri, niente rientro oltre i 25 anni).
 */
function numeriDellImpianto(d: FvPdfTemplateData): Array<{ etichetta: string; valore: string; unita?: string; nota: string; tono?: "green" | "orange" }> {
  if (d.economia_azienda || d.economia_azienda_richiesta || isFvLocalIntervention(d.template)) return [];
  const out: Array<{ etichetta: string; valore: string; unita?: string; nota: string; tono?: "green" | "orange" }> = [];
  if (d.flows.produzione_kwh > 0) out.push({ etichetta: "Energia prodotta", valore: fmtNum(d.flows.produzione_kwh), unita: "kWh", nota: "ogni anno, dal primo", tono: "green" });
  if (d.flows.autosufficienza_pct > 0) out.push({ etichetta: "Autosufficienza", valore: fmtPct(d.flows.autosufficienza_pct, 0), nota: "del consumo di casa dal tuo sole" });
  if (d.scenario.risparmio_anno1_eur > 0) out.push({ etichetta: "Risparmio", valore: fmtEur(d.scenario.risparmio_anno1_eur), nota: Number(d.scenario.ricavi_rid_anno1_eur) > 0 ? "bolletta ed energia venduta, il primo anno" : "in bolletta, il primo anno", tono: "orange" });
  const rientro = d.scenario.payback_anni;
  if (rientro != null && rientro > 0 && rientro <= 25) {
    out.push({ etichetta: "Rientro", valore: Number.isInteger(rientro) ? fmtNum(rientro) : fmtNum(rientro, 1), unita: "anni", nota: "per ripagare l'impianto" });
  } else if (d.scenario.risparmio_25_anni_eur > 0) {
    out.push({ etichetta: "In 25 anni", valore: fmtEur(d.scenario.risparmio_25_anni_eur), nota: "di risparmio complessivo" });
  }
  return out;
}

/**
 * A occhio, l'altezza in mm di un riquadro della pagina: margini, titolo e righe da
 * ~90 caratteri. Serve a decidere se i numeri dell'impianto ci stanno: meglio
 * stimare largo e toglierli che mandarli sotto il piè di pagina (la pagina ha
 * altezza fissa, e quello che sborda si taglia).
 */
function altezzaRiquadro(testo: string, caratteriPerRiga = 90): number {
  const caratteri = testo.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().length;
  // 20 mm fissi: imbottitura, titolo e i margini, che fra figli di un flex non si fondono.
  return 20 + Math.max(1, Math.ceil(caratteri / caratteriPerRiga)) * 5.2;
}

function pageDecisione(d: FvPdfTemplateData, pageN: number, total: number): string {
  const fin = d.finanziamento;
  const business=!!modelloAzienda(d.template),sim=d.simulazione_azienda,b2b=d.economia_azienda?calcolaEconomiaAzienda(d.economia_azienda.input):null,periodo=d.economia_azienda?.input.parametri.modo==="leasing"?d.economia_azienda.input.parametri.leasing?.periodoMesi:d.economia_azienda?.input.parametri.periodoNoleggioMesi;
  const canone=b2b?.canonePeriodo,prezzo=canone!=null?Math.round(canone*(1+d.costi.iva_perc/100)*100)/100:d.costi.prezzo_vendita_iva_inclusa;
  // Rata e costo netto mensile solo con un finanziamento vero.
  const netto = fin && !isFvAccumulo(d.template) ? Math.max(0, fin.rata_mensile - d.scenario.risparmio_mensile_eur) : null;
  const docMeta = `${d.azienda.name}${d.azienda.vat_number ? ` · P.IVA ${d.azienda.vat_number}` : ""} · Doc ${d.progetto.numero} · ${fmtData(d.progetto.creato_il)}`;
  const urgenzaTitolo = plainText(d.template?.urgenza_titolo) || "Validità offerta";
  const urgenzaDescrizione = plainText(d.template?.urgenza_descrizione);
  const condizioni = d.template?.condizioni_legali_attivo === false ? "" : safeRichText(d.template?.condizioni_legali_testo);
  const noleggioNote = safeRichText(d.template?.noleggio_note_legali);
  const isNoleggioOperativo = Boolean(fin?.finanziaria?.toLowerCase().includes("noleggio"));
  const ctaTitolo = coverText(d.template?.pdf_cta_finale_titolo, "Pronto a\niniziare?");
  const ctaTesto = safeRichText(d.template?.pdf_cta_finale_testo);
  const consulenteDescrizione = plainText(d.template?.consulente_descrizione_default);
  // I numeri dell'impianto riempiono la pagina quando la firma non c'è più: escono
  // se lo spazio lasciato dai riquadri facoltativi basta (a pagina vuota ~108 mm).
  const numeri = numeriDellImpianto(d);
  const righeTitolo = ctaTitolo.split("\n").reduce((n, r) => n + Math.max(1, Math.ceil(r.length / 34)), 0);
  const occupato = [
    ctaTesto ? altezzaRiquadro(ctaTesto) : 0,
    d.template?.urgenza_attiva && urgenzaDescrizione ? altezzaRiquadro(`${urgenzaTitolo} ${urgenzaDescrizione}`) : 0,
    isNoleggioOperativo && noleggioNote ? altezzaRiquadro(noleggioNote) : 0,
    !haPaginaCondizioni(d) && condizioni ? altezzaRiquadro(condizioni, 110) : 0,
    consulenteDescrizione ? Math.max(0, Math.ceil(consulenteDescrizione.length / 45) - 2) * 4.5 : 0,
    Math.max(0, righeTitolo - 2) * 9.5,
  ].reduce((a, b) => a + b, 0);
  const sceltaFoto=d.template?.pdf_blocchi?.pagina_decisione as {foto?:unknown[]}|undefined;
  const fotoPersonalizzata=Array.isArray(sceltaFoto?.foto)&&sceltaFoto.foto.some(v=>typeof v==="string"&&v.trim());
  if(!business&&!d.economia_azienda&&!isFvLocalIntervention(d.template)&&!isNoleggioOperativo&&!fotoPersonalizzata&&occupato<=40){
    const extra=[d.template?.urgenza_attiva&&urgenzaDescrizione?`<p><strong>${escHtml(urgenzaTitolo)}</strong> ${escHtml(urgenzaDescrizione)}</p>`:"",!haPaginaCondizioni(d)&&condizioni?`<div class="rich-text"><strong>Condizioni commerciali</strong>${condizioni}</div>`:"",consulenteDescrizione?`<p>${escHtml(consulenteDescrizione)}</p>`:""].filter(Boolean).join("");
    const firma=d.anteprima_dimostrativa?"":`<strong>Come si firma</strong> Online, con il link ricevuto via email. Oppure su carta, nella pagina «Accettazione proposta»${haPaginaCondizioni(d)?", dopo le condizioni generali":" che segue"}: c’è il riepilogo e lo spazio per le firme.`;
    return `<div class="page">${header(d)}<div class="content">${htmlRiepilogoCasa(d,{titolo:d.template?.pdf_cta_finale_titolo?ctaTitolo:undefined,testoHtml:ctaTesto,extraHtml:extra,firmaHtml:firma})}</div>${footerDocumento(d,docMeta,pageN,total)}</div>`;
  }
  const conNumeri = numeri.length >= 3 && occupato <= 60;
  return `<div class="page">
    ${header(d)}
    <div class="content">
      <div class="eyebrow">La tua decisione</div>
      <h1 class="page-title">${renderCoverLines(ctaTitolo)}</h1>
      ${ctaTesto ? `<div class="callout callout-info">
        <span class="callout-icon">i</span>
        <div><strong>Prossimo passo</strong><div class="rich-text">${ctaTesto}</div></div>
      </div>` : ""}
      <div class="offer-box">
        <div class="offer-eyebrow">${sim?"Riepilogo della simulazione · non è un’offerta":`Riepilogo offerta · valida ${d.progetto.valido_giorni} giorni`}</div>
        <h3>${isFvAccumulo(d.template) ? `Aggiunta accumulo ${fmtNum(d.progetto.capacita_accumulo_kwh, 1)} kWh<br/>su impianto esistente` : isFvLocalIntervention(d.template) ? escHtml(fvInterventionLabel(d.template)) + "<br/>Limitato alle voci elencate" : `Impianto FV ${fmtNum(d.progetto.potenza_kwp, 1)} kWp${d.progetto.has_accumulo ? ` + accumulo ${fmtNum(d.progetto.capacita_accumulo_kwh, 1)} kWh` : ""}<br/>${business?"fornitura descritta":"chiavi in mano"}`}</h3>
        <div class="offer-num">${fmtEur(prezzo, 2)}</div>
        <div style="font-size:10pt;opacity:0.85;margin-top:2mm;position:relative;">${canone!=null?`Canone ogni ${periodo} mesi · `:""}IVA ${d.costi.iva_perc}% inclusa${business?`<br/>Valore della fornitura: ${fmtEur(d.costi.prezzo_vendita_iva_inclusa, 2)} IVA inclusa. Condizioni nel prospetto aziendale.`:""}${fin ? ` · ${fmtRata(fin.rata_mensile)}/mese × ${fin.durata_mesi} mesi (${escHtml(fin.finanziaria)}${fin.taeg_perc != null ? ` TAEG ${fmtNum(fin.taeg_perc, 2)}%` : ""})` : ""}${netto != null ? `<br/>Costo netto reale: <strong style="color:#FBBF24;">${fmtRata(netto)}/mese</strong> (rata − risparmio)` : ""}</div>
      </div>
      ${d.template?.urgenza_attiva && urgenzaDescrizione ? `<div class="callout callout-tip">
        <span class="callout-icon">★</span>
        <div><strong>${escHtml(urgenzaTitolo)}</strong>${escHtml(urgenzaDescrizione)}</div>
      </div>` : ""}
      ${isNoleggioOperativo && noleggioNote ? `<div class="callout callout-info">
        <span class="callout-icon">i</span>
        <div><strong>Nota noleggio operativo</strong><div class="rich-text">${noleggioNote}</div></div>
      </div>` : ""}
      ${conNumeri ? `<h3 style="font-size:11pt;color:#1E3A5F;margin:3mm 0 0;">${business?"I numeri dell’impianto":"Cosa ti porta a casa"}</h3>
      <div class="kpi-row cols-${numeri.length} grandi" style="margin-bottom:5mm;">
        ${numeri.map((n) => `<div class="kpi-block${n.tono ? ` ${n.tono}` : ""}"><div class="kpi-label">${escHtml(n.etichetta)}</div><div class="kpi-value">${escHtml(n.valore)}${n.unita ? ` <span class="unit">${escHtml(n.unita)}</span>` : ""}</div><div class="kpi-sub">${escHtml(n.nota)}</div></div>`).join("")}
      </div>` : ""}
      <div class="two-col">
        <div>
          <h3 style="font-size:11pt;color:#1E3A5F;margin-bottom:2mm;">${sim?"Per completare la proposta":"Per accettare la proposta"}</h3>
          <ol style="font-size:10pt;padding-left:5mm;line-height:1.8;color:#475569;">
            ${sim?"<li>Conferma consumi, configurazione e servizi richiesti</li><li>Verifica sopralluogo e condizioni della formula scelta</li>":"<li>Firma la proposta: online, con il link ricevuto via email, oppure su carta</li>"}
            ${fin ? `<li>Invia alla finanziaria i documenti richiesti</li>
            <li>Attendi l'esito della finanziaria</li>` : ""}
            <li>Avvio delle pratiche e sopralluogo tecnico</li>
          </ol>
        </div>
        <div>
          <h3 style="font-size:11pt;color:#1E3A5F;margin-bottom:2mm;">Per parlarne ancora</h3>
          <div style="font-size:10pt;line-height:2;color:#475569;">
            ${d.azienda.phone ? `${etichettaContatto("Telefono")}<strong>${escHtml(d.azienda.phone)}</strong><br/>` : ""}
            ${d.azienda.email ? `${etichettaContatto("Email")}<strong>${escHtml(d.azienda.email)}</strong><br/>` : ""}
            ${d.azienda.website ? `${etichettaContatto("Sito")}<strong>${escHtml(d.azienda.website)}</strong>` : ""}
            ${consulenteDescrizione ? `<div style="line-height:1.45;margin-top:2mm;">${escHtml(consulenteDescrizione)}</div>` : ""}
          </div>
        </div>
      </div>
      ${!haPaginaCondizioni(d) && condizioni ? `<div class="legal-box"><strong>Condizioni commerciali:</strong><div class="rich-text">${condizioni}</div></div>` : ""}
      ${fasciaFotoPagina(d, "decisione", "center 55%")}
      ${sim?`<div class="callout callout-info"><span class="callout-icon">i</span><div><strong>Simulazione non impegnativa.</strong> Configurazione e condizioni economiche devono essere confermate. Nessuna approvazione del concedente o proprietà finale è presunta.</div></div>`:`<div class="callout callout-info">
        <span class="callout-icon">i</span>
        <div><strong>Come si firma</strong>Online, con il link ricevuto via email. Oppure su carta, nella pagina «Accettazione proposta»${haPaginaCondizioni(d) ? ", dopo le condizioni generali" : " che segue"}: c'è il riepilogo di quello che si firma, e lo spazio per le firme.</div>
      </div>`}
    </div>
    ${footerDocumento(d, docMeta, pageN, total)}
  </div>`;
}

/**
 * La firma del contratto, su carta: dopo le condizioni generali, come nel documento
 * edile e nei Serramenti. Prima la firma stava nella pagina della decisione — si
 * firmava prima di leggere le condizioni — e una pagina della decisione piena
 * (testo del passo successivo, urgenza, noleggio) non aveva più posto per il prezzo.
 * Qui: che cosa si firma, la dichiarazione, le firme delle due parti, e sotto
 * l'approvazione specifica delle clausole (la seconda firma).
 */
function pageFirmaContratto(d: FvPdfTemplateData, pageN: number, total: number): string {
  const cliente = `${d.cliente.nome} ${d.cliente.cognome}`.trim();
  const fin = d.finanziamento;
  const docMeta = `${d.azienda.name}${d.azienda.vat_number ? ` · P.IVA ${d.azienda.vat_number}` : ""} · Doc ${d.progetto.numero} · ${fmtData(d.progetto.creato_il)}`;
  const luogo = indirizzoCompleto(d.cliente);
  const conCondizioni = haPaginaCondizioni(d);
  const clausole = conCondizioni ? condizioniInBlocchi(String(d.template?.condizioni_legali_testo ?? "")).clausole : [];
  const righe: Array<[string, string]> = [
    ["Impresa", [d.azienda.name, d.azienda.vat_number ? `P.IVA ${d.azienda.vat_number}` : null].filter(Boolean).join(" · ")],
    ["Committente", [cliente, d.cliente.dati_fiscali || (d.cliente.cf ? `CF ${d.cliente.cf}` : null)].filter(Boolean).join(" · ")],
    ...(d.cliente.cointestatario ? [["Cointestatario", [d.cliente.cointestatario, d.cliente.cointestatario_cf ? `CF ${d.cliente.cointestatario_cf}` : null].filter(Boolean).join(" · ")] as [string, string]] : []),
    ["Oggetto", isFvAccumulo(d.template) ? `Integrazione sistema di accumulo ${fmtNum(d.progetto.capacita_accumulo_kwh, 1)} kWh su impianto esistente, limitata alle voci elencate` : isFvLocalIntervention(d.template) ? `${fvInterventionLabel(d.template)}, limitato alle voci elencate` : `Impianto fotovoltaico ${fmtNum(d.progetto.potenza_kwp, 1)} kWp${d.progetto.has_accumulo ? ` con accumulo ${fmtNum(d.progetto.capacita_accumulo_kwh, 1)} kWh` : ""}, chiavi in mano`],
  ];
  if (luogo) righe.push(["Luogo dei lavori", luogo]);
  righe.push(["Documento", `Preventivo ${d.progetto.numero} del ${fmtData(d.progetto.creato_il)}`]);
  righe.push(["Importo", `${fmtEur(d.costi.prezzo_vendita_iva_inclusa, 2)} · IVA ${d.costi.iva_perc}% inclusa`]);
  if (fin) righe.push(["Pagamento", `${fmtRata(fin.rata_mensile)}/mese × ${fin.durata_mesi} mesi · ${fin.finanziaria}${fin.taeg_perc != null ? ` · TAEG ${fmtNum(fin.taeg_perc, 2)}%` : ""}`]);
  const scade = scadenzaDocumento(d.progetto.creato_il, d.progetto.valido_giorni);
  righe.push(["Validità", `${d.progetto.valido_giorni} giorni dalla data del documento${scade ? `, fino al ${scade}` : ""}`]);
  return `<div class="page">
    ${header(d)}
    <div class="content">
      <div class="eyebrow">Per accettazione</div>
      <h1 class="page-title">ACCETTAZIONE<br/>PROPOSTA</h1>
      <div class="firma-righe">
        ${righe.map(([k, v]) => `<div class="firma-riga${k === "Importo" ? " importo" : ""}"><span>${escHtml(k)}</span><span>${escHtml(v)}</span></div>`).join("")}
      </div>
      <div class="sig-box">
        <p class="sig-dich">Il Committente dichiara di aver ricevuto, letto e accettato la presente proposta in ogni sua parte — ${isFvLocalIntervention(d.template) ? "l'intervento descritto" : "l'impianto"}, l'importo${conCondizioni ? " e le condizioni generali di contratto che la accompagnano" : ""} — e ne sottoscrive il contenuto.</p>
        <div class="sig-grid">
          <div><div class="sig-line"></div><div class="sig-label">Luogo e data</div></div>
          <div><div class="sig-line"></div><div class="sig-label">Per l'impresa</div><div class="sig-name">${escHtml(d.azienda.name)}</div></div>
          <div><div class="sig-line"></div><div class="sig-label">Firma del committente</div><div class="sig-name">${escHtml(cliente)}</div></div>
          ${d.cliente.cointestatario ? `<div></div><div></div><div><div class="sig-line"></div><div class="sig-label">Firma del cointestatario</div><div class="sig-name">${escHtml(d.cliente.cointestatario)}</div></div>` : ""}
        </div>
      </div>
      ${clausole.length > 0 ? `
      <div class="cond-firma">
        <div class="cond-firma-titolo">Approvazione specifica (artt. 1341 e 1342 c.c.)</div>
        <p style="font-size:8pt;color:#64748B;margin-bottom:1.5mm;">Il Committente, dopo averle rilette, approva specificamente le clausole seguenti:</p>
        <ul class="cond-clausole${clausole.length > 6 ? " due-colonne" : ""}">${clausole.map((c) => `<li>${escHtml(c)}</li>`).join("")}</ul>
        <div class="cond-righe">
          <div><div class="cond-riga"></div><span>Luogo e data</span></div>
          <div><div class="cond-riga"></div><span>Seconda firma del Committente</span></div>
          ${d.cliente.cointestatario ? `<div></div><div><div class="cond-riga"></div><span>Seconda firma del Cointestatario</span></div>` : ""}
        </div>
      </div>` : ""}
      ${haModuloRecesso(d) ? `
      <p style="font-size:8.5pt;color:#94A3B8;margin-top:3mm;">
        Per recedere, quando ne ricorrono i presupposti, basta il modulo allegato nella pagina che segue, o una
        dichiarazione esplicita inviata a ${escHtml(d.azienda.email ?? d.azienda.name)}: non serve motivarla.
      </p>` : ""}
    </div>
    ${footerDocumento(d, docMeta, pageN, total)}
  </div>`;
}

// ─── ENTRY POINT ───────────────────────────────────────────────────────────

function hasRealMapImages(d: FvPdfTemplateData): boolean {
  const mi = d.map_images;
  return !!(mi && (mi.close || mi.medium || mi.overview || mi.wide));
}

/** Le pagine che escono davvero. Conteggio e disegno usano la stessa regola:
 *  prima il kit si disegnava con nome o voci ma si contava solo con la
 *  copertina, e il piè di pagina arrivava a «9 / 8». */
/**
 * Il testo delle condizioni, spezzato per articoli: markdown povero dell'editor
 * o HTML già ricco. I blocchi servono a impaginare — quindici articoli non
 * stanno in una pagina sola, e quello che sborda in un `.page` a misura fissa
 * non va a capo: sparisce sotto il piè di pagina.
 */
function condizioniInBlocchi(testo: string): { blocchi: string[]; clausole: string[] } {
  const grezzo = testo.trim();
  if (!grezzo) return { blocchi: [], clausole: [] };
  const rich=separaFirmeContratto(leggiTestoRiccoContratto(grezzo)).righe;
  if (rich.length) {
    const blocchi:string[]=[];const clausole:string[]=[];let inClausole=false;
    for(const [i,r] of rich.entries()) {
      if(r.tipo==='h1'||r.tipo==='h2') inClausole=/1341|approvare specificamente/i.test(r.testo);
      if(inClausole){if(r.tipo==='li')clausole.push(r.testo);continue;}
      if(i===0&&r.tipo==='h1'&&/condizioni generali/i.test(r.testo))continue;
      if(/<(?:p|h[1-6]|span)\b/i.test(grezzo)) r.parti=r.parti?.map(p=>({...p,stile:{...p.stile,dimensione:p.stile.dimensione??(r.tipo==='h1'?14:r.tipo==='h2'?11:10)}}));
      const size=Math.max(8.2,...(r.parti??[]).map(p=>p.stile.dimensione??8.2));
      const capacity=Math.max(150,Math.floor(1800*(10/size)**2*1.5/(r.interlinea??1.5)));
      for(const part of segmentaRigaContratto(r,capacity))blocchi.push(contrattoInHtml([part]));
    }
    return {blocchi,clausole};
  }
  const clausole: string[] = [];
  const blocchi: string[] = [];
  let corrente: string[] = [];
  let inElenco = false;
  let dentroLeClausole = false;
  const chiudiElenco = () => { if (inElenco) { corrente.push("</ul>"); inElenco = false; } };
  const chiudiBlocco = () => { chiudiElenco(); if (corrente.length) blocchi.push(corrente.join("")); corrente = []; };
  for (const riga of grezzo.replace(/\r\n/g, "\n").split("\n")) {
    const r = riga.trim();
    if (!r) continue;
    const titolo = /^(#{1,3})\s+(.+)$/.exec(r);
    const voce = /^[-*]\s+(.+)$/.exec(r);
    if (inElenco && !voce) chiudiElenco();
    if (titolo) {
      chiudiBlocco();
      dentroLeClausole = /1341|approvare specificamente/i.test(titolo[2]);
      // Il titolo generale non si ripete: la pagina ha già il suo. L'elenco delle
      // clausole sta nel riquadro della seconda firma.
      if (dentroLeClausole || (titolo[1].length === 1 && /condizioni generali/i.test(titolo[2]))) continue;
      corrente.push(`<h3 class="cond-art">${escHtml(titolo[2])}</h3>`);
      continue;
    }
    if (dentroLeClausole) { if (voce) clausole.push(voce[1]); continue; }
    if (voce) {
      if (!inElenco) { corrente.push("<ul>"); inElenco = true; }
      corrente.push(`<li>${escHtml(voce[1])}</li>`);
      continue;
    }
    corrente.push(`<p>${escHtml(r)}</p>`);
  }
  chiudiBlocco();
  return { blocchi, clausole };
}

/** Quanti articoli stanno in una pagina: misura a occhio sui caratteri, due colonne. */
function impaginaCondizioni(blocchi: string[]): string[][] {
  const PIENA = 6400;
  const pagine: string[][] = [];
  let corrente: string[] = [];
  let quanti = 0;
  for (const b of blocchi) {
    const rows=leggiTestoRiccoContratto(b);
    const peso=rows.reduce((sum,r)=>sum+(r.parti??[{testo:r.testo,stile:{}}]).reduce((n,p)=>n+p.testo.length*((p.stile.dimensione??8.2)/8.2)**2,0)*(r.interlinea??1.5)/1.5+120,0);
    if (corrente.length > 0 && quanti + peso > PIENA) { pagine.push(corrente); corrente = []; quanti = 0; }
    corrente.push(b);
    quanti += peso;
  }
  if (corrente.length) pagine.push(corrente);
  return pagine;
}

/**
 * Condizioni generali e firma: le pagine che rendono il preventivo un contratto.
 * Prima le condizioni stavano in un riquadrino in fondo all'ultima pagina, sotto
 * il blocco della firma — illeggibili, e senza niente da approvare a parte.
 */
function pagineCondizioni(d: FvPdfTemplateData, primoNumero: number, total: number): string[] {
  const testo = String(d.template?.condizioni_legali_testo ?? "");
  const { blocchi, clausole } = condizioniInBlocchi(testo);
  const gruppi = impaginaCondizioni(blocchi);
  const docMeta = `${d.azienda.name}${d.azienda.vat_number ? ` · P.IVA ${d.azienda.vat_number}` : ""} · Doc ${d.progetto.numero} · ${fmtData(d.progetto.creato_il)}`;
  return gruppi.map((gruppo, i) => {
    const ultima = i === gruppi.length - 1;
    const pageN = primoNumero + i;
    return `<div class="page">
    ${header(d)}
    <div class="content">
      ${i === 0 ? `<div class="eyebrow">Condizioni generali di contratto</div>
      <h1 class="page-title">Quello che<br/>firmiamo insieme.</h1>` : `<div class="eyebrow">Condizioni generali di contratto · segue</div>`}
      <div class="cond-testo">${gruppo.join("")}</div>
      ${ultima ? `<p style="font-size:7.5pt;color:#94A3B8;margin-top:3mm;">Segue la pagina della firma${clausole.length > 0 ? ", con l'approvazione specifica delle clausole" : ""}.</p>` : ""}
    </div>
    ${footerDocumento(d, docMeta, pageN, total)}
  </div>`;
  });
}

/**
 * Il modulo di recesso, allegato quando le condizioni prevedono il recesso del
 * consumatore. Il fotovoltaico si vende quasi sempre a casa del cliente: è il caso
 * in cui il modulo va consegnato con il contratto, altrimenti il termine per
 * recedere non è più di 14 giorni ma si allunga di un anno.
 */
function pageModuloRecesso(d: FvPdfTemplateData, pageN: number, total: number): string {
  const docMeta = `${d.azienda.name}${d.azienda.vat_number ? ` · P.IVA ${d.azienda.vat_number}` : ""} · Doc ${d.progetto.numero} · ${fmtData(d.progetto.creato_il)}`;
  const destinatario = [escHtml(d.azienda.name), d.azienda.email ? escHtml(d.azienda.email) : null].filter(Boolean).join(" — ");
  return `<div class="page">
    ${header(d)}
    <div class="content">
      <div class="eyebrow">Allegato</div>
      <h1 class="page-title">${escHtml(MODULO_RECESSO.titolo)}.</h1>
      <p style="font-size:9pt;color:#64748B;max-width:150mm;margin-bottom:5mm;">${escHtml(MODULO_RECESSO.istruzioni)}</p>
      <div class="recesso-box">
        <p><strong>Destinatario:</strong> ${destinatario}</p>
        <p style="margin-top:3mm;">${escHtml(MODULO_RECESSO.dichiarazione(d.progetto.numero))}</p>
        ${MODULO_RECESSO.campi.map((c) => `<div class="recesso-campo"><span>${escHtml(c)}</span><div class="recesso-riga"></div></div>`).join("")}
        <div class="cond-righe" style="margin-top:10mm;">
          <div><div class="cond-riga"></div><span>${escHtml(MODULO_RECESSO.firme[0])}</span></div>
          <div><div class="cond-riga"></div><span>${escHtml(MODULO_RECESSO.firme[1])}</span></div>
        </div>
      </div>
    </div>
    ${footerDocumento(d, docMeta, pageN, total)}
  </div>`;
}

/**
 * L'azienda allega il modulo di recesso: un interruttore del modello, spento di
 * serie dal 21/09/2026. Serve a chi firma con un privato a casa sua o a distanza.
 */
function haModuloRecesso(d: FvPdfTemplateData): boolean {
  return haPaginaCondizioni(d) && d.template?.modulo_recesso_attivo === true;
}

/** Quante pagine prendono le condizioni generali. */
function quantePagineCondizioni(d: FvPdfTemplateData): number {
  if (!haPaginaCondizioni(d)) return 0;
  return impaginaCondizioni(condizioniInBlocchi(String(d.template?.condizioni_legali_testo ?? "")).blocchi).length;
}

/**
 * Le pagine del contratto, che seguono la decisione: le condizioni generali, la
 * firma (sempre: è lì che la proposta si accetta su carta) e il modulo di recesso.
 */
function quantePagineContratto(d: FvPdfTemplateData): number {
  return quantePagineCondizioni(d) + 1 + (haModuloRecesso(d) ? 1 : 0);
}

function pagineDaDisegnare(d: FvPdfTemplateData): FvPdfPageOrderItem[] {
  const hasMap = hasRealMapImages(d);
  const commerciale = leggiDisegnoCommerciale(d.progetto.layout_overlay);
  return normalizeFvPdfPagesOrder(d.template?.pdf_pages_order).filter((page) => {
    if(isFvPaginaAzienda(page.id)&&(!modelloAzienda(d.template)||!d.economia_azienda))return false;
    if(page.id==="giorno_sera"&&(!!d.economia_azienda||!!modelloAzienda(d.template)||isFvLocalIntervention(d.template)||d.configurationOnly))return false;
    if(page.id==="schede_prodotti"&&isFvLocalIntervention(d.template))return false;
    if(page.id==="chi_siamo"&&!righeChiSiamoFv(d).length&&!imageHref(d.template?.foto_team_url))return false;
    if(page.id==="ambito_offerta"&&(!leggiAmbitoOffertaFv(d.template?.pdf_blocchi).attivo||!gruppiAmbitoOffertaFv(d).length))return false;
    if(page.id==="schede_prodotti"&&!d.componenti.length)return false;
    if(page.id==="monitoraggio"&&!leggiMonitoraggioFv(d.template?.pdf_blocchi).attivo)return false;
    if(d.simulazione_azienda&&page.id==="decisione"&&!modelloAzienda(d.template))return false;
    if (preventivoSenzaMappa(d.progetto.layout_overlay) && (page.id === "anteprima" || page.id === "piano_tetto")) return false;
    if (d.economia_azienda && [...(!modelloAzienda(d.template)?["produzione","flussi"]:[]),"risparmio","costi_futuri","piano_pagamento","bollette_240","cassa_25","co2"].includes(page.id)) return false;
    if (d.configurationOnly && ['produzione','flussi','risparmio','costi_futuri','piano_pagamento','bollette_240','cassa_25','co2','decisione'].includes(page.id)) return false;
    if (isFvLocalIntervention(d.template) && d.template?.pdf_blocchi?.modulo_intervento !== "nuovo" && FV_ACCUMULO_PAGINE_NON_APPLICABILI.has(page.id)) return false;
    if (isFvLocalIntervention(d.template) && page.id === "componenti" && d.componenti.length === 0) return false;
    if (!page.visible&&!(modelloAzienda(d.template)&&FV_AZIENDA_PAGINE_OBBLIGATORIE.has(page.id))) return false;
    // Senza immagini satellite reali l'anteprima non ha niente da mostrare.
    if (page.id === "anteprima" && (!hasMap || commerciale)) return false;
    // Il piano di posa esce solo se è stato disegnato e la vista satellitare è arrivata.
    if (page.id === "piano_tetto" && !(commerciale?.pannelli.length || (d.piano_tetto?.img && d.piano_tetto.moduli > 0))) return false;
    if (page.id === "piano_tetto" && commerciale && !quantePagineTetto(d)) return false;
    // Rata, TAN e TAEG esistono solo con un finanziamento vero.
    if (page.id === "piano_pagamento" && (!d.finanziamento||d.modalita_pagamento?.tipo==="diretto"||d.modalita_pagamento?.tipo==="noleggio")) return false;
    // Senza cassa calcolata non c'è niente da proiettare sui 25 anni.
    if (page.id === "cassa_25" && d.scenario.cassa_anno_per_anno.length === 0) return false;
    // Le domande frequenti sono quelle scritte dall'azienda.
    if (page.id === "faq" && faqDellAzienda(d).length === 0) return false;
    // «Dicono di noi»: un voto, una recensione o una foto di impianto, altrimenti niente.
    if (page.id === "recensioni" && !haPaginaRecensioni(d)) return false;
    // Un blocco senza voci né foto non esce.
    if (page.id in PAGINE_BLOCCO && !bloccoHaContenuto(d, page.id as PaginaBlocco)) return false;
    return true;
  });
}

function haPaginaKit(d: FvPdfTemplateData): boolean {
  return !!(d.bundle && (d.bundle.nome || (d.bundle.voci ?? []).length > 0));
}

/** Le condizioni generali si stampano quando ci sono e l'azienda non le ha spente. */
function haPaginaCondizioni(d: FvPdfTemplateData): boolean {
  return d.template?.condizioni_legali_attivo !== false
    && Boolean(String(d.template?.condizioni_legali_testo ?? "").trim());
}

export function getFvPdfRenderedPagesCount(d: FvPdfTemplateData): number {
  if(d.simulazione_azienda_compatta&&d.simulazione_azienda&&d.economia_azienda)return pagineSimulazioneAzienda(d).length;
  const macroPages = dedicatedMacroPages(d);
  // Il contratto (condizioni, firma, modulo di recesso) si conta con la decisione,
  // che lo porta con sé.
  return 1 + (imageHref(d.render_impianto?.img)?1:0) + (d.economia_azienda&&!modelloAzienda(d.template)?sezioniEconomiaAzienda(d.economia_azienda).length:0) + (haPaginaKit(d) ? 1 : 0) + pagineDaDisegnare(d).reduce((count, page) => (
    count + (page.id === "investimento" ? gruppiInclusi(d).length : page.id === "piano_tetto" ? quantePagineTetto(d) : isFvPaginaAzienda(page.id)&&d.economia_azienda?capitoliEconomiaAzienda(d.economia_azienda,d.template?.pdf_blocchi)[page.id].length:page.id === "macro_categorie" ? macroPages.length : page.id === "chi_siamo" ? gruppiChiSiamoFv(d).length : page.id === "ambito_offerta" ? gruppiAmbitoOffertaFv(d).length : page.id === "componenti" ? pagineFornitura(d).length : page.id === "schede_prodotti" ? gruppiSchedeProdotti(d).length : page.id === "faq" ? gruppiFaq(d).length : page.id === "decisione" ? d.simulazione_azienda||d.anteprima_dimostrativa?1:1 + quantePagineContratto(d) : 1)
  ), 0);
}

// ─── TEMA: i colori dell'azienda ────────────────────────────────────────────
// Il foglio di stile e i grafici sono scritti col blu (#1E3A5F) e l'arancio
// (#F97316) di serie. Se l'azienda ha scelto i suoi colori, si sostituiscono
// nell'HTML finito: così cambiano insieme copertina, titoli, tabelle e grafici,
// senza riscrivere 1.800 righe di stile. Ogni variante è calcolata perché il
// testo resti leggibile (un marchio lime diventa un verde oliva per i fondi).
const BLU_DI_SERIE = "#1E3A5F";
const ARANCIO_DI_SERIE = "#F97316";

export function applicaTemaFv(html: string, template: FvPdfTemplateData["template"] | null | undefined): string {
  const primario = normalizzaHex(template?.colore_primario);
  const accento = normalizzaHex(template?.colore_accento);
  const cambiaPrimario = !!primario && primario !== BLU_DI_SERIE;
  const cambiaAccento = !!accento && accento !== ARANCIO_DI_SERIE;
  if (!cambiaPrimario && !cambiaAccento&&!modelloAzienda(template)) return html;
  // Le foto incorporate (base64) sono megabyte: le sostituzioni di colore le attraverserebbero una a una
  // (fino a undici passate sul documento intero). Si mettono da parte, si cambiano i colori sul resto
  // e si rimettono: i colori non possono stare in un base64, il risultato è lo stesso.
  const immagini: string[] = [];
  let out = html.replace(/data:[\w.+\/-]+;base64,[A-Za-z0-9+\/=]+/g, (m) => {
    immagini.push(m);
    return `\u0000IMG${immagini.length - 1}\u0000`;
  });
  if(modelloAzienda(template)){const blu=fondoPerTestoBianco(primario||BLU_DI_SERIE);out=out.replace(/#173f3c/gi,blu).replace(/#497b72/gi,blu);}
  if (primario && primario !== BLU_DI_SERIE) {
    const fondo = fondoPerTestoBianco(primario);
    // Ordine: prima le varianti, poi il colore base (che è sottostringa di nessuna).
    out = out
      .replace(/#0F2542/gi, scurisci(fondo, 0.35))   // angolo scuro del gradiente di copertina
      .replace(/#2C5184/gi, schiarisci(fondo, 0.18)) // angolo chiaro del gradiente di copertina
      .replace(/#0F1A2E/gi, scurisci(fondo, 0.5))    // celle dei pannelli nei disegni
      .replace(/#1E3A5F/gi, fondo);
  }
  if (accento && accento !== ARANCIO_DI_SERIE) {
    const fondoCopertina = primario ? fondoPerTestoBianco(primario) : BLU_DI_SERIE;
    out = out
      .replace(/#C2410C/gi, testoSuChiaro(accento, "#FFEDD5"))          // testo dell'accento sui riquadri chiari
      .replace(/#FBBF24/gi, testoSuScuro(schiarisci(accento, 0.2), fondoCopertina, 3)) // evidenze sulla copertina scura
      .replace(/#FFEDD5/gi, schiarisci(accento, 0.86))
      .replace(/#FED7AA/gi, schiarisci(accento, 0.72))
      .replace(/#FEF3C7/gi, schiarisci(accento, 0.9))
      .replace(/249,\s*115,\s*22/g, rgbElenco(accento))
      .replace(/#F97316/gi, accento);
  }
  return immagini.length ? out.replace(/\u0000IMG(\d+)\u0000/g, (_m, i) => immagini[Number(i)]) : out;
}

function renderFvPdfHtmlBase(d: FvPdfTemplateData): string {
  if(modelloAzienda(d.template)&&!d.configurationOnly){if(!d.economia_azienda)throw new Error("Completa e conferma l’analisi aziendale nella fase Finanza prima di generare il documento.");verificaFormulaModelloAzienda(d.template,d.economia_azienda.input.parametri.modo);}
  if(d.simulazione_azienda_compatta&&d.simulazione_azienda&&d.economia_azienda)return renderSimulazioneAzienda(d);
  // Live editor and server export must resolve the same contract fields.
  // On the server these may already be resolved; substitution is idempotent.
  if(d.template?.condizioni_legali_testo) d={...d,template:{...d.template,condizioni_legali_testo:substituteMergeTags(d.template.condizioni_legali_testo,{
    cliente:{nome:d.cliente.nome,cognome:d.cliente.cognome,nome_completo:nomeCommittenti(d.cliente)},
    azienda:{ragione_sociale:d.azienda.name,email:d.azienda.email??'',telefono:d.azienda.phone??''},
    cantiere:{indirizzo:indirizzoCompleto(d.cliente)},
    preventivo:{numero:d.progetto.numero,iva:aliquotaContrattoFv(d.costi.iva_perc),data:fmtData(d.progetto.creato_il),totale:fmtEur(d.costi.prezzo_vendita_iva_inclusa, 2),piano_pagamenti:plainText((d.template as {condizioni_pagamento_testo?:string}).condizioni_pagamento_testo)||'come da piano di pagamento concordato'},
  })}};
  if(d.economia_azienda||d.economia_azienda_richiesta)d={...d,finanziamento:null,modalita_pagamento:null,costi:{...d.costi,detrazione_eur:0,detrazione_perc:0,costo_netto_dopo_detrazione:d.costi.prezzo_vendita_iva_inclusa}};
  if(d.economia_azienda&&modelloAzienda(d.template)){
    const input=d.economia_azienda.input,orario=input.parametri.bilancioOrario?flussiAnnoOrarioFv(input.produzioneAnnua,input.parametri.consumiMensili.reduce((a,b)=>a+b,0),input.parametri.bilancioOrario):null,r=calcolaEconomiaAzienda(input),mesi=r.mesi.filter(m=>m.mese>0&&m.mese<=12),produzione=mesi.reduce((n,m)=>n+m.produzione,0),autoconsumo=mesi.reduce((n,m)=>n+m.autoconsumo,0),consumo=orario?.consumo??input.parametri.consumiMensili.reduce((a,b)=>a+b,0),ceduto=mesi.reduce((n,m)=>n+m.immissione,0),rete=consumo-autoconsumo;
    d={...d,progetto:{...d.progetto,consumo_annuo_kwh:consumo},flows:{...(orario?{perdite_accumulo_kwh:orario.perditeAccumulo,energia_accumulo_finale_kwh:orario.energiaFinaleBatteria}:{}),produzione_kwh:produzione,autoconsumo_kwh:autoconsumo,ceduto_rete_kwh:ceduto,prelievo_rete_kwh:rete,autoconsumo_pct:produzione?autoconsumo/produzione:0,autosufficienza_pct:consumo?autoconsumo/consumo:0,consumo_da_rete_pct:consumo?rete/consumo:0,consumo_da_fv_pct:consumo?autoconsumo/consumo:0}};
  }
  const macroPages = dedicatedMacroPages(d);
  const orderedPages = pagineDaDisegnare(d);
  const TOTAL = getFvPdfRenderedPagesCount(d);
  let pageN = 1;
  const pages: string[] = [];
  const sectionParts = new Map<string, number>();
  // Metadata on the existing first child: no extra boxes or style changes.
  // Keep the historical outer page tag intact for PDF page-count consumers.
  const append = (section: string, ...htmlPages: string[]) => {
    for (const html of htmlPages) {
      const part = sectionParts.get(section) ?? 0;
      sectionParts.set(section, part + 1);
      pages.push(html.replace(/<div class="page">(\s*)<([a-z][\w-]*)/, `<div class="page">$1<$2 data-fv-section="${section}" id="fv-section-${section}-${part}"`));
    }
  };
  append("cover", pageCover(d));
  // Pagina del kit subito dopo la copertina, quando il kit ha un nome o delle voci.
  if (haPaginaKit(d)) {
    append("kit", pageBundleKit(d, ++pageN, TOTAL));
  }
  if(imageHref(d.render_impianto?.img))append("render_impianto",`<div class="page">${header(d)}<div class="content"><div class="eyebrow">Configurazione proposta</div><h1 class="page-title">L’impianto sulla<br/>${d.economia_azienda||modelloAzienda(d.template)?"copertura aziendale":"tua copertura"}.</h1><p class="page-subtitle">${fmtNum(d.progetto.potenza_kwp,1)} kWp · ${d.progetto.numero_pannelli} moduli · disposizione commerciale.</p><img src="${escHtml(imageHref(d.render_impianto!.img)!)}" style="width:100%;height:125mm;object-fit:contain" alt="Render dell’impianto fotovoltaico sul tetto"/><div class="callout callout-info"><span class="callout-icon">i</span><div>${escHtml(d.render_impianto!.didascalia)}</div></div></div>${footer(d,++pageN,TOTAL)}</div>`);
  let economiaInserita=false;
  const appendEconomia=()=>{if(economiaInserita||!d.economia_azienda||modelloAzienda(d.template))return;economiaInserita=true;append("economia_azienda",...sezioniEconomiaAzienda(d.economia_azienda).map(contenuto=>`<div class="page">${header(d)}<div class="content" style="font-size:10pt;line-height:1.5">${contenuto}</div>${footer(d,++pageN,TOTAL)}</div>`));};
  for (const page of orderedPages) {
    if(page.id==="decisione")appendEconomia();
    if(isFvPaginaAzienda(page.id)&&d.economia_azienda){append(page.id,...capitoliEconomiaAzienda(d.economia_azienda,d.template?.pdf_blocchi)[page.id].map(contenuto=>`<div class="page">${header(d)}<div class="content" style="font-size:10pt;line-height:1.5">${contenuto}</div>${footer(d,++pageN,TOTAL)}</div>`));continue;}
    switch (page.id) {
      case "investimento":
        append(page.id, ...gruppiInclusi(d).map((voci, i, gruppi) => pageInvestimento(d, ++pageN, TOTAL, voci, i, gruppi.length)));
        break;
      case "anteprima":
        append(page.id, pageAnteprima(d, ++pageN, TOTAL));
        break;
      case "piano_tetto":
        for (const vista of visteTettoDocumento(d)) append(page.id, vista.tipo === "satellite" ? pageSatelliteTetto(d, ++pageN, TOTAL) : vista.tipo === "3d" ? pageTetto3D(d, ++pageN, TOTAL, vista.da) : pagePianoTetto(d, ++pageN, TOTAL));
        break;
      case "componenti":
        // Pagina tabellare «Composizione della fornitura» (foto prodotto,
        // descrizione, specifiche, quantità + totale chiavi in mano) al posto
        // delle vecchie card. Copre tutti i modelli FV (full, elettrico, conto
        // termico, clima…) perché è lo stesso template.
        {
          const gruppi = pagineFornitura(d);
          let uscite = 0;
          append(page.id, ...gruppi.map((righe, i) => {
            const html = pageComposizioneFornitura(d, ++pageN, TOTAL, righe, i === gruppi.length - 1, i, uscite);
            uscite += righe.length;
            return html;
          }));
        }
        break;
      case "schede_prodotti":
        append(page.id,...gruppiSchedeProdotti(d).map((gruppo,i)=>pageSchedeProdotti(d,gruppo,++pageN,TOTAL,i)));
        break;
      case "monitoraggio":
        append(page.id,`<div class="page">${header(d)}<div class="content">${htmlMonitoraggioFv(leggiMonitoraggioFv(d.template?.pdf_blocchi),d.blocchi_foto?.monitoraggio?.[0]?.src??IMMAGINE_MONITORAGGIO_FV)}</div>${footer(d,++pageN,TOTAL)}</div>`);
        break;
      case "giorno_sera":
        append(page.id,`<div class="page">${header(d)}<div class="content">${htmlGiornoSeraCasa(d.progetto.has_accumulo)}</div>${footer(d,++pageN,TOTAL)}</div>`);
        break;
      case "macro_categorie":
        append(page.id, ...macroPages.map((macro) => pageMacroCategoriaDedicata(d, macro, ++pageN, TOTAL)));
        break;
      case "produzione":
        append(page.id, pageProduzione(d, ++pageN, TOTAL));
        break;
      case "flussi":
        append(page.id, pageFlussi(d, ++pageN, TOTAL));
        break;
      case "risparmio":
        append(page.id, pageRisparmio(d, ++pageN, TOTAL));
        break;
      case "costi_futuri":
        append(page.id, pageCostiFuturi(d, ++pageN, TOTAL));
        break;
      case "piano_pagamento":
        if (d.finanziamento) append(page.id, pagePiano(d, d.finanziamento, ++pageN, TOTAL));
        break;
      case "bollette_240":
        append(page.id, pageBollette240(d, ++pageN, TOTAL));
        break;
      case "cassa_25":
        append(page.id, pageCassa25(d, ++pageN, TOTAL));
        break;
      case "co2":
        append(page.id, pageCO2(d, ++pageN, TOTAL));
        break;
      case "chi_siamo":
        append(page.id,...gruppiChiSiamoFv(d).map((righe,i)=>pageChiSiamoFv(d,righe,i,++pageN,TOTAL)));
        break;
      case "ambito_offerta":
        append(page.id,...gruppiAmbitoOffertaFv(d).map((righe,i)=>pageAmbitoOffertaFv(d,righe,i,++pageN,TOTAL)));
        break;
      case "garanzie":
        append(page.id, pageGaranzie(d, ++pageN, TOTAL));
        break;
      case "iter":
        append(page.id, pageIter(d, ++pageN, TOTAL));
        break;
      case "faq":
        append(page.id, ...gruppiFaq(d).map(group => pageFAQ(d, ++pageN, TOTAL, group)));
        break;
      case "recensioni":
        append(page.id, pageRecensioni(d, ++pageN, TOTAL));
        break;
      case "come_funziona":
      case "protezione":
      case "controlli":
      case "documenti":
      case "diario":
        append(page.id, pageBlocco(d, page.id, ++pageN, TOTAL));
        break;
      case "decisione":
        append(page.id, pageDecisione(d, ++pageN, TOTAL));
        if(d.simulazione_azienda||d.anteprima_dimostrativa)break;
        // Le condizioni si firmano dopo averle lette: prima le condizioni, poi la
        // pagina della firma, poi il modulo di recesso se le condizioni lo prevedono.
        if (haPaginaCondizioni(d)) {
          const nuove = pagineCondizioni(d, pageN + 1, TOTAL);
          pageN += nuove.length;
          append("condizioni", ...nuove);
        }
        append("firma", pageFirmaContratto(d, ++pageN, TOTAL));
        if (haModuloRecesso(d)) append("recesso", pageModuloRecesso(d, ++pageN, TOTAL));
        break;
    }
  }

  appendEconomia();
  return applicaTemaFv(`<!DOCTYPE html>
<html lang="it">
<head>
<meta charset="UTF-8">
<title>Preventivo Fotovoltaico — ${escHtml(nomeCommittenti(d.cliente))} — ${escHtml(d.progetto.numero)}</title>
<link href="https://fonts.googleapis.com/css2?family=Outfit:wght@400;500;600;700;800&family=Inter+Tight:wght@400;500;600;700&display=swap" rel="stylesheet">
<style>${STYLE}${cssVesteAzienda(d.azienda.company_id)}${cssLogoFv(d)}${d.configurationOnly ? '\n@media screen {body{padding:0;background:#e2e8f0;overflow-x:hidden}.page{margin:0 0 10mm;box-shadow:none}}' : ''}</style>
</head>
<body>
${d.configurationOnly ? '' : renderPdfActionBar(d)}
${pages.join("\n")}
<script>
  // Auto-print se ?print=1 (per "Stampa PDF" automatica)
  if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('print') === '1' && !document.querySelector('[data-fv-google-pdf]')) {
    window.addEventListener('load', function() { setTimeout(function() { window.print(); }, 600); });
  }
</script>
</body>
</html>`, d.template);
}

/** Personalizzazioni editoriali del modello, applicate allo stesso HTML usato dall’export. */
export function renderFvPdfHtml(d:FvPdfTemplateData):string{return personalizzaDocumentoFv(renderFvPdfHtmlBase(d),d.template?.pdf_blocchi,contestoPersonalizzazioneFv(d));}
