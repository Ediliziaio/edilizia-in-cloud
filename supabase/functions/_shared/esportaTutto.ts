// «Tutto, ma proprio tutto»: un passo dell'archivio completo (22/12/2026).
//
// Il limite vero è la CPU: 2 secondi per istanza, e il server può dare alla stessa istanza due
// passi di fila (il primo giro su Demo 2 è morto così, al quarto passo). Superata la metà,
// l'istanza non riceve altro: un passo che ne usa meno di un secondo ci sta sempre.
// Quindi passi piccoli, ma lo stesso zip resta APERTO e cresce per più passi: il caricamento
// a pezzi si riprende, e fra un passo e l'altro si conserva solo la coda non ancora spedita.
//
// Si salva solo dopo aver spedito. Se un passo muore dopo aver spedito e prima di salvare, il
// caricamento è più avanti del salvato: quello zip si rifà da capo, gli altri restano buoni.
// Qui non c'è rete né Deno: le dipendenze arrivano da fuori, così si prova con vitest.
import { BLOCCO_INIZIALE, limiteDopoErrore, prossimoLimite } from "./backupBlocchi.ts";
import { inPezzi, TestoCompresso, unisci, ZipSemplice } from "./zipSemplice.ts";

/** Lavoro per passo, in millisecondi di CPU stimati con i costi qui sotto. */
export const CPU_PER_PASSO = 550;
const CPU_CHIAMATA = 1.5;
const CPU_MB_TESTO = 25;
const CPU_MB_FILE = 6;
export const TEMPO_PER_PASSO_MS = 60_000;
/** Lo storage del progetto rifiuta (413) tutto ciò che supera i 50 MB, qualunque sia il limite del
 * bucket. Restano 8 MB per l'indice dello zip e per l'elenco dei file. */
export const LIMITE_STORAGE = 50 * 1024 * 1024;
export const BYTE_PER_ZIP = 44_000_000;
/** Gli elenchi si pesano solo a pezzo chiuso: un passo può aggiungere fino a 22 MB. */
const BYTE_PER_ZIP_DATI = 25_000_000;
export const FILE_PER_ZIP = 4000;
/** Un file solo più grande di così non sta in uno zip che lo storage accetti. */
export const FILE_TROPPO_GRANDE = 50_000_000;
/** Il caricamento a pezzi dello storage li vuole tutti di 6 MB esatti, tranne l'ultimo. */
export const PEZZO = 6 * 1024 * 1024;
const INSIEME = 6;

interface Punto { tabella: number; dopo: string | null; pezzo: number; righe: number; dopoFile: string | null }
/** Lo zip che sta crescendo. La coda e l'indice stanno in `stato`, un file accanto agli zip. */
interface Aperto { tipo: "dati" | "file"; percorso: string; carico: string; spediti: number; byte: number; quanti: number; stato: string; inizio: Punto }
export interface Lavoro { fase: "dati" | "file" | "fine"; tabella: number; dopo: string | null; pezzo: number; dopoFile: string | null; zipDati: number; zipFile: number; fileFatti: number; giri: number; aperto: Aperto | null }
export const LAVORO_INIZIALE: Lavoro = { fase: "dati", tabella: 0, dopo: null, pezzo: 1, dopoFile: null, zipDati: 0, zipFile: 0, fileFatti: 0, giri: 0, aperto: null };

export interface EsitoElenco { attese: number; righe: number; errore?: string }
export interface Preso {
  presa: string; company_id: string; azienda: string | null; creata_il: string; lavoro: Partial<Lavoro>;
  tabelle: string[]; esiti: Record<string, EsitoElenco>; mancanti: number; file_attesi: number | null;
}
export interface Blocco { testo: string; n: number; finito: boolean; ultimo?: string | null; testa?: string; attese?: number | null }
export interface VoceFile { chiave: string; bucket: string; nome: string; byte: number; commessa: string | null }
export interface Parte { nome: string; percorso: string; byte: number; tipo: "dati" | "file" | "indice"; quanti: number }
export interface Mancante { file: string; motivo: string }

export interface Rete {
  blocco(tabella: string, dopo: string | null, limite: number): Promise<Blocco>;
  contaFile(): Promise<number>;
  elencoFile(dopo: string | null, limite: number): Promise<VoceFile[]>;
  scarica(bucket: string, nome: string): Promise<Uint8Array>;
  /** Caricamento a pezzi: si apre senza sapere la misura, che arriva con l'ultimo pezzo. */
  apriCarico(percorso: string): Promise<string>;
  spedisci(carico: string, da: number, pezzo: Uint8Array, totale: number | null): Promise<void>;
  /** Fin dove è arrivato; null se non c'è più. */
  spediti(carico: string): Promise<number | null>;
  scriviStato(percorso: string, dati: Uint8Array): Promise<void>;
  leggiStato(percorso: string): Promise<Uint8Array>;
  /** false: l'archivio è stato annullato, o lo sta preparando un altro giro. */
  salva(lavoro: Lavoro, parte: Parte | null, tabelle: Record<string, EsitoElenco>, mancanti: Mancante[], finita: boolean): Promise<boolean>;
  adesso(): number;
}

// Il contenitore del file → la cartella in cui una persona lo cercherebbe.
const CARTELLE: Array<[RegExp, string]> = [
  [/^(documenti-fiscali|fatture-|invoices|archivio-sostitutivo|prima-nota|finanziamenti)/, "Fatture e contabilità"],
  [/^(quote-|computi|fv-|sr-|progetti-media|planimetrie|surveys|order-variation)/, "Preventivi, computi e sopralluoghi"],
  [/^(hr-|buste-paga|buoni-pasto|documenti-dipendenti|personnel)/, "Personale"],
  [/^(ddt|goods_|shipments|site_deliveries|supplier)/, "Acquisti e magazzino"],
  [/^(subappaltatori|documenti-sub|contratti-sub|verbali-sal-sub)/, "Subappaltatori"],
  [/^(sicurezza|pos-)/, "Sicurezza"],
  [/^mezzi/, "Mezzi"],
  [/^(foto-cantiere|campo-|rapportini|fascicoli|generale|firme-tecnici|installations|order-|gare)/, "Cantieri"],
  [/-(originals|results)$|^render/, "Render"],
  [/^(marketing|campaign|social|ad-media|whatsapp|branding|company-logos|white-label|company-photo)/, "Marketing e marchio"],
  [/^article/, "Listini e articoli"],
];

const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

/** Dove finisce un file nello zip. L'id dell'azienda è inutile; le altre cartelle restano, così due file non si confondono. */
export function percorsoNelloZip(v: Pick<VoceFile, "bucket" | "nome" | "commessa">, azienda: string): string {
  const pezzi = v.nome.split("/").filter((p, i, tutti) => p !== azienda && !(i === 0 && p === "orders" && tutti.length > 1));
  // Il nome della commessa può contenere una barra: non deve diventare una cartella.
  if (v.commessa) return ["Commesse", v.commessa.replace(/\//g, "-"), v.bucket, ...pezzi.filter((p, i) => i === pezzi.length - 1 || !UUID.test(p))].join("/");
  return [CARTELLE.find(([r]) => r.test(v.bucket))?.[1] ?? "Altri documenti", v.bucket, ...pezzi].join("/");
}

/** Gli elenchi che le persone cercano, col nome che cercherebbero. Gli altri tengono il loro. */
const NOMI: Record<string, string> = {
  documenti_fiscali: "documenti emessi", fatture_ricevute: "fatture ricevute", company_costs: "costi", scadenze: "scadenze",
  suppliers: "fornitori", marketing_contacts: "contatti", marketing_opportunities: "opportunità", profiles: "anagrafiche",
  quotes: "preventivi", quote_items: "righe preventivi", orders: "commesse", order_items: "voci commesse",
  order_installments: "rate commesse", purchase_orders: "ordini acquisto", purchase_order_items: "righe ordini acquisto",
  employees: "dipendenti", hr_profili: "personale", hr_cedolini: "cedolini", campo_rapportini: "rapportini",
  bank_transactions: "movimenti bancari", prima_nota_entries: "prima nota", warehouse_stock: "giacenze",
  warehouse_movements: "movimenti magazzino", tickets: "ticket", tasks: "attività", appointments: "appuntamenti",
  ddt_consegne: "ddt consegna", ddt_ricezione: "ddt ricevuti", article_templates: "articoli", surveys: "sopralluoghi",
  giornale_lavori: "giornale lavori", sal_records: "sal", customer_messages: "messaggi clienti", mezzi: "mezzi",
};
export const nomeElenco = (tabella: string) => NOMI[tabella] ? `${NOMI[tabella]} (${tabella})` : tabella;

const cella = (v: unknown) => {
  const t = String(v ?? "");
  const s = /^[=@\t\r]/.test(t) || /^[+-](?![\d.,\s]+$)/.test(t) ? `'${t}` : t;
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const csvRiga = (riga: unknown[]) => `${riga.map(cella).join(";")}\r\n`;
const csv = (righe: unknown[][]) => "\uFEFF" + righe.map(csvRiga).join("");
const byteDi = (testo: string) => new TextEncoder().encode(testo);
const messaggio = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 200);

async function conRipresa<T>(prova: () => Promise<T>): Promise<T> {
  try { return await prova(); } catch { return await prova(); }
}

/** Quello che un passo ha in mano: lo zip aperto, cosa gli manca, quanto ha già lavorato. */
interface Banco { zip: ZipSemplice; coda: Uint8Array[]; elenco: string; mancanti: Mancante[]; quanti: number; cpu: number }

async function riapri(p: Preso, l: Lavoro, rete: Rete): Promise<Banco> {
  const nuovo = (): Banco => ({ zip: new ZipSemplice(new Date(p.creata_il)), coda: [], elenco: csv([["File nello zip", "Posizione di origine", "Byte"]]), mancanti: [], quanti: 0, cpu: 0 });
  const a = l.aperto;
  if (!a) return nuovo();
  if (await rete.spediti(a.carico) !== a.spediti) {
    // Un passo è morto dopo aver spedito: questo zip si rifà dal suo inizio.
    Object.assign(l, { tabella: a.inizio.tabella, dopo: a.inizio.dopo, pezzo: a.inizio.pezzo, dopoFile: a.inizio.dopoFile, fase: a.tipo, aperto: null });
    const t = p.tabelle[l.tabella];
    if (a.tipo === "dati" && t && p.esiti[t]) p.esiti[t] = { attese: p.esiti[t].attese, righe: a.inizio.righe };
    return nuovo();
  }
  const dati = await rete.leggiStato(a.stato);
  const lungo = new DataView(dati.buffer, dati.byteOffset).getUint32(0, true);
  const testa = JSON.parse(new TextDecoder().decode(dati.subarray(4, 4 + lungo))) as { indice: number; elenco: string; mancanti: Mancante[] };
  const indice = dati.subarray(4 + lungo, 4 + lungo + testa.indice);
  return { zip: new ZipSemplice(new Date(p.creata_il), { byte: a.byte, indice }), coda: [dati.subarray(4 + lungo + testa.indice)], elenco: testa.elenco, mancanti: testa.mancanti, quanti: a.quanti, cpu: 0 };
}

/** Spedisce i pezzi interi. Se `chiudi`, anche l'ultimo; altrimenti la coda resta per il passo dopo. */
async function spedisci(b: Banco, l: Lavoro, tipo: "dati" | "file", inizio: Punto, chiudi: boolean, p: Preso, id: string, rete: Rete): Promise<Parte | null> {
  const n = tipo === "dati" ? l.zipDati + 1 : l.zipFile + 1;
  if (b.zip.voci === 0) return null;
  if (chiudi && tipo === "file") b.zip.aggiungi(`Elenco file ${n}.csv`, byteDi(b.elenco));
  const pezzi = [...b.coda, ...(chiudi ? b.zip.chiudi() : b.zip.ritira())];
  const cartella = `${p.company_id}/${id}`;
  const percorso = l.aperto?.percorso ?? `${cartella}/${tipo}-${String(n).padStart(3, "0")}.zip`;
  const carico = l.aperto?.carico ?? await rete.apriCarico(percorso);
  let spediti = l.aperto?.spediti ?? 0;
  let coda: Uint8Array = new Uint8Array(0);
  for (const pezzo of inPezzi(pezzi, PEZZO)) {
    const ultimo = spediti + pezzo.length === b.zip.byte;
    if (!chiudi && (pezzo.length < PEZZO || ultimo)) { coda = pezzo; break; }
    await rete.spedisci(carico, spediti, pezzo, chiudi && ultimo ? b.zip.byte : null);
    spediti += pezzo.length;
  }
  if (chiudi) {
    if (tipo === "dati") l.zipDati = n; else { l.zipFile = n; l.fileFatti += b.quanti; }
    l.aperto = null;
    return { nome: `${tipo === "dati" ? "Dati" : "File"} ${n}.zip`, percorso, byte: b.zip.byte, tipo, quanti: b.quanti };
  }
  const indice = b.zip.indiceFinora();
  const testa = byteDi(JSON.stringify({ indice: indice.length, elenco: b.elenco, mancanti: b.mancanti }));
  const lungo = new Uint8Array(4);
  new DataView(lungo.buffer).setUint32(0, testa.length, true);
  // Un nome per giro: se questo passo non arriva a salvare, il precedente resta leggibile.
  const stato = `${cartella}/lavoro/${l.giri}.bin`;
  await rete.scriviStato(stato, unisci([lungo, testa, indice, coda]));
  l.aperto = { tipo, percorso, carico, spediti, byte: b.zip.byte, quanti: b.quanti, stato, inizio };
  return null;
}

async function raccogliDati(p: Preso, l: Lavoro, b: Banco, rete: Rete, inizio: number) {
  const esiti: Record<string, EsitoElenco> = {};
  const pieno = () => b.cpu >= CPU_PER_PASSO || b.zip.byte >= BYTE_PER_ZIP_DATI || rete.adesso() - inizio > TEMPO_PER_PASSO_MS;

  while (l.tabella < p.tabelle.length && !pieno()) {
    const tabella = p.tabelle[l.tabella];
    // Da capo si riconta da zero: la tabella può essere già passata in un giro poi rifatto.
    const esito = esiti[tabella] = l.dopo === null ? { attese: 0, righe: 0 } : { ...(p.esiti[tabella] ?? { attese: 0, righe: 0 }) };
    let testo: TestoCompresso | null = null;
    let limite = BLOCCO_INIZIALE;
    let finita = false;
    while (!finita && !pieno()) {
      let blocco: Blocco;
      b.cpu += CPU_CHIAMATA;
      try {
        blocco = await rete.blocco(tabella, l.dopo, limite);
      } catch (e) {
        // Troppo lento o troppo grande: stesso punto, un quarto delle righe.
        const ridotto = limiteDopoErrore(limite);
        if (ridotto !== null) { limite = ridotto; continue; }
        esito.errore = messaggio(e);
        break;
      }
      if (l.dopo === null && typeof blocco.attese === "number") esito.attese = blocco.attese;
      if (blocco.n > 0) {
        if (!testo) { testo = new TestoCompresso(); await testo.scrivi(`\uFEFF${blocco.testa ?? ""}\r\n`); }
        await testo.scrivi(blocco.testo);
        b.cpu += blocco.testo.length / 1e6 * CPU_MB_TESTO;
        esito.righe += blocco.n;
        limite = prossimoLimite(limite, blocco.testo.length);
      }
      if (blocco.finito || !blocco.ultimo) finita = true; else l.dopo = blocco.ultimo;
    }
    if (testo) { b.zip.aggiungi(`Dati/${nomeElenco(tabella)}${l.pezzo > 1 ? ` - ${l.pezzo}` : ""}.csv`, await testo.chiudi()); b.quanti++; }
    if (finita || esito.errore) { l.tabella++; l.dopo = null; l.pezzo = 1; } else if (testo) l.pezzo++;
  }
  return { esiti, finiti: l.tabella >= p.tabelle.length };
}

async function raccogliFile(p: Preso, l: Lavoro, b: Banco, rete: Rete, inizio: number) {
  if (p.file_attesi === null) await rete.contaFile();
  let presi = 0;
  for (;;) {
    const voci = await conRipresa(() => rete.elencoFile(l.dopoFile, 200));
    if (voci.length === 0) return { finiti: true, pieno: false };
    b.cpu += CPU_CHIAMATA * 2;
    for (let i = 0; i < voci.length;) {
      if (b.quanti >= FILE_PER_ZIP) return { finiti: false, pieno: true };
      if (presi > 0 && (b.cpu >= CPU_PER_PASSO || rete.adesso() - inizio > TEMPO_PER_PASSO_MS)) return { finiti: false, pieno: false };
      // Il gruppo che si scarica insieme: pochi file, e mai troppi byte in volo.
      const gruppo: VoceFile[] = [];
      let peso = 0;
      while (i < voci.length && gruppo.length < INSIEME) {
        const v = voci[i];
        const conta = v.byte > FILE_TROPPO_GRANDE ? 0 : v.byte;
        if (b.quanti + gruppo.length > 0 && b.zip.byte + peso + conta > BYTE_PER_ZIP) break;
        if (gruppo.length > 0 && peso + conta > 30_000_000) break;
        gruppo.push(v); peso += conta; i++;
      }
      if (gruppo.length === 0) return { finiti: false, pieno: true };
      const scaricati = await Promise.all(gruppo.map(async (v) => {
        if (v.byte > FILE_TROPPO_GRANDE) return { v, errore: "troppo grande per l'archivio" };
        try { return { v, byte: await conRipresa(() => rete.scarica(v.bucket, v.nome)) }; } catch (e) { return { v, errore: messaggio(e) }; }
      }));
      for (const s of scaricati) {
        if (s.byte) {
          const nome = b.zip.aggiungi(percorsoNelloZip(s.v, p.company_id), s.byte);
          b.elenco += csvRiga([nome, `${s.v.bucket}/${s.v.nome}`, s.byte.length]);
          b.quanti++;
        } else b.mancanti.push({ file: `${s.v.bucket}/${s.v.nome}`, motivo: s.errore ?? "non letto" });
      }
      presi += gruppo.length;
      b.cpu += gruppo.length * CPU_CHIAMATA + peso / 1e6 * CPU_MB_FILE;
      l.dopoFile = gruppo[gruppo.length - 1].chiave;
    }
  }
}

/** Il foglio che chiude l'archivio: cosa c'era, cosa è uscito, cosa manca e cosa non esce mai. */
export function testiFinali(p: Preso, fileAttesi: number, fileFatti: number): { leggimi: string; riepilogo: string; incompleti: number } {
  const righe = Object.entries(p.esiti).filter(([, e]) => e.attese > 0 || e.errore).sort(([a], [b]) => a.localeCompare(b));
  const incompleti = righe.filter(([, e]) => e.errore || e.righe < e.attese);
  const leggimi = [
    `Archivio completo — ${p.azienda ?? "azienda"}`,
    `Preparato il ${new Date(p.creata_il).toLocaleString("it-IT", { timeZone: "Europe/Rome" })}`, "",
    `Elenchi con dati: ${righe.length}. Righe: ${righe.reduce((s, [, e]) => s + e.righe, 0)}.`,
    `File: ${fileFatti} su ${fileAttesi}.`,
    fileFatti < fileAttesi ? "Alcuni file non si sono potuti leggere: l'elenco è nella pagina Esporta i dati." : "",
    incompleti.length > 0
      ? `Elenchi incompleti:\r\n${incompleti.map(([t, e]) => `- ${nomeElenco(t)}: ${e.righe} righe su ${e.attese}`).join("\r\n")}`
      : "Ogni elenco è uscito intero.", "",
    "Dati: un file CSV per elenco, con tutte le colonne. Si apre con Excel.",
    "File: foto, PDF e allegati. Quelli di una commessa stanno in Commesse, sotto il suo codice.",
    "In ogni zip di file c'è l'elenco con la posizione di origine: è la stessa scritta nei CSV.", "",
    "Non ci sono mai: password, chiavi e codici dei link; caselle email personali, chat fra colleghi,",
    "WhatsApp locale e conversazioni private con l'assistente; code e registri tecnici.",
    "Contiene dati personali: conservalo in un posto protetto.", "",
  ].join("\r\n");
  return {
    leggimi, incompleti: incompleti.length,
    riepilogo: csv([["Elenco", "Righe presenti", "Righe esportate", "Problema"], ...righe.map(([t, e]) => [nomeElenco(t), e.attese, e.righe, e.errore ?? (e.righe < e.attese ? "incompleto" : "")])]),
  };
}

/** Un passo. Dice se ce n'è un altro da fare. */
export async function faiUnPasso(p: Preso, id: string, rete: Rete): Promise<"continua" | "finito" | "fermo"> {
  const ora = rete.adesso();
  const l: Lavoro = { ...LAVORO_INIZIALE, ...p.lavoro };
  l.giri++;
  if (l.fase === "fine") {
    // Si contano i file davvero negli zip, non quelli attesi meno gli errori: il primo giro vero ne
    // aveva saltati 27 e il LEGGIMI li dava per usciti tutti.
    const attesi = p.file_attesi ?? 0;
    const spariti = attesi - l.fileFatti - p.mancanti;
    const testi = testiFinali(p, attesi, l.fileFatti);
    const zip = new ZipSemplice(new Date(p.creata_il));
    zip.aggiungi("LEGGIMI.txt", byteDi("\uFEFF" + testi.leggimi));
    zip.aggiungi("Riepilogo elenchi.csv", byteDi(testi.riepilogo));
    const percorso = `${p.company_id}/${id}/indice.zip`;
    await rete.scriviStato(percorso, unisci(zip.chiudi()));
    return await rete.salva(l, { nome: "Leggimi.zip", percorso, byte: zip.byte, tipo: "indice", quanti: 2 }, {},
      spariti > 0 ? [{ file: `${spariti} file`, motivo: "contati all'inizio e non più trovati" }] : [], true) ? "finito" : "fermo";
  }

  const b = await riapri(p, l, rete);
  const fase = l.fase;
  const inizio: Punto = l.aperto?.inizio ?? { tabella: l.tabella, dopo: l.dopo, pezzo: l.pezzo, dopoFile: l.dopoFile, righe: l.dopo === null ? 0 : p.esiti[p.tabelle[l.tabella]]?.righe ?? 0 };
  let esiti: Record<string, EsitoElenco> = {};
  let finiti: boolean, chiudi: boolean;
  if (fase === "dati") {
    ({ esiti, finiti } = await raccogliDati(p, l, b, rete, ora));
    chiudi = finiti || b.zip.byte >= BYTE_PER_ZIP_DATI;
    if (finiti) l.fase = "file";
  } else {
    const f = await raccogliFile(p, l, b, rete, ora);
    finiti = f.finiti;
    chiudi = finiti || f.pieno;
    if (finiti) l.fase = "fine";
  }
  const parte = await spedisci(b, l, fase, inizio, chiudi, p, id, rete);
  // I mancanti si scrivono quando lo zip si chiude: se si rifà, non si contano due volte.
  return await rete.salva(l, parte, esiti, chiudi ? b.mancanti : [], false) ? "continua" : "fermo";
}
