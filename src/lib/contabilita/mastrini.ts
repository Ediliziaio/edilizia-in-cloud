/**
 * Mastrini e partitari (10/11/2026).
 *
 * Il mastrino di un conto: i suoi movimenti in ordine di data col saldo progressivo.
 * Il partitario: lo stesso conto (clienti, fornitori) diviso per soggetto, perché
 * «Crediti verso clienti» è un conto solo e lo studio chiede «quanto ci deve Rossi».
 * Di chi è ogni riga lo dice il database (`contabilita_partite_soggetti`, dalla partita IVA, dal codice
 * fiscale o dalla scheda del documento), mai la descrizione. I movimenti senza anagrafica restano
 * distinti dai soggetti identificati: due nomi simili non si compensano da soli.
 */
import { htmlDocumentoContabile, type AziendaIntestazione } from "./documentoContabile";
import { periodoInLettere } from "./registroPrimaNota";
import { numeriGiornale, PIEDE_LIBRO, type ContoContabile, type RigaScrittura, type Scrittura } from "./libroGiornale";

const cent = (n: number) => Math.round((Number(n) || 0) * 100);

/** Quello che risponde `contabilita_partite_soggetti` per un esercizio. */
export interface EsitoPartite {
  /** Scrittura → partita: «id:…» identità certa, «nome:…» solo il nome scritto sul documento. */
  scritture: Record<string, string>;
  /** Partita → nome in anagrafica. */
  soggetti: Record<string, string>;
  /** Crediti e debiti portati dagli anni prima, uno per soggetto (dare positivo). Vuoto senza una chiusura. */
  riporto: Array<{ conto_id: string; chiave: string; nome: string | null; saldo: number }>;
}

/** La partita di una riga di cui non si conosce il soggetto: resta per conto suo. */
function chiavePropria(s: Scrittura, riga: number): string {
  if (s.origine_id && s.origine !== "apertura") return "origine:" + s.origine + ":" + s.origine_id;
  return "riga:" + s.id + ":" + riga;
}

const chiavePartita = (s: Scrittura, r: RigaScrittura): string =>
  r.partita ?? (s.soggetto_id ? "id:" + s.soggetto_id : chiavePropria(s, r.riga));

/**
 * Le scritture con il soggetto su ogni riga. In più, l'apertura nata dalla chiusura scrive clienti e fornitori
 * in una riga sola per conto, e il secondo anno non si sapeva più chi deve quanto: qui quella riga diventa una
 * riga per soggetto. Il totale del conto non cambia mai: se i conti non tornano, la differenza resta visibile.
 * Serve ai partitari; giornale, mastrino generale e bilancio usano le scritture come sono.
 */
export function conSoggetti(scritture: readonly Scrittura[], esito: EsitoPartite | null | undefined): Scrittura[] {
  if (!esito) return [...scritture];
  const perId = new Map(scritture.map((s) => [s.id, s]));
  const stornate = new Set(scritture.flatMap((s) => (s.storno_di ? [s.storno_di] : [])));
  const riporto = new Map<string, EsitoPartite["riporto"]>();
  for (const x of esito.riporto ?? []) riporto.set(x.conto_id, [...(riporto.get(x.conto_id) ?? []), x]);
  return scritture.map((s) => {
    const righe = s.contabilita_righe ?? [];
    if (riporto.size > 0 && s.origine === "apertura" && !s.storno_di && !s.stornata && !stornate.has(s.id)) {
      return { ...s, contabilita_righe: aperturaPerSoggetto(s, righe, riporto, esito.soggetti ?? {}) };
    }
    const chiave = esito.scritture?.[s.id] ?? (s.storno_di ? esito.scritture?.[s.storno_di] : undefined);
    if (chiave) {
      const nome = esito.soggetti?.[chiave] ?? null;
      return { ...s, contabilita_righe: righe.map((r) => ({ ...r, partita: chiave, partita_nome: nome })) };
    }
    // Uno storno chiude la partita di quello che storna, anche quando non si sa di chi è.
    const originale = s.storno_di ? perId.get(s.storno_di) : undefined;
    if (!originale) return s;
    return { ...s, contabilita_righe: righe.map((r) => ({ ...r, partita: chiavePartita(originale, { ...r, partita: null }) })) };
  });
}

function aperturaPerSoggetto(
  s: Scrittura, righe: readonly RigaScrittura[], riporto: ReadonlyMap<string, EsitoPartite["riporto"]>, soggetti: Record<string, string>,
): RigaScrittura[] {
  let n = righe.reduce((m, r) => Math.max(m, r.riga), 0);
  const nuove: RigaScrittura[] = righe.filter((r) => !riporto.has(r.conto_id));
  const riga = (conto_id: string, saldo: number, descrizione: string | null, partita: string, nome: string | null): RigaScrittura => ({
    riga: ++n, conto_id, dare: Math.max(saldo, 0) / 100, avere: Math.max(-saldo, 0) / 100, descrizione, partita, partita_nome: nome,
  });
  for (const [conto_id, voci] of riporto) {
    const scritte = righe.filter((r) => r.conto_id === conto_id);
    let resto = scritte.reduce((t, r) => t + cent(r.dare) - cent(r.avere), 0);
    for (const v of voci) {
      const nome = soggetti[v.chiave] ?? v.nome;
      resto -= cent(v.saldo);
      nuove.push(riga(conto_id, cent(v.saldo), nome, v.chiave, nome));
    }
    if (resto !== 0) nuove.push(riga(conto_id, resto, scritte[0]?.descrizione ?? s.descrizione, "riga:" + s.id + ":" + (scritte[0]?.riga ?? 0), null));
  }
  return nuove;
}

export interface MovimentoMastrino {
  scritturaId: string;
  data: string;
  numero: string;
  causale: string;
  descrizione: string;
  dare: number;
  avere: number;
  /** Saldo progressivo dare − avere dopo questo movimento. */
  saldo: number;
}

const ordina = (scritture: readonly Scrittura[]) =>
  [...scritture].sort((a, b) =>
    a.data_registrazione.localeCompare(b.data_registrazione) || a.esercizio - b.esercizio || a.numero - b.numero);

/** I movimenti di un conto (di un solo soggetto, se indicato) con il saldo progressivo. */
export function mastrino(scritture: readonly Scrittura[], contoId: string, soggetto?: string, numeri?: ReadonlyMap<string, number>) {
  const movimenti: MovimentoMastrino[] = [];
  let dare = 0;
  let avere = 0;
  // Lo stesso numero della lista e del libro giornale (ordine di data), non quello d'inserimento.
  const giornale = numeri ?? numeriGiornale(scritture);
  for (const s of ordina(scritture)) {
    for (const r of [...(s.contabilita_righe ?? [])].sort((a, b) => a.riga - b.riga)) {
      if (r.conto_id !== contoId) continue;
      const descrizione = r.descrizione ?? s.descrizione ?? "";
      if (soggetto !== undefined && chiavePartita(s, r) !== soggetto) continue;
      dare += cent(r.dare);
      avere += cent(r.avere);
      movimenti.push({
        scritturaId: s.id,
        data: s.data_registrazione,
        numero: `${giornale.get(s.id) ?? s.numero}/${s.esercizio}`,
        causale: [s.causale, s.documento_numero ? `doc. ${s.documento_numero}` : ""].filter(Boolean).join(" · "),
        descrizione,
        dare: cent(r.dare) / 100,
        avere: cent(r.avere) / 100,
        saldo: (dare - avere) / 100,
      });
    }
  }
  return { movimenti, dare: dare / 100, avere: avere / 100, saldo: (dare - avere) / 100 };
}

/**
 * Il nome del soggetto, uguale per le righe della stessa controparte: maiuscole, spazi
 * singoli, senza il «Pagamento …»/«Incasso …» che la prima nota mette davanti al nome.
 */
export function chiaveSoggetto(descrizione: string | null | undefined): string {
  let t = (descrizione ?? "").replace(/\s+/g, " ").trim();
  // Le diciture della banca e della prima nota che precedono il nome: «BONIFICO A DEBITO a favore di»,
  // «PAGAMENTO EFFETTO SU FT 450000817», «Incasso da»… Si tolgono finché ce ne sono.
  const PREFISSI = /^\s*(pagamento effetto( su (ft|fattura)\.?\s*(n\.?\s*)?\d+\S*)?|bonifico( a)?( (credito|debito))?( a favore di| da| a)?|pagamento|incasso|saldo|acconto|credito|debito( a favore di)?|a favore di|da|a|fattura)\b[\s.:,-]*/i;
  for (let i = 0; i < 6 && PREFISSI.test(t); i++) t = t.replace(PREFISSI, "");
  // Il riferimento al documento in coda («… ft. n. 13 del …», «sal 1», «acc.») non fa parte del nome.
  t = t.replace(/\s+(ft|fatt|fattura|sal|acc|acconto|saldo|rif)\b.*$/i, "");
  return nomeSoggetto(t);
}

/** Un nome preso dall'anagrafica: solo forma societaria e maiuscole. «Credito Emiliano» non è una dicitura da togliere. */
function nomeSoggetto(nome: string): string {
  // «S.R.L.», «s r l», «srl» sono la stessa ditta.
  const FORME: [RegExp, string][] = [[/\bs\.?\s?r\.?\s?l\.?(?=\s|$)/gi, "SRL"], [/\bs\.?\s?p\.?\s?a\.?(?=\s|$)/gi, "SPA"], [/\bs\.?\s?n\.?\s?c\.?(?=\s|$)/gi, "SNC"], [/\bs\.?\s?a\.?\s?s\.?(?=\s|$)/gi, "SAS"]];
  let t = nome.replace(/\s+/g, " ").trim();
  for (const [re, forma] of FORME) t = t.replace(re, forma);
  return t.replace(/[.,;:]+/g, " ").replace(/\s+/g, " ").trim().toUpperCase() || "SENZA NOME";
}

export interface Partita {
  chiave: string;
  identificata: boolean;
  soggetto: string;
  dare: number;
  avere: number;
  saldo: number;
  movimenti: number;
  ultimo: string;
}

/** Il conto diviso per soggetto: dal saldo più grande (in valore assoluto) al più piccolo. */
export function partitario(scritture: readonly Scrittura[], contoId: string): Partita[] {
  const perSoggetto = new Map<string, { nome: string; identificata: boolean; dare: number; avere: number; movimenti: number; ultimo: string }>();
  for (const s of scritture) {
    for (const r of s.contabilita_righe ?? []) {
      if (r.conto_id !== contoId) continue;
      const k = chiavePartita(s, r);
      // Il nome dell'anagrafica quando c'è. Senza, quello che si legge nella riga («testo:…» compreso).
      const nome = r.partita_nome && !k.startsWith("testo:") ? nomeSoggetto(r.partita_nome) : chiaveSoggetto(r.partita_nome ?? r.descrizione ?? s.descrizione);
      const p = perSoggetto.get(k) ?? { nome, identificata: k.startsWith("id:"), dare: 0, avere: 0, movimenti: 0, ultimo: "" };
      p.dare += cent(r.dare);
      p.avere += cent(r.avere);
      p.movimenti += 1;
      if (s.data_registrazione > p.ultimo) p.ultimo = s.data_registrazione;
      perSoggetto.set(k, p);
    }
  }
  const nomi = new Map<string,number>();
  for (const p of perSoggetto.values()) nomi.set(p.nome,(nomi.get(p.nome) ?? 0)+1);
  return [...perSoggetto.entries()]
    .map(([chiave, p]) => ({
      chiave, identificata:p.identificata,
      soggetto: (nomi.get(p.nome) ?? 0)>1 ? p.nome+" · "+chiave.slice(-8) : p.nome, dare: p.dare / 100, avere: p.avere / 100, saldo: (p.dare - p.avere) / 100, movimenti: p.movimenti, ultimo: p.ultimo,
    }))
    .sort((a, b) => Math.abs(b.saldo) - Math.abs(a.saldo) || a.soggetto.localeCompare(b.soggetto));
}

/** I conti dove ha senso il partitario: clienti e fornitori (per ruolo o per descrizione). */
export function contoAPartite(c: Pick<ContoContabile, "codice" | "descrizione" | "codice_standard">): boolean {
  const ruolo = c.codice_standard ?? c.codice;
  return ruolo === "05.01" || ruolo === "13.04" || /\b(clienti|fornitori)\b/i.test(c.descrizione);
}

const euro = (n: number | null): string =>
  n === null ? "" : new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", useGrouping: "always" }).format(n);
const dataIT = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");
const saldoInLettere = (n: number) => (n === 0 ? euro(0) : `${euro(Math.abs(n))} ${n > 0 ? "dare" : "avere"}`);

/** Il foglio A4 del mastrino (o della scheda di un soggetto). */
export function htmlMastrino(d: {
  azienda: AziendaIntestazione;
  scritture: readonly Scrittura[];
  /** Numeri del libro giornale calcolati su tutte le scritture (se la vista ne nasconde alcune). */
  numeri?: ReadonlyMap<string, number>;
  conto: ContoContabile;
  soggetto?: string;
  chiaveSoggetto?: string;
  dal: string;
  al: string;
}): string {
  const m = mastrino(d.scritture, d.conto.id, d.chiaveSoggetto ?? d.soggetto, d.numeri);
  return htmlDocumentoContabile<MovimentoMastrino>({
    titolo: d.soggetto ? `Scheda ${d.soggetto}` : `Mastrino ${d.conto.codice}`,
    periodo: periodoInLettere(d.dal, d.al),
    sottotitolo: `${d.conto.codice} ${d.conto.descrizione}${d.soggetto ? ` · ${d.soggetto}` : ""}: movimenti in ordine di data con il saldo progressivo.`,
    azienda: d.azienda,
    piede: PIEDE_LIBRO,
    riepilogo: [
      { etichetta: "Movimenti", valore: String(m.movimenti.length) },
      { etichetta: "Totale dare", valore: euro(m.dare) },
      { etichetta: "Totale avere", valore: euro(m.avere) },
      { etichetta: "Saldo", valore: saldoInLettere(m.saldo) },
    ],
    colonne: [
      { intestazione: "Data", valore: (x) => dataIT(x.data), compatta: true, larghezza: "9%" },
      { intestazione: "N.", valore: (x) => x.numero, compatta: true, larghezza: "8%" },
      { intestazione: "Causale", valore: (x) => x.causale, larghezza: "24%" },
      { intestazione: "Descrizione", valore: (x) => x.descrizione, larghezza: "23%" },
      { intestazione: "Dare", valore: (x) => (x.dare ? euro(x.dare) : ""), allinea: "destra", compatta: true, larghezza: "12%" },
      { intestazione: "Avere", valore: (x) => (x.avere ? euro(x.avere) : ""), allinea: "destra", compatta: true, larghezza: "12%" },
      { intestazione: "Saldo", valore: (x) => saldoInLettere(x.saldo), allinea: "destra", compatta: true, larghezza: "12%" },
    ],
    righe: m.movimenti,
    totali: [
      { etichetta: "Totale dare", valore: euro(m.dare) },
      { etichetta: "Totale avere", valore: euro(m.avere) },
      { etichetta: "Saldo", valore: saldoInLettere(m.saldo), forte: true },
    ],
    vuoto: "Nessun movimento in questo periodo.",
  });
}
