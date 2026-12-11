/**
 * Il modulo di cantiere dell'azienda: quali parti del rapportino usa, quali campi propri aggiunge, quali voci ha il
 * verbale di collaudo. Senza un modello vale SCHEMA_COME_OGGI: nessuna azienda cambia finché non decide.
 *
 * Ogni documento conserva etichetta e tipo dentro il valore (ValoreCampo): rinominare o eliminare un campo non altera
 * i rapportini e i verbali già scritti.
 *
 * Modulo puro, condiviso tra il browser e le funzioni edge: niente React, niente Supabase, niente alias.
 */
export const BLOCCHI_STANDARD = ["fasi", "materiali", "mezzi", "foto", "straordinario", "avanzamento"] as const;
export type BloccoStandard = (typeof BLOCCHI_STANDARD)[number];
export const TIPI_CAMPO = ["text", "textarea", "number", "date", "select", "multiselect", "boolean"] as const;
export type TipoCampo = (typeof TIPI_CAMPO)[number];
export type Stampa = "mai" | "interno" | "cliente";

/**
 * Un testo nelle lingue del cantiere: codice lingua → testo. L'italiano NON sta qui, sta nel campo stesso
 * (`etichetta`, `aiuto`, `opzioni`, `voci`, `titolo`): è la chiave, come in tutti i dizionari dell'area operai.
 * Dove una traduzione manca si legge l'italiano, e correggendo l'italiano le sue traduzioni decadono da sé.
 */
export type Traduzioni = Record<string, string>;
/** Per i testi che sono un elenco (opzioni di una tendina, voci del verbale): testo italiano → traduzioni. */
export type TraduzioniPerTesto = Record<string, Traduzioni>;

/**
 * Da dove l'operaio sceglie un materiale: gli articoli del computo della commessa, il materiale già consegnato dal
 * magazzino su quella commessa, o il testo libero. L'azienda può ammetterne una, due o tutte.
 */
export const SORGENTI_MATERIALE = ["computo", "magazzino", "libero"] as const;
export type SorgenteMateriale = (typeof SORGENTI_MATERIALE)[number];
export const LIVELLI_CAMPO = ["rapportino", "fase", "riga_materiale"] as const;
export type LivelloCampo = (typeof LIVELLI_CAMPO)[number];

/** Le unità di sempre: quando l'azienda non ne dichiara nessuna, sono queste e basta (come oggi). */
export const UNITA_MATERIALE_STANDARD = ["pz", "m", "m²", "m³", "kg", "l", "sacco", "confezione"] as const;
export const MAX_UNITA_MATERIALE = 20;
const MAX_UNITA = 12;

/** Le scelte dell'azienda sul blocco «materiali». Senza configurazione vale MATERIALI_COME_OGGI. */
export interface ConfigMateriali {
  /** Mai vuoto: una sorgente sola, due o tutte e tre. */
  sorgenti: SorgenteMateriale[];
  /** Vuoto = l'elenco fisso (UNITA_MATERIALE_STANDARD). Pieno = soltanto queste, anche se sono unità proprie. */
  unita: string[];
  quantita_obbligatoria: boolean;
  /** Vale solo quando la commessa ha fasi dichiarate nel rapportino. */
  fase_obbligatoria: boolean;
}

export const MATERIALI_COME_OGGI: ConfigMateriali = {
  sorgenti: [...SORGENTI_MATERIALE],
  unita: [],
  quantita_obbligatoria: false,
  fase_obbligatoria: false,
};

/**
 * Le scelte dell'azienda sul blocco «avanzamento». Senza configurazione vale AVANZAMENTO_COME_OGGI.
 *
 * Dichiarare quanto si è fatto NON è obbligatorio: c'è chi segna una volta a settimana e chi, più
 * strutturato, fa scrivere al caposquadra i metri quadri tutti i giorni. L'azienda decide quale
 * delle due è.
 */
export interface ConfigAvanzamento {
  /**
   * Chi dichiara di aver lavorato su una lavorazione deve anche dire QUANTO: una quantità, una
   * percentuale o «finita», su almeno una delle sue voci. Vale solo dove c'è qualcosa da misurare —
   * una lavorazione senza voci non si può chiedere.
   */
  quantita_obbligatoria: boolean;
}

export const AVANZAMENTO_COME_OGGI: ConfigAvanzamento = { quantita_obbligatoria: false };

export interface CampoModulo {
  /** Identità stabile: non cambia quando si rinomina l'etichetta e non si riusa dopo l'archiviazione. */
  chiave: string;
  etichetta: string;
  tipo: TipoCampo;
  obbligatorio: boolean;
  opzioni?: string[];
  aiuto?: string;
  unita?: string;
  /** L'etichetta nelle lingue del cantiere. Senza, si legge l'italiano. */
  etichette?: Traduzioni;
  /** L'aiuto nelle lingue del cantiere. */
  aiuti?: Traduzioni;
  /** Le opzioni della tendina nelle lingue del cantiere: opzione italiana → traduzioni. */
  opzioni_lingue?: TraduzioniPerTesto;
  chi: "tutti" | "capo";
  ditte: "tutti" | "dipendenti" | "subappaltatori";
  quando: "giornaliero" | "fine_lavori" | "sempre";
  /** `riga_materiale`: si compila su ogni riga di materiale, e il valore sta dentro quella riga. */
  livello: LivelloCampo;
  stampa: Stampa;
  /** Non si compila più, ma i dati già scritti restano leggibili e nei totali. */
  archiviato?: boolean;
}

export interface ModuloSchema {
  formato: 1;
  blocchi: Record<BloccoStandard, boolean>;
  campi: CampoModulo[];
  rilevazioni_mezzi?: { ore?: boolean; litri?: boolean; consumo?: boolean };
  /** Le scelte sul blocco materiali. Assente = MATERIALI_COME_OGGI: `leggiSchema` lo riempie sempre. */
  materiali?: ConfigMateriali;
  /** Le scelte sul blocco avanzamento. Assente = AVANZAMENTO_COME_OGGI: `leggiSchema` lo riempie sempre. */
  avanzamento?: ConfigAvanzamento;
  /** Solo verbale: le voci da controllare. */
  voci?: string[];
  /** Solo verbale: il titolo del documento. */
  titolo?: string;
  /** Solo verbale: il titolo nelle lingue del cantiere. */
  titoli?: Traduzioni;
  /** Solo verbale: le voci nelle lingue del cantiere (voce italiana → traduzioni). */
  voci_lingue?: TraduzioniPerTesto;
  /** Solo verbale: il capocantiere interno lo può compilare e far firmare dal telefono. */
  dal_cantiere?: boolean;
}

// Un `type` e non un'interface: finisce in una colonna jsonb (campi_extra, materiali_usati[].campi), e solo un type
// letterale è assegnabile a `Json`.
export type ValoreCampo = {
  chiave: string;
  etichetta: string;
  tipo: TipoCampo;
  valore: string | number | boolean | string[];
  stampa: Stampa;
  unita?: string;
  phase_id?: string;
  fase_nome?: string;
};

export interface FaseScelta { id: string; nome: string }

export interface ContestoCampi {
  ruolo: "operaio" | "capo" | "ufficio";
  momento: "giornaliero" | "fine_lavori";
  subappaltatore: boolean;
  /** L'operaio nel flusso «ore proprie»: manda solo le ore. */
  soloOre: boolean;
}

export const MAX_CAMPI = 30;
// Lo stesso limite del verbale: un modello oltre non potrebbe generare verbali validi.
export const MAX_VOCI = 30;
const MAX_VOCE = 200;
const MAX_ETICHETTA = 80;
/** Ogni traduzione: la misura della voce di verbale, la più lunga fra i testi tradotti. */
export const MAX_TRADUZIONE = 200;
/**
 * La colonna `moduli_cantiere.schema` ha un CHECK a 65536 byte (pg_column_size). Qui il tetto è più basso: il
 * salvataggio deve dirlo in italiano, non far cadere il modello su un vincolo del database. Il margine copre
 * l'involucro jsonb e le chiavi che il database normalizza.
 *
 * Quanto pesano le traduzioni, misurato l'08/12/2026 su 30 campi e 10 lingue:
 *   - solo italiano, come oggi .............. 5,6 kB
 *   - etichette tradotte .................... 23 kB (37 kB se tutte da 80 caratteri)
 *   - etichette + aiuti ..................... 48 kB   ← dentro
 *   - etichette + 5 opzioni per campo ....... 76 kB   ← FUORI
 *   - etichette + aiuti + 5 opzioni ........ 101 kB   ← FUORI
 * Quindi: le etichette (e gli aiuti) di un modulo pieno ci stanno; 30 campi A TENDINA con le opzioni tradotte
 * no. `validaSchema` lo dice prima che il CHECK del database faccia cadere il salvataggio, e la pagina mostra
 * lo spazio usato. Se servisse di più, le traduzioni vanno in una tabella a parte
 * (`moduli_cantiere_traduzioni`: modulo_id, testo italiano, lingua, traduzione — una riga per traduzione, letta
 * con il modulo), non in questo jsonb: la colonna è un documento, non un magazzino.
 */
export const MAX_BYTE_SCHEMA = 60000;

export const pesoSchema = (s: ModuloSchema): number => {
  const testo = JSON.stringify(s);
  // Il peso in byte, non in caratteri: una lettera araba ne occupa due.
  return typeof TextEncoder === "function" ? new TextEncoder().encode(testo).length : testo.length;
};

/** Un codice lingua possibile: «ro», «ar-MA». L'italiano non è una traduzione, è il testo stesso. */
const CODICE_LINGUA = /^[a-z]{2}(-[A-Z]{2})?$/;
export const codiceLinguaValido = (codice: string): boolean => codice !== "it" && CODICE_LINGUA.test(codice);

/** Il testo nella lingua chiesta, o l'italiano: senza traduzione nessuno resta senza parole. */
export function inLingua(italiano: string, traduzioni: Traduzioni | undefined, lingua: string | undefined): string {
  if (!lingua || lingua === "it" || !traduzioni) return italiano;
  const t = traduzioni[lingua];
  if (typeof t === "string" && t.trim()) return t;
  // «es-AR» senza la sua traduzione prende quella spagnola, non l'italiano.
  const base = lingua.split("-")[0];
  const b = base !== lingua ? traduzioni[base] : undefined;
  return typeof b === "string" && b.trim() ? b : italiano;
}

export const SCHEMA_COME_OGGI: ModuloSchema = {
  formato: 1,
  blocchi: { fasi: true, materiali: true, mezzi: true, foto: true, straordinario: true, avanzamento: true },
  campi: [],
  materiali: MATERIALI_COME_OGGI,
  avanzamento: AVANZAMENTO_COME_OGGI,
};

type Grezzo = Record<string, unknown>;
const oggetto = (v: unknown): Grezzo => (v && typeof v === "object" && !Array.isArray(v) ? v as Grezzo : {});
const scelta = <T extends string>(v: unknown, ammessi: readonly T[], predefinito: T): T =>
  ammessi.includes(v as T) ? v as T : predefinito;
const STAMPE = ["mai", "interno", "cliente"] as const;

/** Le traduzioni che arrivano dal database: si tiene solo ciò che è una lingua nostra con un testo vero. */
export function leggiTraduzioni(raw: unknown): Traduzioni | undefined {
  const o = oggetto(raw);
  const out: Traduzioni = {};
  for (const [lingua, testo] of Object.entries(o)) {
    if (!codiceLinguaValido(lingua) || typeof testo !== "string") continue;
    const pulito = testo.trim().slice(0, MAX_TRADUZIONE);
    if (pulito) out[lingua] = pulito;
  }
  return Object.keys(out).length ? out : undefined;
}

/** Le traduzioni di un elenco di testi: la chiave è il testo italiano. */
export function leggiTraduzioniPerTesto(raw: unknown): TraduzioniPerTesto | undefined {
  const o = oggetto(raw);
  const out: TraduzioniPerTesto = {};
  for (const [italiano, voci] of Object.entries(o)) {
    if (!italiano.trim()) continue;
    const t = leggiTraduzioni(voci);
    if (t) out[italiano] = t;
  }
  return Object.keys(out).length ? out : undefined;
}

const seCe = <T>(chiave: string, valore: T | undefined): Record<string, T> => (valore === undefined ? {} : { [chiave]: valore });

function leggiCampo(raw: unknown): CampoModulo | null {
  const c = oggetto(raw);
  if (typeof c.chiave !== "string" || !c.chiave || !TIPI_CAMPO.includes(c.tipo as TipoCampo)) return null;
  return {
    chiave: c.chiave,
    etichetta: typeof c.etichetta === "string" ? c.etichetta : "",
    tipo: c.tipo as TipoCampo,
    obbligatorio: c.obbligatorio === true,
    ...(Array.isArray(c.opzioni) ? { opzioni: c.opzioni.filter((o): o is string => typeof o === "string") } : {}),
    ...(typeof c.aiuto === "string" && c.aiuto ? { aiuto: c.aiuto } : {}),
    ...(typeof c.unita === "string" && c.unita ? { unita: c.unita } : {}),
    ...seCe("etichette", leggiTraduzioni(c.etichette)),
    ...seCe("aiuti", leggiTraduzioni(c.aiuti)),
    ...seCe("opzioni_lingue", leggiTraduzioniPerTesto(c.opzioni_lingue)),
    chi: scelta(c.chi, ["tutti", "capo"] as const, "tutti"),
    ditte: scelta(c.ditte, ["tutti", "dipendenti", "subappaltatori"] as const, "tutti"),
    quando: scelta(c.quando, ["giornaliero", "fine_lavori", "sempre"] as const, "sempre"),
    livello: scelta(c.livello, LIVELLI_CAMPO, "rapportino"),
    stampa: scelta(c.stampa, STAMPE, "interno"),
    ...(c.archiviato === true ? { archiviato: true } : {}),
  };
}

/** Un'unità scritta dall'azienda: ripulita e accorciata, vuota = scartata. */
const unitaPulita = (v: unknown): string | null => {
  const u = typeof v === "string" ? v.trim().slice(0, MAX_UNITA) : "";
  return u || null;
};

/** Le scelte sul blocco materiali, lette dal database: quello che non è valido torna al «come oggi». */
export function leggiConfigMateriali(raw: unknown): ConfigMateriali {
  const m = oggetto(raw);
  const sorgenti = (Array.isArray(m.sorgenti) ? m.sorgenti : []).filter((x): x is SorgenteMateriale => SORGENTI_MATERIALE.includes(x as SorgenteMateriale));
  const unita: string[] = [];
  for (const u of Array.isArray(m.unita) ? m.unita : []) {
    const pulita = unitaPulita(u);
    if (pulita && !unita.includes(pulita) && unita.length < MAX_UNITA_MATERIALE) unita.push(pulita);
  }
  return {
    // Nessuna sorgente ammessa vorrebbe dire un blocco che non si può compilare: si torna a tutte.
    sorgenti: sorgenti.length ? [...SORGENTI_MATERIALE].filter(x => sorgenti.includes(x)) : [...SORGENTI_MATERIALE],
    unita,
    quantita_obbligatoria: m.quantita_obbligatoria === true,
    fase_obbligatoria: m.fase_obbligatoria === true,
  };
}

/** Le scelte sul blocco avanzamento, lette dal database: quello che non è valido torna al «come oggi». */
export function leggiConfigAvanzamento(raw: unknown): ConfigAvanzamento {
  const a = oggetto(raw);
  return { quantita_obbligatoria: a.quantita_obbligatoria === true };
}

/**
 * Le lavorazioni dichiarate su cui manca il «quanto», quando l'azienda lo pretende.
 *
 * Si guarda voce per voce: basta UNA voce finita, avanzata di una quantità o portata a una
 * percentuale perché la lavorazione sia a posto. Una lavorazione senza voci non entra: non c'è
 * niente da misurare, e pretenderlo bloccherebbe il rapportino senza via d'uscita.
 */
export function avanzamentoMancante(
  config: ConfigAvanzamento | undefined,
  fasi: ReadonlyArray<{ id: string; nome: string; vociIds: ReadonlyArray<string> }>,
  dichiarato: { fatte: ReadonlyArray<string>; avanzate: Readonly<Record<string, { quantita?: number; percentuale?: number }>> },
): string[] {
  if (!config?.quantita_obbligatoria) return [];
  const fatte = new Set(dichiarato.fatte);
  const detto = (id: string) => {
    if (fatte.has(id)) return true;
    const a = dichiarato.avanzate[id];
    return !!a && ((Number(a.quantita) || 0) > 0 || (Number(a.percentuale) || 0) > 0);
  };
  return fasi.filter(f => f.vociIds.length > 0 && !f.vociIds.some(detto)).map(f => f.nome);
}

/** Le unità che l'operaio può scegliere: quelle dell'azienda, o l'elenco fisso; più quella già scritta sulla riga. */
export function unitaAmmesse(config: ConfigMateriali | undefined, unitaDellaRiga?: string): string[] {
  const base = config?.unita.length ? config.unita : [...UNITA_MATERIALE_STANDARD];
  return [...new Set(unitaDellaRiga ? [...base, unitaDellaRiga] : base)];
}

/** Da dove viene una riga di materiale già composta. */
export function sorgenteDellaRiga(r: { stock_item_id?: string | null; order_item_id?: string | null }): SorgenteMateriale {
  if (r.stock_item_id) return "magazzino";
  if (r.order_item_id) return "computo";
  return "libero";
}

/** Legge ciò che arriva dal database: quello che non è valido torna al «come oggi». */
export function leggiSchema(raw: unknown): ModuloSchema {
  const s = oggetto(raw);
  const blocchi = oggetto(s.blocchi);
  const rilevazioni = oggetto(s.rilevazioni_mezzi);
  return {
    formato: 1,
    blocchi: Object.fromEntries(BLOCCHI_STANDARD.map(b => [b, blocchi[b] !== false])) as Record<BloccoStandard, boolean>,
    campi: (Array.isArray(s.campi) ? s.campi : []).map(leggiCampo).filter((c): c is CampoModulo => c !== null),
    materiali: leggiConfigMateriali(s.materiali),
    avanzamento: leggiConfigAvanzamento(s.avanzamento),
    ...(typeof rilevazioni.ore === "boolean" || typeof rilevazioni.litri === "boolean" || typeof rilevazioni.consumo === "boolean" ? {
      rilevazioni_mezzi: { ore: rilevazioni.ore === true, litri: rilevazioni.litri === true,
        ...(typeof rilevazioni.consumo === "boolean" ? { consumo: rilevazioni.consumo } : {}) },
    } : {}),
    ...(Array.isArray(s.voci) ? { voci: s.voci.filter((v): v is string => typeof v === "string") } : {}),
    ...(typeof s.titolo === "string" && s.titolo ? { titolo: s.titolo } : {}),
    ...seCe("titoli", leggiTraduzioni(s.titoli)),
    ...seCe("voci_lingue", leggiTraduzioniPerTesto(s.voci_lingue)),
    ...(typeof s.dal_cantiere === "boolean" ? { dal_cantiere: s.dal_cantiere } : {}),
  };
}

export function validaSchema(s: ModuloSchema): string[] {
  const errori: string[] = [];
  if (s.campi.filter(c => !c.archiviato).length > MAX_CAMPI) errori.push(`Al massimo ${MAX_CAMPI} campi.`);
  if ((s.voci?.length ?? 0) > MAX_VOCI) errori.push(`Al massimo ${MAX_VOCI} voci.`);
  if (s.voci?.some(v => !v.trim())) errori.push("Ogni voce deve avere un testo.");
  if (s.voci?.some(v => v.length > MAX_VOCE)) errori.push(`Ogni voce può avere al massimo ${MAX_VOCE} caratteri.`);
  const config = s.materiali;
  if (config) {
    if (!config.sorgenti.length) errori.push("Ammetti almeno una provenienza per i materiali.");
    if (config.unita.length > MAX_UNITA_MATERIALE) errori.push(`Al massimo ${MAX_UNITA_MATERIALE} unità di misura.`);
    if (config.unita.some(u => !u.trim())) errori.push("Ogni unità di misura deve avere un nome.");
    if (config.unita.some(u => u.length > MAX_UNITA)) errori.push(`Un'unità di misura può avere al massimo ${MAX_UNITA} caratteri.`);
    if (new Set(config.unita).size !== config.unita.length) errori.push("Un'unità di misura è ripetuta.");
  }
  if (!s.blocchi.materiali && s.campi.some(c => c.livello === "riga_materiale" && !c.archiviato)) {
    errori.push("I campi sulla riga di materiale servono il blocco materiali: accendilo o archiviali.");
  }
  const viste = new Set<string>();
  for (const c of s.campi) {
    const nome = c.etichetta.trim();
    if (!nome) errori.push("Ogni campo deve avere un nome.");
    else if (nome.length > MAX_ETICHETTA) errori.push(`Il nome «${nome.slice(0, 30)}…» supera ${MAX_ETICHETTA} caratteri.`);
    if ((c.tipo === "select" || c.tipo === "multiselect") && !c.opzioni?.some(o => o.trim())) errori.push(`«${nome}»: aggiungi almeno un'opzione.`);
    if (viste.has(c.chiave)) errori.push(`«${nome}»: campo doppio.`);
    viste.add(c.chiave);
  }
  if (pesoSchema(s) > MAX_BYTE_SCHEMA) {
    errori.push("Il modello con le sue traduzioni è troppo grande: togli qualche lingua, qualche opzione o qualche campo.");
  }
  return errori;
}

/** Il campo come lo legge chi lavora in quella lingua: etichetta, aiuto e opzioni tradotti dove c'è la traduzione. */
export function campoInLingua(c: CampoModulo, lingua: string | undefined): CampoModulo {
  if (!lingua || lingua === "it") return c;
  return {
    ...c,
    etichetta: inLingua(c.etichetta, c.etichette, lingua),
    ...(c.aiuto ? { aiuto: inLingua(c.aiuto, c.aiuti, lingua) } : {}),
    ...(c.opzioni ? { opzioni: c.opzioni.map(o => inLingua(o, c.opzioni_lingue?.[o], lingua)) } : {}),
  };
}

/**
 * Tutti i testi italiani di un modello che vale la pena tradurre, senza doppioni: quello che si manda all'AI e
 * quello che l'editor mostra riga per riga.
 */
export function testiDaTradurre(s: ModuloSchema): string[] {
  const out: string[] = [];
  const aggiungi = (testo: string | undefined) => {
    const v = (testo ?? "").trim();
    if (v && !out.includes(v)) out.push(v);
  };
  aggiungi(s.titolo);
  for (const v of s.voci ?? []) aggiungi(v);
  for (const c of s.campi) {
    if (c.archiviato) continue;
    aggiungi(c.etichetta);
    aggiungi(c.aiuto);
    for (const o of c.opzioni ?? []) aggiungi(o);
  }
  return out;
}

/**
 * Tutte le traduzioni di uno o più modelli come un solo elenco «testo italiano → traduzioni».
 *
 * La chiave è il testo italiano, non la chiave del campo: un documento già scritto porta dentro di sé
 * l'etichetta italiana di allora, non il campo da cui viene. Così chi rilegge vede la traduzione SOLO se è la
 * traduzione di quello stesso testo: un campo rinominato non fa comparire parole che non c'erano.
 */
export function traduzioniPerTesto(schemi: ModuloSchema[]): TraduzioniPerTesto {
  const out: TraduzioniPerTesto = {};
  const metti = (italiano: string | undefined, t: Traduzioni | undefined) => {
    const chiave = (italiano ?? "").trim();
    if (!chiave || !t) return;
    out[chiave] = { ...out[chiave], ...t };
  };
  for (const s of schemi) {
    metti(s.titolo, s.titoli);
    for (const [italiano, t] of Object.entries(s.voci_lingue ?? {})) metti(italiano, t);
    for (const c of s.campi) {
      metti(c.etichetta, c.etichette);
      metti(c.aiuto, c.aiuti);
      for (const [italiano, t] of Object.entries(c.opzioni_lingue ?? {})) metti(italiano, t);
    }
  }
  return out;
}

/**
 * Le traduzioni (testo italiano → lingua → testo) riportate dentro il modello, al loro posto.
 *
 * `sovrascrivi` falso — la proposta dell'AI — riempie solo i vuoti: quello che l'azienda ha scritto a mano
 * resta. Vero — la correzione a mano nell'editor — cambia il testo. Un testo che compare in due posti (la
 * stessa etichetta su due campi) si traduce in entrambi: la chiave è il testo.
 */
export function applicaTraduzioni(s: ModuloSchema, proposte: TraduzioniPerTesto, sovrascrivi = false): ModuloSchema {
  /** `undefined` quando non resta nessuna traduzione: la chiave sparisce dal JSON, come se non ci fosse mai stata. */
  const unisci = (italiano: string | undefined, prima: Traduzioni | undefined): Traduzioni | undefined => {
    const nuove = italiano ? proposte[italiano.trim()] : undefined;
    if (!nuove) return prima;
    const out: Traduzioni = sovrascrivi ? { ...(prima ?? {}), ...nuove } : { ...nuove, ...(prima ?? {}) };
    // Una traduzione svuotata a mano si toglie: senza, resterebbe la parola vecchia.
    for (const [lingua, testo] of Object.entries(nuove)) if (!testo.trim()) delete out[lingua];
    return leggiTraduzioni(out);
  };
  const perTesto = (testi: string[], prima: TraduzioniPerTesto | undefined): TraduzioniPerTesto | undefined => {
    const out: TraduzioniPerTesto = { ...(prima ?? {}) };
    for (const testo of testi) {
      const t = unisci(testo, prima?.[testo]);
      if (t) out[testo] = t; else delete out[testo];
    }
    return Object.keys(out).length ? out : undefined;
  };
  return {
    ...s,
    titoli: unisci(s.titolo, s.titoli),
    voci_lingue: perTesto((s.voci ?? []).map(v => v.trim()).filter(Boolean), s.voci_lingue),
    campi: s.campi.map(c => ({
      ...c,
      etichette: unisci(c.etichetta, c.etichette),
      aiuti: unisci(c.aiuto, c.aiuti),
      opzioni_lingue: perTesto((c.opzioni ?? []).map(o => o.trim()).filter(Boolean), c.opzioni_lingue),
    })),
  };
}

/** `uso`: per ogni chiave, quanti documenti contengono già quel campo. */
export function validaModifica(prima: ModuloSchema, dopo: ModuloSchema, uso: Record<string, number>): string[] {
  const errori: string[] = [];
  for (const vecchio of prima.campi) {
    const n = uso[vecchio.chiave] ?? 0;
    if (n <= 0) continue;
    const nuovo = dopo.campi.find(c => c.chiave === vecchio.chiave);
    if (!nuovo) errori.push(`«${vecchio.etichetta}»: ${n} documenti lo contengono già, si può solo archiviare.`);
    else if (nuovo.tipo !== vecchio.tipo) errori.push(`«${vecchio.etichetta}»: il tipo non si cambia, ${n} documenti contengono già questo campo.`);
    else if (nuovo.livello !== vecchio.livello) errori.push(`«${vecchio.etichetta}»: non si sposta tra rapportino e fase, ${n} documenti contengono già questo campo.`);
  }
  return errori;
}

export function chiaveDaEtichetta(etichetta: string, esistenti: string[]): string {
  const base = etichetta.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "campo";
  if (!esistenti.includes(base)) return base;
  let n = 2;
  while (esistenti.includes(`${base}_${n}`)) n++;
  return `${base}_${n}`;
}

/** La chiave di un valore nel form: una per campo, o una per campo e fase. */
export function chiaveValore(chiave: string, phaseId?: string): string {
  return phaseId ? `${chiave}@${phaseId}` : chiave;
}

export function campiPerContesto(s: ModuloSchema, c: ContestoCampi): CampoModulo[] {
  if (c.soloOre) return [];
  return s.campi.filter(campo => {
    if (campo.archiviato) return false;
    if (campo.quando === "giornaliero" && c.momento !== "giornaliero") return false;
    if (campo.quando === "fine_lavori" && c.momento !== "fine_lavori") return false;
    if (c.ruolo === "ufficio") return true;
    if (campo.chi === "capo" && c.ruolo !== "capo") return false;
    if (campo.ditte === "dipendenti" && c.subappaltatore) return false;
    if (campo.ditte === "subappaltatori" && !c.subappaltatore) return false;
    return true;
  });
}

/** Il valore come va salvato, o undefined se il campo è vuoto (false e 0 sono risposte). */
function normalizza(c: CampoModulo, raw: unknown): ValoreCampo["valore"] | undefined {
  if (raw === null || raw === undefined) return undefined;
  switch (c.tipo) {
    case "boolean":
      return typeof raw === "boolean" ? raw : undefined;
    case "number": {
      const n = typeof raw === "number" ? raw : Number(String(raw).trim().replace(",", "."));
      return String(raw).trim() !== "" && Number.isFinite(n) ? n : undefined;
    }
    case "multiselect": {
      const v = Array.isArray(raw) ? raw.filter((x): x is string => typeof x === "string" && !!x.trim()) : [];
      return v.length ? v : undefined;
    }
    default: {
      const v = typeof raw === "string" ? raw.trim() : "";
      return v || undefined;
    }
  }
}

/** I campi di un livello: le tre viste del modulo (rapportino, fase, riga di materiale) non si mescolano. */
export function campiDelLivello(campi: CampoModulo[], livello: LivelloCampo): CampoModulo[] {
  return campi.filter(c => c.livello === livello);
}

function faseDelCampo(c: CampoModulo, fasi?: FaseScelta[]): Array<FaseScelta | null> {
  return c.livello === "fase" && fasi?.length ? fasi : [null];
}

/** Il valore di un campo come va salvato, con etichetta e tipo dentro: niente fase, perché la riga ne ha già una. */
function valoreDiCampo(c: CampoModulo, raw: unknown): ValoreCampo | null {
  const valore = normalizza(c, raw);
  if (valore === undefined) return null;
  return { chiave: c.chiave, etichetta: c.etichetta, tipo: c.tipo, valore, stampa: c.stampa, ...(c.unita ? { unita: c.unita } : {}) };
}

/**
 * I campi propri di UNA riga di materiale, come vanno dentro quella riga (`materiali_usati[].campi`): l'etichetta e il
 * tipo stanno nel valore, come per il rapportino, così un modello cambiato non altera le righe già scritte.
 */
export function componiValoriRiga(campi: CampoModulo[], valori: Record<string, unknown>, precedenti: ValoreCampo[] = []): ValoreCampo[] {
  const diRiga = campiDelLivello(campi, "riga_materiale");
  const out = diRiga.map(c => valoreDiCampo(c, valori[c.chiave])).filter((v): v is ValoreCampo => v !== null);
  const compilati = new Set(diRiga.map(c => c.chiave));
  // Quello che questa persona non compila più (campo archiviato o eliminato) resta com'era sulla riga.
  return [...out, ...precedenti.filter(p => !compilati.has(p.chiave))];
}

/** Le etichette dei campi obbligatori non compilati su una riga di materiale. */
export function mancantiRiga(campi: CampoModulo[], valori: Record<string, unknown>): string[] {
  return campiDelLivello(campi, "riga_materiale")
    .filter(c => c.obbligatorio && normalizza(c, valori[c.chiave]) === undefined)
    .map(c => c.etichetta);
}

/** I valori di una riga, riaperti nel modulo. */
export function valoriRigaInBozza(precedenti: ValoreCampo[]): Record<string, unknown> {
  return Object.fromEntries(precedenti.map(v => [v.chiave, v.valore]));
}

export function componiValori(campi: CampoModulo[], valori: Record<string, unknown>, precedenti: ValoreCampo[] = [], fasi?: FaseScelta[]): ValoreCampo[] {
  const out: ValoreCampo[] = [];
  // I campi della riga di materiale non stanno in campi_extra: li porta la riga (componiValoriRiga).
  for (const c of campi.filter(x => x.livello !== "riga_materiale")) {
    for (const f of faseDelCampo(c, fasi)) {
      const valore = normalizza(c, valori[chiaveValore(c.chiave, f?.id)]);
      if (valore === undefined) continue;
      out.push({
        chiave: c.chiave, etichetta: c.etichetta, tipo: c.tipo, valore, stampa: c.stampa,
        ...(c.unita ? { unita: c.unita } : {}),
        ...(f ? { phase_id: f.id, fase_nome: f.nome } : {}),
      });
    }
  }
  // Quello che questa persona non compila (campo eliminato, campo del capo) resta com'era; anche i valori per fase di un
  // campo che ora sta sul rapportino, che qui nessuno potrebbe più riscrivere.
  const compilati = new Map(campi.filter(x => x.livello !== "riga_materiale").map(c => [c.chiave, c]));
  return [...out, ...precedenti.filter(p => {
    const c = compilati.get(p.chiave);
    return !c || (c.livello === "rapportino" && !!p.phase_id);
  })];
}

export function valoriInBozza(precedenti: ValoreCampo[]): Record<string, unknown> {
  return Object.fromEntries(precedenti.map(v => [chiaveValore(v.chiave, v.phase_id), v.valore]));
}

/** Le fasi di un rapportino già scritto: quelle dichiarate, più quelle dei valori, col nome che avevano allora. */
export function fasiDelRapportino(fasiLavorate: unknown, valori: ValoreCampo[]): FaseScelta[] {
  const fasi = new Map<string, string>();
  for (const f of Array.isArray(fasiLavorate) ? fasiLavorate : []) {
    const v = oggetto(f);
    if (typeof v.phase_id === "string" && v.phase_id) fasi.set(v.phase_id, typeof v.nome === "string" ? v.nome : "");
  }
  for (const v of valori) if (v.phase_id && !fasi.get(v.phase_id)) fasi.set(v.phase_id, v.fase_nome ?? "");
  return [...fasi].map(([id, nome]) => ({ id, nome }));
}

/** Le etichette degli obbligatori non compilati, con la fase quando il campo è per fase. */
export function mancanti(campi: CampoModulo[], valori: Record<string, unknown>, fasi?: FaseScelta[]): string[] {
  const out: string[] = [];
  for (const c of campi) {
    // La riga di materiale si controlla riga per riga (mancantiRiga): qui non c'è nessuna riga.
    if (!c.obbligatorio || c.livello === "riga_materiale") continue;
    for (const f of faseDelCampo(c, fasi)) {
      if (normalizza(c, valori[chiaveValore(c.chiave, f?.id)]) === undefined) out.push(f ? `${c.etichetta} (${f.nome})` : c.etichetta);
    }
  }
  return out;
}

/**
 * Cosa manca a un rapportino già arrivato, per «Da completare». Non si chiedono i campi del capo: chi l'ha mandato può
 * essere un operaio. Chi ha mandato solo le ore (nessuna descrizione) non deve nulla.
 */
export function daCompletare(s: ModuloSchema, r: { descrizione: string; subappaltatore: boolean; fineLavori: boolean; valori: ValoreCampo[]; fasi?: FaseScelta[] }): string[] {
  if (!r.descrizione.trim()) return [];
  const campi = campiPerContesto(s, { ruolo: "operaio", momento: r.fineLavori ? "fine_lavori" : "giornaliero", subappaltatore: r.subappaltatore, soloOre: false });
  return mancanti(campi, valoriInBozza(r.valori), r.fasi);
}

function numeroInTesto(n: number): string {
  const [intero, decimali] = String(Math.abs(n)).split(".");
  const conPunti = intero.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${n < 0 ? "-" : ""}${conPunti}${decimali ? `,${decimali}` : ""}`;
}

export function valoreInTesto(v: ValoreCampo): string {
  if (typeof v.valore === "boolean") return v.valore ? "Sì" : "No";
  if (Array.isArray(v.valore)) return v.valore.join(", ");
  if (typeof v.valore === "number") return `${numeroInTesto(v.valore)}${v.unita ? ` ${v.unita}` : ""}`;
  if (v.tipo === "date") {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v.valore);
    if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  }
  return v.valore;
}

export function leggiValori(raw: unknown): ValoreCampo[] {
  if (!Array.isArray(raw)) return [];
  const out: ValoreCampo[] = [];
  for (const r of raw) {
    const v = oggetto(r);
    if (typeof v.chiave !== "string" || !v.chiave || typeof v.etichetta !== "string" || !TIPI_CAMPO.includes(v.tipo as TipoCampo)) continue;
    const valore = v.valore;
    const buono = typeof valore === "string" || typeof valore === "number" || typeof valore === "boolean"
      || (Array.isArray(valore) && valore.every(x => typeof x === "string"));
    if (!buono) continue;
    out.push({
      chiave: v.chiave, etichetta: v.etichetta, tipo: v.tipo as TipoCampo, valore: valore as ValoreCampo["valore"],
      stampa: scelta(v.stampa, STAMPE, "interno"),
      ...(typeof v.unita === "string" && v.unita ? { unita: v.unita } : {}),
      ...(typeof v.phase_id === "string" && v.phase_id ? { phase_id: v.phase_id } : {}),
      ...(typeof v.fase_nome === "string" && v.fase_nome ? { fase_nome: v.fase_nome } : {}),
    });
  }
  return out;
}

export function valoriDaStampare(valori: ValoreCampo[], documento: "interno" | "cliente"): ValoreCampo[] {
  return valori.filter(v => v.stampa === "cliente" || (documento === "interno" && v.stampa === "interno"));
}
