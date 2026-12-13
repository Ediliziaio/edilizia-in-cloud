/**
 * Logica pura del popup «Pagamenti da sistemare» (11/12/2026): unire le righe con i movimenti
 * di banca candidati, filtrare, ordinare, raggruppare per fornitore, e preparare gli argomenti
 * dei comandi. Niente rete, niente testi: si prova senza interfaccia.
 */

export interface RigaDaSistemare {
  costo_id: string;
  fattura_id: string | null;
  numero_fattura: string | null;
  fornitore: string | null;
  scadenza: string | null;
  residuo: number;
  importo?: number | null;
  rata_id?: string | null;
  rata_numero?: number | null;
  costo_pagato?: boolean | null;
  /** Falso = segnata da una scrittura in blocco senza utente (import). */
  da_persona?: boolean | null;
}

export interface MovimentoCandidato {
  fattura_id: string;
  movimento_id: string;
  data: string | null;
  importo: number;
  controparte: string | null;
  descrizione: string | null;
  conto_id: string | null;
  n_movimenti: number;
  n_fatture: number;
  /** La controparte o la causale nomina il fornitore. */
  nome_combacia?: boolean;
}

/** Data già dichiarata sulla fattura (che «Riapri» cancella) e metodo scritto sulle rate, se uno solo. */
export interface DettaglioFattura {
  fattura_id: string;
  pagata_il: string | null;
  metodo: string | null;
}

/** `unico` = un solo movimento, non conteso da un'altra fattura: si può abbinare in un clic. */
export type EsitoBanca = "unico" | "piu" | "nessuno";

export interface RigaArricchita extends RigaDaSistemare {
  chiave: string;
  banca: EsitoBanca;
  /** Il movimento da abbinare in un clic, se è uno solo. */
  movimento: MovimentoCandidato | null;
  /** Tutti i movimenti possibili, per sceglierne uno a mano. */
  movimenti: MovimentoCandidato[];
  pagata_il: string | null;
  metodo: string | null;
}

export type FiltroBanca = "tutte" | EsitoBanca;
export type FiltroOrigine = "tutte" | "import" | "persona";
export type ChiaveOrdine = "fattura" | "fornitore" | "scadenza" | "residuo";

export interface Filtri {
  cerca: string;
  anno: string;
  banca: FiltroBanca;
  origine: FiltroOrigine;
  metodo: string;
}

export const FILTRI_VUOTI: Filtri = { cerca: "", anno: "", banca: "tutte", origine: "tutte", metodo: "" };

/** Chiave della riga: la rata; il costo solo se la rata manca (fattura segnata pagata da sola). */
export const chiaveRiga = (r: RigaDaSistemare) => r.rata_id ?? `costo:${r.costo_id}:${r.scadenza ?? ""}`;

export const sommaResiduo = (rr: readonly { residuo: number }[]) =>
  rr.reduce((n, r) => n + Number(r.residuo || 0), 0);

/**
 * Il movimento è «unico» se la fattura ne ha uno e quel movimento non serve a un'altra fattura.
 * Con più movimenti dello stesso importo, se uno solo nomina il fornitore vale quello.
 */
export function arricchisci(
  righe: readonly RigaDaSistemare[],
  candidati: readonly MovimentoCandidato[],
  dettagli: readonly DettaglioFattura[] = [],
): RigaArricchita[] {
  const perFattura = new Map<string, MovimentoCandidato[]>();
  for (const c of candidati) perFattura.set(c.fattura_id, [...(perFattura.get(c.fattura_id) ?? []), c]);
  const dettaglio = new Map(dettagli.map((d) => [d.fattura_id, d]));
  return righe.map((r) => {
    const lista = (r.fattura_id ? perFattura.get(r.fattura_id) : undefined) ?? [];
    const col_nome = lista.filter((m) => m.nome_combacia);
    const scelto = lista.length === 1 ? lista[0] : col_nome.length === 1 ? col_nome[0] : null;
    const unico = !!scelto && scelto.n_fatture === 1;
    const d = r.fattura_id ? dettaglio.get(r.fattura_id) : undefined;
    return {
      ...r,
      chiave: chiaveRiga(r),
      banca: unico ? "unico" : lista.length > 0 ? "piu" : "nessuno",
      movimento: unico ? scelto : null,
      movimenti: lista,
      pagata_il: d?.pagata_il ?? null,
      metodo: d?.metodo ?? null,
    };
  });
}

export const annoScadenza = (r: { scadenza: string | null }) => (r.scadenza ?? "").slice(0, 4);

export function anniDisponibili(righe: readonly RigaDaSistemare[]): string[] {
  return [...new Set(righe.map(annoScadenza).filter(Boolean))].sort();
}

export function filtra(righe: readonly RigaArricchita[], f: Filtri): RigaArricchita[] {
  const q = f.cerca.trim().toLowerCase();
  return righe.filter((r) =>
    (!q || `${r.numero_fattura ?? ""} ${r.fornitore ?? ""}`.toLowerCase().includes(q))
    && (!f.anno || annoScadenza(r) === f.anno)
    && (f.banca === "tutte" || r.banca === f.banca)
    && (!f.metodo || r.metodo === f.metodo)
    && (f.origine === "tutte" || (f.origine === "import" ? r.da_persona === false : r.da_persona === true)));
}

export function contaPerBanca(righe: readonly RigaArricchita[]): Record<EsitoBanca, number> {
  const n: Record<EsitoBanca, number> = { unico: 0, piu: 0, nessuno: 0 };
  for (const r of righe) n[r.banca] += 1;
  return n;
}

export function contaPerMetodo(righe: readonly RigaArricchita[]): [string, number][] {
  const n = new Map<string, number>();
  for (const r of righe) if (r.metodo) n.set(r.metodo, (n.get(r.metodo) ?? 0) + 1);
  return [...n.entries()].sort((a, b) => b[1] - a[1]);
}

export function contaPerOrigine(righe: readonly RigaDaSistemare[]): { import: number; persona: number } {
  return {
    import: righe.filter((r) => r.da_persona === false).length,
    persona: righe.filter((r) => r.da_persona === true).length,
  };
}

const testo = (a: string | null | undefined) => (a ?? "").toLocaleLowerCase("it");

export function ordinaRighe<T extends RigaDaSistemare>(righe: readonly T[], chiave: ChiaveOrdine, verso: 1 | -1): T[] {
  const valore = (r: T): string | number =>
    chiave === "residuo" ? Number(r.residuo || 0)
    : chiave === "scadenza" ? r.scadenza ?? ""
    : chiave === "fornitore" ? testo(r.fornitore)
    : testo(r.numero_fattura);
  return [...righe].sort((a, b) => {
    const x = valore(a), y = valore(b);
    const c = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "it", { numeric: true });
    return c * verso || (a.scadenza ?? "").localeCompare(b.scadenza ?? "");
  });
}

export interface Gruppo {
  chiave: string;
  fornitore: string | null;
  righe: RigaArricchita[];
  totale: number;
  primaScadenza: string;
  conBanca: number;
}

/** Un gruppo per fornitore (nome senza maiuscole/spazi di troppo). Ordinato per il criterio scelto. */
export function raggruppaPerFornitore(righe: readonly RigaArricchita[], chiave: ChiaveOrdine, verso: 1 | -1): Gruppo[] {
  const mappa = new Map<string, Gruppo>();
  for (const r of righe) {
    const k = testo(r.fornitore).trim() || "—";
    const g = mappa.get(k) ?? { chiave: k, fornitore: r.fornitore, righe: [], totale: 0, primaScadenza: "", conBanca: 0 };
    g.righe.push(r);
    g.totale += Number(r.residuo || 0);
    if (r.scadenza && (!g.primaScadenza || r.scadenza < g.primaScadenza)) g.primaScadenza = r.scadenza;
    if (r.banca === "unico") g.conBanca += 1;
    mappa.set(k, g);
  }
  const valore = (g: Gruppo): string | number =>
    chiave === "fornitore" ? g.chiave : chiave === "scadenza" ? g.primaScadenza : g.totale;
  return [...mappa.values()]
    .map((g) => ({ ...g, righe: ordinaRighe(g.righe, "scadenza", 1) }))
    .sort((a, b) => {
      const x = valore(a), y = valore(b);
      const c = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "it");
      return c * verso || a.chiave.localeCompare(b.chiave, "it");
    });
}

/** Argomenti di `riapri_pagamenti_segnati`: le rate per id, le fatture senza rata per costo. */
export function argomentiRiapri(righe: readonly RigaDaSistemare[]) {
  const rate = righe.map((r) => r.rata_id).filter((x): x is string => !!x);
  const costi = righe.filter((r) => !r.rata_id).map((r) => r.costo_id);
  return { costi: costi.length > 0 ? costi : null, rate };
}

export interface FatturaDaRegistrare {
  fattura_id: string;
  numero: string;
  scadenze: (string | null)[];
  /** La data già dichiarata sulla fattura, se c'è. */
  dichiarata: string | null;
  metodo: string | null;
}

/** Una voce per fattura (una fattura a due rate si registra una volta); le righe senza fattura restano fuori. */
export function fatturePerRegistrazione(righe: readonly (RigaDaSistemare & { pagata_il?: string | null; metodo?: string | null })[]): { fatture: FatturaDaRegistrare[]; senzaFattura: number } {
  const mappa = new Map<string, FatturaDaRegistrare>();
  let senzaFattura = 0;
  for (const r of righe) {
    if (!r.fattura_id) { senzaFattura += 1; continue; }
    const f = mappa.get(r.fattura_id) ?? {
      fattura_id: r.fattura_id, numero: r.numero_fattura ?? "—", scadenze: [],
      dichiarata: r.pagata_il ?? null, metodo: r.metodo ?? null,
    };
    f.scadenze.push(r.scadenza);
    mappa.set(r.fattura_id, f);
  }
  return { fatture: [...mappa.values()], senzaFattura };
}

/** Le righe abbinabili in un clic, una per fattura (due rate della stessa fattura non spendono due volte il movimento). */
export function righeAbbinabili(righe: readonly RigaArricchita[]): RigaArricchita[] {
  const viste = new Set<string>();
  return righe.filter((r) => {
    if (r.banca !== "unico" || !r.movimento || !r.fattura_id) return false;
    if (viste.has(r.fattura_id)) return false;
    viste.add(r.fattura_id);
    return true;
  });
}

/** Il metodo comune a tutte le fatture, se è uno solo. */
export function metodoComune(fatture: readonly FatturaDaRegistrare[]): string | null {
  const m = new Set(fatture.map((f) => f.metodo));
  return m.size === 1 ? [...m][0] : null;
}

/** Giorno del pagamento: quello dichiarato (se non è nel futuro), altrimenti l'ultima scadenza passata, altrimenti oggi. */
export function giornoDelPagamento(
  f: FatturaDaRegistrare, modo: "dichiarata" | "scadenza" | "data", data: string, oggi: string,
  allaScadenza: (s: readonly (string | null)[], oggi: string) => string,
): string {
  if (modo === "data") return data;
  if (modo === "dichiarata" && f.dichiarata && f.dichiarata <= oggi) return f.dichiarata;
  return allaScadenza(f.scadenze, oggi);
}

/** Le righe di un movimento ordinate: prima chi nomina il fornitore, poi per data. */
export function ordinaMovimenti(m: readonly MovimentoCandidato[]): MovimentoCandidato[] {
  return [...m].sort((a, b) => Number(!!b.nome_combacia) - Number(!!a.nome_combacia) || (a.data ?? "").localeCompare(b.data ?? ""));
}

export interface Suggerimenti {
  /** Movimento sicuro: la fattura resta pagata, il movimento fa da prova. */
  abbina: RigaArricchita[];
  /** RiBa/RID senza movimento: le chiude la distinta, non una spunta. Si riaprono. */
  riapri: RigaArricchita[];
  /** Più movimenti possibili: sceglie una persona. */
  scegli: RigaArricchita[];
  /** Segnata da una persona, senza movimento: potrebbe essere pagata in contanti o con carta. Decide chi la conosce. */
  lascia: RigaArricchita[];
}

export function suggerisci(righe: readonly RigaArricchita[]): Suggerimenti {
  const abbina = righeAbbinabili(righe);
  const fatteAbbina = new Set(abbina.map((r) => r.chiave));
  const s: Suggerimenti = { abbina, riapri: [], scegli: [], lascia: [] };
  for (const r of righe) {
    if (fatteAbbina.has(r.chiave)) continue;
    if (r.banca === "unico") s.lascia.push(r);
    else if (r.banca === "piu") s.scegli.push(r);
    else if (r.metodo === "riba" || r.metodo === "rid") s.riapri.push(r);
    else s.lascia.push(r);
  }
  return s;
}

/** Chiavi comprese fra due righe (estremi inclusi) nell'ordine mostrato. */
export function intervalloChiavi(ordine: readonly string[], da: string, a: string): string[] {
  const i = ordine.indexOf(da), j = ordine.indexOf(a);
  if (i < 0 || j < 0) return [a];
  return ordine.slice(Math.min(i, j), Math.max(i, j) + 1);
}

export interface VistaSalvata {
  raggruppa: boolean;
  ordine: { chiave: ChiaveOrdine; verso: 1 | -1 };
  filtri: Omit<Filtri, "cerca">;
}

const CHIAVI_ORDINE: ChiaveOrdine[] = ["fattura", "fornitore", "scadenza", "residuo"];

/** Rilegge la vista salvata; ciò che non torna si scarta, mai un errore. */
export function leggiVista(grezzo: string | null): VistaSalvata | null {
  if (!grezzo) return null;
  try {
    const v = JSON.parse(grezzo) as Partial<VistaSalvata>;
    if (typeof v.raggruppa !== "boolean" || !v.ordine || !CHIAVI_ORDINE.includes(v.ordine.chiave)
        || (v.ordine.verso !== 1 && v.ordine.verso !== -1) || !v.filtri) return null;
    const f = v.filtri;
    return {
      raggruppa: v.raggruppa,
      ordine: v.ordine,
      filtri: {
        anno: typeof f.anno === "string" ? f.anno : "",
        metodo: typeof f.metodo === "string" ? f.metodo : "",
        banca: ["tutte", "unico", "piu", "nessuno"].includes(f.banca) ? f.banca : "tutte",
        origine: ["tutte", "import", "persona"].includes(f.origine) ? f.origine : "tutte",
      },
    };
  } catch { return null; }
}

export const filtriAttivi = (f: Filtri) => !!(f.cerca.trim() || f.anno || f.metodo || f.banca !== "tutte" || f.origine !== "tutte");
