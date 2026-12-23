/**
 * Pedaggi Telepass e carte carburante: leggere il file dei movimenti e proporre furgone e commessa di ognuno.
 *
 * Telepass non pubblica il tracciato del file: le colonne si riconoscono dal nome e, se non basta, le indica chi carica.
 * Una proposta nasce solo da un fatto del giorno (rapportino, viaggio, timbratura, sosta del GPS). Il furgone solo «assegnato» a un
 * cantiere è un indizio: si propone, ma si conferma a parte. Con due cantieri nello stesso giorno sceglie la persona.
 */
export type TipoMovimento = "pedaggio" | "carburante";
export type CampoPedaggio = "data" | "ora" | "importo" | "targa" | "apparato" | "entrata" | "uscita" | "descrizione" | "litri" | "km";
export type Colonne = Partial<Record<CampoPedaggio, number>>;
export type Cella = string | number | Date | null | undefined;

export interface RigaPedaggio {
  impronta: string; giorno: string; ora: string | null; apparato: string | null; targa: string | null;
  entrata: string | null; uscita: string | null; descrizione: string | null; importo: number; litri?: number | null; km?: number | null;
}
export type FonteProva = "gps" | "rapportino" | "viaggio" | "timbratura" | "assegnazione" | "abitudine";
export type Destinazione = "da_decidere" | "commessa" | "generale";
export interface Prova { mezzo_id: string; giorno: string; order_id: string; fonte: FonteProva }
export interface Pedaggio {
  id: string; lotto: string; giorno: string; ora: string | null; apparato: string | null; targa: string | null;
  entrata: string | null; uscita: string | null; descrizione: string | null; importo: number; litri?: number | null; km?: number | null;
  mezzo_id: string | null; destinazione: Destinazione; order_id: string | null;
}

// Dal nome più preciso al più generico: vince il primo che si trova.
const PEDAGGIO: Partial<Record<CampoPedaggio, RegExp[]>> = {
  data: [/^data (e ora )?(di )?(uscita|transito|passaggio|movimento|operazione|viaggio)/, /^data( e)? ?\/?ora/, /^(data|giorno)$/, /^data(?! (fattura|emissione|entrata|ingresso|contabile|addebito|scadenza))/, /^date$/],
  ora: [/^ora (di )?(uscita|transito|passaggio|movimento)/, /^(ora|orario)$/],
  importo: [/^importo.*(ivato|iva (inclusa|compresa)|lordo|totale)/, /^importo(?!.*(netto|imponibile|sconto|iva))/, /^(totale|pedaggio|costo|prezzo|euro|amount)\b(?!.*(netto|sconto))/, /^importo/],
  targa: [/\btarga\b/, /^(veicolo|plate)$/],
  apparato: [/apparato|dispositivo|\bobu\b/, /(codice|numero|n) telepass/, /^telepass$/, /seriale/],
  entrata: [/(casello|stazione|barriera).*(entrata|ingresso)/, /^(entrata|ingresso|da)$/, /^(?!data|ora).*\b(entrata|ingresso)\b/],
  uscita: [/(casello|stazione|barriera).*uscita/, /^(uscita|a)$/, /^(?!data|ora).*\buscita\b/, /^(casello|stazione)$/],
  descrizione: [/^(descrizione|servizio|tipo|causale|tipologia|dettaglio)/, /^(tratta|percorso|autostrada)/],
};
// Le carte carburante: al posto dell'apparato c'è la carta, al posto dei caselli il distributore.
const CARBURANTE: Partial<Record<CampoPedaggio, RegExp[]>> = {
  data: [/^data (e ora )?(di )?(transazione|rifornimento|operazione|movimento|consegna)/, ...PEDAGGIO.data!],
  ora: [/^ora (di )?(transazione|rifornimento|operazione)/, ...PEDAGGIO.ora!],
  litri: [/\b(litri|lt|volume)\b/, /^(quantita|qta|qty)\b/],
  km: [/\b(km|chilometri|chilometraggio|contachilometri|odometro)\b/],
  importo: PEDAGGIO.importo,
  targa: [/\btarga\b/, /^(veicolo|plate)$/],
  apparato: [/(numero|codice|n|nr|pan) (della )?(carta|card|tessera)/, /^(carta|card|tessera|pan)$/, /\b(carta|card)\b(?!.*(tipo|scadenza))/],
  uscita: [/(punto vendita|stazione|impianto|distributore|localita|luogo|comune|indirizzo)/],
  descrizione: [/^(prodotto|carburante|descrizione|servizio|articolo)/],
};
const NOMI: Record<TipoMovimento, Partial<Record<CampoPedaggio, RegExp[]>>> = { pedaggio: PEDAGGIO, carburante: CARBURANTE };
const pulito = (v: Cella) => (v == null || v instanceof Date ? "" : String(v)).trim();
const nome = (v: Cella) => pulito(v).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9/]+/g, " ").trim();

export function riconosciColonne(testata: Cella[], tipo: TipoMovimento = "pedaggio"): Colonne {
  const nomi = testata.map(nome);
  const colonne: Colonne = {};
  const prese = new Set<number>();
  for (const [campo, regole] of Object.entries(NOMI[tipo]) as [CampoPedaggio, RegExp[]][]) {
    for (const regola of regole) {
      const i = nomi.findIndex((n, k) => n && !prese.has(k) && regola.test(n));
      if (i >= 0) { colonne[campo] = i; prese.add(i); break; }
    }
  }
  return colonne;
}

/** Sopra la tabella ci sono spesso titolo, cliente e periodo: la testata è la riga che riconosce più colonne. */
export function trovaTestata(tabella: Cella[][], tipo: TipoMovimento = "pedaggio"): { riga: number; colonne: Colonne } {
  let migliore = { riga: 0, colonne: riconosciColonne(tabella[0] ?? [], tipo) };
  const voto = (c: Colonne) => Object.keys(c).length + (c.data != null ? 2 : 0) + (c.importo != null ? 2 : 0);
  for (let i = 1; i < Math.min(tabella.length, 30); i++) {
    const colonne = riconosciColonne(tabella[i], tipo);
    if (voto(colonne) > voto(migliore.colonne)) migliore = { riga: i, colonne };
  }
  return migliore;
}

const due = (n: number) => String(n).padStart(2, "0");
export function leggiGiorno(v: Cella): string | null {
  // Excel non ha il fuso: la libreria restituisce l'ora scritta nel foglio come se fosse UTC.
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.toISOString().slice(0, 10);
  const s = pulito(v);
  const it = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})(?=\D|$)/.exec(s);
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?=\D|$)/.exec(s);
  const [a, m, g] = iso ? [+iso[1], +iso[2], +iso[3]] : it ? [it[3].length === 2 ? 2000 + +it[3] : +it[3], +it[2], +it[1]] : [0, 0, 0];
  const d = new Date(Date.UTC(a, m - 1, g));
  return a >= 2000 && d.getUTCMonth() === m - 1 && d.getUTCDate() === g ? `${a}-${due(m)}-${due(g)}` : null;
}

export function leggiOra(v: Cella): string | null {
  if (v instanceof Date) {
    const o = Number.isNaN(v.getTime()) ? "" : v.toISOString().slice(11, 16);
    return o && o !== "00:00" ? o : null;
  }
  // Via la data davanti: «12.11.2026» non sono le 12 e 11.
  const s = pulito(v).replace(/^\d{1,4}[/.-]\d{1,2}[/.-]\d{1,4}/, " ");
  const m = /(?:^|[\sT])(\d{1,2})[:.](\d{2})(?:[:.]\d{2})?(?:\D|$)/.exec(s);
  return m && +m[1] < 24 && +m[2] < 60 ? `${due(+m[1])}:${m[2]}` : null;
}

/** «1.234,56», «12,30», «12.30». «1.234» non si indovina: può essere mille o uno. */
export function leggiImporto(v: Cella): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? Math.round(v * 100) / 100 : null;
  const s = pulito(v).replace(/€|eur|\s|\u00a0/gi, "").replace(/^\+/, "").replace("−", "-");
  const normale = /^-?\d{1,3}(\.\d{3})*,\d{1,4}$/.test(s) || /^-?\d+(,\d{1,4})?$/.test(s) ? s.replace(/\./g, "").replace(",", ".")
    : /^-?\d+\.(\d{1,2}|\d{4})$/.test(s) ? s : null;
  return normale == null ? null : Math.round(Number(normale) * 100) / 100;
}

export const codice = (v: Cella) => pulito(v).toUpperCase().replace(/[^A-Z0-9]/g, "") || null;

export function leggiRighe(tabella: Cella[][], testata: number, colonne: Colonne): { righe: RigaPedaggio[]; scartate: number[] } {
  const righe: RigaPedaggio[] = [];
  const scartate: number[] = [];
  const uguali = new Map<string, number>();
  const cella = (r: Cella[], c: CampoPedaggio) => (colonne[c] == null ? null : r[colonne[c]!]);
  tabella.slice(testata + 1).forEach((r, i) => {
    if (r.every((v) => !(v instanceof Date) && pulito(v) === "")) return;
    const giorno = leggiGiorno(cella(r, "data"));
    const importo = leggiImporto(cella(r, "importo"));
    if (!giorno || importo == null) { scartate.push(testata + i + 2); return; }
    if (importo === 0) return;
    const ora = leggiOra(cella(r, "ora")) ?? leggiOra(cella(r, "data"));
    const testo = (c: CampoPedaggio) => pulito(cella(r, c)).replace(/\s+/g, " ") || null;
    const base = { giorno, ora, apparato: codice(cella(r, "apparato")), targa: codice(cella(r, "targa")), entrata: testo("entrata"), uscita: testo("uscita"), descrizione: testo("descrizione"), importo };
    const litri = colonne.litri == null ? null : leggiImporto(cella(r, "litri"));
    const km = colonne.km == null ? null : Number(pulito(cella(r, "km")).replace(/[.,]0+$/, "").replace(/\D/g, "")) || null;
    // Due passaggi identici nello stesso file sono due pedaggi; gli stessi due, ricaricati, no.
    const chiave = [giorno, ora, base.apparato, base.targa, base.entrata, base.uscita, base.descrizione, importo.toFixed(2)].map((x) => (x ?? "").toLowerCase()).join("|");
    const volta = (uguali.get(chiave) ?? 0) + 1;
    uguali.set(chiave, volta);
    righe.push({ ...base, ...(litri == null ? {} : { litri }), ...(km == null || km > 2_000_000 ? {} : { km }), impronta: `${chiave}|${volta}` });
  });
  return { righe, scartate };
}

/** Il CSV italiano, con le virgolette e i punti e virgola dentro le celle. */
export function tabellaDaCsv(testo: string): string[][] {
  const s = testo.replace(/^\ufeff/, "");
  const prova = s.split(/\r?\n/).slice(0, 30).join("\n");
  const sep = [";", "\t", ","].sort((a, b) => prova.split(b).length - prova.split(a).length)[0];
  const righe: string[][] = [];
  let riga: string[] = [], cella = "", dentro = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (dentro) {
      if (c === '"' && s[i + 1] === '"') { cella += '"'; i++; } else if (c === '"') dentro = false; else cella += c;
    } else if (c === '"' && !cella) dentro = true;
    else if (c === sep) { riga.push(cella); cella = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      riga.push(cella); righe.push(riga); riga = []; cella = "";
    } else cella += c;
  }
  if (cella || riga.length) righe.push([...riga, cella]);
  return righe;
}

export async function tabellaDaFile(file: File, tipo: TipoMovimento = "pedaggio"): Promise<Cella[][]> {
  if (file.size > 10 * 1024 * 1024) throw new Error("Il file supera i 10 MB.");
  const dati = await file.arrayBuffer();
  const firma = new Uint8Array(dati.slice(0, 4));
  if (firma[0] === 0xd0 && firma[1] === 0xcf) throw new Error("È un Excel vecchio (.xls): aprilo e salvalo come .xlsx o CSV.");
  if (firma[0] === 0x25 && firma[1] === 0x50) throw new Error("È un PDF: scarica i movimenti in CSV o Excel.");
  if (firma[0] !== 0x50 || firma[1] !== 0x4b) {
    let testo: string;
    try { testo = new TextDecoder("utf-8", { fatal: true }).decode(dati); } catch { testo = new TextDecoder("windows-1252").decode(dati); }
    return tabellaDaCsv(testo);
  }
  const ExcelJS = (await import("exceljs")).default;
  const libro = new ExcelJS.Workbook();
  await libro.xlsx.load(dati);
  const fogli = libro.worksheets.map((foglio) => {
    const righe: Cella[][] = [];
    foglio.eachRow({ includeEmpty: true }, (r) => {
      const riga: Cella[] = [];
      r.eachCell({ includeEmpty: true }, (c, n) => {
        const v = c.value;
        riga[n - 1] = v instanceof Date || typeof v === "number" ? v
          : v && typeof v === "object" && "result" in v ? (v.result as Cella) : c.text;
      });
      righe.push(Array.from(riga, (v) => v ?? null));
    });
    return righe;
  });
  // Il foglio dei movimenti è quello con più righe leggibili, non per forza il primo.
  const quante = (f: Cella[][]) => { const t = trovaTestata(f, tipo); return leggiRighe(f, t.riga, t.colonne).righe.length; };
  return fogli.map((f) => ({ f, n: quante(f) })).sort((a, b) => b.n - a.n)[0]?.f ?? [];
}

// ── Associazione ─────────────────────────────────────────────────────────────

export type Certezza = "sicura" | "probabile" | "piu_cantieri" | "senza_prove" | "senza_furgone";
export interface Proposta { certezza: Certezza; order_id: string | null; candidate: string[]; fonti: FonteProva[] }

export function proponi(p: Pick<Pedaggio, "mezzo_id" | "giorno">, prove: Prova[]): Proposta {
  if (!p.mezzo_id) return { certezza: "senza_furgone", order_id: null, candidate: [], fonti: [] };
  const sue = prove.filter((x) => x.mezzo_id === p.mezzo_id && x.giorno === p.giorno);
  // Prima quello che hanno scritto le persone, poi il GPS (si ferma anche dove non si lavora), poi l'assegnazione.
  const scritti = sue.filter((x) => x.fonte !== "assegnazione" && x.fonte !== "gps");
  const fatti = scritti.length ? scritti : sue.filter((x) => x.fonte === "gps");
  const usate = fatti.length ? fatti : sue;
  const candidate = [...new Set(usate.map((x) => x.order_id))];
  const fonti = [...new Set(usate.map((x) => x.fonte))];
  if (!candidate.length) return { certezza: "senza_prove", order_id: null, candidate, fonti };
  if (candidate.length > 1) return { certezza: "piu_cantieri", order_id: null, candidate, fonti };
  return { certezza: fatti.length ? "sicura" : "probabile", order_id: candidate[0], candidate, fonti };
}

const GIORNI_ABITUDINE = 45, VOLTE_ABITUDINE = 3;
/** Andata e ritorno sono la stessa strada. */
const tratta = (p: Pick<Pedaggio, "entrata" | "uscita">) =>
  [p.entrata, p.uscita].map((c) => (c ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()).filter(Boolean).sort().join("|");

/**
 * La strada fatta di solito: gli stessi caselli, in almeno tre giorni recenti, sempre per la stessa commessa.
 * Basta una volta diversa e non si propone niente. Resta un indizio: la conferma una persona.
 */
export function abitudine(giornata: Pedaggio[], storico: Pedaggio[]): string | null {
  const trovate = new Set<string>();
  for (const p of giornata) {
    const strada = tratta(p);
    if (!strada) continue;
    const simili = storico.filter((x) => x.destinazione !== "da_decidere" && tratta(x) === strada
      && Math.abs(Date.parse(x.giorno) - Date.parse(p.giorno)) <= GIORNI_ABITUDINE * 86_400_000);
    const commesse = new Set(simili.map((x) => (x.destinazione === "commessa" ? x.order_id : null)));
    if (commesse.size > 1) return null;
    const [sola] = commesse;
    if (sola && new Set(simili.map((x) => x.giorno)).size >= VOLTE_ABITUDINE) trovate.add(sola);
  }
  return trovate.size === 1 ? [...trovate][0] : null;
}

/** Sabato, domenica o notte senza niente che lo spieghi: da guardare, non per forza sbagliato. */
export function daControllare(p: Pick<Pedaggio, "giorno" | "ora">, certezza: Certezza): boolean {
  if (certezza === "sicura" || certezza === "piu_cantieri") return false;
  const giorno = new Date(`${p.giorno}T12:00:00Z`).getUTCDay();
  return giorno === 0 || giorno === 6 || (!!p.ora && (p.ora < "05:00" || p.ora >= "22:00"));
}

export interface Giornata {
  chiave: string; giorno: string; mezzo_id: string | null; apparato: string | null; targa: string | null;
  pedaggi: Pedaggio[]; totale: number; proposta: Proposta; daControllare: boolean;
  /** La scelta salvata, se è la stessa per tutta la giornata. */
  destinazione: Destinazione | "mista"; order_id: string | null;
}
const euro = (n: number) => Math.round(n * 100) / 100;

/** Un furgone in un giorno si decide una volta sola: è così che lo ricorda chi lo sa. */
export function giornate(pedaggi: Pedaggio[], prove: Prova[], storico: Pedaggio[] = []): Giornata[] {
  const gruppi = new Map<string, Pedaggio[]>();
  for (const p of pedaggi) {
    const chi = p.mezzo_id ?? `?${p.apparato ?? ""}/${p.targa ?? ""}`;
    const chiave = `${p.giorno}|${chi}`;
    gruppi.set(chiave, [...(gruppi.get(chiave) ?? []), p]);
  }
  return [...gruppi].map(([chiave, ps]) => {
    const primo = ps[0];
    let proposta = proponi(primo, prove);
    const solita = proposta.certezza === "senza_prove" ? abitudine(ps, storico) : null;
    if (solita) proposta = { certezza: "probabile", order_id: solita, candidate: [solita], fonti: ["abitudine"] };
    const uguale = ps.every((p) => p.destinazione === primo.destinazione && p.order_id === primo.order_id);
    return {
      chiave, giorno: primo.giorno, mezzo_id: primo.mezzo_id, apparato: primo.apparato, targa: primo.targa, pedaggi: ps,
      totale: euro(ps.reduce((s, p) => s + p.importo, 0)), proposta, daControllare: ps.some((p) => daControllare(p, proposta.certezza)),
      destinazione: uguale ? primo.destinazione : "mista" as const, order_id: uguale ? primo.order_id : null,
    };
  }).sort((a, b) => b.giorno.localeCompare(a.giorno) || a.chiave.localeCompare(b.chiave));
}

export function riepilogo(pedaggi: Pedaggio[]) {
  const commesse = new Map<string, number>();
  let generale = 0, daDecidere = 0;
  for (const p of pedaggi) {
    if (p.destinazione === "commessa" && p.order_id) commesse.set(p.order_id, euro((commesse.get(p.order_id) ?? 0) + p.importo));
    else if (p.destinazione === "generale") generale = euro(generale + p.importo);
    else daDecidere = euro(daDecidere + p.importo);
  }
  return {
    commesse: [...commesse].map(([order_id, importo]) => ({ order_id, importo })).sort((a, b) => b.importo - a.importo),
    generale, daDecidere, totale: euro(pedaggi.reduce((s, p) => s + p.importo, 0)),
  };
}
