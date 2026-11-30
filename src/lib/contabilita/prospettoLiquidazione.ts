import type { RighiLipe } from "@/lib/contabilita/lipeXml";

/**
 * Il prospetto del periodo come lo stampa lo studio (30/11/2026): riepilogo per attività
 * e prospetto finale di liquidazione.
 *
 * Non calcola niente di nuovo sull'IVA: i numeri sono quelli dei righi VP già confermati,
 * più le voci che l'Agenzia non chiede nella LIPE e che quindi arrivano dai campi a mano
 * (`manuali`). Per questo i righi VP e il file LIPE non cambiano mai: questo modulo li legge.
 *
 * Una riga vuota resta vuota: zero è un dato, e il foglio dello studio lascia in bianco
 * le voci che non si applicano.
 */

/**
 * Le voci del prospetto che l'utente scrive a mano, salvate nei `manuali` della conferma.
 * Si scrivono positive: dove togliono, è il prospetto a dargli il segno.
 */
export const IMPORTI_PROSPETTO = [
  { k: "credito_infrannuale_rimborso", nome: "Crediti infrannuali chiesti a rimborso" },
  { k: "credito_infrannuale_compensazione", nome: "Crediti infrannuali per compensazione" },
  { k: "crediti_diversi", nome: "Crediti diversi" },
  { k: "credito_redditi", nome: "Credito Redditi o altre imposte (D.Lgs. 241/97)" },
  { k: "credito_altre_periodicita", nome: "Credito da altre periodicità utilizzato nel periodo" },
  { k: "gruppo_credito", nome: "Credito acquisito da aziende del gruppo" },
  { k: "gruppo_debito", nome: "Debito acquisito da aziende del gruppo" },
  { k: "iva_versata_f24", nome: "IVA già versata con F24" },
] as const;

/**
 * «Altri dati», il blocco in coda al foglio dello studio: si registrano, non entrano nel
 * conto del periodo. Il credito annuale è quello che l'azienda dichiara allo studio, non
 * il calcolo nostro — che la scheda mostra già a parte.
 */
export const ALTRI_DATI = [
  { k: "importo_versato", nome: "Importo effettivamente versato" },
  { k: "versamento_integrativo", nome: "di cui importo per versamento integrativo" },
  { k: "interessi_integrativo", nome: "di cui interessi per versamento integrativo" },
  { k: "subforniture_periodo", nome: "Imposta subforniture periodo attuale" },
  { k: "subforniture_precedente", nome: "Imposta subforniture periodo precedente" },
  { k: "debito_intrattenimenti", nome: "Debito IVA Intrattenimenti" },
  { k: "credito_annuale_disponibile", nome: "Credito IVA annuale disponibile" },
  { k: "credito_annuale_f24", nome: "Credito IVA annuale utilizzato in F24" },
  { k: "credito_annuale_residuo", nome: "Credito IVA annuale residuo per compensazione o detrazione" },
] as const;

/** Gli estremi del versamento: testo, fuori da ogni calcolo e fuori dal file LIPE. */
export const TESTI_VERSAMENTO = [
  { k: "versamento_data", nome: "Data del versamento", tipo: "date" },
  { k: "versamento_banca", nome: "Banca o Posta", tipo: "text" },
  { k: "versamento_dipendenza", nome: "Dipendenza", tipo: "text" },
  { k: "versamento_cab", nome: "CAB", tipo: "text" },
] as const;

export type ChiaveImportoProspetto = (typeof IMPORTI_PROSPETTO)[number]["k"] | (typeof ALTRI_DATI)[number]["k"];
export type ChiaveTestoVersamento = (typeof TESTI_VERSAMENTO)[number]["k"];

/** Tutti gli importi scritti a mano del prospetto, per i controlli e per i campi. */
export const IMPORTI_A_MANO = [...IMPORTI_PROSPETTO, ...ALTRI_DATI] as ReadonlyArray<{ k: ChiaveImportoProspetto; nome: string }>;

export type ManualiLiquidazione = Record<string, number | boolean | string | null | undefined>;

export interface VoceProspetto {
  chiave: string;
  nome: string;
  /** Segnato: positivo aumenta il debito, negativo il credito. `null` = riga vuota. */
  valore: number | null;
  /** Un saldo: si legge in valore assoluto, con «a debito» o «a credito». */
  saldo?: boolean;
  /** Riga di totale del prospetto. */
  totale?: boolean;
  /** Scritta a mano: la chiave nei `manuali`. */
  manuale?: ChiaveImportoProspetto;
  /** Fuori dalla somma: la si registra, non entra nel conto. */
  informativa?: boolean;
}

export interface ProspettoLiquidazione {
  /** Riepilogo per attività: i tre numeri che il titolare guarda. */
  attivita: { ivaVendite: number; ivaAcquisti: number; saldo: number };
  voci: VoceProspetto[];
  /** «Altri dati»: si registrano, non entrano nel conto del periodo. */
  altriDati: VoceProspetto[];
  /** Saldo del periodo dopo i riporti e i crediti, prima di F24 e interessi. */
  saldoFinale: number;
  /** Positivo da versare, negativo a credito. */
  importoFinale: number;
}

/** Il numero scritto a mano, se c'è. Zero scritto è un dato; la chiave assente è una riga vuota. */
export function importoManuale(manuali: ManualiLiquidazione | undefined, k: string): number | null {
  const v = manuali?.[k];
  if (typeof v !== "number" || !Number.isFinite(v)) return null;
  return v;
}

export function testoManuale(manuali: ManualiLiquidazione | undefined, k: string): string {
  const v = manuali?.[k];
  return typeof v === "string" ? v : "";
}

/** Zero che nessuno ha scritto è una riga vuota; zero scritto a mano resta zero. */
const seNonZero = (v: number) => (v === 0 ? null : v);
/** Centesimi: i soldi si sommano a due decimali, non con la virgola mobile. */
const cent = (v: number) => {
  const x = Math.round(v * 100) / 100;
  return x === 0 ? 0 : x; // niente «-0» in giro
};

/**
 * Ogni voce porta un importo **segnato**: positivo aumenta il debito, negativo il credito.
 * Così i totali sono somme, e il segno non si perde per strada. A video si legge il valore
 * assoluto, perché il nome della voce dice già se toglie o aggiunge.
 */
export function prospettoLiquidazione(righi: RighiLipe, manuali?: ManualiLiquidazione): ProspettoLiquidazione {
  const n = (v: number | null | undefined) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
  const man = (k: ChiaveImportoProspetto) => importoManuale(manuali, k);
  /** Una voce che riduce il dovuto: scritta positiva, pesa in negativo. */
  const toglie = (k: ChiaveImportoProspetto) => {
    const v = man(k);
    return v === null ? null : cent(-v);
  };

  const sommate: VoceProspetto[] = [
    { chiave: "saldo_periodo", nome: "Saldo IVA del periodo", valore: cent(n(righi.vp6_debito) - n(righi.vp6_credito)), saldo: true },
    { chiave: "periodo_precedente", nome: "Credito o debito del periodo precedente", valore: seNonZero(cent(n(righi.vp7) - n(righi.vp8))), saldo: true },
    { chiave: "credito_infrannuale_rimborso", nome: "Crediti infrannuali chiesti a rimborso", valore: man("credito_infrannuale_rimborso"), manuale: "credito_infrannuale_rimborso" },
    { chiave: "credito_infrannuale_compensazione", nome: "Crediti infrannuali per compensazione", valore: man("credito_infrannuale_compensazione"), manuale: "credito_infrannuale_compensazione" },
    { chiave: "acconto", nome: "Acconto versato", valore: seNonZero(cent(-n(righi.vp13))) },
    { chiave: "credito_annuale", nome: "Credito IVA annuale utilizzato", valore: seNonZero(cent(-n(righi.vp9))) },
    { chiave: "versamenti_auto", nome: "Versamenti auto F24 elementi identificativi", valore: seNonZero(cent(-n(righi.vp10))) },
    { chiave: "crediti_imposta", nome: "Crediti d'imposta", valore: seNonZero(cent(-n(righi.vp11))) },
    { chiave: "crediti_diversi", nome: "Crediti diversi", valore: toglie("crediti_diversi"), manuale: "crediti_diversi" },
    { chiave: "credito_redditi", nome: "Credito Redditi o altre imposte (D.Lgs. 241/97)", valore: toglie("credito_redditi"), manuale: "credito_redditi" },
    { chiave: "credito_altre_periodicita", nome: "Credito da altre periodicità utilizzato nel periodo", valore: toglie("credito_altre_periodicita"), manuale: "credito_altre_periodicita" },
    // Il foglio dello studio ha una riga sola, «Credito/Debito acquisito da aziende del
    // gruppo»: qui sono due, perché un campo che vuole il segno si sbaglia a scrivere.
    { chiave: "gruppo_credito", nome: "Credito acquisito da aziende del gruppo", valore: toglie("gruppo_credito"), manuale: "gruppo_credito" },
    { chiave: "gruppo_debito", nome: "Debito acquisito da aziende del gruppo", valore: man("gruppo_debito"), manuale: "gruppo_debito" },
  ];
  const saldoFinale = cent(sommate.reduce((t, v) => t + n(v.valore), 0));
  const f24 = toglie("iva_versata_f24");
  const interessi = seNonZero(cent(n(righi.vp12)));
  const importoFinale = cent(saldoFinale + n(f24) + n(interessi));

  return {
    attivita: { ivaVendite: cent(n(righi.vp4)), ivaAcquisti: cent(n(righi.vp5)), saldo: cent(n(righi.vp4) - n(righi.vp5)) },
    saldoFinale,
    importoFinale,
    voci: [
      ...sommate,
      { chiave: "saldo_finale", nome: "Saldo finale", valore: saldoFinale, saldo: true, totale: true },
      { chiave: "iva_versata_f24", nome: "IVA già versata con F24", valore: f24, manuale: "iva_versata_f24" },
      { chiave: "interessi", nome: "Interessi per trimestrali", valore: interessi },
      { chiave: "importo_finale", nome: "Importo da versare o a credito", valore: importoFinale, saldo: true, totale: true },
    ],
    altriDati: ALTRI_DATI.map(({ k, nome }) => ({
      chiave: k, nome, valore: man(k), manuale: k, informativa: true,
    })),
  };
}
