/**
 * Lettura degli elenchi lunghi: estratti conto, listini, anagrafiche (25/12/2026).
 *
 * Questi lettori mandavano tutto il documento in una chiamata sola. Un estratto di dieci pagine non ci stava:
 * la risposta si interrompeva, non era più un JSON e diventava «nessuna riga trovata» oppure un errore tecnico.
 * Chi importava non sapeva se il documento era vuoto o se la lettura era fallita.
 *
 * Qui un PDF lungo si legge a blocchi di pagine, più d'uno insieme:
 *   · un blocco che non ci sta si divide a metà e si rilegge; la risposta interrotta la rimborsa già il router;
 *   · su una pagina sola si tengono le righe complete e la pagina è dichiarata «parziale»;
 *   · una pagina non letta finisce in `pagineMancanti`: non sparisce mai in silenzio.
 * Se nessun blocco riesce si lancia l'errore vero, mai un elenco vuoto.
 */
import { bytesToBase64 } from "./base64.ts";
import { bloccoAiPerUtente } from "./erroriAi.ts";
import { leggiJsonDalModello, oggettoBilanciato } from "./rispostaModello.ts";
import { contaPaginePdfCompleto } from "./sceltaModelloLettura.ts";

type Dati = Record<string, unknown>;

export interface RispostaLettura {
  content: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  rawResponse?: any;
  modelUsed?: string;
  totalTokens?: number;
  promptTokens?: number;
  completionTokens?: number;
}

/** La forma è riconosciuta per nome in `erroriAi.ts`: l'utente legge una frase, non «JSON non valido». */
export class LetturaNonLeggibile extends Error {
  constructor(readonly troncata: boolean) {
    super(troncata ? "Lettura interrotta: documento troppo lungo" : "Lettura non interpretabile");
    this.name = "LetturaNonLeggibile";
  }
}

export const rispostaInterrotta = (r: RispostaLettura): boolean =>
  ["length", "max_tokens"].includes(r.rawResponse?.choices?.[0]?.finish_reason ?? "");

/** L'oggetto letto, oppure l'errore da mostrare. Per i documenti che danno un solo risultato. */
export function jsonOErrore(r: RispostaLettura): Dati {
  const dati = leggiJsonDalModello(r.content);
  if (!dati) throw new LetturaNonLeggibile(rispostaInterrotta(r) || oggettoBilanciato(r.content).troncato);
  return dati;
}

/** Dove finisce il valore `{…}` o `[…]` che comincia a `da`; -1 se è tagliato. Le parentesi dentro le stringhe non contano. */
function fineValore(testo: string, da: number): number {
  let profondita = 0, inStringa = false;
  for (let i = da; i < testo.length; i++) {
    const c = testo[i];
    if (inStringa) {
      if (c === "\\") i++;
      else if (c === '"') inStringa = false;
    } else if (c === '"') inStringa = true;
    else if (c === "{" || c === "[") profondita++;
    else if ((c === "}" || c === "]") && --profondita === 0) return i + 1;
  }
  return -1;
}

/**
 * Le righe COMPLETE di un elenco interrotto a metà, oggetti o liste di celle.
 * L'ultima, tagliata, si scarta: metà importo è un importo falso.
 */
export function righeComplete(testo: string, elenco: string): unknown[] {
  const chiave = testo.indexOf(`"${elenco}"`);
  let i = testo.indexOf("[", chiave < 0 ? 0 : chiave) + 1;
  const righe: unknown[] = [];
  while (i > 0) {
    while (i < testo.length && /[\s,]/.test(testo[i])) i++;
    if (testo[i] !== "{" && testo[i] !== "[") break;
    const fine = fineValore(testo, i);
    if (fine < 0) break;
    try { righe.push(JSON.parse(testo.slice(i, fine))); } catch { break; }
    i = fine;
  }
  return righe;
}

/** Un JSON senza l'elenco (`{"error":"…"}`) non è una pagina vuota: è una pagina non letta. */
function datiElenco(testo: string, elenco: string, alternativa?: string): Dati | null {
  const oggetto = leggiJsonDalModello(testo);
  if (oggetto) {
    const righe = [oggetto[elenco], alternativa ? oggetto[alternativa] : null].find(Array.isArray);
    return righe ? { ...oggetto, [elenco]: righe } : null;
  }
  try {
    const v: unknown = JSON.parse(testo.replace(/^\s*```(?:json)?|```\s*$/gi, "").trim());
    return Array.isArray(v) ? { [elenco]: v } : null;
  } catch { return null; }
}

export interface BloccoPagine {
  /** `null` = documento intero, senza dividerlo. */
  dal: number | null;
  al: number | null;
  /** Da aggiungere alla chiave di addebito: vuoto per il documento intero, come prima. */
  suffisso: string;
  timeoutMs: number;
  /** Cosa ha capito il primo blocco (periodo, colonne): le pagine dopo non hanno l'intestazione. */
  contesto: string | null;
}

export interface EsitoAPagine<T> {
  blocchi: Array<{ dal: number | null; al: number | null; dati: Dati }>;
  risposte: T[];
  pagineTotali: number | null;
  pagineMancanti: number[];
  pagineParziali: number[];
  /** Un documento letto tutto insieme (foto, PDF non divisibile) di cui si sono salvate solo le righe complete. */
  parziale: boolean;
}

const TEMPO_MINIMO_MS = 20_000;

/**
 * Si ripete solo ciò che il provider ha rifiutato subito: troppe richieste, servizio giù, rete.
 * Dopo un tempo scaduto la lettura può essere già stata fatta (e pagata); un 400 non cambia riprovando.
 */
function intoppoPasseggero(e: unknown): boolean {
  if (!(e instanceof Error) || e.name !== "AiRouterError") return false;
  const tentativi = (e as Error & { attempts?: Array<{ error: string }> }).attempts ?? [];
  const ultimo = tentativi[tentativi.length - 1]?.error ?? "";
  return /^OpenRouter (?:429|50[0-3]|529)\b|^OpenRouter network error|^OpenRouter error: .*(?:rate|overload|temporar|unavailable)/i.test(ultimo);
}

export async function leggiAPagine<T extends RispostaLettura>(o: {
  pagine: number | null;
  pagineBlocco: number;
  elenco: string;
  /** Altro nome con cui il modello a volte chiama lo stesso elenco. */
  alternativa?: string;
  leggi: (b: BloccoPagine) => Promise<T>;
  contesto?: (dati: Dati) => string | null;
  parallelo?: number;
  durataMs?: number;
  ora?: () => number;
}): Promise<EsitoAPagine<T>> {
  const ora = o.ora ?? Date.now;
  // Il gateway chiude a 150 secondi: ci si ferma prima, dichiarando le pagine rimaste.
  const scadenza = ora() + (o.durataMs ?? 130_000);
  const esito: EsitoAPagine<T> = { blocchi: [], risposte: [], pagineTotali: o.pagine, pagineMancanti: [], pagineParziali: [], parziale: false };
  let contesto: string | null = null;
  let errore: unknown = null;
  /** Credito, carta o servizio fermo: riprovare sugli altri blocchi non serve a niente. */
  let fermo = false;

  const manca = (dal: number | null, al: number | null) => {
    if (dal === null || al === null) return;
    for (let p = dal; p <= al; p++) esito.pagineMancanti.push(p);
  };

  const leggiBlocco = async (dal: number | null, al: number | null, ritento = false): Promise<void> => {
    const resta = scadenza - ora();
    if (fermo || resta < TEMPO_MINIMO_MS) return manca(dal, al);
    const intero = dal === null || (dal === 1 && al === o.pagine);
    let risposta: T;
    try {
      risposta = await o.leggi({
        dal: intero ? null : dal, al: intero ? null : al, contesto,
        suffisso: `${intero ? "" : `:p${dal}-${al}`}${ritento ? ":r1" : ""}`,
        timeoutMs: Math.min(resta - 2_000, 100_000),
      });
    } catch (e) {
      errore ??= e;
      if (bloccoAiPerUtente(e)) { fermo = true; errore = e; return manca(dal, al); }
      // Con `timeoutMs` il router fa un tentativo solo per modello: chi chiama tiene spenti i modelli di riserva, o i tempi si sommano.
      return !ritento && intoppoPasseggero(e) ? leggiBlocco(dal, al, true) : manca(dal, al);
    }
    esito.risposte.push(risposta);
    const dati = datiElenco(risposta.content, o.elenco, o.alternativa);
    if (dati) {
      esito.blocchi.push({ dal, al, dati });
      return;
    }
    const troncata = rispostaInterrotta(risposta) || oggettoBilanciato(risposta.content).troncato;
    if (troncata && dal !== null && al !== null && al > dal) {
      const meta = Math.floor((dal + al) / 2);
      await Promise.all([leggiBlocco(dal, meta), leggiBlocco(meta + 1, al)]);
      return;
    }
    const salvate = troncata ? righeComplete(risposta.content, o.elenco) : [];
    if (salvate.length) {
      esito.blocchi.push({ dal, al, dati: { [o.elenco]: salvate } });
      esito.parziale = true;
      if (dal !== null) esito.pagineParziali.push(dal);
      return;
    }
    errore ??= new LetturaNonLeggibile(troncata);
    manca(dal, al);
  };

  if (!o.pagine || o.pagine < 1) {
    await leggiBlocco(null, null);
  } else {
    const coda: Array<[number, number]> = [];
    for (let p = 1; p <= o.pagine; p += o.pagineBlocco) coda.push([p, Math.min(p + o.pagineBlocco - 1, o.pagine)]);
    if (o.contesto && coda.length > 1) {
      const primo = coda.shift()!;
      await leggiBlocco(...primo);
      const testa = esito.blocchi.find((b) => b.dal === 1);
      contesto = testa ? o.contesto(testa.dati) : null;
    }
    const lavoratore = async () => {
      for (let b = coda.shift(); b; b = coda.shift()) await leggiBlocco(...b);
    };
    await Promise.all(Array.from({ length: Math.min(o.parallelo ?? 5, coda.length) }, lavoratore));
  }

  if (!esito.blocchi.length) throw errore ?? new LetturaNonLeggibile(false);
  // I blocchi finiscono in ordine sparso: le righe tornano nell'ordine del documento.
  esito.blocchi.sort((a, b) => (a.dal ?? 0) - (b.dal ?? 0));
  esito.pagineMancanti.sort((a, b) => a - b);
  esito.pagineParziali.sort((a, b) => a - b);
  return esito;
}

export const righeLette = (e: Pick<EsitoAPagine<unknown>, "blocchi">, elenco: string): Dati[] =>
  e.blocchi.flatMap((b) => Array.isArray(b.dati[elenco]) ? b.dati[elenco] as unknown[] : [])
    .filter((r): r is Dati => !!r && typeof r === "object" && !Array.isArray(r));

/** Ciò che la schermata deve dire: `AvvisiLettura.tsx` lo traduce nella lingua di chi legge. */
export const riepilogoLettura = (e: EsitoAPagine<unknown>, righeScartate = 0) => ({
  pagine_totali: e.pagineTotali,
  pagine_mancanti: e.pagineMancanti,
  pagine_parziali: e.pagineParziali,
  parziale: e.parziale,
  righe_scartate: righeScartate,
});

export const sommaToken = (risposte: RispostaLettura[]) => ({
  prompt: risposte.reduce((s, r) => s + (r.promptTokens ?? 0), 0),
  risposta: risposte.reduce((s, r) => s + (r.completionTokens ?? 0), 0),
  totale: risposte.reduce((s, r) => s + (r.totalTokens ?? 0), 0),
});

/** Caratteri base64 in volo insieme: la funzione ha 256 MB in tutto, PDF aperto compreso. */
const MEMORIA_BLOCCHI = 24_000_000;

/**
 * Le parti di un PDF, aperto una volta sola: riaprirlo a ogni blocco consuma la CPU della funzione.
 * `pagine` è null se il PDF non si divide (protetto, rovinato): allora si legge intero, come prima.
 */
export async function preparaPdfAPagine(bytes: Uint8Array, pagineBlocco: number): Promise<{
  pagine: number | null;
  parte: (dal: number | null, al: number | null) => Promise<string>;
  /** Quanti blocchi tenere in memoria insieme: le immagini comuni a tutte le pagine si ricopiano in ognuno. */
  insieme: number;
}> {
  let intero: string | null = null;
  const tutto = () => (intero ??= bytesToBase64(bytes));
  const pagine = await contaPaginePdfCompleto(bytes);
  if (!pagine || pagine < 2) return { pagine, parte: async () => tutto(), insieme: 1 };
  try {
    // eslint-disable-next-line @typescript-eslint/ban-ts-comment
    // @ts-ignore -- URL Deno valido nel server, alias locale nei test frontend
    const { PDFDocument } = await import(/* @vite-ignore */ "https://esm.sh/pdf-lib@1.17.1");
    const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
    const estrai = async (dal: number, al: number) => {
      const nuovo = await PDFDocument.create();
      const indici = Array.from({ length: al - dal + 1 }, (_, i) => dal - 1 + i);
      for (const p of await nuovo.copyPages(pdf, indici)) nuovo.addPage(p);
      return bytesToBase64(await nuovo.save());
    };
    // Prova subito il taglio: meglio scoprirlo qui che a metà lettura.
    const primo = pagine > pagineBlocco ? await estrai(1, Math.min(pagineBlocco, pagine)) : null;
    // La copertina può essere leggera e il resto no: conta anche il peso medio di un blocco.
    const peso = Math.max(primo?.length ?? 0, bytes.length * 4 / 3 / Math.ceil(pagine / pagineBlocco), 1);
    return {
      pagine,
      insieme: Math.max(1, Math.floor(MEMORIA_BLOCCHI / peso)),
      parte: async (dal, al) => dal === null || al === null ? tutto()
        : primo && dal === 1 && al === Math.min(pagineBlocco, pagine) ? primo : await estrai(dal, al),
    };
  } catch {
    return { pagine: null, parte: async () => tutto(), insieme: 1 };
  }
}

export const notaPagine = (b: BloccoPagine, totale: number | null): string =>
  b.dal === null ? "" : ` Il file contiene solo le pagine ${b.dal}-${b.al} di ${totale ?? "?"}: leggi tutte le righe di queste pagine.${b.contesto ? ` ${b.contesto}` : ""}`;
