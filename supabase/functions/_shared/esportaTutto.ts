// «Tutto, ma proprio tutto»: un passo dell'archivio completo (22/12/2026).
//
// Un passo prepara UNO zip, lo carica e solo dopo salva dove è arrivato. Se la funzione muore
// a metà, il passo dopo riparte dall'ultimo zip buono: si rifà un pezzo, non si perde niente.
// Qui non c'è rete né Deno: le dipendenze arrivano da fuori, così si prova con vitest.
import { BLOCCO_INIZIALE, limiteDopoErrore, prossimoLimite } from "./backupBlocchi.ts";
import { TestoCompresso, ZipSemplice } from "./zipSemplice.ts";

/** Testo per passo: comprimere è CPU, circa 60 MB al secondo. */
export const TESTO_PER_PASSO = 40_000_000;
export const BYTE_PER_ZIP = 90_000_000;
export const FILE_PER_ZIP = 1500;
/** Un file solo più grande di così non sta nella memoria della funzione. */
export const FILE_TROPPO_GRANDE = 120_000_000;
export const TEMPO_PER_PASSO_MS = 150_000;
const INSIEME = 6;

export interface Lavoro { fase: "dati" | "file" | "fine"; tabella: number; dopo: string | null; pezzo: number; dopoFile: string | null; zipDati: number; zipFile: number }
export const LAVORO_INIZIALE: Lavoro = { fase: "dati", tabella: 0, dopo: null, pezzo: 1, dopoFile: null, zipDati: 0, zipFile: 0 };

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
  carica(percorso: string, pezzi: Uint8Array[], byte: number): Promise<void>;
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
const csv = (righe: unknown[][]) => "\uFEFF" + righe.map((r) => r.map(cella).join(";")).join("\r\n") + "\r\n";
const byteDi = (testo: string) => new TextEncoder().encode(testo);
const messaggio = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 200);

async function conRipresa<T>(prova: () => Promise<T>): Promise<T> {
  try { return await prova(); } catch { return await prova(); }
}

async function passoDati(p: Preso, l: Lavoro, id: string, rete: Rete, inizio: number) {
  const zip = new ZipSemplice(new Date(p.creata_il));
  const esiti: Record<string, EsitoElenco> = {};
  let scritto = 0;
  const pieno = () => scritto >= TESTO_PER_PASSO || rete.adesso() - inizio > TEMPO_PER_PASSO_MS;

  while (l.tabella < p.tabelle.length && !pieno()) {
    const tabella = p.tabelle[l.tabella];
    const esito = esiti[tabella] = { ...(p.esiti[tabella] ?? { attese: 0, righe: 0 }) };
    let testo: TestoCompresso | null = null;
    let limite = BLOCCO_INIZIALE;
    let finita = false;
    while (!finita && !pieno()) {
      let b: Blocco;
      try {
        b = await rete.blocco(tabella, l.dopo, limite);
      } catch (e) {
        // Troppo lento o troppo grande: stesso punto, un quarto delle righe.
        const ridotto = limiteDopoErrore(limite);
        if (ridotto !== null) { limite = ridotto; continue; }
        esito.errore = messaggio(e);
        break;
      }
      if (l.dopo === null && typeof b.attese === "number") esito.attese = b.attese;
      if (b.n > 0) {
        if (!testo) { testo = new TestoCompresso(); await testo.scrivi(`\uFEFF${b.testa ?? ""}\r\n`); }
        await testo.scrivi(b.testo);
        scritto += b.testo.length;
        esito.righe += b.n;
        limite = prossimoLimite(limite, b.testo.length);
      }
      if (b.finito || !b.ultimo) finita = true; else l.dopo = b.ultimo;
    }
    if (testo) zip.aggiungi(`Dati/${nomeElenco(tabella)}${l.pezzo > 1 ? ` - ${l.pezzo}` : ""}.csv`, await testo.chiudi());
    if (finita || esito.errore) { l.tabella++; l.dopo = null; l.pezzo = 1; } else l.pezzo++;
  }
  if (l.tabella >= p.tabelle.length) l.fase = "file";
  let parte: Parte | null = null;
  if (zip.voci > 0) parte = await chiudiECarica(zip, "dati", ++l.zipDati, zip.voci, p, id, rete);
  return { parte, esiti, mancanti: [] as Mancante[] };
}

async function passoFile(p: Preso, l: Lavoro, id: string, rete: Rete, inizio: number) {
  if (p.file_attesi === null) await rete.contaFile();
  const zip = new ZipSemplice(new Date(p.creata_il));
  const mancanti: Mancante[] = [];
  const elenco: unknown[][] = [["File nello zip", "Posizione di origine", "Byte"]];
  let presi = 0;
  let finiti = false;

  scorri: for (;;) {
    const voci = await conRipresa(() => rete.elencoFile(l.dopoFile, 1000));
    if (voci.length === 0) { finiti = true; break; }
    for (let i = 0; i < voci.length;) {
      if (presi >= FILE_PER_ZIP || (presi > 0 && rete.adesso() - inizio > TEMPO_PER_PASSO_MS)) break scorri;
      // Il gruppo che si scarica insieme: pochi file, e mai troppi byte in volo.
      const gruppo: VoceFile[] = [];
      let peso = 0;
      while (i < voci.length && gruppo.length < INSIEME) {
        const v = voci[i];
        const conta = v.byte > FILE_TROPPO_GRANDE ? 0 : v.byte;
        if (presi + gruppo.length > 0 && zip.byte + peso + conta > BYTE_PER_ZIP) break;
        if (gruppo.length > 0 && peso + conta > 30_000_000) break;
        gruppo.push(v); peso += conta; i++;
      }
      if (gruppo.length === 0) break scorri;
      const scaricati = await Promise.all(gruppo.map(async (v) => {
        if (v.byte > FILE_TROPPO_GRANDE) return { v, errore: "troppo grande per l'archivio" };
        try { return { v, byte: await conRipresa(() => rete.scarica(v.bucket, v.nome)) }; } catch (e) { return { v, errore: messaggio(e) }; }
      }));
      for (const s of scaricati) {
        if (s.byte) {
          const nome = zip.aggiungi(percorsoNelloZip(s.v, p.company_id), s.byte);
          elenco.push([nome, `${s.v.bucket}/${s.v.nome}`, s.byte.length]);
        } else mancanti.push({ file: `${s.v.bucket}/${s.v.nome}`, motivo: s.errore ?? "non letto" });
      }
      presi += gruppo.length;
      l.dopoFile = gruppo[gruppo.length - 1].chiave;
    }
  }
  if (finiti) l.fase = "fine";
  let parte: Parte | null = null;
  const quanti = zip.voci;
  if (quanti > 0) {
    l.zipFile++;
    zip.aggiungi(`Elenco file ${l.zipFile}.csv`, byteDi(csv(elenco)));
    parte = await chiudiECarica(zip, "file", l.zipFile, quanti, p, id, rete);
  }
  return { parte, esiti: {}, mancanti };
}

const NOME_ZIP = { dati: "Dati", file: "File", indice: "Leggimi" } as const;

async function chiudiECarica(zip: ZipSemplice, tipo: Parte["tipo"], n: number, quanti: number, p: Preso, id: string, rete: Rete): Promise<Parte> {
  const pezzi = zip.chiudi();
  const nome = tipo === "indice" ? "Leggimi.zip" : `${NOME_ZIP[tipo]} ${n}.zip`;
  const percorso = `${p.company_id}/${id}/${tipo}-${String(n).padStart(3, "0")}.zip`;
  await rete.carica(percorso, pezzi, zip.byte);
  return { nome, percorso, byte: zip.byte, tipo, quanti };
}

/** Il foglio che chiude l'archivio: cosa c'era, cosa è uscito, cosa manca e cosa non esce mai. */
export function testiFinali(p: Preso, fileAttesi: number): { leggimi: string; riepilogo: string; incompleti: number } {
  const righe = Object.entries(p.esiti).filter(([, e]) => e.attese > 0 || e.errore).sort(([a], [b]) => a.localeCompare(b));
  const incompleti = righe.filter(([, e]) => e.errore || e.righe < e.attese);
  const leggimi = [
    `Archivio completo — ${p.azienda ?? "azienda"}`,
    `Preparato il ${new Date(p.creata_il).toLocaleString("it-IT", { timeZone: "Europe/Rome" })}`, "",
    `Elenchi con dati: ${righe.length}. Righe: ${righe.reduce((s, [, e]) => s + e.righe, 0)}.`,
    `File: ${fileAttesi - p.mancanti} su ${fileAttesi}.`,
    p.mancanti > 0 ? "Alcuni file non si sono potuti leggere: l'elenco è nella pagina Esporta i dati." : "",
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
  const inizio = rete.adesso();
  const l: Lavoro = { ...LAVORO_INIZIALE, ...p.lavoro };
  if (l.fase === "fine") {
    const testi = testiFinali(p, p.file_attesi ?? 0);
    const zip = new ZipSemplice(new Date(p.creata_il));
    zip.aggiungi("LEGGIMI.txt", byteDi("\uFEFF" + testi.leggimi));
    zip.aggiungi("Riepilogo elenchi.csv", byteDi(testi.riepilogo));
    const parte = await chiudiECarica(zip, "indice", 1, 2, p, id, rete);
    return await rete.salva(l, parte, {}, [], true) ? "finito" : "fermo";
  }
  const { parte, esiti, mancanti } = l.fase === "dati" ? await passoDati(p, l, id, rete, inizio) : await passoFile(p, l, id, rete, inizio);
  return await rete.salva(l, parte, esiti, mancanti, false) ? "continua" : "fermo";
}
