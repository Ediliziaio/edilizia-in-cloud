/**
 * Dal conto di costo alla voce del conto economico della commessa (18/12/2026).
 *
 * Il conto economico della commessa decideva la voce dal TIPO DEL FORNITORE: una fattura di un
 * fornitore di materiali con dentro un trasporto finiva tutta sotto «Materiali», e tutto ciò che
 * non aveva un tipo finiva in «Oneri e costi di cantiere» insieme ai costi mai classificati.
 * Qui la voce la decide il CONTO DI COSTO, parte per parte (`partiPerCategoria`):
 *   1. la scelta dell'azienda (tabella `conti_costo_voce_cantiere`, vedi la bozza in docs/bozze);
 *   2. la mappa di serie, per le categorie di base e i nomi che la piattaforma scrive da sé;
 *   3. il tipo del fornitore, com'era prima;
 *   4. niente di tutto questo: «da classificare», separato dai veri oneri di cantiere.
 *
 * Modulo puro: niente React, niente Supabase. La somma delle parti è sempre l'importo.
 */
import { partiPerCategoria } from "@/lib/costi/partiPerCategoria";
import { voceDaTipoFornitore } from "@/lib/orders/contoEconomicoCommessa";

/** Le voci fra cui l'azienda sceglie. «struttura» = non è un costo di cantiere. */
export const VOCI_CANTIERE = ["materiali", "manodopera", "subappalti", "professionisti", "noleggi", "cantiere", "struttura"] as const;
export type VoceCantiere = (typeof VOCI_CANTIERE)[number];
/** La voce di una parte: una di quelle sopra, oppure nessuna ancora. */
export type VoceParte = VoceCantiere | "da_classificare";

export const ETICHETTA_VOCE: Record<VoceParte, string> = {
  materiali: "Materiali e articoli",
  manodopera: "Manodopera",
  subappalti: "Subappalti e ditte",
  professionisti: "Professionisti e tecnici",
  noleggi: "Noleggi e mezzi",
  cantiere: "Oneri e costi di cantiere",
  struttura: "Struttura (non è un costo di cantiere)",
  da_classificare: "Da classificare",
};

const eVoce = (v: unknown): v is VoceCantiere => (VOCI_CANTIERE as readonly string[]).includes(v as string);

/**
 * La chiave con cui si confronta un conto: senza maiuscole, «_» come spazio, spazi ripuliti.
 * `company_costs.category` è un testo libero, non un riferimento a `cost_categories`: lo stesso
 * conto arriva come «Materiali edili» e «materiali_edili». Un conto del piano è «conto:<id>».
 * La colonna generata `chiave` della tabella fa lo stesso calcolo: se cambia qui, cambia là.
 */
export function chiaveConto(conto: string | null | undefined): string {
  return (conto ?? "").toLowerCase().replace(/_/g, " ").replace(/\s+/g, " ").trim();
}

/**
 * La mappa di serie. Dentro ci sono le categorie di base (`CATEGORIE_DI_BASE`), gli otto tipi
 * del fornitore (dal 16/11 `contabilizza_fattura_ricevuta` scrive la categoria prendendola dal
 * tipo) e i nomi della classificazione automatica visti nei dati («trasporti_noleggi»,
 * «trasporti_logistica», «carburante»). «altro», «provvigioni» e «agenti» non ci sono apposta:
 * il primo non dice niente, gli altri due hanno già la loro riga nel conto economico.
 */
const DI_SERIE: Record<VoceCantiere, string[]> = {
  materiali: ["materiali", "materiale", "materie prime", "materiali edili", "materiali di consumo", "consumabili", "ferramenta", "fornitori", "acquisti"],
  manodopera: ["personale", "stipendi", "stipendio", "dipendenti", "salari"],
  subappalti: ["subappalti", "subappalto", "squadre esterne", "squadre"],
  professionisti: ["professionisti", "consulenze professionali"],
  noleggi: [
    "noli attrezzature", "noli servizi", "noli e servizi", "noleggi", "noli", "noleggio attrezzature", "noleggio mezzi attrezzature",
    "noleggio mezzi e attrezzature", "trasporti noleggi", "trasporti e noleggi", "mezzi", "veicoli", "carburanti", "carburante",
  ],
  cantiere: ["trasporti", "trasporti logistica", "spedizioni", "attrezzature", "servizi generali", "smaltimento rifiuti", "smaltimenti"],
  struttura: [
    "utenze", "assicurazioni", "affitti", "affitto", "immobili", "leasing", "manutenzioni", "tasse imposte", "spese bancarie",
    "generali", "spese generali", "finanza enti", "software", "telefonia", "inps", "inail", "contributi", "f24",
  ],
};

export const MAPPA_DI_SERIE: ReadonlyMap<string, VoceCantiere> = new Map(
  (Object.entries(DI_SERIE) as Array<[VoceCantiere, string[]]>).flatMap(([voce, nomi]) => nomi.map((n) => [chiaveConto(n), voce] as const)),
);

export type MappaContoVoce = ReadonlyMap<string, VoceCantiere>;

/** Le righe della tabella dell'azienda → mappa. Una voce che non conosciamo si ignora (non si indovina). */
export function mappaContoVoce(righe: ReadonlyArray<{ conto: string | null; voce: string | null }> | null | undefined): Map<string, VoceCantiere> {
  const mappa = new Map<string, VoceCantiere>();
  for (const r of righe ?? []) {
    const chiave = chiaveConto(r.conto);
    if (chiave && eVoce(r.voce)) mappa.set(chiave, r.voce);
  }
  return mappa;
}

export type OrigineVoce = "conto_azienda" | "conto_di_serie" | "tipo_fornitore" | "nessuna";

/** La voce di un conto: prima la scelta dell'azienda, poi quella di serie. null = il conto non è in mappa. */
export function voceDelConto(conto: string | null | undefined, mappaAzienda?: MappaContoVoce | null): { voce: VoceCantiere; origine: OrigineVoce } | null {
  const chiave = chiaveConto(conto);
  if (!chiave) return null;
  const sua = mappaAzienda?.get(chiave);
  if (sua) return { voce: sua, origine: "conto_azienda" };
  const serie = MAPPA_DI_SERIE.get(chiave);
  return serie ? { voce: serie, origine: "conto_di_serie" } : null;
}

export interface ParteVoce {
  voce: VoceParte;
  importo: number;
  /** Il conto della parte com'è scritto sul costo (null = nessuno). */
  conto: string | null;
  /** Da dove viene la voce: serve a dire all'utente cosa abbinare. */
  origine: OrigineVoce;
}

export interface CostoPerVoce {
  category?: string | null;
  amount?: unknown;
  ripartizione_categorie?: unknown;
  /** Il conto del piano, per chi tiene la contabilità generale: vale per il costo non diviso in parti. */
  conto_generale_id?: string | null;
}

const cent = (v: number) => Math.round(v * 100) / 100;

/**
 * Le parti di un costo per voce del conto di cantiere.
 *
 * `importo` è la parte del costo che si sta contando (la quota della commessa, il netto IVA):
 * senza, l'intero. Le parti si arrotondano al centesimo e l'eventuale differenza va sulla parte
 * più grande, così la somma è l'importo e il totale del conto economico non si sposta.
 */
export function partiPerVoce(
  costo: CostoPerVoce,
  opzioni: { mappa?: MappaContoVoce | null; tipoFornitore?: string | null; importo?: number } = {},
): ParteVoce[] {
  const amount = Number(costo.amount);
  const importo = cent(opzioni.importo ?? (Number.isFinite(amount) ? amount : 0));
  const tipo = (opzioni.tipoFornitore ?? "").trim() || null;
  const divisa = Array.isArray(costo.ripartizione_categorie) && costo.ripartizione_categorie.length > 0;

  const parti: ParteVoce[] = partiPerCategoria(costo, importo).map((p) => {
    // Il conto del piano del costo vale quando il costo non è diviso: le parti hanno già il loro.
    const candidati = [!divisa && costo.conto_generale_id ? `conto:${costo.conto_generale_id}` : null, p.categoria];
    for (const conto of candidati) {
      const trovata = voceDelConto(conto, opzioni.mappa);
      if (trovata) return { voce: trovata.voce, importo: p.importo, conto: p.categoria, origine: trovata.origine };
    }
    if (tipo) return { voce: voceDaTipoFornitore(tipo) as VoceCantiere, importo: p.importo, conto: p.categoria, origine: "tipo_fornitore" };
    return { voce: "da_classificare", importo: p.importo, conto: p.categoria, origine: "nessuna" };
  });

  const differenza = cent(importo - parti.reduce((s, p) => s + p.importo, 0));
  if (differenza !== 0 && parti.length > 0) {
    const grande = parti.reduce((a, b) => (Math.abs(b.importo) > Math.abs(a.importo) ? b : a));
    grande.importo = cent(grande.importo + differenza);
  }
  return parti;
}

/** Somma per voce: quello che il conto economico della commessa mette nelle sue righe. */
export function sommaPerVoce(parti: readonly ParteVoce[]): Record<VoceParte, number> {
  const out: Record<VoceParte, number> = { materiali: 0, manodopera: 0, subappalti: 0, professionisti: 0, noleggi: 0, cantiere: 0, struttura: 0, da_classificare: 0 };
  for (const p of parti) out[p.voce] = cent(out[p.voce] + p.importo);
  return out;
}

/** I conti che non hanno una voce: l'elenco da mostrare all'azienda («abbina questi conti»). */
export function contiSenzaVoce(parti: readonly ParteVoce[]): Array<{ conto: string | null; importo: number }> {
  const per = new Map<string, { conto: string | null; importo: number }>();
  for (const p of parti) {
    if (p.origine === "conto_azienda" || p.origine === "conto_di_serie") continue;
    const chiave = chiaveConto(p.conto);
    const riga = per.get(chiave) ?? { conto: p.conto, importo: 0 };
    riga.importo = cent(riga.importo + p.importo);
    per.set(chiave, riga);
  }
  return [...per.values()].sort((a, b) => Math.abs(b.importo) - Math.abs(a.importo));
}

/** Le etichette corte, per le colonne strette (scheda Costi, dettaglio di una voce). */
export const ETICHETTA_VOCE_BREVE: Record<VoceParte, string> = {
  materiali: "Materiali",
  manodopera: "Manodopera",
  subappalti: "Subappalti",
  professionisti: "Professionisti",
  noleggi: "Noleggi e mezzi",
  cantiere: "Oneri di cantiere",
  struttura: "Struttura",
  da_classificare: "Da classificare",
};

/** La proposta di serie per un conto (null = nessuna: il conto resta da scegliere). */
export function voceDiSerie(conto: string | null | undefined): VoceCantiere | null {
  return MAPPA_DI_SERIE.get(chiaveConto(conto)) ?? null;
}

/**
 * Le voci in cui cade un costo, con l'importo di ciascuna, la più pesante per prima: quello
 * che mostra la colonna «Voce di cantiere». Un costo non diviso dà una voce sola.
 */
export function vociDelCosto(
  costo: CostoPerVoce,
  opzioni: { mappa?: MappaContoVoce | null; tipoFornitore?: string | null; importo?: number } = {},
): Array<{ voce: VoceParte; importo: number; origine: OrigineVoce }> {
  const per = new Map<VoceParte, { voce: VoceParte; importo: number; origine: OrigineVoce }>();
  for (const p of partiPerVoce(costo, opzioni)) {
    const riga = per.get(p.voce) ?? { voce: p.voce, importo: 0, origine: p.origine };
    riga.importo = cent(riga.importo + p.importo);
    per.set(p.voce, riga);
  }
  return [...per.values()].sort((a, b) => Math.abs(b.importo) - Math.abs(a.importo));
}

/** Il valore da salvare per una scelta della tendina: null = nessuna riga (vale la proposta di serie). */
export function voceDaSalvare(conto: string, scelta: string): VoceCantiere | null {
  const voce = eVoce(scelta) ? scelta : null;
  return voce && voce !== voceDiSerie(conto) ? voce : null;
}
