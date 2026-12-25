import {leggiVista} from "@/lib/moduli-vendita/visteOfferta";
import { progressionePubblica, riepilogoProgressivo, type ProgressioneVoce } from "@/lib/preventivi/progressioneVoce";
import { SALES_AREAS } from "@/lib/moduli-vendita/areas";
/**
 * Dal modulo al documento condiviso.
 *
 * Gli otto moduli hanno progetti, modelli e computi con la stessa forma, salvo
 * tre differenze vere: i nomi dei campi di copertina (`pdf_cover_*` per sei
 * moduli, `cover_*` per i tetti, misti per le piscine), la scala dell'opacità
 * (0–100 oppure 0–1) e qualche dato d'intervento in più (falde, punti luce,
 * tipo di piscina). Qui si leggono tutte le varianti, così il documento non
 * deve sapere da quale modulo arrivano i dati.
 */
import { intestatoAdEnte, rigaDatiFiscali, tipoCliente } from "@/lib/preventivatore/datiFiscaliCliente";
import { calcRigaImporto } from "@/lib/preventivi/calcoliComputo";
import { fontePerCliente } from "@/lib/preventivi/fontePerCliente";
import { applicaMergeTagModulo, scadenzaDaGiorni } from "@/lib/mergeTagsModuli";
import { valoriConNoti } from "../../../../supabase/functions/_shared/campiContratto";
import { leggiTestoRiccoContratto, separaFirmeContratto } from '../../../../supabase/functions/_shared/testoRiccoContratto';
import { renderTemplateText, buildStandardReplacements } from "@/lib/pdf/renderTemplateText";
import { COLORE_DI_FABBRICA_MARCHIO, coloreDelDocumento as coloreDocumento, normalizzaHex } from "../../../../supabase/functions/_shared/temaColori";
import { condizioniStandard, type SettoreCondizioni } from "@/lib/condizioniStandard";
import { secondarioDelModello, tipografiaDaModello } from "./temaDocumento";
import { leggiOrdine, leggiPagineLibere } from "./ordineCapitoli";
import { testiPerPdf } from "../../../../supabase/functions/_shared/testoPerPdf";
import { leggiVotiOnline } from "../../../../supabase/functions/_shared/recensioniOnline";
import { leggiTestata, pagineConTestata, type PaginaConTestata, type TestataPagina } from "../../../../supabase/functions/_shared/testatePagine";
import { IMMOBILI, interventoInParole, parolaDelCodice, unitaInParole } from "./paroleDeiCodici";
import {
  BLOCCHI, eFotoDiSerie, leggiBlocco, leggiFotoPagina, RIEMPIMENTI_EDILI, settoreBlocchi, type ChiaveBlocco, type ChiaveFotoPagina,
} from "../../../../supabase/functions/_shared/blocchiPreventivo";
import { conOrigine, fotoPerIlPdf } from "@/lib/pdf/fotoBlocchi";
import { leggiEsigenze } from "@/lib/preventivatore/esigenze";
import { descrizioneBreve, testoDelListino, testoScritto } from "@/lib/moduli/testoProdotto";
import { rateDelPreventivo, sceltaFinanziariaDelPreventivo } from "@/lib/preventivi/finanziamentoLite";
import { leggiPianoPagamento, pianoCompleto, quandoSiPaga, rateConImporti, terminePiano, testoRitenutaPiano } from "@/lib/preventivi/pianoPagamento";
import { fasiDaStampare, leggiCronoprogramma } from "@/lib/preventivi/cronoprogramma";
import { condizioniTolteDalPdf, haTesto } from "@/lib/preventivi/condizioniDelPreventivo";
import {
  CHIAVE_ARCHIVIO, condizioniDelPdf, documentoPartito, type ArchivioDelDocumento,
} from "../../../../supabase/functions/_shared/condizioniArchivio";

/**
 * Le fasi del cantiere nel PDF: quelle scritte su QUESTO preventivo, se ci sono; altrimenti quelle del modello.
 * Un bagno e una ristrutturazione non durano uguale, e prima raccontavano gli stessi tempi.
 */
function cronoprogrammaDelDocumento(delPreventivo: unknown, delModello: unknown): DocEdileFase[] {
  const proprie = fasiDaStampare(leggiCronoprogramma(delPreventivo));
  if (proprie.length > 0) return proprie.map((f) => ({ fase: f.fase, durata: f.durata, descrizione: f.descrizione }));
  return elenco<DocEdileFase>(delModello).filter((x) => stringa(x?.fase));
}

/**
 * Le rate del preventivo come le stampa il PDF. Un piano che non copre il prezzo non esce: il cliente vedrebbe un
 * piano che non torna, e la frase del modello è meno sbagliata di una tabella incompleta.
 */
function pianoDelDocumento(raw: unknown, totale: number) {
  const piano = leggiPianoPagamento(raw);
  if (!pianoCompleto(piano)) return null;
  return {
    righe: rateConImporti(piano, totale).map((r) => ({
      nome: r.nome,
      // Il termine entra nel «quando»: è una condizione del contratto, non un dettaglio.
      quando: [quandoSiPaga(r), terminePiano(r)].filter(Boolean).join(", pagamento "),
      percent: r.percent, importo: r.importo,
      // Una rata a misura non promette un importo: quello scritto è la quota indicativa.
      aMisura: r.previsione === true,
    })),
    // La ritenuta di garanzia è una condizione del contratto: si scrive per esteso (15/11/2026).
    note: [piano!.note, testoRitenutaPiano(piano!.ritenuta)].filter(Boolean).join(" ") || null,
  };
}
import { datiSocietariDa, righeSocietarie } from "../../../../supabase/functions/_shared/datiSocietari";
import { nomeCointestatario } from "@/lib/preventivatore/cointestatario";
import type {
  DocEdileCapitolo, DocEdileDati, DocEdileFoto, DocEdileModello, DocEdileModulo,
  DocEdileOpzioniComputo, DocEdileTotali, DocEdileVoceElenco, DocEdileFaq, DocEdileFase,
  DocEdileTestimonianza,
} from "./documentoEdileTipi";

type Grezzo = Record<string, unknown>;

const stringa = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
/** Ambiente e materiale davanti al dettaglio (l'altezza della riga del PDF la misura `altezzaTesto`, che conta anche gli a capo). */
const conEtichetta = (etichetta: string, base: string | null | undefined): string | null =>
  etichetta ? (base ? `${etichetta} — ${base}` : etichetta) : (base ?? null);
/**
 * La data del documento, per esteso. È quella del preventivo (`created_at`): copertina, testata e
 * riquadro di accettazione portavano invece il giorno della stampa, così lo stesso foglio diceva due
 * date diverse — l'Art. 1 delle condizioni «preventivo … del 28/09/2026» e la copertina «30 novembre
 * 2026». Il giorno della generazione resta nel piè, dove è un dato tecnico.
 */
export const dataPerEsteso = (iso: unknown): string | null => {
  const t = typeof iso === "string" ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? new Date(t).toLocaleDateString("it-IT", { day: "numeric", month: "long", year: "numeric" }) : null;
};
/**
 * La descrizione estesa che ripete il nome della riga non si stampa due volte. I preventivi scritti
 * dal bot WhatsApp e da Silvio salvano `name` e `description` uguali, e il documento stampava la voce
 * e subito sotto, in grigio, la stessa frase (22 righe su 30 di OFF-2026-008).
 */
const stessoTesto = (a: string | null | undefined, b: string | null | undefined): boolean => {
  const n = (v: string | null | undefined) => (v ?? "").replace(/\s+/g, " ").replace(/[.;:,\s]+$/, "").trim().toLowerCase();
  const x = n(a);
  return x.length > 0 && x === n(b);
};
const numero = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const unoDi = <T extends string>(v: unknown, ammessi: readonly T[], ripiego: T): T =>
  typeof v === "string" && (ammessi as readonly string[]).includes(v) ? (v as T) : ripiego;
const elenco = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);

/** Legge `pdf_cover_<chiave>` e, se manca, `cover_<chiave>` (tetti, campi storici). */
function cover(t: Grezzo, chiave: string): unknown {
  const nuovo = t[`pdf_cover_${chiave}`];
  return nuovo !== undefined && nuovo !== null && nuovo !== "" ? nuovo : t[`cover_${chiave}`];
}

export interface ProgettoComune {
  code: string | null;
  tipo_intervento: string | null;
  cliente_nome: string | null;
  cliente_cognome: string | null;
  /** Preventivo cointestato: il secondo intestatario. */
  cointestatario_nome?: string | null;
  cointestatario_cognome?: string | null;
  cointestatario_codice_fiscale?: string | null;
  /** Privato o azienda, coi dati fiscali (30/10/2026): escono accanto al committente. */
  cliente_tipo?: string | null;
  cliente_ragione_sociale?: string | null;
  cliente_codice_fiscale?: string | null;
  cliente_partita_iva?: string | null;
  cliente_codice_univoco?: string | null;
  cantiere_indirizzo: string | null;
  cantiere_citta: string | null;
  cantiere_provincia: string | null;
  cantiere_cap: string | null;
  immobile_tipo: string | null;
  immobile_superficie_mq: number | null;
  immobile_anno: number | null;
  immobile_piani: number | null;
  mostra_finanziamento?: boolean | null;
  /** Le rate scelte per questo preventivo (null = quelle del modello). */
  finanziamento_rate?: number | null;
  /** Il piano di pagamento di questo preventivo. */
  piano_pagamento?: unknown;
  /** false = questo PDF esce senza la parte contrattuale (vale fuori dalla firma). */
  condizioni_nel_pdf?: boolean | null;
  /** Le condizioni riscritte per questo preventivo. Vuoto = quelle del modello. */
  condizioni_testo?: string | null;
  /** I valori dei campi {{contratto.…}} di questo preventivo. */
  contratto_valori?: unknown;
  /** Le fasi del cantiere scritte su questo preventivo. */
  cronoprogramma?: unknown;
  /** La finanziaria scelta: la tabella, il suo TAN, la rata e l'importo su cui è calcolata. */
  finanziamento_tabella_id?: string | null;
  finanziamento_tan_pct?: number | null;
  finanziamento_rata?: number | null;
  finanziamento_importo?: number | null;
  created_at?: string | null;
  /** Le esigenze del cliente scelte per questo preventivo (facoltative, jsonb {titolo, descrizione}). */
  esigenze?: unknown;
}

export interface VoceComune {
  progressione_dati?: ProgressioneVoce | null;
  id: string;
  descrizione: string | null;
  unita_misura: string | null;
  quantita: number;
  prezzo_unitario: number;
  importo: number;
  sconto_pct?: number | null;
  costo_materiali?: number | null;
  costo_manodopera?: number | null;
  fonte?: string | null;
  /** Prodotto scelto dal listino prodotti: la sua foto (già incorporata nel PDF) e la sua descrizione. */
  immagine_url?: string | null;
  descrizione_estesa?: string | null;
  /**
   * La descrizione l'ha scritta chi fa il preventivo (14/11/2026, preventivo classico): esce intera e con
   * gli a capo. Senza, è la scheda del listino e si accorcia a una frase (`descrizioneBreve`).
   */
  descrizione_scritta?: boolean | null;
  /** Dove si lavora e che materiale: vanno al cliente, sotto il nome della voce. La nota interna NON è qui: non esce mai. */
  ambiente?: string | null;
  marca?: string | null;
  modello?: string | null;
  /** Voce proposta ma non inclusa nel totale: nel PDF si dice, così il cliente non somma a mente. */
  opzionale?: boolean | null;
}

export interface AziendaComune {
  name?: string | null;
  ragione_sociale?: string | null;
  indirizzo?: string | null;
  telefono?: string | null;
  email?: string | null;
  partita_iva?: string | null;
  website?: string | null;
  logo_url?: string | null;
  /** Kit del marchio dell'azienda (Brand & Azienda). */
  colore_marca?: string | null;
  /** «Colore dei bottoni e delle evidenze» del marchio: filetti, numeri e totali. Vuoto = come il marchio. */
  colore_secondario?: string | null;
  logo_chiaro_url?: string | null;
  /** Il voto su Google, Trustpilot… (companies.recensioni_online), se chi chiama l'ha letto. */
  recensioni_online?: unknown;
}

/** Il colore con cui nascono i modelli degli otto moduli: non è una scelta dell'azienda. */
export const COLORE_DI_FABBRICA_MODELLO = "#1E3A5F";

/**
 * Il colore del documento: quello scelto nel modello e, se il modello è rimasto
 * al colore di fabbrica, quello del kit del marchio. La regola è una per tutti i
 * documenti (PDF edili, Serramenti, Fotovoltaico) e sta in `temaColori`.
 */
export function coloreDelDocumento(delModello: string | null, delMarchio: string | null): string | null {
  return coloreDocumento(delModello, delMarchio, COLORE_DI_FABBRICA_MODELLO);
}

/**
 * Il secondario del documento: quello scelto nel modello, poi quello dell'azienda. Il secondario
 * dell'azienda accompagna solo il colore dell'azienda: se il modello ha un principale tutto suo
 * (un modello verde in un'azienda blu e arancione) resta della sua tinta.
 */
export function secondarioDelDocumento(
  modello: { primario: string | null; secondario: string | null },
  azienda: Pick<AziendaComune, "colore_marca" | "colore_secondario"> | null | undefined,
): string | null {
  const delModello = secondarioDelModello(modello.secondario);
  if (delModello) return delModello;
  const primario = normalizzaHex(modello.primario);
  const seguonoIlMarchio = [null, COLORE_DI_FABBRICA_MODELLO, COLORE_DI_FABBRICA_MARCHIO, normalizzaHex(azienda?.colore_marca)];
  return seguonoIlMarchio.includes(primario) ? normalizzaHex(azienda?.colore_secondario) : null;
}

export function leggiModello(
  t: Grezzo,
  contesto: {
    progetto: ProgettoComune;
    azienda: AziendaComune | null;
    sostituzioniExtra?: Record<string, string>;
    /** Il settore decide il testo di base delle condizioni, quando l'azienda non ne ha scritte. */
    settore?: SettoreCondizioni;
    /** Il totale del preventivo, per {{preventivo.totale}} dentro le condizioni. */
    totale?: number | null;
    /** Imponibile e IVA in euro, e il piano di pagamento stampato: gli stessi del documento. */
    imponibile?: number | null;
    iva?: number | null;
  },
): DocEdileModello {
  const { progetto: p, azienda } = contesto;
  // I segnaposto inseriti dall'editor ({cliente_nome}, {citta}…) vanno espansi:
  // senza, uscivano LETTERALI nel PDF del cliente.
  const sostituzioni = buildStandardReplacements(p, contesto.sostituzioniExtra ?? {});
  const espandi = (v: unknown): string | null => {
    const s = stringa(v);
    return s ? (renderTemplateText(s, sostituzioni) || null) : null;
  };

  const opacita = (() => {
    const v = numero(cover(t, "overlay_opacity"));
    if (v == null) return null;
    return Math.max(0, Math.min(1, v > 1 ? v / 100 : v));
  })();

  const condizioniAttive = t.condizioni_legali_attivo !== false;
  // Quali condizioni: LA regola di «Contratti e condizioni» (`condizioniDelPdf`). Copia del documento →
  // versione fissata quando è partito → per le bozze il modello associato e poi il predefinito → il testo
  // che il modulo aveva → quelle di base del settore. Chi non ha mai usato l'archivio stampa quello che
  // stampava, al carattere. Il singolo preventivo può anche uscire senza la parte contrattuale (primo invio):
  // chi manda in FIRMA passa da `perLaFirma()`, che la rimette, perché il firmato è il contratto.
  const archivio = (t[CHIAVE_ARCHIVIO] ?? null) as ArchivioDelDocumento | null;
  const progetto = contesto.progetto as ProgettoComune & { stato?: unknown; condizioni_testo?: string | null };
  const testoCondizioni = condizioniTolteDalPdf(progetto) ? "" : condizioniDelPdf({
    copiaDelDocumento: progetto.condizioni_testo,
    fissate: archivio?.fissate,
    partito: documentoPartito(progetto.stato),
    modelloAssociato: archivio?.associato,
    predefinito: archivio?.predefinito,
    testoDelModulo: t.condizioni_legali_testo as string | null | undefined,
    testoDiSistema: condizioniStandard(contesto.settore ?? "generico"),
  }).testo;
  const condizioniLegali = !condizioniAttive || !haTesto(testoCondizioni)
    ? []
    : separaFirmeContratto(leggiTestoRiccoContratto(applicaMergeTagModulo(testoCondizioni, {
        companyName: azienda?.ragione_sociale ?? azienda?.name ?? null,
        companyVat: azienda?.partita_iva ?? null,
        clienteNome: p.cliente_nome,
        clienteCognome: p.cliente_cognome,
        cointestatario: nomeCointestatario(p),
        cantiereIndirizzo: [p.cantiere_indirizzo, p.cantiere_cap, p.cantiere_citta].filter(Boolean).join(", ") || null,
        cantiereCitta: p.cantiere_citta ?? null,
        numero: p.code,
        dataDocumento: p.created_at ?? null,
        pianoPagamenti: stringa(t.payment_terms_text),
        // Senza questi, {{preventivo.totale}} e {{azienda.email}} uscivano vuoti
        // proprio dentro le condizioni, dove contano.
        totale: contesto.totale ?? null,
        imponibile: contesto.imponibile ?? null,
        iva: contesto.iva ?? null,
        scadenza: scadenzaDaGiorni(p.created_at, numero(t.default_validita_giorni)),
        pagamentoFasi: pianoDelDocumento(p.piano_pagamento, Number(contesto.totale) || 0)?.righe
          .map((r) => ({ label: r.nome, percent: r.percent, amount: r.importo })) ?? null,
        contrattoValori: valoriConNoti(p.contratto_valori, p),
        companyEmail: stringa(t.email) || azienda?.email || null,
        companyPhone: stringa(t.telefono) || azienda?.telefono || null,
        companyAddress: stringa(t.indirizzo_completo) || azienda?.indirizzo || null,
      }))).righe;

  return {
    tipografia: tipografiaDaModello(t.font_family),
    colorePrimario: coloreDelDocumento(stringa(t.color_primary), azienda?.colore_marca ?? null),
    coloreSecondario: secondarioDelDocumento({ primario: stringa(t.color_primary), secondario: stringa(t.color_secondary) }, azienda),
    coloreAccento: stringa(t.color_accent),
    copertina: {
      occhiello: espandi(cover(t, "eyebrow")),
      // Dove esiste, il campo nuovo (`pdf_cover_hero`) vince su quello storico: come nei PDF di prima.
      titolo: espandi(stringa(t.pdf_cover_hero) ?? t.cover_title),
      sottotitolo: espandi(stringa(t.pdf_cover_subhero_template) ?? stringa(t.pdf_cover_subhero) ?? t.cover_subtitle),
      immagineUrl: stringa(cover(t, "image_url")),
      logoUrl: stringa(cover(t, "logo_url")),
      coloreFondo: stringa(cover(t, "bg_color")),
      coloreTesto: stringa(cover(t, "text_color")),
      opacitaVelo: opacita,
      stileVelo: unoDi(cover(t, "overlay_style"), ["flat", "gradient", "gradient_diag", "vignette"] as const, "gradient"),
      allineamento: unoDi(cover(t, "text_align"), ["left", "center"] as const, "left"),
      verticale: unoDi(cover(t, "text_vertical"), ["top", "center", "bottom"] as const, "bottom"),
      posizioneLogo: unoDi(cover(t, "logo_position"), ["top_left", "top_center", "top_right", "hidden"] as const, "top_left"),
      scalaLogo: (() => {
        const v = numero(cover(t, "logo_size"));
        return v != null ? Math.max(60, Math.min(160, v)) / 100 : 1;
      })(),
      decorazione: unoDi(cover(t, "decoration_style"), ["square", "circle", "line", "pattern", "none"] as const, "square"),
      mostraDecorazione: cover(t, "show_decoration") !== false,
      mostraScheda: cover(t, "show_client_card") !== false,
      corpoOcchiello: numero(cover(t, "eyebrow_size")),
      // Il campo storico `cover_title_size` nasce a 30 per chiunque (non è una scelta):
      // 30 tondo dal campo storico vale «non impostato», e il titolo prende il corpo del documento.
      corpoTitolo: numero(t.pdf_cover_title_size) ?? (numero(t.cover_title_size) === 30 ? null : numero(t.cover_title_size)),
      corpoSottotitolo: numero(cover(t, "subtitle_size")),
    },
    chiSiamoHtml: stringa(t.chi_siamo),
    chiSiamoFotoUrl: stringa(t.chi_siamo_foto_url),
    mostraChiSiamo: t.show_chi_siamo !== false,
    // Le esigenze scelte per QUESTO preventivo, se ce ne sono; senza scelte resta lo
    // standard di sempre: l'elenco scritto nel modello (o niente).
    esigenze: (() => {
      const delPreventivo = leggiEsigenze(p.esigenze);
      return delPreventivo.length > 0
        ? delPreventivo
        : elenco<DocEdileVoceElenco>(t.esigenze).filter((x) => stringa(x?.titolo));
    })(),
    soluzione: elenco<DocEdileVoceElenco>(t.soluzione).filter((x) => stringa(x?.titolo)),
    usp: elenco<DocEdileVoceElenco>(t.usp).filter((x) => stringa(x?.titolo)),
    percorso: elenco<DocEdileVoceElenco>(t.percorso).filter((x) => stringa(x?.titolo)),
    mostraPercorso: t.show_percorso !== false,
    garanzie: elenco<DocEdileVoceElenco>(t.garanzie).filter((x) => stringa(x?.titolo)),
    faq: elenco<DocEdileFaq>(t.faq).filter((x) => stringa(x?.domanda)),
    mostraGaranzie: t.show_garanzie !== false,
    testimonianze: elenco<DocEdileTestimonianza>(t.testimonianze)
      .filter((x) => stringa(x?.testo))
      // Le stelle solo se l'azienda le ha riportate, da 1 a 5: mai di serie.
      .map((x) => ({ ...x, voto: typeof x.voto === "number" && x.voto >= 1 && x.voto <= 5 ? Math.round(x.voto) : null })),
    cronoprogramma: cronoprogrammaDelDocumento(contesto.progetto.cronoprogramma, t.cronoprogramma),
    mostraCronoprogramma: t.show_cronoprogramma !== false,
    galleriaLavori: elenco<DocEdileFoto>(t.gallery_lavori).filter((x) => stringa(x?.url)),
    // Come nelle pagine libere, i segnaposto ({cliente_nome}, {citta}…) si espandono.
    testate: Object.fromEntries(pagineConTestata("edili").map((pagina) => {
      const testata = leggiTestata(pagina, "edili", t.pdf_blocchi);
      return [pagina, {
        occhiello: espandi(testata.occhiello) ?? testata.occhiello,
        titolo: testata.titolo ? espandi(testata.titolo) ?? testata.titolo : null,
        intro: testata.intro ? espandi(testata.intro) ?? testata.intro : null,
      }];
    })) as Record<PaginaConTestata, TestataPagina>,
    pagamentoHtml: stringa(t.payment_terms_text),
    testoValidita: stringa(t.validity_text),
    giorniValidita: numero(t.default_validita_giorni),
    testoPiePagina: stringa(t.footer_text),
    mostraPieVersione: t.show_footer_version !== false,
    mostraPieLegale: t.show_footer_legal === true,
    // Questo adattatore alimenta il documento cliente: il modello non può
    // pubblicare costi o margini. L’analisi interna usa pdfAnalisiCosti.
    mostraMargine: false,
    finanziamentoPromo: t.finanziamento_promo ?? null,
    condizioniLegali,
    ordineCapitoli: leggiOrdine(t.pdf_ordine_capitoli),
    pagineLibere: leggiPagineLibere(t.pdf_pagine_libere).map((p) => ({
      ...p,
      titolo: espandi(p.titolo) ?? p.titolo,
      occhiello: p.occhiello ? espandi(p.occhiello) : null,
    })),
    clausoleDaApprovare: clausoleDaApprovare(condizioniLegali),
    // Il modulo di recesso lo accende l'azienda nel modello (spento di serie dal
    // 21/09/2026): serve a chi firma con un privato a casa sua o a distanza.
    conRecesso: t.modulo_recesso_attivo === true,
    blocchi: leggiBlocchi(t, contesto.settore ?? "generico"),
    fotoChiusura: fotoDellaPagina(t, "chiusura", contesto.settore ?? "generico"),
    fotoRiempimento: Object.fromEntries(
      Object.entries(RIEMPIMENTI_EDILI)
        .map(([capitolo, chiave]) => [capitolo, fotoDellaPagina(t, chiave, contesto.settore ?? "generico")] as const)
        .filter(([, f]) => f),
    ),
  };
}

/**
 * La foto di una pagina (per ora la chiusura): già convertita da
 * `immaginiDelModello` (`pdf_pagine_foto`), altrimenti l'indirizzo così com'è.
 * Una foto che non si è caricata non c'è.
 */
function fotoDellaPagina(t: Grezzo, chiave: ChiaveFotoPagina, settore: string): DocEdileModello["fotoChiusura"] {
  const indirizzo = leggiFotoPagina(chiave, settoreBlocchi(settore), t.pdf_blocchi);
  if (!indirizzo) return null;
  const pronte = t.pdf_pagine_foto && typeof t.pdf_pagine_foto === "object" ? (t.pdf_pagine_foto as Record<string, unknown>) : null;
  if (pronte) {
    const src = pronte[chiave];
    return typeof src === "string" && src ? { src, diSerie: eFotoDiSerie(indirizzo) } : null;
  }
  return { src: conOrigine(indirizzo), diSerie: eFotoDiSerie(indirizzo) };
}

/**
 * I blocchi del modello: testi di serie del settore con sopra quelli dell'azienda.
 * Le foto arrivano già convertite da `immaginiDelModello` (`pdf_blocchi_foto`):
 * una che non si è caricata non c'è, e il blocco esce senza. Senza conversione
 * (anteprime di prova) si usano gli indirizzi così come sono.
 */
function leggiBlocchi(t: Grezzo, settore: string): DocEdileModello["blocchi"] {
  const out = {} as DocEdileModello["blocchi"];
  for (const { chiave } of BLOCCHI) {
    const b = leggiBlocco(chiave, settoreBlocchi(settore), t.pdf_blocchi);
    out[chiave as ChiaveBlocco] = { ...b, foto: fotoPerIlPdf(t.pdf_blocchi_foto, chiave, b.foto) };
  }
  return out;
}

/**
 * Le clausole che il Committente approva con una seconda firma: sono le voci
 * elencate sotto il titolo «Clausole da approvare specificamente» (art. 1341
 * c.c.). Si leggono dal testo, così valgono anche per le condizioni scritte
 * dall'azienda — se quel titolo non c'è, la seconda firma non si stampa.
 */
function clausoleDaApprovare(righe: DocEdileModello["condizioniLegali"]): string[] {
  const inizio = righe.findIndex(
    (r) => (r.tipo === "h1" || r.tipo === "h2") && /1341|approvare specificamente/i.test(r.testo),
  );
  if (inizio < 0) return [];
  const voci: string[] = [];
  for (const r of righe.slice(inizio + 1)) {
    if (r.tipo === "h1" || r.tipo === "h2") break;
    if (r.tipo === "li") voci.push(r.testo);
  }
  return voci;
}

const intero = (n: number | null | undefined): string | null =>
  typeof n === "number" && Number.isFinite(n) && n > 0 ? String(Math.round(n)) : null;

/** I fatti dell'immobile comuni a tutti i moduli; ogni modulo aggiunge i suoi. */
export function schedaComune(p: ProgettoComune): Array<{ etichetta: string; valore: string }> {
  const righe: Array<{ etichetta: string; valore: string | null }> = [
    { etichetta: "Intervento", valore: stringa(p.tipo_intervento) },
    { etichetta: "Immobile", valore: stringa(p.immobile_tipo) },
    { etichetta: "Superficie", valore: intero(p.immobile_superficie_mq) ? `${intero(p.immobile_superficie_mq)} mq` : null },
    { etichetta: "Anno di costruzione", valore: intero(p.immobile_anno) },
    { etichetta: "Piani", valore: intero(p.immobile_piani) },
  ];
  return righe.filter((r): r is { etichetta: string; valore: string } => Boolean(r.valore));
}

export function costruisciDatiEdile(input: {
  modulo: DocEdileModulo;
  progetto: ProgettoComune;
  template: Grezzo;
  azienda: AziendaComune | null;
  capitoli: Array<{ nome: string; voci: VoceComune[]; subtotale: number; fuoriTotale?: boolean }>;
  totali: DocEdileTotali;
  media: Array<{ id: string; url: string; caption?: string | null }>;
  opzioniComputo?: Partial<DocEdileOpzioniComputo> | null;
  /** Fatti in più del modulo («Falde» → «2», «Tipo di piscina» → «Interrata»). */
  schedaModulo?: Array<{ etichetta: string; valore: string | null | undefined }>;
  /** Segnaposto in più del modulo per i testi di copertina ({superficie_mq}, {tipo_piscina}…). */
  sostituzioniExtra?: Record<string, string>;
  /** L'azienda, se non sta già su progetto o modello (il preventivo classico). */
  companyId?: string | null;
}): DocEdileDati {
  const { modulo, template: t, azienda } = input;
  // I codici del preventivatore («rifacimento_completo», «casa_indipendente»)
  // diventano parole prima di tutto il resto: scheda, riepilogo, copertina e segnaposto.
  // Il codice tecnico può essere condiviso da più interventi (es. pergola e
  // ristrutturazione parziale). Nel documento prevale il modello selezionato.
  const modelId = (t.pdf_blocchi as Record<string, unknown> | null | undefined)?.modulo_intervento;
  const modelTitle = typeof modelId === "string"
    ? SALES_AREAS.filter(area => area.sourceModule === modulo.chiave)
      .flatMap(area => area.interventions).find(model => model.id === modelId)?.title
    : undefined;
  const intervento = modelTitle || interventoInParole(input.progetto.tipo_intervento, modulo.chiave);
  const p: ProgettoComune = {
    ...input.progetto,
    tipo_intervento: intervento,
    immobile_tipo: parolaDelCodice(input.progetto.immobile_tipo, IMMOBILI),
  };
  const modello = leggiModello(t, {
    progetto: p, azienda,
    // Dentro una frase («Il preventivo per {tipo_intervento}») va in minuscolo.
    sostituzioniExtra: {
      ...(intervento ? { tipo_intervento: intervento.charAt(0).toLowerCase() + intervento.slice(1) } : {}),
      ...input.sostituzioniExtra,
    },
    settore: modulo.chiave as SettoreCondizioni, totale: input.totali?.totale ?? null,
    imponibile: input.totali?.imponibile ?? null, iva: input.totali?.iva ?? null,
  });

  const nomeAzienda = stringa(t.ragione_sociale) || azienda?.ragione_sociale || azienda?.name || "La tua azienda";
  const capitoli: DocEdileCapitolo[] = input.capitoli.map((c) => ({
    nome: c.nome,
    fuoriTotale: c.fuoriTotale,
    subtotale: Number(c.subtotale) || 0,
    voci: c.voci.map((v) => {
      // Stessa formula dei capitoli: il campo derivato salvato può essere
      // ancora zero o riferito alla versione precedente della voce.
      const importo = calcRigaImporto({ quantita: v.quantita, prezzo_unitario: v.prezzo_unitario, sconto_pct: v.sconto_pct ?? 0, progressione_dati:v.progressione_dati });
      const costo = ((Number(v.costo_materiali) || 0) + (Number(v.costo_manodopera) || 0)) * (Number(v.quantita) || 0);
      return {
        id: v.id,
        progressione_dati:progressionePubblica(v.progressione_dati),
        descrizione: `${v.descrizione || "—"}${v.progressione_dati?.partecipazione==='esclusa'?" (esclusa dal totale)":v.progressione_dati?.partecipazione==='alternativa'?(v.progressione_dati.alternativaSelezionata?" (alternativa selezionata)":" (alternativa non selezionata)"):v.opzionale === true ? " (opzionale, non incluso nel totale)" : ""}`,
        unitaMisura: unitaInParole(v.unita_misura),
        quantita: v.progressione_dati && v.quantita==null ? null : Number(v.quantita) || 0,
        prezzoUnitario: v.progressione_dati && v.prezzo_unitario==null ? null : Number(v.prezzo_unitario) || 0,
        scontoPct: Number(v.sconto_pct) || 0,
        importo,
        fonte: fontePerCliente(v.fonte),
        // Il prodotto del listino porta foto e descrizione; le altre righe no, e non si inventa niente.
        foto: stringa(v.immagine_url),
        // Una stima accettata porta anche ipotesi ed esclusioni: accorciarle
        // trasformerebbe il perimetro economico del documento. Le normali
        // schede prodotto mantengono invece la sintesi già prevista.
        // L'ambiente e la marca restano anche quando la descrizione estesa è il nome ripetuto.
        dettaglio: conEtichetta(
          [stringa(v.ambiente), [stringa(v.marca), stringa(v.modello)].filter(Boolean).join(" ") || null].filter(Boolean).join(" · "),
          stessoTesto(v.descrizione_estesa, v.descrizione) ? null : v.descrizione_scritta === true
            ? testoScritto(v.descrizione_estesa)
            : /^Stima (?:AI )?indicativa, non prezzario verificato\./.test(v.fonte ?? "")
              ? testoDelListino(v.descrizione_estesa)
              : descrizioneBreve(v.descrizione_estesa),
        ),
        // Riga venduta senza costo: margine non noto, il PDF stampa «—» (05/10/2026).
        margineEur: importo===null || importo > 0 && costo <= 0 ? null : importo - costo,
      };
    }),
  }));

  const progressivo=riepilogoProgressivo(input.capitoli.flatMap(c=>c.voci.filter(v=>!v.opzionale&&!c.fuoriTotale).map(v=>({id:v.id,quantita:v.quantita,prezzo:v.prezzo_unitario,scontoPct:v.sconto_pct,progressione:v.progressione_dati}))));
  const totali={...input.totali,...(input.capitoli.some(c=>c.voci.some(v=>v.progressione_dati))?{progressivo:{totaleCompleto:progressivo.totaleCompleto,subtotaleValorizzato:progressivo.subtotaleValorizzato,vociEconomicheAperte:progressivo.vociEconomicheAperte,indicativeIncluse:progressivo.indicativeIncluse}}:{})};
  const fotoProgetto: DocEdileFoto[] = input.media
    .filter((m) => Boolean(m.url))
    .map((m) => ({ id: m.id, url: m.url, didascalia: m.caption ?? null }));

  const schedaModulo = (input.schedaModulo ?? [])
    .filter((r): r is { etichetta: string; valore: string } => Boolean(stringa(r.valore)));

  const oc = input.opzioniComputo ?? {};
  // Tutti i testi passano dal filtro dei caratteri stampabili: Helvetica conosce
  // solo l'alfabeto WinAnsi, e una freccia o un'emoji incollate dall'azienda
  // uscivano come caratteri a caso (e in copertina si mangiavano il resto del titolo).
  return testiPerPdf({
    vistaStudio:leggiVista(modulo.chiave,t.pdf_blocchi),
    modulo: modelTitle ? { ...modulo, etichetta: modelTitle } : modulo,
    codice: p.code,
    dataDocumento: dataPerEsteso(p.created_at),
    // Un'azienda si intesta con la ragione sociale; il saluto resta per nome a chi la rappresenta.
    cliente: (intestatoAdEnte(tipoCliente(p.cliente_tipo)) && stringa(p.cliente_ragione_sociale)) || [p.cliente_nome, p.cliente_cognome].filter(Boolean).join(" ").trim() || "Gentile Cliente",
    datiFiscaliCliente: rigaDatiFiscali({ tipo: tipoCliente(p.cliente_tipo),
      codiceFiscale: p.cliente_codice_fiscale, partitaIva: p.cliente_partita_iva, codiceSdi: p.cliente_codice_univoco }) || null,
    cointestatario: nomeCointestatario(p),
    clienteNome: stringa(p.cliente_nome),
    cantiere: [p.cantiere_indirizzo, [p.cantiere_cap, p.cantiere_citta].filter(Boolean).join(" "), p.cantiere_provincia]
      .filter(Boolean).join(", ").trim(),
    localita: stringa(p.cantiere_citta),
    tipoIntervento: stringa(p.tipo_intervento),
    scheda: [...schedaComune(p), ...schedaModulo],
    azienda: {
      // Il primo id vero: nell'anteprima del modello company_id può valere «preview».
      companyId: [input.companyId, (p as unknown as Grezzo).company_id, t.company_id]
        .find((v): v is string => typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v)) ?? null,
      righeSocietarie: righeSocietarie((t[CHIAVE_ARCHIVIO] as ArchivioDelDocumento | undefined)?.societari
        ?? datiSocietariDa({ business_name: nomeAzienda, legal_address: stringa(t.indirizzo_completo) || azienda?.indirizzo, vat_number: stringa(t.partita_iva) || azienda?.partita_iva }, null)),
      nome: nomeAzienda,
      indirizzo: stringa(t.indirizzo_completo) || azienda?.indirizzo || null,
      telefono: stringa(t.telefono) || azienda?.telefono || null,
      email: stringa(t.email) || azienda?.email || null,
      partitaIva: stringa(t.partita_iva) || azienda?.partita_iva || null,
      sito: azienda?.website ?? null,
      logoUrl: stringa(t.logo_url) || azienda?.logo_url || null,
      logoChiaroUrl: azienda?.logo_chiaro_url ?? null,
      // Il voto lo porta `immaginiDelModello` (pdf_voti_online), o chi chiama con l'azienda.
      votiOnline: leggiVotiOnline(
        Array.isArray(t.pdf_voti_online) && t.pdf_voti_online.length > 0 ? t.pdf_voti_online : azienda?.recensioni_online,
      ),
    },
    modello,
    capitoli,
    totali,
    fotoProgetto,
    opzioniComputo: {
      livello: oc.livello ?? "dettagliato",
      mostraPrezzi: oc.mostraPrezzi !== false,
      mostraQta: oc.mostraQta !== false,
      mostraSubtotali: oc.mostraSubtotali !== false,
    },
    mostraFinanziamento: p.mostra_finanziamento !== false,
    finanziamentoRate: rateDelPreventivo(p.finanziamento_rate),
    finanziamentoScelta: sceltaFinanziariaDelPreventivo(p),
    pianoPagamento: pianoDelDocumento(p.piano_pagamento, Number(input.totali.totale) || 0),
  });
}
