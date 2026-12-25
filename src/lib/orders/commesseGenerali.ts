// src/lib/orders/commesseGenerali.ts
// Commesse generali: una commessa che raccoglie altre commesse (un appalto e i
// suoi ordini di lavoro, un complesso e le sue unità, un immobile da rivendere).
// Piano: docs/superpowers/plans/2026-10-30-commesse-generali-appalti-sviluppi.md
//
// Qui solo parole e conti, senza React né database: i numeri della generale si
// calcolano dalle figlie che arrivano da `commessa_generale_riepilogo`.

import { giorniA, leggiDatiSezioni, type DatiSezioni } from "./generali/datiOperazione.ts";
export const MODELLI_GENERALE = ["appalto", "sviluppo", "compravendita", "manutenzione", "condominio"] as const;
export type ModelloGenerale = typeof MODELLI_GENERALE[number];

export interface DefinizioneModello {
  id: ModelloGenerale;
  nome: string;
  /** Per chi è: la frase sotto il nome, in Impostazioni e nella scelta. */
  perChi: string;
  /** La stessa cosa in una riga, per i riquadri di «Nuova commessa». */
  inBreve: string;
  /** Come si chiamano le commesse dentro la generale. */
  figlia: { una: string; tante: string; nuova: string };
  /** Che cosa è il valore in alto. */
  valore: { etichetta: string; aiuto: string };
  /** Come si chiama chi sta sopra: il committente o nessuno (l'operazione è dell'azienda). */
  cliente: { etichetta: string; facoltativo: boolean };
  esempio: string;
  /**
   * Si comprano e si vendono immobili: unità, vendite, società, soci, rendimenti. Le pagine
   * leggono questo e non «non è un appalto», altrimenti un tipo nuovo nascerebbe immobiliare.
   */
  immobiliare: boolean;
}

export const DEFINIZIONI_MODELLI: Record<ModelloGenerale, DefinizioneModello> = {
  appalto: {
    id: "appalto",
    nome: "Appalto a contratto",
    perChi: "Un contratto con un committente, dentro cui partono tanti lavori, ognuno col suo cantiere.",
    inBreve: "Un contratto, tanti lavori: gare e accordi quadro.",
    figlia: { una: "ordine di lavoro", tante: "Ordini di lavoro", nuova: "Nuovo ordine di lavoro" },
    valore: { etichetta: "Valore del contratto", aiuto: "L'importo del contratto con il committente. Le commesse dentro lo «scalano»." },
    cliente: { etichetta: "Committente", facoltativo: false },
    esempio: "Appalto manutenzione scuole 2027",
    immobiliare: false,
  },
  sviluppo: {
    id: "sviluppo",
    nome: "Sviluppo immobiliare",
    perChi: "Acquisti o costruisci per vendere. Gestisci costi e cantiere sull'intera operazione; le unità seguono le vendite.",
    inBreve: "Costruisci su un'area e vendi le unità.",
    figlia: { una: "unità", tante: "Unità", nuova: "Nuova unità" },
    valore: { etichetta: "Incassi stimati", aiuto: "Quanto pensi di incassare vendendo tutte le unità." },
    cliente: { etichetta: "Società dell'operazione", facoltativo: true },
    esempio: "Residenza Via Roma — 6 appartamenti",
    immobiliare: true,
  },
  compravendita: {
    id: "compravendita",
    nome: "Compra, ristruttura, vendi",
    perChi: "Compri uno o più immobili, li ristrutturi (magari li dividi) e li rivendi.",
    inBreve: "Compri un immobile, lo sistemi e lo rivendi.",
    figlia: { una: "unità", tante: "Unità", nuova: "Nuova unità" },
    valore: { etichetta: "Incassi stimati", aiuto: "Quanto pensi di incassare rivendendo." },
    cliente: { etichetta: "Società dell'operazione", facoltativo: true },
    esempio: "Appartamento Corso Italia — diviso in due",
    immobiliare: true,
  },
  manutenzione: {
    id: "manutenzione",
    nome: "Manutenzioni",
    perChi: "Una commessa per cliente con dentro tutto quello che gli segui: caldaie, cancelli, impianti, con scadenze e costi.",
    inBreve: "Caldaie, cancelli e impianti da seguire nel tempo.",
    figlia: { una: "manutenzione", tante: "Manutenzioni", nuova: "Nuova manutenzione" },
    valore: { etichetta: "Canoni all'anno", aiuto: "La somma dei canoni dei contratti attivi." },
    cliente: { etichetta: "Cliente", facoltativo: true },
    esempio: "Manutenzioni — Condominio Verdi",
    immobiliare: false,
  },
  condominio: {
    id: "condominio",
    nome: "Condominio",
    perChi: "Un palazzo con dentro le parti comuni e i lavori nei singoli appartamenti. Divide la spesa tra i proprietari.",
    inBreve: "Parti comuni e appartamenti dello stesso palazzo.",
    figlia: { una: "lavoro", tante: "Lavori", nuova: "Nuovo lavoro" },
    valore: { etichetta: "Valore dei lavori", aiuto: "La somma dei lavori sulle parti comuni." },
    cliente: { etichetta: "Condominio", facoltativo: false },
    esempio: "Condominio Verdi — Via Roma 12",
    immobiliare: false,
  },
};

/**
 * I tipi che nascono dalla finestra «Nuova commessa generale» e tra cui si può cambiare. Le manutenzioni no:
 * la loro commessa si fa da sola registrando una manutenzione (manutenzione_porta_in_commesse). Il condominio
 * ha la sua finestra: chiede amministratore e cliente, non piano e valore.
 */
export const modelliAMano = (modelli: readonly ModelloGenerale[]): ModelloGenerale[] => modelli.filter((m) => m !== "manutenzione" && m !== "condominio");

export const isModelloGenerale = (v: unknown): v is ModelloGenerale =>
  typeof v === "string" && (MODELLI_GENERALE as readonly string[]).includes(v);

export const eImmobiliare = (modello: ModelloGenerale): boolean => DEFINIZIONI_MODELLI[modello].immobiliare;

/** I modelli accesi, sempre nell'ordine di lettura e senza doppioni né valori sconosciuti. */
export function modelliValidi(v: unknown): ModelloGenerale[] {
  if (!Array.isArray(v)) return [];
  const scelti = new Set(v.filter(isModelloGenerale));
  return MODELLI_GENERALE.filter((m) => scelti.has(m));
}

export interface FigliaGenerale {
  id: string;
  codice: string | null;
  nome: string;
  stato: string | null;
  statoNome: string | null;
  statoColore: string | null;
  indirizzo: string | null;
  inizio: string | null;
  fine: string | null;
  avanzamento: number;
  /**
   * Avanzamento delle fasi in cantiere. Per una commessa a misura `avanzamento` è il misurato
   * (quello che si fattura a SAL) e può differire dalle fasi: si mostrano tutti e due (14/11/2026).
   */
  avanzamentoFasi?: number | null;
  aMisura?: boolean;
  /**
   * Senza fasi né avanzamento suo, prende quello delle fasi della generale (20290402120000): un'unità
   * di un edificio costruito sulla generale avanza con l'edificio.
   */
  avanzamentoDallaGenerale?: boolean;
  /** null = chi guarda non ha il permesso di vedere gli importi (o i costi, o i margini). */
  importo: number | null;
  eseguito: number | null;
  fatturato: number | null;
  incassato: number | null;
  costo: number | null;
  margine: number | null;
  /** Unità divisa in altre (modulo Unità): vale zero, si vendono le parti. Non è «in perdita». */
  divisa?: boolean;
  /** Caparre e acconti incassati sull'unità (modulo Unità); null = importi non visibili. */
  acconti?: number | null;
  /** Quanto manca su un'unità a compromesso o rogitata: prezzo con varianti, meno pagamenti e permute. */
  residuoUnita?: number | null;
  statoVendita?: string | null;
}

export interface RiepilogoGenerale {
  generale: {
    id: string;
    codice: string | null;
    nome: string;
    cliente: string | null;
    clienteId: string | null;
    modello: ModelloGenerale;
    creataIl: string | null;
    valore: number | null;
    /** Scheda «Dati» (20290322135000): indirizzo del cantiere o dell'immobile, date, sezioni per tipologia. */
    indirizzo?: string | null;
    inizio?: string | null;
    fine?: string | null;
    dati?: DatiSezioni;
    /**
     * Avanzamento della generale (orders.percentuale_avanzamento, 20290401120000): lo calcola
     * recompute_order_progress dalle fasi della generale e delle commesse dentro.
     */
    avanzamento?: number | null;
    /** orders.status della generale: «completato» = operazione chiusa (commessa_generale_chiusura). */
    stato?: string | null;
  };
  figlie: FigliaGenerale[];
  /** Fatture registrate sulla generale stessa (es. SAL di contratto fatturato sul contratto). */
  fattureGenerale?: { fatturato: number; incassato: number } | null;
  permessi: { importi: boolean; costi: boolean; margini: boolean };
}

const numero = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
};
const testo = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v : null);

/** Legge la risposta di `commessa_generale_riepilogo` senza fidarsi della forma. */
export function leggiRiepilogo(data: unknown): RiepilogoGenerale | null {
  const d = data as Record<string, unknown> | null;
  const g = d?.generale as Record<string, unknown> | undefined;
  if (!g || typeof g.id !== "string") return null;
  const p = (d?.permessi ?? {}) as Record<string, unknown>;
  const figlie = Array.isArray(d?.figlie) ? (d!.figlie as Record<string, unknown>[]) : [];
  return {
    generale: {
      id: g.id,
      codice: testo(g.codice),
      nome: testo(g.nome) ?? "Commessa generale",
      cliente: testo(g.cliente),
      clienteId: testo(g.cliente_id),
      modello: isModelloGenerale(g.modello) ? g.modello : "appalto",
      creataIl: testo(g.creata_il),
      indirizzo: testo(g.indirizzo),
      inizio: testo(g.inizio),
      fine: testo(g.fine),
      dati: leggiDatiSezioni(g.dati),
      valore: numero(g.valore),
      avanzamento: numero(g.avanzamento),
      stato: testo(g.stato),
    },
    figlie: figlie
      .filter((f) => typeof f?.id === "string")
      .map((f) => ({
        id: f.id as string,
        codice: testo(f.codice),
        nome: testo(f.nome) ?? "Commessa senza nome",
        stato: testo(f.stato),
        statoNome: testo(f.stato_nome),
        statoColore: testo(f.stato_colore),
        indirizzo: testo(f.indirizzo),
        inizio: testo(f.inizio),
        fine: testo(f.fine),
        avanzamento: Math.min(100, Math.max(0, numero(f.avanzamento) ?? 0)),
        avanzamentoFasi: numero(f.avanzamento_fasi),
        aMisura: f.a_misura === true,
        avanzamentoDallaGenerale: f.avanzamento_dalla_generale === true,
        importo: numero(f.importo),
        eseguito: numero(f.eseguito),
        fatturato: numero(f.fatturato),
        incassato: numero(f.incassato),
        costo: numero(f.costo),
        // Un'unità libera o prenotata non ha un prezzo pattuito: il suo «margine» sarebbe il
        // listino meno i costi propri, un guadagno che nessuno ha ancora fatto.
        margine: f.stato_vendita === "libera" || f.stato_vendita === "prenotata" ? null : numero(f.margine),
        divisa: f.divisa === true,
        acconti: numero(f.acconti),
        residuoUnita: numero(f.residuo_unita),
        statoVendita: testo(f.stato_vendita),
      })),
    fattureGenerale: (() => {
      const fg = d?.fatture_generale as Record<string, unknown> | null | undefined;
      if (!fg) return null;
      return { fatturato: numero(fg.fatturato) ?? 0, incassato: numero(fg.incassato) ?? 0 };
    })(),
    permessi: { importi: p.importi === true, costi: p.costi === true, margini: p.margini === true },
  };
}

export interface TotaliGenerale {
  figlie: number;
  /** Somma degli importi delle figlie. */
  assegnato: number | null;
  /** Valore − assegnato: quanto del contratto (o dei ricavi previsti) non è ancora dentro una figlia. Negativo = oltre. */
  daAssegnare: number | null;
  eseguito: number | null;
  fatturato: number | null;
  incassato: number | null;
  /** Fatturato non ancora incassato. */
  daIncassare: number | null;
  costo: number | null;
  margine: number | null;
  /** Avanzamento pesato sugli importi; senza importi, la media semplice. */
  avanzamento: number;
  /** Il riferimento delle barre: il valore se c'è, altrimenti l'assegnato. */
  base: number | null;
}

const arrotonda = (n: number) => Math.round(n * 100) / 100;
const somma = (valori: (number | null)[]): number | null =>
  valori.some((v) => v === null) ? null : arrotonda(valori.reduce<number>((t, v) => t + (v ?? 0), 0));

/** I numeri della generale. Un totale è null se chi guarda non può vedere anche una sola delle sue parti. */
/** Operazione chiusa: da chiusa il piano non prevede più nulla «a finire». */
export const STATI_CHIUSI_GENERALE: readonly string[] = ["completato", "completed", "chiuso"];
export const operazioneChiusa = (r: Pick<RiepilogoGenerale, "generale">): boolean =>
  STATI_CHIUSI_GENERALE.includes(r.generale.stato ?? "");

export function totaliGenerale(r: Pick<RiepilogoGenerale, "figlie" | "generale" | "permessi" | "fattureGenerale">): TotaliGenerale {
  const f = r.figlie;
  const importi = r.permessi.importi;
  const assegnato = importi ? somma(f.map((x) => x.importo)) : null;
  const eseguito = importi ? somma(f.map((x) => x.eseguito)) : null;
  // Le fatture fatte sulla generale stessa (SAL di contratto) si sommano a quelle delle figlie.
  const sulContratto = importi ? r.fattureGenerale ?? null : null;
  const fatturato = importi ? somma([...f.map((x) => x.fatturato), sulContratto?.fatturato ?? 0]) : null;
  const incassato = importi ? somma([...f.map((x) => x.incassato), sulContratto?.incassato ?? 0]) : null;
  const valore = importi ? r.generale.valore : null;
  const pesoTotale = f.reduce((t, x) => t + Math.max(0, x.importo ?? 0), 0);
  const avanzamento = f.length === 0
    ? 0
    : pesoTotale > 0
      ? f.reduce((t, x) => t + x.avanzamento * Math.max(0, x.importo ?? 0), 0) / pesoTotale
      : f.reduce((t, x) => t + x.avanzamento, 0) / f.length;
  return {
    figlie: f.length,
    assegnato,
    daAssegnare: valore !== null && assegnato !== null ? arrotonda(valore - assegnato) : null,
    eseguito,
    fatturato,
    incassato,
    // Commessa per commessa: chi ha pagato non compensa chi no. Un'unità venduta è da incassare anche senza fattura.
    daIncassare: fatturato !== null && incassato !== null
      ? arrotonda(somma([
        ...f.map((x) => Math.max(0, (x.fatturato ?? 0) - (x.incassato ?? 0), x.residuoUnita ?? 0)),
        Math.max(0, (sulContratto?.fatturato ?? 0) - (sulContratto?.incassato ?? 0)),
      ]) ?? 0)
      : null,
    costo: r.permessi.costi && f.length > 0 ? somma(f.map((x) => x.costo ?? 0)) : null,
    margine: r.permessi.margini && f.some((x) => x.margine !== null) ? somma(f.map((x) => x.margine ?? 0)) : null,
    avanzamento: Math.round(avanzamento * 10) / 10,
    base: valore ?? assegnato,
  };
}

/**
 * Il valore da mostrare: quello scritto, se no la somma delle commesse dentro. Le unità appena preparate
 * non hanno un prezzo e sommano zero: uno zero così non è un valore, manca (25/12/2026).
 */
export const valoreDaMostrare = (valore: number | null, assegnato: number | null): number | null => valore ?? (assegnato || null);

/** Percentuale di `parte` su `base`, tra 0 e 100; null se non si può dire. */
export function quota(parte: number | null, base: number | null): number | null {
  if (parte === null || base === null || base <= 0) return null;
  return Math.min(100, Math.max(0, (parte / base) * 100));
}

export interface AvvisoGenerale { id: string; testo: string; tono: "attenzione" | "info" }

/** «Cosa richiede attenzione»: poche righe, solo quelle che chiedono di fare qualcosa. */
export function avvisiGenerale(r: RiepilogoGenerale, t: TotaliGenerale): AvvisoGenerale[] {
  const def = DEFINIZIONI_MODELLI[r.generale.modello];
  const avvisi: AvvisoGenerale[] = [];
  if (r.figlie.length === 0) {
    avvisi.push({ id: "vuota", testo: `Aggiungi il primo ${def.figlia.una}: crealo da qui o collega una commessa che c'è già.`, tono: "info" });
  }
  // Sviluppo e compravendita nascono senza incassi stimati (25/12/2026): finché nessuna unità ha un prezzo
  // non c'è niente da confrontare, e chiederli subito porta a scrivere un numero a caso.
  if (r.permessi.importi && r.generale.valore === null && (!def.immobiliare || (t.assegnato ?? 0) > 0)) {
    avvisi.push({ id: "valore", testo: `Scrivi ${def.valore.etichetta.toLowerCase()} per vedere quanto resta da assegnare.`, tono: "info" });
  }
  if (t.daAssegnare !== null && t.daAssegnare < 0) {
    avvisi.push({ id: "oltre", testo: `Le commesse dentro superano ${def.valore.etichetta.toLowerCase()} di ${formattaEuro(-t.daAssegnare)}.`, tono: "attenzione" });
  }
  // Sviluppo: il titolo edilizio scade (fine lavori entro…): si avvisa a 90 giorni (T5, 14/11/2026).
  const titolo = r.generale.dati?.titolo;
  const scadenza = typeof titolo?.scadenza === "string" ? titolo.scadenza : null;
  const giorni = giorniA(scadenza);
  if (r.generale.modello === "sviluppo" && scadenza && giorni !== null && giorni <= 90) {
    const nome = [typeof titolo?.tipo === "string" ? titolo.tipo : "Titolo edilizio", typeof titolo?.numero === "string" ? `n. ${titolo.numero}` : null].filter(Boolean).join(" ");
    const data = `${scadenza.slice(8, 10)}/${scadenza.slice(5, 7)}/${scadenza.slice(0, 4)}`;
    avvisi.push({
      id: "titolo",
      testo: giorni < 0 ? `${nome}: i lavori dovevano finire entro il ${data}. Serve una proroga.` : `${nome}: i lavori vanno finiti entro il ${data}, fra ${giorni} ${giorni === 1 ? "giorno" : "giorni"}.`,
      tono: "attenzione",
    });
  }
  // Un'unità divisa vale zero e passa i costi alle parti: non è una perdita.
  const oltreCosto = r.figlie.filter((f) => !f.divisa && f.margine !== null && f.margine < 0);
  if (r.permessi.margini && oltreCosto.length > 0) {
    avvisi.push({
      id: "perdita",
      testo: oltreCosto.length === 1
        ? `${oltreCosto[0].codice ?? oltreCosto[0].nome} è in perdita.`
        : `${oltreCosto.length} ${def.figlia.tante.toLowerCase()} sono in perdita.`,
      tono: "attenzione",
    });
  }
  return avvisi;
}

const EURO = new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 0, useGrouping: "always" as unknown as boolean }); // «2.444 €», non «2444 €» (vedi lib/formatters)
/** Importi in euro senza decimali: nei riepiloghi i centesimi sono rumore. */
/**
 * Le somme da coprire con la fideiussione 122/2005: caparre e acconti versati prima del rogito.
 * A rogito fatto la garanzia ha finito il suo compito, e il saldo non ne ha mai avuta bisogno.
 */
export function sommeDaGarantire(f: Pick<FigliaGenerale, "acconti" | "incassato" | "statoVendita">): number {
  if (f.statoVendita === "rogitata") return 0;
  return (f.acconti ?? 0) > 0 ? f.acconti! : f.incassato ?? 0;
}

export const formattaEuro = (n: number) => EURO.format(n);
