/**
 * L'offerta di una ditta da un file (29/11/2026): alla richiesta di preventivo alleghiamo un foglio Excel
 * (`richiestaOffertaExcel.ts`: Rif., Fase, Lavorazione, Comprende, Quantità, U.M., Prezzo unitario €,
 * Importo €, Note della ditta); la ditta scrive i prezzi e ce lo rimanda. Qui:
 *   1. le righe dalla tabella: l'intestazione si cerca nelle prime 30 righe, per nome e non per posizione
 *      (colonne spostate, titoli riscritti a mano, `Rif.` cancellata, CSV);
 *   2. per ogni riga la voce della richiesta: SOLO `Rif.` uguale all'id, o descrizione identica
 *      (`chiaveDescrizione`). Mai per posizione. Due righe sulla stessa voce = nessuna passa;
 *   3. i prezzi sicuri, più gli avvisi per tutto il resto (righe non abbinate, quantità cambiate dalla
 *      ditta, prezzi negativi o sospetti).
 * Il prezzo non è mai la colonna Importo/Totale/Quantità. Niente rete: `righeOffertaDaTabella` e
 * `prezziDaRighe` sono pure.
 */
import { chiaveDescrizione } from "./abbinamentoListino";
import { numeroListino, tabellaDaFile } from "./importaListinoDitta";
import type { RichiestaDaLavorazioni } from "./richiesteDaLavorazioni";

export interface RigaOffertaLetta {
  /** Numero della riga nel file, per ritrovarla. */
  riga: number;
  rif: string | null;
  descrizione: string;
  quantita: number | null;
  prezzo: number | null;
  nota: string | null;
}

export interface EsitoOffertaLetta {
  /** Prezzo unitario per id della riga della richiesta: solo gli abbinamenti sicuri. */
  prezzi: Record<string, number>;
  note: Record<string, string>;
  /** Quante voci della richiesta hanno preso un prezzo. */
  abbinate: number;
  /** Quante voci della richiesta sono rimaste senza prezzo. */
  scoperte: number;
  /** Cosa guardare: righe non abbinate, quantità cambiate dalla ditta, prezzi sospetti. Testo pronto da mostrare. */
  avvisi: string[];
  /** Se il file non si legge per niente: messaggio unico, e `prezzi` vuoto. */
  errore: string | null;
}

const testoCella = (v: unknown): string => (v == null ? "" : String(v)).replace(/\s+/g, " ").trim();
/** Come testoCella, ma tiene gli a capo: «Lavorazione» può essere «sottofase\ndescrizione». */
const testoMultiriga = (v: unknown): string =>
  (v == null ? "" : String(v)).split(/\r?\n/).map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean).join("\n");
const intestazione = (v: unknown) => testoCella(v).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

type Colonne = {
  rif: number | null; descrizione: number | null; quantita: number | null; prezzo: number; nota: number | null;
};

function colonneDa(riga: ReadonlyArray<unknown>): Colonne | null {
  // Un'intestazione è fatta di parole brevi: un titolo come «Richiesta di offerta n. 3» non lo è.
  const h = riga.map((c) => { const t = intestazione(c); return t.length <= 40 ? t : ""; });
  const trova = (re: RegExp, salta: Array<number | null>) => h.findIndex((t, i) => t && !salta.includes(i) && re.test(t));
  const inOrdine = (regole: RegExp[], salta: Array<number | null>) => {
    for (const re of regole) { const i = trova(re, salta); if (i >= 0) return i; }
    return -1;
  };
  const um = trova(/^(u\.?\s*m\.?|um|unita'?( di misura)?|misura)$/, []);
  const quantita = trova(/^(quantit|q\.?\s*ta|qta|q\.?$)/, [um]);
  const nota = trova(/^(note|nota|osservaz|commenti)/, [um, quantita]);
  // L'importo, il totale e la quantità non sono mai il prezzo (l'errore classico).
  // «Importo unitario €» è il prezzo unitario, non il totale di riga: si esclude solo chi non lo dice.
  const nonPrezzo = h.flatMap((t, i) => (/importo|totale|quantit|^note|^nota|osservaz|comprende|^fase/.test(t) && !/unitar/.test(t) ? [i] : []));
  const prezzo = inOrdine([/prezzo.*unit/, /prezzo/, /^p\.?\s*u\.?$/, /unitari/, /offerta/, /euro|€/], [um, quantita, nota, ...nonPrezzo]);
  if (prezzo < 0) return null;
  const rif = trova(/^(rif(erimento)?\.?|id|cod(ice)?\.?)$/, [um, quantita, nota, prezzo]);
  const descrizione = inOrdine([/descri|designaz|denominaz/, /^nome$/, /lavorazion|prestazion|oggetto|intervento/, /^(voce|articolo)/],
    [um, quantita, nota, prezzo, rif, ...nonPrezzo]);
  if (descrizione < 0 && rif < 0) return null;
  const o = (i: number) => (i >= 0 ? i : null);
  return { rif: o(rif), descrizione: o(descrizione), quantita: o(quantita), prezzo, nota: o(nota) };
}

/**
 * Le righe dell'offerta da una tabella (righe × celle). L'intestazione si cerca nelle prime 30 righe.
 * Scartate: righe senza descrizione né Rif., «Totale»/«Subtotale»/«IVA»/«Note» in testa, titoli di sezione.
 */
export function righeOffertaDaTabella(tabella: ReadonlyArray<ReadonlyArray<unknown>>): { righe: RigaOffertaLetta[]; errore: string | null } {
  let c: Colonne | null = null;
  let inizio = -1;
  for (let i = 0; i < Math.min(30, tabella.length); i++) {
    c = colonneDa(tabella[i] ?? []);
    if (c) { inizio = i + 1; break; }
  }
  if (!c) {
    return { righe: [], errore: "Nel file non ho trovato l'intestazione: servono una colonna del prezzo (es. «Prezzo unitario») e una della lavorazione o del Rif." };
  }
  const col = c;
  const righe: RigaOffertaLetta[] = [];
  const scarto = /^(sub\s*)?tot(ale|\.)|^note?\b|^iva\b/i;
  for (let i = inizio; i < tabella.length; i++) {
    const r = tabella[i] ?? [];
    const rif = col.rif != null ? testoCella(r[col.rif]) : "";
    const descrizione = col.descrizione != null ? testoMultiriga(r[col.descrizione]) : "";
    if (!descrizione && !rif) continue;
    if (scarto.test(descrizione) || scarto.test(rif)) continue;
    const prezzo = numeroListino(r[col.prezzo]);
    const quantita = col.quantita != null ? numeroListino(r[col.quantita]) : null;
    // I titoli di sezione («OPERE MURARIE»): tutto maiuscolo, niente prezzo, quantità né Rif.
    if (!rif && prezzo == null && quantita == null && descrizione === descrizione.toUpperCase() && /[A-Z]/.test(descrizione)) continue;
    righe.push({
      riga: i + 1,
      rif: rif || null,
      descrizione: descrizione.slice(0, 2000),
      quantita,
      prezzo,
      nota: col.nota != null ? testoCella(r[col.nota]).slice(0, 1000) || null : null,
    });
  }
  if (!righe.length) return { righe, errore: "L'intestazione c'è, ma sotto non ci sono righe con una lavorazione." };
  return { righe, errore: null };
}

const MESSAGGIO_ESTRANEO = "Nel file non ho trovato nessuna delle voci della richiesta: controlla di aver usato il foglio che ti abbiamo mandato.";
const MESSAGGIO_SENZA_PREZZI = "Ho trovato le voci della richiesta, ma nessuna ha un prezzo valido: controlla che la ditta abbia compilato la colonna dei prezzi unitari.";

/**
 * L'offerta si registra al centesimo (`parseAssignmentAmount(…, 2)` e i conti in centesimi a valle):
 * un prezzo con più decimali qui diventa 2 decimali e la riga lo dice. Senza questo il prezzo veniva
 * letto esatto e poi rifiutato in silenzio dal campo, col salvataggio spento e nessuna spiegazione —
 * caso tutt'altro che raro, perché la ditta che scrive una formula nella cella (=1000/120) vede
 * «8,33» e non sa di avere dentro 8,3333333.
 */
const arrotonda2 = (n: number) => Math.round(n * 100) / 100;
const numeroTesto = (n: number) => String(Math.round(n * 1000) / 1000).replace(".", ",");
const prezzoTesto = (n: number) => String(Math.round(n * 10000) / 10000).replace(".", ",");
const nomeRiga = (r: RigaOffertaLetta) => `Riga ${r.riga} «${(r.descrizione || r.rif || "").replace(/\n/g, " / ")}»`;

/** Abbina le righe del file alle voci della richiesta (solo i casi sicuri) e restituisce prezzi e avvisi. */
export function prezziDaRighe(righe: ReadonlyArray<RigaOffertaLetta>, richiesta: RichiestaDaLavorazioni): EsitoOffertaLetta {
  const perId = new Map(richiesta.righe.map((v) => [v.id, v]));
  // Una descrizione che compare due volte nella richiesta non identifica nessuna delle due voci.
  const perNome = new Map<string, string[]>();
  for (const v of richiesta.righe) {
    const k = chiaveDescrizione(v.descrizione);
    if (k) perNome.set(k, [...(perNome.get(k) ?? []), v.id]);
  }
  const avvisi: Array<{ riga: number; testo: string }> = [];
  const avvisa = (riga: number, testo: string) => avvisi.push({ riga, testo });

  const perVoce = new Map<string, RigaOffertaLetta[]>();
  for (const r of righe) {
    let id: string | null = null;
    if (r.rif && perId.has(r.rif)) id = r.rif;
    else {
      // «sottofase\ndescrizione»: si prova la cella intera, poi l'ultima riga, poi la prima.
      const righeTesto = r.descrizione.split("\n");
      const candidate = [...new Set([r.descrizione, righeTesto[righeTesto.length - 1], righeTesto[0]])];
      let ambigua = false;
      for (const cand of candidate) {
        const k = cand ? chiaveDescrizione(cand) : "";
        const ids = k ? perNome.get(k) ?? [] : [];
        if (ids.length === 1) { id = ids[0]; break; }
        if (ids.length > 1) ambigua = true;
      }
      if (!id && ambigua) { avvisa(r.riga, `${nomeRiga(r)}: la richiesta ha più voci con questo nome, non so a quale va il prezzo: ignorata.`); continue; }
    }
    if (!id) { avvisa(r.riga, `${nomeRiga(r)}: non corrisponde a nessuna voce della richiesta: ignorata.`); continue; }
    perVoce.set(id, [...(perVoce.get(id) ?? []), r]);
  }

  const prezzi: Record<string, number> = {};
  const note: Record<string, string> = {};
  for (const [id, gruppo] of perVoce) {
    const voce = perId.get(id)!;
    if (gruppo.length > 1) {
      const elenco = gruppo.map((g) => `${g.riga}`).join(" e ");
      avvisa(gruppo[0].riga, `Righe ${elenco} («${voce.descrizione}»): due righe sulla stessa voce, non so quale prezzo vale: nessuna usata.`);
      continue;
    }
    const r = gruppo[0];
    if (r.nota) note[id] = r.nota;
    if (r.prezzo != null && r.prezzo < 0) { avvisa(r.riga, `${nomeRiga(r)}: prezzo negativo (${numeroTesto(r.prezzo)}), ignorato.`); continue; }
    // Lo zero non è un prezzo: la ditta che intende «incluso» lo deve scrivere, o la voce resta da quotare.
    if (r.prezzo === 0) { avvisa(r.riga, `${nomeRiga(r)}: prezzo 0, voce lasciata da quotare: se il lavoro è compreso in un'altra, scrivilo nelle note.`); continue; }
    if (r.prezzo == null || !Number.isFinite(r.prezzo)) continue;
    const alCentesimo = arrotonda2(r.prezzo);
    if (Math.abs(r.prezzo - alCentesimo) > 1e-9) {
      avvisa(r.riga, `${nomeRiga(r)}: prezzo ${prezzoTesto(r.prezzo)} arrotondato a ${prezzoTesto(alCentesimo)}: l'offerta si registra al centesimo.`);
    }
    prezzi[id] = alCentesimo;
    const richiesta_q = Number(voce.quantita);
    if (r.quantita != null && Number.isFinite(richiesta_q)) {
      const scarto = Math.abs(r.quantita - richiesta_q);
      if (scarto > Math.abs(richiesta_q) * 0.005) {
        const um = voce.unita ? ` ${voce.unita}` : "";
        avvisa(r.riga, `${nomeRiga(r)}: la ditta ha scritto ${numeroTesto(r.quantita)}${um} invece di ${numeroTesto(richiesta_q)}: il prezzo è stato preso, ma l'importo non tornerà.`);
      }
    }
    if (r.prezzo >= 100000 && richiesta_q > 1) {
      avvisa(r.riga, `${nomeRiga(r)}: prezzo di ${numeroTesto(r.prezzo)} € per unità, sembra un importo totale: controlla.`);
    }
  }

  const abbinate = Object.keys(prezzi).length;
  const scoperte = richiesta.righe.length - abbinate;
  let errore: string | null = null;
  if (richiesta.righe.length > 0 && abbinate === 0) errore = perVoce.size === 0 ? MESSAGGIO_ESTRANEO : MESSAGGIO_SENZA_PREZZI;
  avvisi.sort((a, b) => a.riga - b.riga);
  return { prezzi, note, abbinate, scoperte, avvisi: avvisi.map((a) => a.testo), errore };
}

function valoreCella(v: unknown): unknown {
  if (v && typeof v === "object" && !(v instanceof Date)) {
    const o = v as { result?: unknown; richText?: Array<{ text: string }>; text?: string };
    if (o.result !== undefined) return o.result;
    if (Array.isArray(o.richText)) return o.richText.map((t) => t.text).join("");
    if (typeof o.text === "string") return o.text;
  }
  return v;
}

/**
 * Il file dell'offerta (Excel o CSV) letto e abbinato alla richiesta. Il foglio: il primo, nell'ordine,
 * da cui `righeOffertaDaTabella` ricava delle righe; se nessuno va bene, il primo (e se ne spiega l'errore).
 * Le righe vuote restano nella tabella: il numero di riga che si mostra è quello che la ditta vede in Excel.
 */
export async function leggiOffertaDaFile(file: File, richiesta: RichiestaDaLavorazioni): Promise<EsitoOffertaLetta> {
  const vuoto = (errore: string): EsitoOffertaLetta => ({ prezzi: {}, note: {}, abbinate: 0, scoperte: richiesta.righe.length, avvisi: [], errore });
  const nome = file.name.toLowerCase();
  let tabelle: unknown[][][];
  try {
    if (nome.endsWith(".xlsx") || nome.endsWith(".xlsm")) {
      const ExcelJS = (await import("exceljs")).default;
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(await file.arrayBuffer());
      tabelle = wb.worksheets.map((ws) => {
        const righe: unknown[][] = [];
        ws.eachRow({ includeEmpty: false }, (row) => {
          righe[row.number - 1] = (row.values as unknown[]).slice(1).map(valoreCella);
        });
        return Array.from(righe, (r) => r ?? []);
      });
    } else if (nome.endsWith(".csv") || nome.endsWith(".tsv") || file.type === "text/csv") {
      tabelle = [await tabellaDaFile(file)];
    } else {
      return vuoto("Questo file non si legge: vanno bene Excel (.xlsx) e CSV.");
    }
  } catch {
    return vuoto("Non riesco ad aprire il file: controlla che sia un Excel (.xlsx) o un CSV non danneggiato.");
  }
  if (!tabelle.length) return vuoto("Il file non contiene nessun foglio.");
  let letto: { righe: RigaOffertaLetta[]; errore: string | null } | null = null;
  for (const t of tabelle) {
    const prova = righeOffertaDaTabella(t);
    letto ??= prova;            // se nessun foglio va bene, si spiega l'errore del primo
    if (!prova.errore) { letto = prova; break; }
  }
  if (!letto) return vuoto("Il file non contiene nessun foglio.");
  if (letto.errore) return vuoto(letto.errore);
  return prezziDaRighe(letto.righe, richiesta);
}
