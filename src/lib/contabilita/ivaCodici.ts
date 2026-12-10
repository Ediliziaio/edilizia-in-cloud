/**
 * Codici IVA (30/11/2026).
 *
 * Il prospetto di liquidazione dello studio commercialista non ragiona per
 * aliquota ma per CODICE: `4RE` è l'edilizia in reverse charge, `ND10` è l'IVA
 * al 10% indetraibile al 100%, `ES10` l'esente art. 10, `FCI` il fuori campo.
 * L'anagrafica sta in `iva_codici`, una riga per azienda e per codice.
 *
 * Lo storico non è stato riscritto: nessuna migrazione di dati sulle fatture
 * già registrate. Per quelle il codice si deduce al volo in lettura con
 * `deduciCodiceIva`, gemella della funzione SQL `iva_codice_deduci`, e si salva
 * soltanto quando l'utente lo conferma.
 */

export type LatoIva = "acquisti" | "vendite" | "entrambi";

export type RegimeIva =
  | "imponibile"
  | "non_imponibile"
  | "esente"
  | "escluso"
  | "fuori_campo"
  | "reverse_charge"
  | "intra_beni"
  | "intra_servizi";

export type RegistroIvaCodice = "vendite" | "autofatture" | "reverse_charge";

/** Una riga di `iva_codici`. */
export interface CodiceIva {
  id: string;
  codice: string;
  descrizione: string;
  /** NULL per esenti, esclusi e fuori campo: lì un'aliquota non esiste. */
  aliquota: number | null;
  lato: LatoIva;
  regime: RegimeIva;
  detraibile_percentuale: number;
  natura_sdi: string | null;
  /** Compilato solo quando il codice genera anche una riga nel registro vendite. */
  registro: RegistroIvaCodice | null;
  attivo: boolean;
  /**
   * La norma del titolo di inapplicabilità (artt. 23 c. 3 e 25 c. 1 DPR 633/72):
   * «art. 10 DPR 633/1972». NULL = nessuna; il registro lo segnala, non la inventa.
   */
  norma?: string | null;
}

export const REGIMI_IVA: ReadonlyArray<{ valore: RegimeIva; etichetta: string }> = [
  { valore: "imponibile", etichetta: "Imponibile" },
  { valore: "non_imponibile", etichetta: "Non imponibile" },
  { valore: "esente", etichetta: "Esente" },
  { valore: "escluso", etichetta: "Escluso" },
  { valore: "fuori_campo", etichetta: "Fuori campo" },
  { valore: "reverse_charge", etichetta: "Reverse charge" },
  { valore: "intra_beni", etichetta: "Intra CEE beni" },
  { valore: "intra_servizi", etichetta: "Intra CEE servizi" },
];

export const LATI_IVA: ReadonlyArray<{ valore: LatoIva; etichetta: string }> = [
  { valore: "entrambi", etichetta: "Acquisti e vendite" },
  { valore: "acquisti", etichetta: "Solo acquisti" },
  { valore: "vendite", etichetta: "Solo vendite" },
];

export const REGISTRI_IVA_CODICE: ReadonlyArray<{ valore: RegistroIvaCodice; etichetta: string }> = [
  { valore: "vendite", etichetta: "Vendite" },
  { valore: "autofatture", etichetta: "Autofatture (intra CEE)" },
  { valore: "reverse_charge", etichetta: "Reverse charge" },
];

export const etichettaRegime = (r: RegimeIva | string): string =>
  REGIMI_IVA.find((x) => x.valore === r)?.etichetta ?? String(r);

export const etichettaLato = (l: LatoIva | string): string =>
  LATI_IVA.find((x) => x.valore === l)?.etichetta ?? String(l);

export const etichettaRegistro = (r: RegistroIvaCodice | string | null): string =>
  r ? (REGISTRI_IVA_CODICE.find((x) => x.valore === r)?.etichetta ?? String(r)) : "—";

/** «22», «10», «4», «22,5»: come lo scrive il codice, senza zeri inutili. */
export function aliquotaInCodice(aliquota: number | null | undefined): string | null {
  if (aliquota === null || aliquota === undefined || !Number.isFinite(aliquota) || aliquota <= 0) return null;
  // Due decimali al massimo, come la colonna numeric(5,2).
  return String(Math.round(aliquota * 100) / 100);
}

export interface DatiDeduzione {
  /** L'aliquota della riga, in percentuale (22, non 0,22). */
  aliquota: number | null | undefined;
  /**
   * La natura SDI (N1…N7.x) e, per le integrazioni intra che non hanno natura,
   * il tipo documento (TD17 servizi, TD18/TD19 beni).
   */
  natura?: string | null;
  /** La detraibilità della fattura in percentuale; 0 = indetraibile al 100%. */
  detraibilita?: number | null;
  lato?: LatoIva;
}

/**
 * Il codice da mostrare su un documento registrato prima dell'anagrafica.
 *
 * Gemella di `public.iva_codice_deduci`: chi cambia una regola qui la cambia
 * anche là, e il test `ivaCodiciDeduzione` controlla che i due testi coincidano.
 * Dove nessun codice dell'insieme standard calza restituisce `null`: un codice
 * inventato sarebbe peggio di un codice mancante.
 */
export function deduciCodiceIva(d: DatiDeduzione): string | null {
  const nat = String(d.natura ?? "").trim().toUpperCase();
  const al = aliquotaInCodice(d.aliquota);
  const lato = (d.lato ?? "acquisti").toLowerCase();

  if (al && (nat === "TD18" || nat === "TD19")) return `CE${al}`;
  if (al && nat === "TD17") return `CS${al}`;
  if (al && nat.startsWith("N6")) return `${al}RE`;
  if (nat.startsWith("N4")) return "ES10";
  if (nat.startsWith("N1")) return "EL15";
  if (nat.startsWith("N2")) return "FCI";
  if (!al) return null;
  // N3 (non imponibili), N5 (regime del margine), N7 (IVA in altro stato UE):
  // l'insieme standard non ha un codice, e l'azienda se lo crea.
  if (nat !== "" && !nat.startsWith("TD")) return null;
  if (lato !== "vendite" && d.detraibilita !== null && d.detraibilita !== undefined && d.detraibilita <= 0)
    return `ND${al}`;
  return al;
}

/**
 * Il codice da mostrare: quello salvato sulla riga se c'è, altrimenti quello
 * dedotto, dicendo che è dedotto. Serve ai riepiloghi e alle stampe del lotto 2.
 */
export function codiceIvaDellaRiga(
  salvato: string | null | undefined,
  d: DatiDeduzione,
): { codice: string | null; dedotto: boolean } {
  const fermo = String(salvato ?? "").trim().toUpperCase();
  if (fermo) return { codice: fermo, dedotto: false };
  return { codice: deduciCodiceIva(d), dedotto: true };
}
