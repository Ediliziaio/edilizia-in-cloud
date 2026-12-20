import { versioneFontiIntegraliPos } from "./posFontiIntegrali.ts";
import { fontiEmergenzeDaRiesaminare, normalizzaFontiEmergenzePsc, type FontiEmergenzePsc } from "./posEmergenzePsc.ts";
import { dataValidaDpi } from "./consegneDpi.ts";
import { CAMPI_EMERGENZE_POS, dpiPrevistiPos, normalizzaPianoEmergenze, normalizzaRapportoRumore, normalizzaRiscontriDpi, type PianoEmergenzePos, type RapportoRumorePos, type RiscontroDpiPos } from "./posEvidenzeOperative.ts";
import { normalizzaFontiSchedaPos, normalizzaIdentitaPscSchedaPos, ocrPscDaConfermare, pscSchedaDaRiesaminare, type FontiSchedaPos, type IdentitaPscSchedaPos } from "./posFontiScheda.ts";
import {normalizzaRiferimentoPsc, type RiferimentoPsc} from "./posPsc.ts";
import {normalizzaSegnaliPos,type SceltaSegnalePos} from "./posSegnaletica.ts";
import { normalizzaRequisitiAddettiPos, erroriRequisitiAddettiPos, type RequisitiAddettiPos } from "./posRequisitiAddetti.ts";
import {erroriDocumentazioneMezzo} from "./posDocumentiMezzi.ts";
import { erroriSceltaMezzo } from "./posMezzi.ts";
import { erroriFontiTecniche } from "./posFontiTecniche.ts";
import { normalizzaTecnicaPos, erroriTecnicaPos, type TecnicaLavorazionePos } from "./posTecnica.ts";
/**
 * Il POS sul modello ufficiale: Allegato I del Decreto Interministeriale
 * 9 settembre 2014 (modello semplificato), che segue i contenuti minimi
 * dell'Allegato XV, punto 3.2.1, del D.Lgs 81/2008.
 *
 * Codice puro, senza Deno né browser: lo usano la funzione server (per
 * preparare il POS e per l'approvazione, che il database accetta solo da lì) e
 * l'interfaccia (editor, controllo di completezza, stampa). Una regola sola in
 * un posto solo: se il controllo cambia qui, cambia per entrambi.
 *
 * Il POS lo firma il datore di lavoro dell'impresa esecutrice, che ne risponde
 * (art. 96 e 159). Qui si prepara la bozza: i dati dell'impresa, delle figure
 * e dei lavoratori arrivano dall'app, le schede delle lavorazioni le può
 * proporre l'AI ma vanno riviste una per una prima di approvare.
 */

import { normalizzaProdottoPos, erroriProdottoPos, type ProdottoPos } from "./posProdotti.ts";
export type { ProdottoPos } from "./posProdotti.ts";
export const POS_VERSIONE_MODELLO = 1 as const;

export type RuoloImpresa = "affidataria" | "affidataria_esecutrice" | "esecutrice_subappalto";
export type RsppSvoltoDa = "datore" | "interno" | "esterno";
export type TipoRls = "rls" | "rlst";
export type GestioneEmergenze = "committente" | "interna" | "comune";
export type Svolgimento = "diretto" | "subappalto" | "collaborazione";
export type TipoAllegato = "scheda_sicurezza" | "valutazione_rumore" | "altro";

export interface Recapito {
  indirizzo: string;
  telefono: string;
  email: string;
}

export interface Soggetto extends Recapito {
  nominativo: string;
  codice_fiscale: string;
}

export interface FiguraPos {
  nominativo: string;
  /** Lettera b): le mansioni inerenti la sicurezza svolte in cantiere. */
  mansioni_sicurezza: string;
}

export interface DirigentePos extends FiguraPos {
  ruolo: "direttore_tecnico" | "incaricato_art97" | "altro";
}

export interface PrepostoPos extends FiguraPos {
  ruolo: "capocantiere" | "incaricato_art97" | "altro";
  ruolo_altro: string;
}

export interface AddettoEmergenze extends FiguraPos {
  antincendio: boolean;
  primo_soccorso: boolean;
}

export interface RigaLavoratori {
  qualifica: string;
  numero: number;
  note: string;
}

export interface LavoratoreAutonomo {
  nominativo: string;
  indirizzo: string;
  codice_fiscale: string;
  partita_iva: string;
  attivita: string;
  data_ingresso: string;
  data_uscita: string;
  note: string;
}

export interface RigaFormazione {
  /** Source identity only; never an authorization or an attestation of qualification. */
  riferimento_addetto?: { tipo: "hr"; id: string };
  /** Conferma esplicita dopo la lettura dei documenti, mai inferita da titoli. */
  verificata?: boolean;
  nominativo: string;
  qualifica: string;
  base: boolean;
  rischi_specifici: boolean;
  rischi_cantiere: boolean;
  dpi_terza_categoria: boolean;
  altro: string;
  /** Attestati trovati nell'app (titolo e scadenza): per chi controlla. */
  attestati: string;
}

export interface RigaRumore {
  mansione: string;
  lavorazione: string;
  lavorazione_id?: string;
  riferimento?: string;
  livello_sorgenti: string;
  esposizione: string;
  note: string;
}

export type LivelloRischio = "basso" | "medio" | "alto";

/** Un rischio della lavorazione con le sue misure e i suoi DPI: l'ispettore legge così, rischio per rischio. */
export interface RischioLavorazione {
  rischio: string;
  /** Misure preventive e protettive proprie di questo rischio (una per riga). */
  misure: string;
  dpi: string;
  /** Rischio residuo dopo le misure, a giudizio di chi compila; vuoto se non valutato. */
  residuo: LivelloRischio | "";
}

export interface ValutazioneLavorazione {
  righe: RischioLavorazione[];
  /** Misure e DPI validi per tutta la lavorazione, non legati a un rischio solo. */
  misure_comuni: string;
  dpi_comuni: string;
}

export interface ProgrammaDemolizioniPos {
  applicabilita: "da_valutare" | "si" | "no";
  sequenza: string;
  preposto: string;
  motivo: string;
}

export const titoloDemolizionePos = (titolo: string) => /\bdemolizi/i.test(titolo);
export const programmaDemolizioniVuoto = (): ProgrammaDemolizioniPos =>
  ({ applicabilita: "da_valutare", sequenza: "", preposto: "", motivo: "" });

export interface Lavorazione {
  /**
   * Rischi, misure e DPI legati fra loro. I campi `rischi`, `misure` e `dpi` restano la verità per controlli, elenchi e
   * app non aggiornate: la tabella vale solo finché dice le stesse cose (vedi `valutazioneAttiva`).
   */
  valutazione?: ValutazioneLavorazione;
  fonti_scheda?: FontiSchedaPos;
  riscontri_dpi?: RiscontroDpiPos[];
  programma_demolizioni?: ProgrammaDemolizioniPos;
  segnaletica?: SceltaSegnalePos[];
  requisiti_addetti?: RequisitiAddettiPos;
  tecnica?: TecnicaLavorazionePos;
  fase_id?: string | null;
  prodotti?: ProdottoPos[];
  prodotti_riesaminati?: boolean;
  id: string;
  titolo: string;
  descrizione: string;
  modalita: string;
  sostanze: string;
  opere_provvisionali: string;
  macchine: string;
  impianti: string;
  turni: string;
  rischi: string;
  misure: string;
  dpi: string;
  durata_giorni: number | null;
  svolgimento: Svolgimento;
  svolgimento_con: string;
  /** Proposta dall'AI o scritta a mano. */
  origine: "ai" | "utente" | "modello";
  /** Una scheda proposta dall'AI vale solo dopo che qualcuno l'ha letta e confermata. */
  verificata: boolean;
}

export interface ProceduraPsc {
  fonte_estratto?: IdentitaPscSchedaPos & { metodo?: "ocr" };
  procedura: string;
  indicazioni: string;
  pagina?: string;
  lavorazione_id?: string;
  responsabile?: string;
}

/** Chi ha dichiarato, e quando, che il PSC non chiede procedure di dettaglio: vale per la sola revisione indicata. */
export interface ConfermaNessunaProceduraPsc {
  nome: string;
  /** Data ISO (aaaa-mm-gg). */
  il: string;
  psc?: IdentitaPscSchedaPos;
}

export interface AllegatoPos {
  tipo: TipoAllegato;
  nome: string;
  file_path: string;
}

export interface PosContenuto {
  versione_psc?: 1;
  /** Dal 18/12/2026: il «no» alla lettera h) vale solo con una conferma nominativa e le risposte generiche vanno precisate. */
  versione_risposta_psc?: 1;
  versione_requisiti_addetti?: 1;
  versione_evidenze_operative?: 1;
  versione_controlli?: 1 | 2;
  versione_prodotti?: 1;
  versione_tecnica?: 1;
  versione_fonti_tecniche?:1;
  versione_fonti_integrali?: 1;
  versione_mezzi?:1;
  versione_documenti_mezzi?:1;
  versione_modello: typeof POS_VERSIONE_MODELLO;
  opera: {
    committente: Soggetto;
    /** Solo se nominato. */
    responsabile_lavori: Soggetto | null;
    cantiere: { via: string; localita: string; provincia: string };
    /** Lettera c): descrizione dell'attività di cantiere. */
    descrizione_attivita: string;
    /** Lettera c): modalità organizzative. */
    modalita_organizzative: string;
    /** Vero finché il testo è quello proposto dall'AI e nessuno l'ha riletto e confermato: blocca l'approvazione. */
    modalita_organizzative_da_verificare?: boolean;
    /** Lettera c): turni di lavoro. */
    turni_lavoro: string;
    data_inizio: string;
    data_fine: string;
  };
  impresa: {
    ruolo: RuoloImpresa;
    subappalto_a: string;
    durata_oltre_200_giorni: boolean;
    ragione_sociale: string;
    partita_iva: string;
    datore_lavoro: string;
    sede_legale: Recapito;
    sede_operativa: Recapito;
    uffici_cantiere: Recapito;
  };
  dirigenti: DirigentePos[];
  preposti: PrepostoPos[];
  rspp: FiguraPos & { svolto_da: RsppSvoltoDa };
  medico_competente: FiguraPos & { previsto: boolean };
  rls: FiguraPos & { tipo: TipoRls };
  emergenze: {
    gestione: GestioneEmergenze;
    imprese_gestione_comune: string;
    addetti: AddettoEmergenze[];
    piano?: PianoEmergenzePos;
    fonti_psc?: FontiEmergenzePsc;
  };
  lavoratori: RigaLavoratori[];
  autonomi: LavoratoreAutonomo[];
  formazione: RigaFormazione[];
  rumore: { esito: string; righe: RigaRumore[]; rapporto?: RapportoRumorePos };
  lavorazioni: Lavorazione[];
  procedure_psc: { psc_presente: boolean; richieste: boolean; voci: ProceduraPsc[]; documento?: RiferimentoPsc; conferma_nessuna?: ConfermaNessunaProceduraPsc };
  allegati: AllegatoPos[];
}

// ── Costruttori ──────────────────────────────────────────────────────────────

const recapitoVuoto = (): Recapito => ({ indirizzo: "", telefono: "", email: "" });
export const soggettoVuoto = (): Soggetto => ({ nominativo: "", codice_fiscale: "", ...recapitoVuoto() });

export function posVuoto(): PosContenuto {
  return {
    versione_modello: POS_VERSIONE_MODELLO,
    versione_controlli: 2,
    opera: {
      committente: soggettoVuoto(),
      responsabile_lavori: null,
      cantiere: { via: "", localita: "", provincia: "" },
      descrizione_attivita: "",
      modalita_organizzative: "",
      turni_lavoro: "",
      data_inizio: "",
      data_fine: "",
    },
    impresa: {
      ruolo: "affidataria_esecutrice",
      subappalto_a: "",
      durata_oltre_200_giorni: false,
      ragione_sociale: "",
      partita_iva: "",
      datore_lavoro: "",
      sede_legale: recapitoVuoto(),
      sede_operativa: recapitoVuoto(),
      uffici_cantiere: recapitoVuoto(),
    },
    dirigenti: [],
    preposti: [],
    rspp: { svolto_da: "esterno", nominativo: "", mansioni_sicurezza: "" },
    // In edilizia la sorveglianza sanitaria c'è quasi sempre: si parte da «previsto».
    medico_competente: { previsto: true, nominativo: "", mansioni_sicurezza: "" },
    rls: { tipo: "rls", nominativo: "", mansioni_sicurezza: "" },
    emergenze: { gestione: "interna", imprese_gestione_comune: "", addetti: [] },
    lavoratori: [],
    autonomi: [],
    formazione: [],
    rumore: { esito: "", righe: [] },
    lavorazioni: [],
    procedure_psc: { psc_presente: false, richieste: false, voci: [] },
    allegati: [],
  };
}

export function lavorazioneVuota(id: string): Lavorazione {
  return {
    id, titolo: "", descrizione: "", modalita: "", sostanze: "", opere_provvisionali: "", macchine: "",
    impianti: "", turni: "", rischi: "", misure: "", dpi: "", durata_giorni: null,
    svolgimento: "diretto", svolgimento_con: "", origine: "utente", verificata: true,
    fase_id: null, prodotti: [], prodotti_riesaminati: false,
  };
}

// ── Lettura sicura (JSON dal database o dall'AI) ─────────────────────────────

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");
const bool = (v: unknown, d = false): boolean => (typeof v === "boolean" ? v : d);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const uno = <T extends string>(v: unknown, ammessi: readonly T[], d: T): T =>
  (typeof v === "string" && (ammessi as readonly string[]).includes(v) ? (v as T) : d);
const numero = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v.replace(",", ".")) : NaN;
  return Number.isFinite(n) ? n : null;
};

function recapito(v: unknown): Recapito {
  const o = isObj(v) ? v : {};
  return { indirizzo: str(o.indirizzo), telefono: str(o.telefono), email: str(o.email) };
}
function soggetto(v: unknown): Soggetto {
  const o = isObj(v) ? v : {};
  return { nominativo: str(o.nominativo), codice_fiscale: str(o.codice_fiscale), ...recapito(o) };
}
function figura(v: unknown): FiguraPos {
  const o = isObj(v) ? v : {};
  return { nominativo: str(o.nominativo), mansioni_sicurezza: str(o.mansioni_sicurezza) };
}

function normalizzaValutazione(v: unknown): ValutazioneLavorazione | undefined {
  if (!isObj(v)) return undefined;
  return {
    righe: arr(v.righe).map((r) => {
      const o = isObj(r) ? r : {};
      return { rischio: str(o.rischio), misure: str(o.misure), dpi: str(o.dpi), residuo: uno(o.residuo, ["", "basso", "medio", "alto"] as const, "") };
    }),
    misure_comuni: str(v.misure_comuni),
    dpi_comuni: str(v.dpi_comuni),
  };
}

export function normalizzaLavorazione(v: unknown, id: string): Lavorazione {
  const o = isObj(v) ? v : {};
  const valutazione = o.valutazione !== undefined ? normalizzaValutazione(o.valutazione) : undefined;
  const fonti = normalizzaFontiSchedaPos(o.fonti_scheda);
  const riscontriDpi = normalizzaRiscontriDpi(o.riscontri_dpi);
  const programma = isObj(o.programma_demolizioni) ? {
    applicabilita: uno(o.programma_demolizioni.applicabilita, ["da_valutare", "si", "no"] as const, "da_valutare"),
    sequenza: str(o.programma_demolizioni.sequenza).slice(0, 8000),
    preposto: str(o.programma_demolizioni.preposto).slice(0, 200),
    motivo: str(o.programma_demolizioni.motivo).slice(0, 1500),
  } : undefined;
  const origine = uno(o.origine, ["ai", "utente", "modello"] as const, "utente");
  return {
    id: str(o.id) || id,
    ...(valutazione ? { valutazione } : {}),
    ...(fonti ? { fonti_scheda: fonti } : {}),
    ...(riscontriDpi.length ? { riscontri_dpi: riscontriDpi } : {}),
    ...(programma ? { programma_demolizioni: programma } : {}),
    ...(o.segnaletica !== undefined ? {segnaletica:normalizzaSegnaliPos(o.segnaletica)} : {}),
    ...(o.requisiti_addetti !== undefined ? {requisiti_addetti:normalizzaRequisitiAddettiPos(o.requisiti_addetti)} : {}),
    titolo: str(o.titolo),
    descrizione: str(o.descrizione),
    modalita: str(o.modalita),
    sostanze: str(o.sostanze),
    fase_id: typeof o.fase_id === "string" && o.fase_id ? o.fase_id : null,
    prodotti: arr(o.prodotti).map(normalizzaProdottoPos),
    prodotti_riesaminati: bool(o.prodotti_riesaminati),
    ...(isObj(o.tecnica) ? {tecnica:normalizzaTecnicaPos(o.tecnica)} : {}),
    opere_provvisionali: str(o.opere_provvisionali),
    macchine: str(o.macchine),
    impianti: str(o.impianti),
    turni: str(o.turni),
    rischi: str(o.rischi),
    misure: str(o.misure),
    dpi: str(o.dpi),
    durata_giorni: numero(o.durata_giorni),
    svolgimento: uno(o.svolgimento, ["diretto", "subappalto", "collaborazione"] as const, "diretto"),
    svolgimento_con: str(o.svolgimento_con),
    origine,
    verificata: bool(o.verificata, origine === "utente"),
  };
}

/**
 * Qualunque cosa arrivi (null, un POS del vecchio generatore, un JSON a metà),
 * restituisce un POS con tutte le chiavi: l'editor e il controllo non devono
 * mai trovare un campo che manca.
 */
function normalizzaConfermaNessuna(v: unknown): ConfermaNessunaProceduraPsc | undefined {
  if (!isObj(v)) return undefined;
  const nome = str(v.nome).trim().slice(0, 160), il = str(v.il).trim();
  if (!nome || !/^\d{4}-\d{2}-\d{2}$/.test(il)) return undefined;
  const psc = normalizzaIdentitaPscSchedaPos(v.psc);
  return { nome, il, ...(psc ? { psc } : {}) };
}

export function normalizzaPos(v: unknown): PosContenuto {
  const base = posVuoto();
  if (!isObj(v) || v.versione_modello !== POS_VERSIONE_MODELLO) return base;
  const opera = isObj(v.opera) ? v.opera : {};
  const cantiere = isObj(opera.cantiere) ? opera.cantiere : {};
  const impresa = isObj(v.impresa) ? v.impresa : {};
  const rspp = isObj(v.rspp) ? v.rspp : {};
  const medico = isObj(v.medico_competente) ? v.medico_competente : {};
  const rls = isObj(v.rls) ? v.rls : {};
  const emergenze = isObj(v.emergenze) ? v.emergenze : {};
  const rumore = isObj(v.rumore) ? v.rumore : {};
  const rapporto = normalizzaRapportoRumore(rumore.rapporto);
  const pianoEmergenze = normalizzaPianoEmergenze(emergenze.piano);
  const fontiEmergenze = normalizzaFontiEmergenzePsc(emergenze.fonti_psc);
  const psc = isObj(v.procedure_psc) ? v.procedure_psc : {};
  return {
    versione_modello: POS_VERSIONE_MODELLO,
    ...(versioneFontiIntegraliPos(v) === 1 ? { versione_fonti_integrali: 1 as const } : {}),
    ...(v.versione_evidenze_operative === 1 ? { versione_evidenze_operative: 1 as const } : {}),
    ...(v.versione_requisiti_addetti===1?{versione_requisiti_addetti:1 as const}:{}),
    ...(v.versione_psc===1 ? {versione_psc:1 as const} : {}),
    ...(v.versione_risposta_psc===1 ? {versione_risposta_psc:1 as const} : {}),
    versione_controlli: v.versione_controlli === 2 ? 2 : 1,
    ...(v.versione_prodotti === 1 ? { versione_prodotti: 1 as const } : {}),
    ...(v.versione_tecnica === 1 ? { versione_tecnica: 1 as const } : {}),
    ...(v.versione_fonti_tecniche===1?{versione_fonti_tecniche:1 as const}:{}),
    ...(v.versione_mezzi===1?{versione_mezzi:1 as const}:{}),
    ...(v.versione_documenti_mezzi===1?{versione_documenti_mezzi:1 as const}:{}),
    opera: {
      committente: soggetto(opera.committente),
      responsabile_lavori: isObj(opera.responsabile_lavori) ? soggetto(opera.responsabile_lavori) : null,
      cantiere: { via: str(cantiere.via), localita: str(cantiere.localita), provincia: str(cantiere.provincia) },
      descrizione_attivita: str(opera.descrizione_attivita),
      modalita_organizzative: str(opera.modalita_organizzative),
      ...(bool(opera.modalita_organizzative_da_verificare) ? { modalita_organizzative_da_verificare: true as const } : {}),
      turni_lavoro: str(opera.turni_lavoro),
      data_inizio: str(opera.data_inizio),
      data_fine: str(opera.data_fine),
    },
    impresa: {
      ruolo: uno(impresa.ruolo, ["affidataria", "affidataria_esecutrice", "esecutrice_subappalto"] as const, base.impresa.ruolo),
      subappalto_a: str(impresa.subappalto_a),
      durata_oltre_200_giorni: bool(impresa.durata_oltre_200_giorni),
      ragione_sociale: str(impresa.ragione_sociale),
      partita_iva: str(impresa.partita_iva),
      datore_lavoro: str(impresa.datore_lavoro),
      sede_legale: recapito(impresa.sede_legale),
      sede_operativa: recapito(impresa.sede_operativa),
      uffici_cantiere: recapito(impresa.uffici_cantiere),
    },
    dirigenti: arr(v.dirigenti).map((d) => ({
      ...figura(d),
      ruolo: uno(isObj(d) ? d.ruolo : null, ["direttore_tecnico", "incaricato_art97", "altro"] as const, "direttore_tecnico"),
    })),
    preposti: arr(v.preposti).map((p) => ({
      ...figura(p),
      ruolo: uno(isObj(p) ? p.ruolo : null, ["capocantiere", "incaricato_art97", "altro"] as const, "capocantiere"),
      ruolo_altro: str(isObj(p) ? p.ruolo_altro : ""),
    })),
    rspp: { ...figura(rspp), svolto_da: uno(rspp.svolto_da, ["datore", "interno", "esterno"] as const, "esterno") },
    medico_competente: { ...figura(medico), previsto: bool(medico.previsto, true) },
    rls: { ...figura(rls), tipo: uno(rls.tipo, ["rls", "rlst"] as const, "rls") },
    emergenze: {
      gestione: uno(emergenze.gestione, ["committente", "interna", "comune"] as const, "interna"),
      imprese_gestione_comune: str(emergenze.imprese_gestione_comune),
      ...(pianoEmergenze ? { piano: pianoEmergenze } : {}),
      ...(fontiEmergenze ? { fonti_psc: fontiEmergenze } : {}),
      addetti: arr(emergenze.addetti).map((a) => ({
        ...figura(a),
        antincendio: bool(isObj(a) ? a.antincendio : false),
        primo_soccorso: bool(isObj(a) ? a.primo_soccorso : false),
      })),
    },
    lavoratori: arr(v.lavoratori).map((r) => {
      const o = isObj(r) ? r : {};
      return { qualifica: str(o.qualifica), numero: Math.max(0, Math.round(numero(o.numero) ?? 0)), note: str(o.note) };
    }),
    autonomi: arr(v.autonomi).map((r) => {
      const o = isObj(r) ? r : {};
      return {
        nominativo: str(o.nominativo), indirizzo: str(o.indirizzo), codice_fiscale: str(o.codice_fiscale),
        partita_iva: str(o.partita_iva), attivita: str(o.attivita), data_ingresso: str(o.data_ingresso),
        data_uscita: str(o.data_uscita), note: str(o.note),
      };
    }),
    formazione: arr(v.formazione).map((r) => {
      const o = isObj(r) ? r : {};
      return {
        ...(isObj(o.riferimento_addetto) && o.riferimento_addetto.tipo === "hr" && str(o.riferimento_addetto.id).trim() ? {riferimento_addetto:{tipo:"hr" as const,id:str(o.riferimento_addetto.id).trim()}} : {}),
        nominativo: str(o.nominativo), qualifica: str(o.qualifica), base: bool(o.base), verificata: bool(o.verificata),
        rischi_specifici: bool(o.rischi_specifici), rischi_cantiere: bool(o.rischi_cantiere),
        dpi_terza_categoria: bool(o.dpi_terza_categoria), altro: str(o.altro), attestati: str(o.attestati),
      };
    }),
    rumore: {
      esito: str(rumore.esito),
      ...(rapporto ? { rapporto } : {}),
      righe: arr(rumore.righe).map((r) => {
        const o = isObj(r) ? r : {};
        return {
          mansione: str(o.mansione), lavorazione: str(o.lavorazione), livello_sorgenti: str(o.livello_sorgenti),
          esposizione: str(o.esposizione), note: str(o.note),
          ...(str(o.lavorazione_id) ? { lavorazione_id: str(o.lavorazione_id).trim().slice(0, 120) } : {}),
          ...(str(o.riferimento) ? { riferimento: str(o.riferimento).trim().slice(0, 250) } : {}),
        };
      }),
    },
    lavorazioni: arr(v.lavorazioni).map((l, i) => normalizzaLavorazione(l, `l${i + 1}`)),
    procedure_psc: {
      psc_presente: bool(psc.psc_presente),
      richieste: bool(psc.richieste),
      ...(normalizzaRiferimentoPsc(psc.documento) ? {documento:normalizzaRiferimentoPsc(psc.documento)} : {}),
      ...(normalizzaConfermaNessuna(psc.conferma_nessuna) ? {conferma_nessuna:normalizzaConfermaNessuna(psc.conferma_nessuna)} : {}),
      voci: arr(psc.voci).map((p) => {
        const o = isObj(p) ? p : {};
        const fonteEstratto = normalizzaIdentitaPscSchedaPos(o.fonte_estratto);
        const metodo = isObj(o.fonte_estratto) && o.fonte_estratto.metodo === "ocr" ? { metodo: "ocr" as const } : {};
        return { ...(fonteEstratto ? { fonte_estratto: { ...fonteEstratto, ...metodo } } : {}), procedura: str(o.procedura), indicazioni: str(o.indicazioni), ...(typeof o.pagina === "string" ? {pagina:str(o.pagina)} : {}), ...(typeof o.lavorazione_id === "string" ? {lavorazione_id:str(o.lavorazione_id)} : {}), ...(typeof o.responsabile === "string" ? {responsabile:str(o.responsabile)} : {}) };
      }),
    },
    allegati: arr(v.allegati).map((a) => {
      const o = isObj(a) ? a : {};
      return {
        tipo: uno(o.tipo, ["scheda_sicurezza", "valutazione_rumore", "altro"] as const, "altro"),
        nome: str(o.nome),
        file_path: str(o.file_path),
      };
    }),
  };
}

// ── Rischi, misure e DPI legati fra loro ─────────────────────────────────────

/** Le righe di un campo scritto a mano: una per riga, senza puntini né righe vuote. */
export const righeDiTesto = (s: string): string[] => s.split("\n").map((x) => x.replace(/^[-•*\s]+/, "").trim()).filter(Boolean);
const senzaDoppioni = (parti: string[]): string[] => [...new Map(parti.map((x) => [x.toLowerCase(), x])).values()];
const insiemeRighe = (s: string): Set<string> => new Set(righeDiTesto(s).map((x) => x.toLowerCase()));
const stessoInsieme = (a: string, b: string): boolean => {
  const x = insiemeRighe(a), y = insiemeRighe(b);
  return x.size === y.size && [...x].every((r) => y.has(r));
};

/** I tre campi classici (rischi, misure, DPI) che discendono dalla tabella per rischio. */
export function derivaDaValutazione(v: ValutazioneLavorazione): { rischi: string; misure: string; dpi: string } {
  return {
    rischi: senzaDoppioni(v.righe.flatMap((r) => righeDiTesto(r.rischio))).join("\n"),
    misure: senzaDoppioni([...v.righe.flatMap((r) => righeDiTesto(r.misure)), ...righeDiTesto(v.misure_comuni)]).join("\n"),
    dpi: senzaDoppioni([...v.righe.flatMap((r) => righeDiTesto(r.dpi)), ...righeDiTesto(v.dpi_comuni)]).join("\n"),
  };
}

/**
 * La tabella per rischio vale solo se i campi classici dicono le stesse cose: l'editor li scrive sempre insieme, ma
 * un'app non aggiornata (o una modifica fatta a mano nei dati) può cambiare solo quelli. Se divergono vincono i campi
 * classici, che sono quelli controllati e approvati: nessun contenuto si perde e nessuna misura sparisce dal PDF.
 */
export function valutazioneAttiva(l: Pick<Lavorazione, "valutazione" | "rischi" | "misure" | "dpi">): ValutazioneLavorazione | null {
  const v = l.valutazione;
  if (!v || !v.righe.length) return null;
  const d = derivaDaValutazione(v);
  return stessoInsieme(d.rischi, l.rischi) && stessoInsieme(d.misure, l.misure) && stessoInsieme(d.dpi, l.dpi) ? v : null;
}

/** Scrive la tabella nella lavorazione e riallinea i tre campi classici. */
export function applicaValutazione(l: Lavorazione, v: ValutazioneLavorazione): void {
  l.valutazione = v;
  const d = derivaDaValutazione(v);
  l.rischi = d.rischi; l.misure = d.misure; l.dpi = d.dpi;
}

/** Da tre elenchi separati a una tabella: un rischio per riga; misure e DPI già scritti restano «comuni» finché non li si assegna. */
export function valutazioneDaElenchi(l: Pick<Lavorazione, "rischi" | "misure" | "dpi">): ValutazioneLavorazione {
  const righe = righeDiTesto(l.rischi).map((rischio): RischioLavorazione => ({ rischio, misure: "", dpi: "", residuo: "" }));
  return { righe: righe.length ? righe : [{ rischio: "", misure: "", dpi: "", residuo: "" }], misure_comuni: l.misure.trim(), dpi_comuni: l.dpi.trim() };
}

export const LIVELLO_RISCHIO_LABEL: Record<LivelloRischio, string> = { basso: "Basso", medio: "Medio", alto: "Alto" };

// ── Controllo di completezza (Allegato XV, punto 3.2.1) ──────────────────────

/** La sezione dell'editor a cui porta la voce mancante. */
export type SezionePos =
  | "opera" | "impresa" | "figure" | "emergenze" | "lavoratori" | "formazione"
  | "rumore" | "lavorazioni" | "psc" | "allegati";

export interface VoceMancante {
  /** Riferimento dell'Allegato XV (es. «3.2.1 a) 1»). */
  riferimento: string;
  sezione: SezionePos;
  testo: string;
  /** Campo dell’editor da aprire quando la voce riguarda un dato preciso. */
  campo?: string;
  /** La lavorazione a cui si riferisce: l'editor conta le voci scheda per scheda. */
  lavorazione_id?: string;
  /** Voci dello stesso tipo ripetute per ogni lavorazione: l'editor le raggruppa invece di elencarle una a una. */
  gruppo?: "prodotti-riesame" | "prodotti-identifica";
}

const vuoto = (s: string | null | undefined) => !s || !s.trim();
export const daCompletare = (s: string | null | undefined) =>
  vuoto(s) || /^(?:in attesa(?: di (?:verifica|valutazione|rapporto))?|[a-z ]{0,40}\bda (?:confermare|valutare|definire|verificare|acquisire|misurare)|non ancora (?:valutato|definito|disponibile|misurato)|tbd)[.! ]*$/i.test(s!.trim());
/**
 * «Nessuna», «non presenti», «assenti», «N/A», «nessuna sostanza pericolosa»… contano come risposta: la voce è stata
 * considerata. Solo la risposta intera: «Nessuna, salvo il collante» o «Nessuna scheda disponibile» NO.
 */
const PAROLE_NESSUNO = "(?:sostanz[ae]|prodott[oi]|pericolos[aeio]|chimic[hoi]+|preparat[oi]|miscel[ae]|macchin[ae]|attrezzatur[ae]|impiant[oi]|opere?|provvisional[ei]|ponteggi?|utilizzat[aeio]|previst[aeio]|presenti|specific[ao]|particolar[ei]|in|di|per|nel|le|la|il|lo|i|gli|cantiere|lavorazione|sono)";
const NESSUNO = new RegExp(
  `^\\s*(?:(?:nessun[oa]?|nulla|assent[ei]|non(?:\\s+(?:sono|è|ci\\s+sono))?\\s+(?:previst[eaoi]|present[ei]|utilizzat[eaoi]|necessari[eaoi]|applicabil[ei]))(?:\\s+${PAROLE_NESSUNO}){0,4}|n\\s*\\/\\s*a|n\\.\\s*a\\.?|-+|—)\\s*[.;]?\\s*$`,
  "i",
);
export const nessuno = (s: string) => NESSUNO.test(s);
/** Data ISO (aaaa-mm-gg) che esiste davvero nel calendario. */
const dataIsoValida = (s: string): boolean => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s.trim());
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
};

const piano = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
const RISPOSTA_GENERICA = new RegExp("^(?:" + [
  // «utilizzare i DPI», «uso dei dispositivi di protezione individuale previsti»
  "(?:si )?(?:utilizz\\w+|usare|usano|indoss\\w+|impieg\\w+|uso|utilizzo)(?: \\w+){0,3} (?:dpi|dispositivi di protezione(?: individuale)?)(?: \\w+){0,2}",
  // «rispettare le norme di sicurezza», «attenersi al PSC», «seguire le prescrizioni del piano»
  "(?:si )?(?:rispett\\w+|osserv\\w+|atteners\\w+|attenendosi|segu\\w+|applic\\w+)(?: \\w+){0,3} (?:norm\\w+|psc|piano|prescrizion\\w+|disposizion\\w+|indicazion\\w+|legge|regol\\w+)(?: \\w+){0,3}",
  // «come da PSC», «vedi PSC», «secondo normativa vigente»
  "(?:come da|come previsto (?:da|dal|nel)|vedi|vedere|secondo|in conformita (?:a|al|alla))(?: \\w+){0,2} (?:psc|piano|normativa|norma|norme|legge)(?: \\w+){0,2}",
  // «prestare la massima attenzione»
  "(?:(?:prest\\w+|fare|porre|con) )?(?:la )?(?:massima )?attenzione(?: \\w+){0,2}",
].join("|") + ")$");
/**
 * Una risposta che non dice niente di questo cantiere: la prescrizione ricopiata, oppure una sola frase di rito
 * («utilizzare i DPI», «rispettare le norme di sicurezza», «come da PSC»). Solo la risposta intera e corta:
 * «Rispettare il divieto: consegna vetri dopo le 10 con moviere al cancello» NON è generica.
 */
export function rispostaPscGenerica(indicazioni: string, procedura = ""): boolean {
  const r = piano(indicazioni);
  if (!r) return false;
  return r === piano(procedura) || RISPOSTA_GENERICA.test(r);
}
/** Quanti punti del PSC in uso sono già stati letti e collegati alle lavorazioni (estratti della revisione corrente). */
export function puntiPscLetti(pos: PosContenuto): number {
  const doc = pos.procedure_psc.documento;
  return pos.lavorazioni.reduce((n, l) => {
    const f = l.fonti_scheda?.psc;
    return n + (f && !pscSchedaDaRiesaminare(f, doc) ? f.estratti.length : 0);
  }, 0);
}
/** La conferma «il PSC non chiede procedure» vale solo per la revisione del PSC su cui è stata data. */
export function confermaNessunaValida(pos: PosContenuto): boolean {
  const c = pos.procedure_psc.conferma_nessuna, doc = pos.procedure_psc.documento;
  return !!c && !vuoto(c.nome) && dataIsoValida(c.il) && (!doc || !pscSchedaDaRiesaminare(c.psc ?? { id: "", revisione: "", sha256: "" }, doc));
}

/**
 * Le voci che mancano perché il POS abbia i contenuti minimi dell'Allegato XV.
 * Un POS a cui manca anche una sola voce è sanzionabile (art. 159): finché
 * l'elenco non è vuoto, l'approvazione è bloccata, anche sul server.
 */
export function vociMancanti(pos: PosContenuto): VoceMancante[] {
  const m: VoceMancante[] = [];
  const add = (riferimento: string, sezione: SezionePos, testo: string, campo?: string) =>
    m.push({ riferimento, sezione, testo, ...(campo ? { campo } : {}) });
  const { opera, impresa } = pos;

  // Opera e committente
  if (vuoto(opera.committente.nominativo)) add("3.2.1", "opera", "Committente: nome e cognome o ragione sociale", "comm-nome");
  if (vuoto(opera.committente.indirizzo)) add("3.2.1", "opera", "Committente: indirizzo", "comm-ind");
  if (vuoto(opera.cantiere.via) || vuoto(opera.cantiere.localita)) add("3.2.1", "opera", "Indirizzo del cantiere: via e località", vuoto(opera.cantiere.via) ? "cant-via" : "cant-loc");
  if (vuoto(opera.descrizione_attivita)) add("3.2.1 c)", "opera", "Descrizione dell'attività di cantiere", "descr-att");
  if (vuoto(opera.modalita_organizzative)) add("3.2.1 c)", "opera", "Modalità organizzative del cantiere", "mod-org");
  if (vuoto(opera.turni_lavoro)) add("3.2.1 c)", "opera", "Turni di lavoro", "turni");
  if (opera.modalita_organizzative_da_verificare) add("3.2.1 c)", "opera", "Modalità organizzative proposte dall'AI: rileggile, adattale a questo cantiere e conferma", "mod-org");
  // Le date si dichiarano quando ci sono, ma una data che non esiste o una fine prima dell'inizio non passano:
  // le guardie del database (requisiti, attrezzature) le leggono e l'approvazione cadrebbe in fondo, con un errore.
  const da = opera.data_inizio.trim();
  const a = opera.data_fine.trim();
  if (da && !dataIsoValida(da)) add("3.2.1 c)", "opera", "Data di inizio lavori non valida", "data-inizio");
  if (a && !dataIsoValida(a)) add("3.2.1 c)", "opera", "Data di fine lavori non valida", "data-fine");
  if (da && a && dataIsoValida(da) && dataIsoValida(a) && a < da) add("3.2.1 c)", "opera", "Fine lavori prima dell'inizio: controlla le date", "data-fine");

  // Impresa
  if (vuoto(impresa.ragione_sociale)) add("3.2.1 a) 1", "impresa", "Ragione sociale dell'impresa", "rag-soc");
  if (vuoto(impresa.datore_lavoro)) add("3.2.1 a) 1", "impresa", "Nominativo del datore di lavoro", "datore");
  if (vuoto(impresa.sede_legale.indirizzo) || vuoto(impresa.sede_legale.telefono)) {
    add("3.2.1 a) 1", "impresa", "Sede legale: indirizzo e telefono", vuoto(impresa.sede_legale.indirizzo) ? "sede_legale-ind" : "sede_legale-tel");
  }
  if (impresa.ruolo === "esecutrice_subappalto" && vuoto(impresa.subappalto_a)) {
    add("3.2.1 a) 1", "impresa", "Impresa affidataria per cui si lavora in subappalto", "sub-a");
  }

  // Figure (lettere a e b)
  const direttore = pos.dirigenti.find((d) => d.ruolo === "direttore_tecnico" && !vuoto(d.nominativo));
  const capocantiere = pos.preposti.find((p) => p.ruolo === "capocantiere" && !vuoto(p.nominativo));
  if (!direttore) add("3.2.1 a) 6", "figure", "Nominativo del direttore tecnico di cantiere");
  if (!capocantiere) add("3.2.1 a) 6", "figure", "Nominativo del capocantiere");
  if (vuoto(pos.rspp.nominativo)) add("3.2.1 a) 5", "figure", "Nominativo del responsabile del servizio di prevenzione e protezione (RSPP)", "rspp-nome");
  if (pos.medico_competente.previsto && vuoto(pos.medico_competente.nominativo)) {
    add("3.2.1 a) 4", "figure", "Nominativo del medico competente", "medico-nome");
  }
  if (vuoto(pos.rls.nominativo)) add("3.2.1 a) 3", "figure", "Nominativo del rappresentante dei lavoratori per la sicurezza (RLS o RLST)", "rls-nome");
  const figureConNome: FiguraPos[] = [
    ...pos.dirigenti, ...pos.preposti, pos.rspp, pos.rls,
    ...(pos.medico_competente.previsto ? [pos.medico_competente] : []),
    ...pos.emergenze.addetti,
  ].filter((f) => !vuoto(f.nominativo));
  const senzaMansioni = figureConNome.filter((f) => vuoto(f.mansioni_sicurezza)).map((f) => f.nominativo.trim());
  if (senzaMansioni.length) {
    add("3.2.1 b)", "figure", `Mansioni di sicurezza svolte in cantiere da: ${[...new Set(senzaMansioni)].join(", ")}`);
  }

  // Emergenze
  if (pos.emergenze.gestione === "interna") {
    const conNome = pos.emergenze.addetti.filter((a) => !vuoto(a.nominativo));
    if (!conNome.some((a) => a.antincendio)) add("3.2.1 a) 3", "emergenze", "Addetto antincendio ed evacuazione");
    if (!conNome.some((a) => a.primo_soccorso)) add("3.2.1 a) 3", "emergenze", "Addetto al primo soccorso");
  } else if (pos.emergenze.gestione === "comune" && vuoto(pos.emergenze.imprese_gestione_comune)) {
    add("3.2.1 a) 3", "emergenze", "Imprese che gestiscono insieme le emergenze", "imprese-comune");
  }

  if (pos.versione_evidenze_operative === 1) {
    const campi = Object.entries(CAMPI_EMERGENZE_POS).filter(([k]) => k !== "planimetria");
    const assenti = campi.filter(([k]) => daCompletare(pos.emergenze.piano?.[k as keyof PianoEmergenzePos] ?? ""));
    if (assenti.length) add("Controllo operativo", "emergenze", `Organizzazione delle emergenze da completare: ${assenti.map(([, label]) => label).join(", ")}`, `emergenza-${assenti[0][0]}`);
  }

  const emergenzeDaRiesaminare = fontiEmergenzeDaRiesaminare(pos.emergenze.fonti_psc, pos.emergenze.piano,
    pos.procedure_psc.psc_presente ? pos.procedure_psc.documento : undefined);
  if (emergenzeDaRiesaminare.length) add("Controllo operativo", "emergenze",
    `Riesamina le indicazioni di emergenza rispetto al PSC vigente: ${emergenzeDaRiesaminare.map(k => CAMPI_EMERGENZE_POS[k]).join(", ")}`);

  // Lavoratori e formazione
  if (!pos.lavoratori.some((r) => !vuoto(r.qualifica) && r.numero > 0)) {
    add("3.2.1 a) 7", "lavoratori", "Numero e qualifica dei lavoratori in cantiere");
  }
  pos.autonomi.forEach((a, i) => {
    if (vuoto(a.nominativo) || vuoto(a.attivita)) add("3.2.1 a) 7", "lavoratori", `Lavoratore autonomo n. ${i + 1}: nominativo e attività`);
  });
  if (!pos.formazione.length) {
    add("3.2.1 l)", "formazione", "Informazione e formazione dei lavoratori impegnati in cantiere");
  } else {
    const senza = pos.formazione
      .filter((f) => (pos.versione_controlli === 2 && !f.verificata) || (!f.base && !f.rischi_specifici && !f.rischi_cantiere && !f.dpi_terza_categoria && vuoto(f.altro)))
      .map((f) => f.nominativo.trim() || "lavoratore senza nome");
    if (senza.length) add("3.2.1 l)", "formazione", `Documenti e pertinenza della formazione da verificare per: ${senza.join(", ")}`);
  }

  // Rumore
  if (daCompletare(pos.rumore.esito) && !pos.rumore.righe.some((r) => !daCompletare(r.esposizione))) {
    add("3.2.1 f)", "rumore", "Esito del rapporto di valutazione del rumore", "rumore-esito");
  }

  const rapporto = pos.rumore.rapporto;
  if (pos.versione_evidenze_operative === 1 || rapporto) {
    if (!rapporto || daCompletare(rapporto.codice) || !dataValidaDpi(rapporto.data) || daCompletare(rapporto.revisione) ||
        (!rapporto.fonte && daCompletare(rapporto.collocazione ?? ""))) {
      add("3.2.1 f)", "rumore", "Identifica il rapporto del rumore con data, revisione e originale collegato o archivio di conservazione");
    }
    if (rapporto && !rapporto.esiti_riesaminati) add("3.2.1 f)", "rumore", "Riesamina gli esiti rispetto alla revisione del rapporto del rumore");
    pos.rumore.righe.forEach((r, i) => {
      const voce = r.lavorazione_id ? pos.lavorazioni.find(l => l.id === r.lavorazione_id) : r.lavorazione.trim();
      if (daCompletare(r.mansione) || !voce || daCompletare(r.esposizione) || daCompletare(r.riferimento ?? "")) {
        add("3.2.1 f)", "rumore", `Esposizione ${i + 1}: indica mansione, lavorazione, esposizione e punto del rapporto`);
      }
    });
  }

  // Lavorazioni (lettere a2, c, d, e, g, i)
  if (!pos.lavorazioni.length) {
    add("3.2.1 a) 2", "lavorazioni", "Lavorazioni svolte in cantiere");
  }
  pos.lavorazioni.forEach((l, i) => {
    const nome = l.titolo.trim() || `n. ${i + 1}`;
    // Le voci di una scheda portano l'id della lavorazione: l'editor sa quante ne mancano a ognuna.
    const addL = (riferimento: string, _sezione: SezionePos, testo: string, gruppo?: VoceMancante["gruppo"], campo?: string) =>
      m.push({ riferimento, sezione: "lavorazioni", testo, lavorazione_id: l.id, ...(gruppo ? { gruppo } : {}), ...(campo ? { campo } : {}) });
    const programma = l.programma_demolizioni;
    if (programma?.applicabilita === "da_valutare" || (!programma && pos.versione_controlli === 2 && titoloDemolizionePos(l.titolo))) {
      addL("art. 151", "lavorazioni", `Lavorazione «${nome}»: indica se serve il programma delle demolizioni`);
    } else if (programma?.applicabilita === "si") {
      if (daCompletare(programma.sequenza)) addL("art. 151, comma 2", "lavorazioni", `Lavorazione «${nome}»: descrivi la successione delle demolizioni`);
      if (vuoto(programma.preposto) || !pos.preposti.some(p => p.nominativo.trim() === programma.preposto.trim())) {
        addL("art. 151, comma 1", "lavorazioni", `Lavorazione «${nome}»: scegli il preposto che sorveglia le demolizioni`);
      }
    } else if (programma?.applicabilita === "no" && daCompletare(programma.motivo)) {
      addL("art. 151", "lavorazioni", `Lavorazione «${nome}»: spiega perché il programma delle demolizioni non si applica`);
    }
    const senzaRisposta = l.fonti_scheda?.quesiti?.filter(q => daCompletare(q.risposta)).length ?? 0;
    if (senzaRisposta) addL("3.2.1 c) g)", "lavorazioni", `Lavorazione «${nome}»: completa i dettagli del cantiere (${senzaRisposta} da chiarire)`, undefined, `lv-${i}-quesito-${l.fonti_scheda!.quesiti!.findIndex(q => daCompletare(q.risposta))}`);
    if (pscSchedaDaRiesaminare(l.fonti_scheda?.psc, pos.procedure_psc.documento)) {
      addL("3.2.1 h)", "lavorazioni", `Lavorazione «${nome}»: riesamina gli estratti rispetto al PSC di riferimento`);
    }
    if (ocrPscDaConfermare(l.fonti_scheda?.psc)) {
      addL("3.2.1 h)", "lavorazioni", `Lavorazione «${nome}»: confronta gli estratti OCR con le pagine originali del PSC`);
    }
    if (l.riscontri_dpi?.some(r => !dpiPrevistiPos(l.dpi).includes(r.previsto))) {
      addL("3.2.1 i)", "lavorazioni", `Lavorazione «${nome}»: aggiorna i collegamenti DPI dopo le modifiche alla scheda`);
    }
    const manca: Array<{ testo: string; campo: string }> = [];
    if (vuoto(l.descrizione)) manca.push({ testo: "descrizione", campo: "descrizione" });
    if (vuoto(l.rischi)) manca.push({ testo: "rischi", campo: "rischi-misure" });
    if (vuoto(l.misure)) manca.push({ testo: "misure preventive e protettive", campo: "rischi-misure" });
    if (vuoto(l.dpi)) manca.push({ testo: "DPI", campo: "rischi-misure" });
    if (pos.versione_controlli === 2) {
      // Ognuna delle tre voci va detta, anche con «Nessuna»: un montaggio di ponteggio senza opere provvisionali non è «completo».
      if (vuoto(l.macchine)) manca.push({ testo: "macchine (anche «nessuna»)", campo: "macchine" });
      if (vuoto(l.opere_provvisionali)) manca.push({ testo: "opere provvisionali (anche «nessuna»)", campo: "opere_provvisionali" });
      if (vuoto(l.impianti)) manca.push({ testo: "impianti (anche «nessuno»)", campo: "impianti" });
    } else if (vuoto(l.macchine) && vuoto(l.opere_provvisionali) && vuoto(l.impianti)) {
      manca.push({ testo: "macchine, opere provvisionali e impianti (anche «nessuna»)", campo: "macchine" });
    }
    if (vuoto(l.sostanze)) manca.push({ testo: "sostanze pericolose (anche «nessuna»)", campo: "sostanze" });
    if (l.svolgimento !== "diretto" && vuoto(l.svolgimento_con)) manca.push({ testo: "impresa con cui si svolge", campo: "con" });
    if (manca.length) addL("3.2.1 d) e) g) i)", "lavorazioni",
      `Lavorazione «${nome}»: ${manca.map(v => v.testo).join(", ")}`, undefined, `lv-${i}-${manca[0].campo}`);
    // Con la tabella per rischio ogni rischio ha le sue misure (proprie o comuni a tutta la lavorazione): è il senso della lettera g).
    const valutazione = valutazioneAttiva(l);
    if (valutazione) {
      const conMisureComuni = righeDiTesto(valutazione.misure_comuni).length > 0;
      valutazione.righe.forEach((r, k) => {
        if (vuoto(r.rischio) && (!vuoto(r.misure) || !vuoto(r.dpi))) addL("3.2.1 g)", "lavorazioni", `Lavorazione «${nome}»: la riga ${k + 1} ha misure o DPI ma non dice il rischio`);
        else if (!vuoto(r.rischio) && vuoto(r.misure) && !conMisureComuni) addL("3.2.1 g)", "lavorazioni", `Lavorazione «${nome}»: rischio «${r.rischio.trim()}» senza misure (scrivile, o mettile fra quelle comuni)`);
      });
    }
    if (pos.versione_prodotti === 1) {
      if (!l.prodotti_riesaminati) addL("3.2.1 e)", "lavorazioni", `Lavorazione «${nome}»: riesamina l’elenco dei prodotti effettivamente impiegati`, "prodotti-riesame", `lv-${i}-riesame-prodotti`);
      if (!nessuno(l.sostanze) && !vuoto(l.sostanze) && !l.prodotti?.length) addL("3.2.1 e)", "lavorazioni", `Lavorazione «${nome}»: identifica i singoli prodotti e le rispettive SDS`, "prodotti-identifica");
      for (const p of l.prodotti || []) {
        const errori = erroriProdottoPos(p, l.fase_id);
        if (errori.length) addL("3.2.1 e)", "lavorazioni", `Prodotto «${p.nome || "senza nome"}» in «${nome}»: ${errori.join(", ")}`);
        if (p.sds_necessaria === "si" && nessuno(l.sostanze)) addL("3.2.1 e)", "lavorazioni", `Lavorazione «${nome}»: sostanze dichiarate assenti ma prodotto con SDS richiesta`);
      }
    }
    if(pos.versione_requisiti_addetti===1){const e=erroriRequisitiAddettiPos(l.requisiti_addetti,l,pos.opera.data_inizio,pos.opera.data_fine);if(e.length)addL("3.2.1 l)","lavorazioni",`Requisiti addetti in «${nome}»: ${e.join("; ")}`);}
    if(pos.versione_documenti_mezzi===1&&l.tecnica)for(const a of l.tecnica.attrezzature){const fonte=a.anagrafica?.modalita==="inventario"?a.anagrafica.fonte?.mezzo_id||null:null;const e=erroriDocumentazioneMezzo(a.documentazione,fonte,a.anagrafica?.utilizzo_dal||"",a.anagrafica?.utilizzo_al||"");if(e.length)addL("3.2.1 d)","lavorazioni",`Documentazione attrezzatura «${a.nome||"senza nome"}» in «${nome}»: ${e.join("; ")}`);}
    if(pos.versione_mezzi===1&&l.tecnica)for(const a of l.tecnica.attrezzature){const e=erroriSceltaMezzo(a.anagrafica,pos.opera.data_inizio,pos.opera.data_fine);if(e.length)addL("3.2.1 d)","lavorazioni",`Attrezzatura «${a.nome||"senza nome"}» in «${nome}»: ${e.join("; ")}`);}
    if(pos.versione_fonti_tecniche===1&&l.tecnica) { for(const tipo of ["rischio","attrezzatura"] as const) { const righe=tipo==="rischio"?l.tecnica.rischi:l.tecnica.attrezzature;for(const r of righe){const e=erroriFontiTecniche(r.fonti,tipo,undefined,l.fase_id,pos.opera.data_inizio,pos.opera.data_fine);if(e.length)addL("3.2.1 d) g)","lavorazioni",`Fonti ${tipo} in «${nome}»: ${e.join("; ")}`);} } }
    if (pos.versione_tecnica===1) { const tecnici=erroriTecnicaPos(l.tecnica); if(tecnici.length) addL("3.2.1 c) d) g) i)","lavorazioni",`Lavorazione «${nome}»: ${tecnici.join("; ")}`); }
    if (l.origine !== "utente" && !l.verificata) addL("3.2.1 g)", "lavorazioni", `Lavorazione «${nome}»: ${l.origine === "ai" ? "proposta dall'AI" : "ripresa da POS o modello"}, da rileggere e confermare`, undefined, `lv-${i}-conferma`);
  });

  // Sostanze: servono le schede di sicurezza allegate
  const conSostanze = pos.lavorazioni.some((l) => !vuoto(l.sostanze) && !nessuno(l.sostanze));
  if (pos.versione_prodotti !== 1 && conSostanze && !pos.allegati.some((a) => a.tipo === "scheda_sicurezza" && !vuoto(a.file_path))) {
    add("3.2.1 e)", "allegati", "Schede di sicurezza delle sostanze pericolose usate");
  }

  // A present PSC needs an explicit original, not just a boolean declaration.
  if (pos.versione_psc===1 && pos.procedure_psc.psc_presente && !pos.procedure_psc.documento) {
    add("3.2.1 h)", "psc", "Originale PSC e revisione di riferimento da collegare");
  }
  if (pos.procedure_psc.psc_presente && pos.procedure_psc.richieste) {
    pos.procedure_psc.voci.forEach((v,i) => {
      if (pscSchedaDaRiesaminare(v.fonte_estratto, pos.procedure_psc.documento)) {
        add("3.2.1 h)", "psc", `Procedura PSC ${i+1}: aggiorna la citazione alla revisione corrente`);
      }
      if (v.fonte_estratto?.metodo === "ocr") {
        const fonte = pos.lavorazioni.find(l => l.id === v.lavorazione_id)?.fonti_scheda?.psc;
        const citazione = fonte && !pscSchedaDaRiesaminare(fonte, v.fonte_estratto) &&
          fonte.estratti.some(r => r.metodo === "ocr" && r.confermato && String(r.pagina) === v.pagina && r.testo === v.procedura);
        if (!citazione) add("3.2.1 h)", "psc", `Procedura PSC ${i+1}: ricollega un estratto OCR confermato dalla lavorazione`);
      }
      if (vuoto(v.procedura) || vuoto(v.indicazioni)) add("3.2.1 h)", "psc", `Procedura PSC ${i+1}: completa prescrizione e risposta operativa`, `psc-${i}-${vuoto(v.procedura) ? "p" : "i"}`);
      else if (pos.versione_risposta_psc === 1 && rispostaPscGenerica(v.indicazioni, v.procedura)) add("3.2.1 h)", "psc", `Procedura PSC ${i+1}: la risposta è generica, scrivi cosa fate in questo cantiere`, `psc-${i}-i`);
      if(v.lavorazione_id && !pos.lavorazioni.some(l=>l.id===v.lavorazione_id)) add("3.2.1 h)", "psc", `Procedura PSC ${i+1}: lavorazione non più presente`);
    });
  }
  // «Il PSC non chiede procedure» è una dichiarazione: serve chi la fa, quando, e su quale revisione.
  if (pos.versione_risposta_psc === 1 && pos.procedure_psc.psc_presente && !pos.procedure_psc.richieste && !confermaNessunaValida(pos)) {
    const punti = puntiPscLetti(pos);
    add("3.2.1 h)", "psc", pos.procedure_psc.conferma_nessuna
      ? "La conferma «il PSC non chiede procedure» riguarda un'altra revisione del PSC: confermala di nuovo"
      : punti
        ? `Il PSC letto contiene ${punti} ${punti === 1 ? "punto collegato" : "punti collegati"} alle lavorazioni: rispondi, oppure conferma con il tuo nome che non chiede procedure`
        : "Conferma con il tuo nome che il PSC non chiede procedure di dettaglio", "psc-conferma");
  }
  // Procedure richieste dal PSC
  if (pos.procedure_psc.psc_presente && pos.procedure_psc.richieste && !pos.procedure_psc.voci.some((v) => !vuoto(v.procedura))) {
    add("3.2.1 h)", "psc", "Procedure complementari o di dettaglio richieste dal PSC");
  }

  return m;
}

/** Percentuale indicativa di completezza, per la lista dei POS. */
export function completezzaPercento(pos: PosContenuto, mancanti = vociMancanti(pos).length): number {
  // Le voci «fisse» controllate da vociMancanti quando il POS è vuoto.
  const totale = vociMancanti(posVuoto()).length;
  return Math.max(0, Math.min(100, Math.round(((totale - Math.min(mancanti, totale)) / totale) * 100)));
}

/** Mansioni di sicurezza tipiche per ruolo, se la figura non le ha scritte. */
export const MANSIONI_PREDEFINITE: Record<string, string> = {
  datore_lavoro: "Redige e firma il POS, organizza il cantiere, fornisce i DPI e garantisce formazione e sorveglianza sanitaria dei lavoratori.",
  direttore_tecnico: "Dirige tecnicamente il cantiere, pianifica le lavorazioni in sicurezza e verifica l'attuazione del POS e del PSC.",
  dirigente: "Attua le direttive del datore di lavoro organizzando le lavorazioni e vigilando sul rispetto delle misure di sicurezza.",
  capocantiere: "Sovrintende alle lavorazioni in cantiere, verifica l'applicazione delle misure del POS e l'uso dei DPI, segnala le situazioni di pericolo.",
  preposto: "Sovrintende all'attività dei lavoratori, verifica l'applicazione delle misure e l'uso dei DPI, interrompe le attività in caso di pericolo grave.",
  rspp: "Collabora alla valutazione dei rischi e alla redazione del POS, individua le misure di prevenzione e i programmi di formazione.",
  medico_competente: "Effettua la sorveglianza sanitaria dei lavoratori ed esprime i giudizi di idoneità alla mansione.",
  rls: "Viene consultato sul POS, riceve le informazioni sui rischi e segnala al datore di lavoro i rischi individuati.",
  rlst: "Rappresentante territoriale: viene consultato sul POS, riceve le informazioni sui rischi e segnala i rischi individuati.",
  addetto_antincendio: "Interviene in caso di incendio con i mezzi di estinzione e coordina l'evacuazione dei lavoratori dal cantiere.",
  addetto_primo_soccorso: "Presta il primo soccorso agli infortunati, chiama i soccorsi (112/118) e controlla la cassetta di pronto soccorso.",
};

export interface ContestoPos {
  /** Mezzi e attrezzature sulla commessa, per le schede delle lavorazioni. */
  mezzi: Array<{ nome: string; tipo: string; targa: string | null }>;
  /** Subappaltatori della commessa (con scadenza DURC). */
  subappaltatori: Array<{ ragione_sociale: string; tipo_lavori: string; durc_scadenza: string | null }>;
  /** Fasi di lavoro della commessa, nell'ordine (per l'AI delle lavorazioni). */
  fasi?: string[];
  organico?: Array<{
    chiave: string;
    nome: string;
    qualifica: string;
    assegnato: boolean;
    daCampo: boolean;
    periodi: Array<{ dal: string; al: string }>;
  }>;
  /** Cosa non si è trovato e va scritto a mano. */
  avvisi: string[];
}

// ── Etichette ────────────────────────────────────────────────────────────────

export const RUOLO_IMPRESA_LABEL: Record<RuoloImpresa, string> = {
  affidataria: "Impresa affidataria",
  affidataria_esecutrice: "Impresa affidataria ed esecutrice",
  esecutrice_subappalto: "Impresa esecutrice in subappalto",
};

export const RSPP_LABEL: Record<RsppSvoltoDa, string> = {
  datore: "Il datore di lavoro",
  interno: "Altra persona interna all'impresa",
  esterno: "Altra persona esterna (consulente)",
};

export const GESTIONE_EMERGENZE_LABEL: Record<GestioneEmergenze, string> = {
  committente: "A cura del committente",
  interna: "Gestione interna all'impresa",
  comune: "Gestione comune tra le imprese",
};

export const SVOLGIMENTO_LABEL: Record<Svolgimento, string> = {
  diretto: "Svolgimento diretto",
  subappalto: "In subappalto a",
  collaborazione: "In collaborazione con",
};

export const ALLEGATO_LABEL: Record<TipoAllegato, string> = {
  scheda_sicurezza: "Scheda di sicurezza",
  valutazione_rumore: "Valutazione del rumore",
  altro: "Altro allegato",
};

/** Nel POS: «3.2.1 lettera a) punto 1» come nel modello del decreto. */
export const RIFERIMENTI_SEZIONE: Record<SezionePos, string> = {
  opera: "3.2.1 lettera c)",
  impresa: "3.2.1 lettera a) punto 1",
  figure: "3.2.1 lettere a) e b)",
  emergenze: "3.2.1 lettera a) punto 3",
  lavoratori: "3.2.1 lettera a) punto 7",
  formazione: "3.2.1 lettera l)",
  rumore: "3.2.1 lettera f)",
  lavorazioni: "3.2.1 lettere a) punto 2, c), d), e), g), h), i)",
  psc: "3.2.1 lettera h)",
  allegati: "3.2.1 lettera e)",
};
