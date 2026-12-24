/**
 * Un PostgREST in memoria (24/12/2026): il client Supabase è quello vero, la rete è finta e i filtri si eseguono.
 *
 * I finti che ignorano i filtri rispondono sempre le stesse righe: «la commessa chiusa non è più proposta» passerebbe
 * anche senza il filtro. Qui `or=(status.is.null,…)`, i NULL (che non sono né uguali né diversi), l'ordine, il tetto e
 * il conteggio si comportano come sul server. Una colonna che nei tipi generati non esiste risponde 42703, un valore
 * fuori da un enum 22P02, un collegamento ambiguo PGRST201: gli errori che in produzione diventano elenchi vuoti.
 *
 * Quello che non è previsto è un errore, mai un silenzio. I permessi (RLS) non ci sono: si simulano con `rotte`.
 */
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

export type RigaFinta = Record<string, unknown>;
export type GuastoFinto = "rete" | { status: number; code: string; message: string };
export interface RichiestaFinta { metodo: string; risorsa: string; funzione: boolean; parametri: URLSearchParams; corpo: Record<string, unknown> | null }

/** Vero, falso o ignoto, come in SQL: un confronto con NULL non è mai vero, e il suo contrario nemmeno. */
type Logico = boolean | null;
type Prova = (riga: RigaFinta, annidate: RigaFinta) => Logico;

class ErroreFinto extends Error {
  constructor(readonly status: number, readonly code: string, message: string) { super(message); }
}
const nonPrevisto = (cosa: string) => new ErroreFinto(400, "PGRST100", `Il finto PostgREST non prevede: ${cosa}`);

// ── Lo schema, dai tipi generati dal database ──────────────────────────────

interface Legame { nome: string; colonna: string; verso: string; remota: string; uno: boolean }
interface Schema { colonne: Map<string, string>; legami: Legame[] }
let tipi: string | null = null;
const schemi = new Map<string, Schema | null>();
const enumerati = new Map<string, Set<string>>();
const leggiTipi = () => (tipi ??= readFileSync("src/integrations/supabase/types.ts", "utf8"));

/** Colonne e chiavi esterne di una tabella o vista; `null` se nei tipi non c'è (tabella nuova): allora non si controlla. */
function schema(tabella: string): Schema | null {
  const noto = schemi.get(tabella);
  if (noto !== undefined) return noto;
  const t = leggiTipi();
  const inizio = t.indexOf(`\n      ${tabella}: {\n        Row: {\n`);
  let out: Schema | null = null;
  if (inizio >= 0) {
    const riga = t.slice(inizio, t.indexOf("\n        }\n", inizio));
    const daQui = t.indexOf("\n        Relationships: [", inizio);
    const legami = t.startsWith("\n        Relationships: []", daQui) ? "" : t.slice(daQui, t.indexOf("\n        ]\n", daQui));
    out = {
      colonne: new Map([...riga.matchAll(/^ {10}(\w+)\??: (.+)$/gm)].map((m) => [m[1], m[2]])),
      legami: [...legami.matchAll(/foreignKeyName: "([^"]+)"\s+columns: \["([^"]+)"[^\]]*\]\s+isOneToOne: (true|false)\s+referencedRelation: "([^"]+)"\s+referencedColumns: \["([^"]+)"/g)]
        .map((m) => ({ nome: m[1], colonna: m[2], uno: m[3] === "true", verso: m[4], remota: m[5] })),
    };
  }
  schemi.set(tabella, out);
  return out;
}

function valoriDi(enumerato: string): Set<string> {
  const noti = enumerati.get(enumerato);
  if (noti) return noti;
  const t = leggiTipi();
  const inizio = t.indexOf(`\n      ${enumerato}:`, t.indexOf("\n    Enums: {"));
  const fine = t.slice(inizio + 1).search(/\n {4,6}\S/) + inizio + 1;
  const out = new Set([...t.slice(inizio, fine).matchAll(/"([^"]+)"/g)].map((m) => m[1]));
  enumerati.set(enumerato, out);
  return out;
}

function controllaColonna(tabella: string, colonna: string, valori: readonly string[] = []) {
  const tipo = schema(tabella)?.colonne.get(colonna);
  if (schema(tabella) && tipo === undefined) throw new ErroreFinto(400, "42703", `column ${tabella}.${colonna} does not exist`);
  const enumerato = /\["Enums"\]\["(\w+)"\]/.exec(tipo ?? "")?.[1];
  const ignoto = enumerato ? valori.find((v) => !valoriDi(enumerato).has(v)) : undefined;
  if (ignoto !== undefined) throw new ErroreFinto(400, "22P02", `invalid input value for enum ${enumerato}: "${ignoto}"`);
}

// ── Filtri ─────────────────────────────────────────────────────────────────

/** Divide al primo livello: le virgole dentro parentesi e virgolette non contano. */
function spezza(testo: string): string[] {
  const out: string[] = [];
  let livello = 0, virgolette = false, pezzo = "";
  for (let n = 0; n < testo.length; n++) {
    const c = testo[n];
    if (virgolette) {
      pezzo += c;
      if (c === "\\") pezzo += testo[++n] ?? "";
      else if (c === "\"") virgolette = false;
      continue;
    }
    if (c === "\"") virgolette = true;
    if (c === "(") livello++;
    if (c === ")") livello--;
    if (c === "," && livello === 0) { out.push(pezzo); pezzo = ""; } else pezzo += c;
  }
  if (livello !== 0 || virgolette) throw new ErroreFinto(400, "PGRST100", `parentesi o virgolette non chiuse: ${testo}`);
  out.push(pezzo);
  return out;
}

const senzaVirgolette = (v: string) => v.startsWith("\"") && v.endsWith("\"") && v.length > 1 ? v.slice(1, -1).replace(/\\(.)/g, "$1") : v;
const dentro = (v: string) => {
  if (!v.startsWith("(") || !v.endsWith(")")) throw nonPrevisto(v);
  return v.slice(1, -1);
};
const DATA = /^\d{4}-\d{2}-\d{2}([T ]|$)/;

function confronta(a: unknown, b: string): number {
  if (typeof a === "number") {
    if (b.trim() === "" || Number.isNaN(Number(b))) throw new ErroreFinto(400, "22P02", `invalid input syntax for type numeric: "${b}"`);
    return a - Number(b);
  }
  if (typeof a === "boolean") return Number(a) - Number(b === "true");
  const s = String(a);
  if (DATA.test(s) && DATA.test(b)) return Date.parse(s) - Date.parse(b);
  return s < b ? -1 : s > b ? 1 : 0;
}

const comeIn = (modello: string, maiuscole: boolean) => new RegExp(
  `^${[...modello].map((c) => c === "%" || c === "*" ? "[\\s\\S]*" : c === "_" ? "[\\s\\S]" : c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("")}$`, maiuscole ? "" : "i");

const OPERATORI: Record<string, (v: unknown, atteso: string) => boolean> = {
  eq: (v, x) => confronta(v, x) === 0, neq: (v, x) => confronta(v, x) !== 0,
  gt: (v, x) => confronta(v, x) > 0, gte: (v, x) => confronta(v, x) >= 0,
  lt: (v, x) => confronta(v, x) < 0, lte: (v, x) => confronta(v, x) <= 0,
  like: (v, x) => comeIn(x, true).test(String(v)), ilike: (v, x) => comeIn(x, false).test(String(v)),
};

/** `op.valore`, con o senza `not.` davanti, su un valore già letto dalla riga. */
function confronto(espressione: string, valoreDi: (r: RigaFinta, a: RigaFinta) => unknown, controlla: (valori: string[]) => void): Prova {
  if (espressione.startsWith("not.")) {
    const diritta = confronto(espressione.slice(4), valoreDi, controlla);
    return (r, a) => { const x = diritta(r, a); return x === null ? null : !x; };
  }
  const n = espressione.indexOf(".");
  const op = espressione.slice(0, n), valore = espressione.slice(n + 1);
  if (op === "is") {
    controlla([]);
    if (valore === "null") return (r, a) => (valoreDi(r, a) ?? null) === null;
    if (valore === "true" || valore === "false") return (r, a) => valoreDi(r, a) === (valore === "true");
    throw nonPrevisto(`is.${valore}`);
  }
  if (op === "in") {
    const valori = dentro(valore) === "" ? [] : spezza(dentro(valore)).map(senzaVirgolette);
    controlla(valori);
    return (r, a) => { const v = valoreDi(r, a) ?? null; return v === null ? null : valori.some((x) => confronta(v, x) === 0); };
  }
  const prova = OPERATORI[op];
  if (!prova) throw nonPrevisto(`l'operatore «${op}» in ${espressione}`);
  controlla(["eq", "neq"].includes(op) ? [senzaVirgolette(valore)] : []);
  return (r, a) => { const v = valoreDi(r, a) ?? null; return v === null ? null : prova(v, senzaVirgolette(valore)); };
}

function gruppo(quale: string, pezzi: Prova[]): Prova {
  const decide = quale === "or";
  return (r, a) => {
    let ignoto = false;
    for (const p of pezzi) { const x = p(r, a); if (x === decide) return decide; if (x === null) ignoto = true; }
    return ignoto ? null : !decide;
  };
}

/** Un pezzo di `or=(…)`: un confronto, oppure un altro `and(…)`, `or(…)`, `not.and(…)`, `not.or(…)`. */
function condizione(testo: string, tabella: string, annidate: ReadonlySet<string>): Prova {
  const insieme = /^(not\.)?(and|or)(\(.*\))$/s.exec(testo);
  if (insieme) {
    const dritta = gruppo(insieme[2], spezza(dentro(insieme[3])).map((x) => condizione(x, tabella, annidate)));
    return insieme[1] ? (r, a) => { const x = dritta(r, a); return x === null ? null : !x; } : dritta;
  }
  const n = testo.indexOf(".");
  if (n < 0) throw nonPrevisto(testo);
  return suColonna(testo.slice(0, n), testo.slice(n + 1), tabella, annidate);
}

function suColonna(nome: string, espressione: string, tabella: string, annidate: ReadonlySet<string>): Prova {
  // `cliente_cerca.not.is.null`: il collegamento ha trovato qualcosa?
  if (annidate.has(nome)) return confronto(espressione, (_r, a) => { const v = a[nome]; return Array.isArray(v) ? v[0] : v; }, () => undefined);
  if (!/^\w+$/.test(nome)) throw nonPrevisto(`il filtro su «${nome}»`);
  return confronto(espressione, (r) => r[nome], (valori) => controllaColonna(tabella, nome, valori));
}

// ── Colonne chieste e collegamenti ─────────────────────────────────────────

interface Annidata { alias: string; relazione: string; suggerimento: string | null; interna: boolean; scelta: Scelta }
interface Scelta { tutte: boolean; campi: { alias: string; colonna: string }[]; annidate: Annidata[] }

function leggiScelta(testo: string): Scelta {
  const out: Scelta = { tutte: false, campi: [], annidate: [] };
  for (const pezzo of testo === "" ? [] : spezza(testo)) {
    const annidata = /^(?:(\w+):)?(\w+)((?:!\w+)*)(\(.*\))$/s.exec(pezzo);
    if (annidata) {
      const segni = annidata[3].split("!").filter(Boolean);
      out.annidate.push({
        alias: annidata[1] ?? annidata[2], relazione: annidata[2], interna: segni.includes("inner"),
        suggerimento: segni.find((x) => x !== "inner" && x !== "left") ?? null, scelta: leggiScelta(dentro(annidata[4])),
      });
      continue;
    }
    if (pezzo === "*") { out.tutte = true; continue; }
    const campo = /^(?:(\w+):)?(\w+)(?:::\w+)?$/.exec(pezzo);
    if (!campo) throw nonPrevisto(`la colonna «${pezzo}»`);
    out.campi.push({ alias: campo[1] ?? campo[2], colonna: campo[2] });
  }
  return out;
}

/** Dalla riga madre alle righe collegate, seguendo le chiavi esterne vere. */
function collegamento(padre: string, a: Annidata, tabelle: Record<string, RigaFinta[]>): { tabella: string; uno: boolean; righe: (r: RigaFinta) => RigaFinta[] } {
  const propri = (schema(padre)?.legami ?? []).filter((l) => a.suggerimento
    ? l.verso === a.relazione && (l.nome === a.suggerimento || l.colonna === a.suggerimento)
    : l.verso === a.relazione || l.colonna === a.relazione);
  const altrui = (schema(a.relazione)?.legami ?? []).filter((l) => l.verso === padre && (!a.suggerimento || l.nome === a.suggerimento || l.colonna === a.suggerimento));
  const nomi = new Set([...propri, ...altrui].map((l) => l.nome));
  if (nomi.size === 0) throw new ErroreFinto(400, "PGRST200", `Could not find a relationship between '${padre}' and '${a.relazione}' in the schema cache`);
  if (nomi.size > 1) throw new ErroreFinto(300, "PGRST201", `Could not embed because more than one relationship was found for '${padre}' and '${a.relazione}'`);
  if (propri.length) {
    const l = propri[0];
    return { tabella: l.verso, uno: true, righe: (r) => (tabelle[l.verso] ?? []).filter((x) => r[l.colonna] != null && x[l.remota] === r[l.colonna]) };
  }
  const l = altrui[0];
  return { tabella: a.relazione, uno: l.uno, righe: (r) => (tabelle[a.relazione] ?? []).filter((x) => x[l.colonna] === r[l.remota]) };
}

const RISERVATI = new Set(["select", "order", "limit", "offset"]);

function ordina(righe: RigaFinta[], regola: string, tabella: string): RigaFinta[] {
  const criteri = regola.split(",").map((x) => {
    const [colonna, ...segni] = x.split(".");
    controllaColonna(tabella, colonna);
    const giu = segni.includes("desc");
    return { colonna, giu, vuotiPrima: segni.includes("nullsfirst") || (giu && !segni.includes("nullslast")) };
  });
  return [...righe].sort((a, b) => {
    for (const { colonna, giu, vuotiPrima } of criteri) {
      const x = a[colonna] ?? null, y = b[colonna] ?? null;
      if (x === null || y === null) { if (x !== y) return (x === null) === vuotiPrima ? -1 : 1; continue; }
      const c = confronta(x, String(y));
      if (c) return giu ? -c : c;
    }
    return 0;
  });
}

/** Le righe di una tabella (o di un collegamento) con i filtri, l'ordine e le colonne chieste. */
function interroga(tabella: string, partenza: readonly RigaFinta[], scelta: Scelta, filtri: [string, string][], tabelle: Record<string, RigaFinta[]>): { righe: RigaFinta[]; totale: number } {
  const nomi = new Set(scelta.annidate.map((a) => a.alias));
  const propri = filtri.filter(([k]) => !nomi.has(k.split(".")[0]) || !k.includes("."));
  const prove = propri.filter(([k]) => !RISERVATI.has(k)).map(([k, v]) => /^(not\.)?(and|or)$/.test(k) ? condizione(`${k}${v}`, tabella, nomi) : suColonna(k, v, tabella, nomi));
  const figlie = scelta.annidate.map((a) => ({
    a, legame: collegamento(tabella, a, tabelle),
    filtri: filtri.filter(([k]) => k.startsWith(`${a.alias}.`)).map(([k, v]) => [k.slice(a.alias.length + 1), v] as [string, string]),
  }));
  for (const c of scelta.campi) controllaColonna(tabella, c.colonna);
  const opzione = (k: string) => propri.find(([x]) => x === k)?.[1];

  const buone = partenza.map((riga) => {
    const annidate: RigaFinta = {};
    let manca = false;
    for (const f of figlie) {
      const esito = interroga(f.legame.tabella, f.legame.righe(riga), f.a.scelta, f.filtri, tabelle).righe;
      annidate[f.a.alias] = f.legame.uno ? esito[0] ?? null : esito;
      if (f.a.interna && !esito.length) manca = true;
    }
    return { riga, annidate, tieni: !manca && prove.every((p) => p(riga, annidate) === true) };
  }).filter((x) => x.tieni);
  const annidateDi = new Map(buone.map((x) => [x.riga, x.annidate]));
  let ordinate = buone.map((x) => x.riga);
  const regola = opzione("order");
  if (regola) ordinate = ordina(ordinate, regola, tabella);
  const da = Number(opzione("offset") ?? 0), tetto = opzione("limit");
  const scelte = ordinate.slice(da, tetto === undefined ? undefined : da + Number(tetto));
  return {
    totale: buone.length,
    righe: scelte.map((riga) => {
      const out: RigaFinta = scelta.tutte ? { ...riga } : {};
      for (const c of scelta.campi) out[c.alias] = riga[c.colonna] ?? null;
      for (const a of scelta.annidate) if (a.scelta.tutte || a.scelta.campi.length || a.scelta.annidate.length) out[a.alias] = annidateDi.get(riga)![a.alias];
      return out;
    }),
  };
}

// ── Il server ──────────────────────────────────────────────────────────────

const risposta = (corpo: unknown, status = 200, intestazioni: Record<string, string> = {}, vuota = false) =>
  new Response(vuota ? null : JSON.stringify(corpo), { status, headers: { "content-type": "application/json", ...intestazioni } });

function creaServer() {
  const server = {
    /** Tabella → righe. Una tabella non data è vuota. */
    tabelle: {} as Record<string, RigaFinta[]>,
    /** Funzione SQL → risposta, o come calcolarla dagli argomenti. Una funzione non data risponde `[]`. */
    funzioni: {} as Record<string, unknown>,
    /** Tabella o funzione → il guasto che dà, sempre o solo per certe richieste. */
    rotte: {} as Record<string, GuastoFinto | ((r: RichiestaFinta) => GuastoFinto | null)>,
    richieste: [] as RichiestaFinta[],
    azzera() { this.tabelle = {}; this.funzioni = {}; this.rotte = {}; this.richieste = []; },
    /** Le letture fatte su una tabella (o le chiamate a una funzione). */
    lette(risorsa: string): RichiestaFinta[] { return this.richieste.filter((r: RichiestaFinta) => r.risorsa === risorsa); },
  };
  const rispondi = (richiesta: RichiestaFinta, intestazioni: Headers): Response => {
    const { risorsa, funzione, metodo, parametri, corpo } = richiesta;
    const rotta = server.rotte[risorsa];
    const guasto = typeof rotta === "function" ? rotta(richiesta) : rotta;
    if (guasto === "rete") throw new TypeError("Failed to fetch");
    if (guasto) return risposta({ code: guasto.code, message: guasto.message, details: null, hint: null }, guasto.status);
    if (funzione) {
      const dato = server.funzioni[risorsa];
      return risposta(typeof dato === "function" ? (dato as (x: Record<string, unknown>) => unknown)(corpo ?? Object.fromEntries(parametri)) : dato ?? []);
    }
    if (metodo !== "GET" && metodo !== "HEAD") throw nonPrevisto(`${metodo} su ${risorsa}`);
    const { righe, totale } = interroga(risorsa, server.tabelle[risorsa] ?? [], leggiScelta(parametri.get("select") ?? "*"), [...parametri], server.tabelle);
    const conta = /count=exact/.test(intestazioni.get("prefer") ?? "");
    const da = Number(parametri.get("offset") ?? 0);
    const quanto = `${righe.length ? `${da}-${da + righe.length - 1}` : "*"}/${conta ? totale : "*"}`;
    if (/pgrst\.object/.test(intestazioni.get("accept") ?? "")) {
      if (righe.length !== 1) throw new ErroreFinto(406, "PGRST116", `The result contains ${righe.length} rows`);
      return risposta(righe[0]);
    }
    return risposta(righe, 200, { "content-range": quanto }, metodo === "HEAD");
  };
  const rete = async (dove: RequestInfo | URL, come: RequestInit = {}): Promise<Response> => {
    come.signal?.throwIfAborted();
    const url = new URL(dove instanceof Request ? dove.url : String(dove));
    const pezzi = url.pathname.split("/").filter(Boolean);
    if (pezzi[0] !== "rest") return risposta({ message: `Il finto PostgREST non serve ${url.pathname}` }, 404);
    const funzione = pezzi[2] === "rpc";
    const richiesta: RichiestaFinta = {
      metodo: (come.method ?? "GET").toUpperCase(), risorsa: pezzi[funzione ? 3 : 2], funzione, parametri: url.searchParams,
      corpo: typeof come.body === "string" ? JSON.parse(come.body) as Record<string, unknown> : null,
    };
    server.richieste.push(richiesta);
    // La risposta non arriva mai nello stesso giro: chi legge deve reggere l'attesa.
    await Promise.resolve();
    try {
      return rispondi(richiesta, new Headers(come.headers));
    } catch (e) {
      if (!(e instanceof ErroreFinto)) throw e;
      return risposta({ code: e.code, message: e.message, details: null, hint: null }, e.status);
    }
  };
  const client = createClient("http://postgrest.finto", "chiave-finta", {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }, global: { fetch: rete as typeof fetch },
  });
  // Senza rete il client vero riprova tre volte, con pause di secondi: qui basta il primo no.
  (client as unknown as { rest: { retry?: boolean } }).rest.retry = false;
  return Object.assign(server, { client });
}

/** Uno per file di prova: `vi.mock("@/integrations/supabase/client", async () => ({ supabase: (await import("…/postgrestFinto")).postgrestFinto.client }))`. */
export const postgrestFinto = creaServer();
