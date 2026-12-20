import { specialita } from "@/lib/moduli-vendita/settori";
import { sports } from "@/lib/moduli-vendita/sportCatalog";
/**
 * Il modello della libreria dentro il preventivo, per i preventivatori edili
 * (25/09/2026): Bagni, Climatizzazione, Elettrico, Termoidraulico, Pavimenti,
 * Piscine, Ristrutturazione. Anche il Fotovoltaico usa queste funzioni per il
 * modello, ma crea il progetto dal server (fv-onboarding-cliente).
 *
 * Quando un preventivo nasce da un intervento della libreria (Bagni «Da vasca a
 * doccia», Elettrico «Quadro elettrico»…), il modello dell'azienda per quell'intervento
 * si congela nella colonna modello_snapshot del progetto e il PDF usa quello, anche
 * se poi il modello cambia (migrazione modelli_preventivo_moduli_edili). È lo stesso
 * meccanismo di Tetti (lib/tetti/quoteModel.ts), scritto una volta per tutti.
 *
 * Un modello rovinato o di un'altra azienda ferma il preventivo: mai un PDF generico
 * al suo posto, senza dirlo.
 */
import { SALES_AREAS, type SalesIntervention } from "@/lib/moduli-vendita/areas";
import { conArchivioDelDocumento } from "@/lib/condizioni/archivioNelModello";
import { CHIAVE_ARCHIVIO } from "../../../supabase/functions/_shared/condizioniArchivio";

export const MODULI_CON_MODELLI = [
  "bagni", "climatizzazione", "elettrico", "termoidraulico", "pavimenti", "piscine", "ristrutturazione",
] as const;
export type ModuloConModelli = typeof MODULI_CON_MODELLI[number];

export const eModuloConModelli = (slug: string): slug is ModuloConModelli =>
  (MODULI_CON_MODELLI as readonly string[]).includes(slug);

/** Tutti i preventivatori che congelano il modello con queste funzioni. */
export type ModuloConModelloPreventivo = ModuloConModelli | "fotovoltaico";
export const eModuloConModelloPreventivo = (slug: string): slug is ModuloConModelloPreventivo =>
  slug === "fotovoltaico" || eModuloConModelli(slug);

/** La tabella dei preventivi di ogni preventivatore. */
export const TABELLA_PREVENTIVI: Record<ModuloConModelloPreventivo, string> = {
  bagni: "bgn_progetti",
  climatizzazione: "clm_progetti",
  elettrico: "ele_progetti",
  termoidraulico: "idr_progetti",
  pavimenti: "pav_progetti",
  piscine: "pis_progetti",
  ristrutturazione: "rst_progetti",
  fotovoltaico: "fv_progetti",
};

const NOME: Record<ModuloConModelloPreventivo, string> = {
  bagni: "Bagni", climatizzazione: "Climatizzazione", elettrico: "Elettrico", termoidraulico: "Termoidraulico",
  pavimenti: "Pavimenti", piscine: "Piscine", ristrutturazione: "Ristrutturazione", fotovoltaico: "Fotovoltaico",
};

/**
 * Il «Tipo di intervento» del preventivatore che corrisponde a ogni modello: lo
 * step Immobile non chiede più di sceglierlo, perché l'intervento è già scelto.
 * I valori sono quelli dei menu TIPI_INTERVENTO degli step Immobile.
 */
export const TIPO_INTERVENTO_DEL_MODELLO: Record<ModuloConModelli, Readonly<Record<string, string>>> = {
  bagni: {
    completo: "rifacimento_completo", "vasca-doccia": "vasca_in_doccia", doccia: "rifacimento_parziale",
    sanitari: "sostituzione_sanitari", accessibilita: "abbattimento_barriere", rinnovo: "rifacimento_parziale",
  },
  climatizzazione: {
    monosplit: "nuovo_impianto", multisplit: "nuovo_impianto", canalizzato: "nuovo_impianto",
    sostituzione: "sostituzione", manutenzione: "manutenzione_ordinaria", vmc: "nuovo_impianto",
  },
  elettrico: {
    completo: "nuovo_impianto", adeguamento: "adeguamento_norma", punti: "ampliamento", quadro: "adeguamento_norma",
    domotica: "domotica", videocitofonia: "ampliamento", ricarica: "ampliamento",
    antifurto: "ampliamento", illuminazione: "ampliamento", automazioni: "domotica", "rete-dati": "ampliamento",
  },
  termoidraulico: {
    caldaia: "sostituzione_generatore", "pompa-calore": "sostituzione_generatore", ibrido: "sostituzione_generatore",
    radiante: "nuovo_impianto", terminali: "ampliamento", idrico: "rifacimento",
    "acqua-calda": "sostituzione_generatore", manutenzione: "manutenzione_straordinaria",
    "conto-termico": "sostituzione_generatore",
    "full-electric": "sostituzione_generatore",
    pellet: "sostituzione_generatore", "solare-termico": "ampliamento", "trattamento-acqua": "ampliamento",
  },
  pavimenti: {
    sovrapposizione: "sovrapposizione", rifacimento: "rifacimento", resina: "resina_microcemento",
    parquet: "levigatura_lucidatura", pareti: "nuova_posa", esterni: "nuova_posa",
    "posa-parquet": "nuova_posa", scale: "nuova_posa", levigatura: "levigatura_lucidatura",
    giardino: "nuova_posa", verde: "manutenzione", irrigazione: "nuova_posa", recinzioni: "nuova_posa",
  },
  piscine: {
    nuova: "nuova_costruzione", ristrutturazione: "ristrutturazione", rivestimento: "ristrutturazione",
    impianti: "impianto_trattamento", accessori: "copertura", manutenzione: "manutenzione",
  },
  ristrutturazione: {
    ...Object.fromEntries(specialita.map(s=>[s.id,"altro"])),
    ...Object.fromEntries(sports.map(s => [s.id, "altro"])),
    completa: "ristrutturazione_completa", parziale: "ristrutturazione_parziale", commerciale: "ristrutturazione_completa",
    spazi: "ristrutturazione_parziale", computo: "altro",
    cucina: "ristrutturazione_parziale", sottotetto: "ristrutturazione_completa", "aperture-portanti": "ristrutturazione_parziale", condominio: "ristrutturazione_completa", montascale: "ristrutturazione_parziale",
    "tinteggiatura-interna": "ristrutturazione_parziale", "carta-da-parati": "ristrutturazione_parziale",
    cartongesso: "ristrutturazione_parziale", controsoffitti: "ristrutturazione_parziale",
    decorativi: "ristrutturazione_parziale", umidita: "ristrutturazione_parziale", acustica: "ristrutturazione_parziale",
    "pergola-bioclimatica": "ristrutturazione_parziale", "pergola-telo": "ristrutturazione_parziale", "tende-sole": "ristrutturazione_parziale",
    vetrate: "ristrutturazione_parziale", carport: "ristrutturazione_parziale",
    cappotto: "efficientamento_energetico", rifacimento: "manutenzione_straordinaria", balconi: "manutenzione_straordinaria",
    tinteggiatura: "manutenzione_straordinaria", interno: "efficientamento_energetico", riparazioni: "manutenzione_straordinaria",
    ventilata: "efficientamento_energetico", pietra: "manutenzione_straordinaria", pulizia: "manutenzione_straordinaria",
  },
};

/**
 * Gli interventi della libreria per un preventivatore (Impostazioni → Moduli vendita).
 * Un preventivatore può ospitare più aree (es. Ristrutturazioni + Pareti e soffitti +
 * Pergole): si prendono gli interventi di TUTTE le aree con quel sourceModule.
 */
export function interventiDelModulo(modulo: ModuloConModelloPreventivo): readonly SalesIntervention[] {
  return SALES_AREAS.filter((area) => area.sourceModule === modulo).flatMap((area) => area.interventions);
}

/** L'intervento richiesto (?modello=…) o salvato nel preventivo; undefined se non esiste. */
export function interventoDelModulo(modulo: ModuloConModelloPreventivo, id: string | null | undefined): SalesIntervention | undefined {
  return id ? interventiDelModulo(modulo).find((intervento) => intervento.id === id) : undefined;
}

export interface ModelloPreventivo<T> {
  version: 1;
  /** Present on new snapshots; absent on legacy documents. */
  modulo?: ModuloConModelloPreventivo;
  modelId: string;
  companyId: string;
  capturedAt: string;
  template: T;
}

type TemplateConBlocchi = { company_id?: string | null; pdf_blocchi?: Record<string, unknown> | null };

/** Il modello salvato nel preventivo, controllato. Null per i preventivi senza modello. */
export function leggiModelloPreventivo<T extends object>(
  modulo: ModuloConModelloPreventivo, value: unknown, companyId: string,
): ModelloPreventivo<T> | null {
  if (value == null) return null;
  const s = value as ModelloPreventivo<T>;
  const t = s?.template as TemplateConBlocchi | undefined;
  if (s.version !== 1 || (s.modulo !== undefined && s.modulo !== modulo) || !interventoDelModulo(modulo, s.modelId) || s.companyId !== companyId ||
      !Number.isFinite(Date.parse(s.capturedAt)) || !t || typeof t !== "object" || t.company_id !== companyId ||
      t.pdf_blocchi?.modulo_intervento !== s.modelId) {
    throw new Error(`Il modello ${NOME[modulo]} salvato nel preventivo non è valido o è di un'altra azienda. Nessun PDF generico verrà usato al suo posto.`);
  }
  return s;
}

/**
 * Congela il modello dell'azienda per l'intervento. Via le parti che servono solo
 * all'editor (i testi di serie per «ripristina», l'archivio delle foto).
 */
export function creaModelloPreventivo<T extends object>(
  modulo: ModuloConModelloPreventivo, companyId: string, modelId: string, source: T,
): ModelloPreventivo<T> {
  const original = source as TemplateConBlocchi;
  if (!companyId || (original.company_id != null && original.company_id !== companyId)
    || (original.pdf_blocchi?.modulo_intervento != null && original.pdf_blocchi.modulo_intervento !== modelId)) {
    throw new Error('Il modello non corrisponde all’azienda o all’intervento richiesto. Nessuna copia generica è stata creata.');
  }
  const template = structuredClone(source) as T & TemplateConBlocchi;
  // L'archivio delle condizioni si legge dal vivo a ogni PDF: congelato qui diventerebbe vecchio per sempre.
  delete (template as Record<string, unknown>)[CHIAVE_ARCHIVIO];
  const blocchi = { ...(template.pdf_blocchi ?? {}) };
  delete blocchi.modulo_defaults;
  delete blocchi.modulo_foto;
  template.pdf_blocchi = { ...blocchi, modulo_intervento: modelId };
  template.company_id = companyId;
  const snapshot: ModelloPreventivo<T> = { version: 1, modulo, modelId, companyId, capturedAt: new Date().toISOString(), template };
  leggiModelloPreventivo(modulo, snapshot, companyId);
  return snapshot;
}

/**
 * Il modello del PDF: quello congelato nel preventivo, se c'è; altrimenti la bozza
 * dell'editor o il modello aziendale, come prima.
 */
export async function templateDelPreventivo<T extends object>(
  modulo: ModuloConModelloPreventivo,
  progetto: { company_id: string; modello_snapshot?: unknown; condizioni_origine?: unknown },
  bozza: T | null | undefined,
  carica: (companyId: string) => Promise<T>,
  /** `soloLocale`: un modello di prova senza database — nessuna lettura, neanche dell'archivio. */
  opzioni: { soloLocale?: boolean } = {},
): Promise<T> {
  const template = leggiModelloPreventivo<T>(modulo, progetto.modello_snapshot, progetto.company_id)?.template
    ?? bozza ?? await carica(progetto.company_id);
  // Le condizioni vengono da «Contratti e condizioni» (07/11/2026): si appoggiano sul modello qui, nel
  // punto unico da cui i preventivatori edili prendono il modello del PDF.
  return opzioni.soloLocale ? template : conArchivioDelDocumento(template, progetto);
}
