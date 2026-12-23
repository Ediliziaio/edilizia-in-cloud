/**
 * Bilancio di verifica e bilancio in forma CEE dalle scritture (10/11/2026).
 *
 * Tutto discende dalla partita doppia: i saldi dei conti, e dai saldi le voci
 * dello stato patrimoniale (art. 2424 c.c.) e del conto economico (art. 2425)
 * secondo la voce CEE scritta su ogni conto. L'utile dell'esercizio non è un
 * conto movimentato a mano: è la differenza fra ricavi e costi, e va nel
 * passivo alla voce A.IX finché non si registra la chiusura.
 *
 * Schema abbreviato: le voci sono quelle del piano dei conti standard; un conto
 * senza voce CEE finisce in «Voce non indicata», visibile, non nascosto.
 */
import { htmlDocumentoContabile, type AziendaIntestazione } from "./documentoContabile";
import type { ContoContabile, Scrittura } from "./libroGiornale";

const cent = (n: number) => Math.round(n * 100);

export interface SaldoConto {
  conto: ContoContabile;
  dare: number;
  avere: number;
  /** Dare meno avere. */
  saldo: number;
}

export function saldiPerConto(scritture: readonly Scrittura[], conti: readonly ContoContabile[], finoAl?: string): SaldoConto[] {
  const tot = new Map<string, { d: number; a: number }>();
  // L'epilogo di chiusura azzera costi e ricavi sull'utile: il bilancio dell'anno si legge senza,
  // e senza i suoi storni (riapertura).
  const chiusure = new Set(scritture.filter((s) => s.origine === "chiusura").map((s) => s.id));
  for (const s of scritture) {
    if (finoAl && s.data_registrazione > finoAl) continue;
    if (chiusure.has(s.id) || (s.storno_di && chiusure.has(s.storno_di))) continue;
    for (const r of s.contabilita_righe ?? []) {
      const t = tot.get(r.conto_id) ?? { d: 0, a: 0 };
      t.d += cent(Number(r.dare) || 0);
      t.a += cent(Number(r.avere) || 0);
      tot.set(r.conto_id, t);
    }
  }
  return conti
    .filter((c) => tot.has(c.id))
    .map((c) => {
      const t = tot.get(c.id)!;
      return { conto: c, dare: t.d / 100, avere: t.a / 100, saldo: (t.d - t.a) / 100 };
    })
    .sort((a, b) => a.conto.codice.localeCompare(b.conto.codice, "it", { numeric: true }));
}

export interface BilancioVerifica {
  righe: SaldoConto[];
  totaleDare: number;
  totaleAvere: number;
  saldiDare: number;
  saldiAvere: number;
  quadra: boolean;
}

export function bilancioDiVerifica(saldi: readonly SaldoConto[]): BilancioVerifica {
  const somma = (f: (s: SaldoConto) => number) => saldi.reduce((t, s) => t + cent(f(s)), 0) / 100;
  const totaleDare = somma((s) => s.dare);
  const totaleAvere = somma((s) => s.avere);
  const saldiDare = somma((s) => Math.max(0, s.saldo));
  const saldiAvere = somma((s) => Math.max(0, -s.saldo));
  return { righe: [...saldi], totaleDare, totaleAvere, saldiDare, saldiAvere, quadra: cent(totaleDare) === cent(totaleAvere) };
}

/** Le voci nell'ordine del codice civile, con la loro intestazione. */
const VOCI_SPA: Array<[string, string]> = [
  ["A", "A) Crediti verso soci per versamenti ancora dovuti"],
  ["B.I", "B.I - Immobilizzazioni immateriali"], ["B.I.1", "1) costi di impianto e di ampliamento"], ["B.I.3", "3) diritti di brevetto e di utilizzazione delle opere dell'ingegno"], ["B.I.7", "7) altre"],
  ["B.II", "B.II - Immobilizzazioni materiali"], ["B.II.1", "1) terreni e fabbricati"], ["B.II.2", "2) impianti e macchinario"],
  ["B.II.3", "3) attrezzature industriali e commerciali"], ["B.II.4", "4) altri beni"],
  ["B.III", "B.III - Immobilizzazioni finanziarie"], ["B.III.1", "1) partecipazioni"],
  ["C.I", "C.I - Rimanenze"], ["C.I.1", "1) materie prime, sussidiarie e di consumo"], ["C.I.3", "3) lavori in corso su ordinazione"], ["C.I.4", "4) prodotti finiti e merci"],
  ["C.II", "C.II - Crediti"], ["C.II.1", "1) verso clienti"], ["C.II.5-bis", "5-bis) crediti tributari"], ["C.II.5-ter", "5-ter) imposte anticipate"], ["C.II.5-quater", "5-quater) verso altri"],
  ["C.IV", "C.IV - Disponibilità liquide"], ["C.IV.1", "1) depositi bancari e postali"], ["C.IV.3", "3) danaro e valori in cassa"],
  ["D", "D) Ratei e risconti"],
];
const VOCI_SPP: Array<[string, string]> = [
  ["A", "A) Patrimonio netto"], ["A.I", "I - Capitale"], ["A.IV", "IV - Riserva legale"], ["A.VI", "VI - Altre riserve"],
  ["A.VIII", "VIII - Utili (perdite) portati a nuovo"], ["A.IX", "IX - Utile (perdita) dell'esercizio"],
  ["B", "B) Fondi per rischi e oneri"], ["B.1", "1) per trattamento di quiescenza e obblighi simili"], ["B.4", "4) altri"],
  ["C", "C) Trattamento di fine rapporto di lavoro subordinato"],
  ["D", "D) Debiti"], ["D.3", "3) debiti verso soci per finanziamenti"], ["D.4", "4) debiti verso banche"], ["D.5", "5) debiti verso altri finanziatori"], ["D.6", "6) acconti"], ["D.7", "7) debiti verso fornitori"], ["D.10", "10) debiti verso imprese collegate"],
  ["D.12", "12) debiti tributari"], ["D.13", "13) debiti verso istituti di previdenza e di sicurezza sociale"], ["D.14", "14) altri debiti"],
  ["E", "E) Ratei e risconti"],
];
const VOCI_CE: Array<[string, string]> = [
  ["A", "A) Valore della produzione"], ["A.1", "1) ricavi delle vendite e delle prestazioni"], ["A.2", "2) variazioni delle rimanenze di prodotti in corso di lavorazione, semilavorati e finiti"],
  ["A.3", "3) variazioni dei lavori in corso su ordinazione"], ["A.5", "5) altri ricavi e proventi"],
  ["B", "B) Costi della produzione"], ["B.6", "6) per materie prime, sussidiarie, di consumo e di merci"], ["B.7", "7) per servizi"],
  ["B.8", "8) per godimento di beni di terzi"], ["B.9.a", "9.a) salari e stipendi"], ["B.9.b", "9.b) oneri sociali"],
  ["B.9.c", "9.c) trattamento di fine rapporto"], ["B.9.d", "9.d) trattamento di quiescenza e simili"], ["B.9.e", "9.e) altri costi del personale"], ["B.10.a", "10.a) ammortamento delle immobilizzazioni immateriali"],
  ["B.10.b", "10.b) ammortamento delle immobilizzazioni materiali"], ["B.10.c", "10.c) altre svalutazioni delle immobilizzazioni"],
  ["B.10.d", "10.d) svalutazioni dei crediti dell’attivo circolante e delle disponibilità liquide"], ["B.11", "11) variazioni delle rimanenze di materie prime"],
  ["B.12", "12) accantonamenti per rischi"], ["B.13", "13) altri accantonamenti"],
  ["B.14", "14) oneri diversi di gestione"],
  ["C", "C) Proventi e oneri finanziari"], ["C.16", "16) altri proventi finanziari"], ["C.17", "17) interessi e altri oneri finanziari"],
  ["20", "20) Imposte sul reddito dell'esercizio"],
];

export interface RigaCee {
  codice: string;
  etichetta: string;
  valore: number;
  livello: "sezione" | "voce" | "totale";
}

/**
 * La sezione del bilancio in cui va il conto: quella scritta, altrimenti quella
 * che discende dalla natura. Un conto senza sezione non sparisce dal bilancio.
 */
const sezioneDi = (c: ContoContabile): "SPA" | "SPP" | "CE" =>
  c.sezione_cee ?? (c.natura === "attivo" ? "SPA" : c.natura === "passivo" ? "SPP" : "CE");

/**
 * Dove si legge un saldo di segno contrario. I compensi fra partite sono vietati (art. 2423-ter c.c.): il
 * conto in rosso è un debito verso la banca, non una disponibilità col meno; il fornitore pagato due volte è
 * un credito. Restano dove sono i fondi ammortamento (riducono il loro bene), il netto (una perdita sta nel
 * netto) e la cassa: contanti sotto zero sono un errore da vedere, non un debito.
 */
const VOCE_SE_CONTRARIO: Record<"SPA" | "SPP", Record<string, string>> = {
  SPA: { "C.IV": "D.4", "C.IV.1": "D.4", "C.II": "D.14", "C.II.1": "D.6", "C.II.5-bis": "D.12", "C.II.5-ter": "D.12", "C.II.5-quater": "D.14" },
  SPP: { D: "C.II.5-quater", "D.3": "C.II.5-quater", "D.4": "C.IV.1", "D.5": "C.II.5-quater", "D.6": "C.II.1", "D.7": "C.II.5-quater", "D.10": "C.II.5-quater",
    "D.12": "C.II.5-bis", "D.13": "C.II.5-quater", "D.14": "C.II.5-quater" },
};

/** Sezione e voce in cui si legge il saldo; `contrario` se è passato dall'altra parte. */
function collocazione(s: SaldoConto): { sezione: "SPA" | "SPP" | "CE"; voce: string; contrario: boolean } {
  const sezione = sezioneDi(s.conto);
  const voce = s.conto.voce_cee?.trim() || "?";
  const alRovescio = sezione === "SPA" ? s.saldo < 0 : sezione === "SPP" && s.saldo > 0;
  let altra = alRovescio && sezione !== "CE" ? VOCE_SE_CONTRARIO[sezione][voce] : undefined;
  // Un finanziamento restituito più di quanto risulta è un credito, non denaro in banca.
  if (altra === "C.IV.1" && (s.conto.codice_standard ?? s.conto.codice) === "13.02") altra = "C.II.5-quater";
  return altra ? { sezione: sezione === "SPA" ? "SPP" : "SPA", voce: altra, contrario: true } : { sezione, voce, contrario: false };
}

function vociDi(saldi: readonly SaldoConto[], sezione: "SPA" | "SPP" | "CE", schema: Array<[string, string]>) {
  const perVoce = new Map<string, number>();
  const contiPerVoce = new Map<string, string[]>();
  for (const s of saldi) {
    const dove = collocazione(s);
    if (dove.sezione !== sezione) continue;
    const v = dove.voce;
    if (cent(s.saldo) !== 0) contiPerVoce.set(v, [...(contiPerVoce.get(v) ?? []), `${s.conto.codice} ${s.conto.descrizione}`.trim()]);
    // Il segno lo decide la sezione, non la natura: nell'attivo il saldo dare,
    // nel passivo il saldo avere (un fondo ammortamento nell'attivo riduce la
    // sua voce); nel conto economico i ricavi (A, C.16) in avere, i costi in dare.
    const valore = sezione === "SPA" ? s.saldo
      : sezione === "SPP" ? -s.saldo
      : (v.startsWith("A") || v === "C.16" ? -s.saldo : s.saldo);
    perVoce.set(v, (perVoce.get(v) ?? 0) + cent(valore));
  }
  const conosciute = new Set(schema.map(([c]) => c));
  // Si dice QUALI conti mancano di voce, non solo «?»: è il conto che si corregge nel piano.
  // Lo stesso per una voce generica («D» debiti): l'importo è nel totale, ma nessuna riga lo spiega.
  const sconosciute = [...perVoce.keys()].filter((v) => (!conosciute.has(v) || generica(schema, v)) && perVoce.get(v) !== 0)
    .map((v) => { const conti = contiPerVoce.get(v) ?? []; return `${v === "?" ? "senza voce" : `voce ${v}${generica(schema, v) ? " senza dettaglio" : ""}`}${conti.length ? ` (${conti.join("; ")})` : ""}`; });
  return { perVoce, sconosciute };
}

/** Una voce che nello schema è divisa in altre: da sola non dice cosa contiene. */
const generica = (schema: Array<[string, string]>, voce: string) => schema.some(([c]) => c.startsWith(`${voce}.`));

/**
 * Le voci fra cui scegliere per un conto nuovo sotto un mastro: quelle in cui si divide la voce del mastro.
 * Vuoto se il mastro ha già una voce precisa.
 */
export function vociDiDettaglio(sezione: "SPA" | "SPP" | "CE", voce: string | null | undefined): Array<{ codice: string; etichetta: string }> {
  const v = voce?.trim();
  if (!v) return [];
  const schema = sezione === "SPA" ? VOCI_SPA : sezione === "SPP" ? VOCI_SPP : VOCI_CE;
  return schema.filter(([c]) => c.startsWith(`${v}.`)).map(([codice, etichetta]) => ({ codice, etichetta }));
}

/**
 * La voce di bilancio che di solito spetta a un conto con questo nome: vale la prima riga della tabella che sta
 * fra le voci possibili e somiglia al nome. In fondo, per ogni gruppo, la voce neutra («altri debiti»).
 */
const VOCE_DAL_NOME: Array<[string, RegExp]> = [
  // Debiti
  ["D.3", /soci\b.*finanziament|finanziament.*soci\b/], ["D.4", /mutu|finanziament|banc|\bfid[oi]\b|scopert|carta di credito/], ["D.13", /inps|inail|cassa edile|contribut|previdenz|pension/],
  ["D.12", /\biva\b|erario|irpef|\bires\b|\birap\b|addizional|tribut|impost|\bimu\b|rottamaz|cartell|ritenut(?!.*garanzia)/],
  ["D.7", /fornitor|subappalt|fattur|garanzia/], ["D.6", /client|accont|caparr/], ["D.14", /./],
  // Crediti
  ["C.II.1", /client|fattur|garanzia/], ["C.II.5-bis", /\biva\b|erario|irpef|\bires\b|\birap\b|impost|tribut|bonus|transizione|ritenut/], ["C.II.5-quater", /./],
  // Costi
  ["B.9.c", /\btfr\b|fine rapporto/], ["B.9.a", /salar|stipend|straordinari|mensilit|\bferie\b|premi di produzione/], ["B.9.b", /contribut(?!.*compensi)|\binps\b|\binail\b|oneri social/],
  ["B.9.d", /quiescenza|pension/], ["B.9.e", /costi del personale/], ["B.10.d", /svalutazion.*credit/], ["B.10.c", /svalutazion/],
  ["B.10.a", /ammortament.*immaterial/], ["B.10.b", /ammortament/], ["B.12", /accantonament.*risch/], ["B.13", /accantonament/], ["B.11", /variazion.*rimanenz/],
  ["B.14", /oneri diversi|tass[ae]|\bimpost|\bimu\b|\btari\b|\bbollo\b|mult[ae]|sanzion|diritti cameral|quote associat|arrotondament|perdite/],
  ["B.7", /serviz|consulenz|manutenzion.*(ordinari|ripar)|con operatore|montaggio|trasport/],
  ["B.8", /affitt|nolegg|\bnol[oi]\b|leasing|locazion|godimento/],
  ["B.6", /material|carburant|ferro|acciai|cement|calcestruzz|malt[ae]|legn|laterizi|piastrell|inerti|isolant|pittur|vernic|imball|ricamb|cancelleri|abbigliament|consumo/], ["B.7", /./],
  // Proventi e oneri finanziari, ricavi
  ["C.16", /attiv|provent|dividend/], ["C.17", /./], ["A.3", /variazion/], ["A.1", /ricav.*(vendit|lavor|prestaz)|vendit|prestaz/], ["A.5", /./],
  // Immobilizzazioni, rimanenze, disponibilità, netto, fondi
  ["B.II.1", /terren|fabbricat|capannon|immobil/], ["B.II.2", /impiant|macchinari|escavator|\bgru\b/], ["B.II.3", /attrezzat|pontegg/], ["B.II.4", /./],
  ["B.I.3", /software|licenz|brevett/], ["B.I.7", /./], ["B.III.1", /./], ["C.I.3", /lavori in corso/], ["C.I.1", /./], ["C.IV.3", /cassa|contant/], ["C.IV.1", /./],
  ["A.I", /capital/], ["A.IV", /legale/], ["A.VIII", /portat/], ["A.IX", /esercizio/], ["A.VI", /./], ["B.1", /quiescenza|pension/], ["B.4", /./],
];
export const voceDalNome = (nome: string, possibili: readonly string[]): string | undefined =>
  VOCE_DAL_NOME.find(([voce, parole]) => possibili.includes(voce) && parole.test(nome.toLowerCase()))?.[0];

/** Le righe della sezione: ogni macrovoce col suo totale, poi le voci che hanno un importo. */
function righeSezione(perVoce: Map<string, number>, schema: Array<[string, string]>, radici: string[]): RigaCee[] {
  const out: RigaCee[] = [];
  for (const radice of radici) {
    const figlie = schema.filter(([c]) => c === radice || c.startsWith(`${radice}.`));
    const totale = figlie.reduce((t, [c]) => t + (perVoce.get(c) ?? 0), 0);
    const intestazione = schema.find(([c]) => c === radice);
    out.push({ codice: radice, etichetta: intestazione?.[1] ?? radice, valore: totale / 100, livello: "sezione" });
    for (const [c, e] of figlie) {
      const v = perVoce.get(c);
      if (!v || (c === radice && !generica(schema, radice))) continue;
      out.push({ codice: c, etichetta: c === radice ? "senza voce di dettaglio" : e, valore: v / 100, livello: "voce" });
    }
  }
  return out;
}

export interface BilancioCee {
  attivo: RigaCee[];
  passivo: RigaCee[];
  contoEconomico: RigaCee[];
  totaleAttivo: number;
  totalePassivo: number;
  utile: number;
  /** Conti con una voce CEE che lo schema non conosce: da sistemare nel piano dei conti. */
  vociNonIndicate: string[];
}

export function bilancioCee(saldi: readonly SaldoConto[]): BilancioCee {
  const a = vociDi(saldi, "SPA", VOCI_SPA);
  const p = vociDi(saldi, "SPP", VOCI_SPP);
  const ce = vociDi(saldi, "CE", VOCI_CE);
  // Solo le voci dello schema, come le righe che si vedono: i totali tornano con le righe.
  const noteCe = new Set(VOCI_CE.map(([c]) => c));
  const tot = (m: Map<string, number>, pref: string[]) => [...m.entries()].filter(([k]) => noteCe.has(k) && pref.some((x) => k === x || k.startsWith(`${x}.`))).reduce((t, [, v]) => t + v, 0);

  const valoreProduzione = tot(ce.perVoce, ["A"]);
  const costiProduzione = tot(ce.perVoce, ["B"]);
  const proventi = ce.perVoce.get("C.16") ?? 0;
  const oneri = ce.perVoce.get("C.17") ?? 0;
  const imposte = ce.perVoce.get("20") ?? 0;
  // L'utile è ricavi meno costi su TUTTI i conti economici, anche quelli senza
  // voce o con una voce che lo schema non conosce: altrimenti il loro importo
  // resterebbe fuori dal netto e attivo e passivo non si pareggerebbero.
  const utile = -saldi.filter((s) => sezioneDi(s.conto) === "CE").reduce((t, s) => t + cent(s.saldo), 0);
  const altreVoci = utile + imposte - (valoreProduzione - costiProduzione + proventi - oneri);
  const primaImposte = valoreProduzione - costiProduzione + proventi - oneri + altreVoci;

  // L'utile entra nel passivo, alla A.IX, sommato a quello eventualmente già girato.
  p.perVoce.set("A.IX", (p.perVoce.get("A.IX") ?? 0) + utile);

  const contoEconomico: RigaCee[] = [
    ...righeSezione(ce.perVoce, VOCI_CE, ["A", "B"]),
    { codice: "A-B", etichetta: "Differenza tra valore e costi della produzione (A - B)", valore: (valoreProduzione - costiProduzione) / 100, livello: "totale" },
    // Un conto con la sola «C» sta più sotto, fra quelli senza voce: qui il totale è proventi meno oneri.
    ...righeSezione(ce.perVoce, VOCI_CE, ["C"]).filter((r) => r.codice !== "C" || r.livello === "sezione")
      .map((r) => (r.codice === "C" ? { ...r, valore: (proventi - oneri) / 100 } : r)),
    ...(altreVoci !== 0
      ? [{ codice: "?", etichetta: "Conti senza una voce CEE riconosciuta (effetto sul risultato)", valore: altreVoci / 100, livello: "voce" as const }]
      : []),
    { codice: "ANTE", etichetta: "Risultato prima delle imposte", valore: primaImposte / 100, livello: "totale" },
    { codice: "20", etichetta: VOCI_CE.find(([c]) => c === "20")![1], valore: imposte / 100, livello: "voce" },
    { codice: "21", etichetta: "21) Utile (perdita) dell'esercizio", valore: utile / 100, livello: "totale" },
  ];

  const attivo = righeSezione(a.perVoce, VOCI_SPA, ["A", "B.I", "B.II", "B.III", "C.I", "C.II", "C.IV", "D"]).filter((r) => r.livello !== "sezione" || r.valore !== 0);
  const passivo = righeSezione(p.perVoce, VOCI_SPP, ["A", "B", "C", "D", "E"]).filter((r) => r.livello !== "sezione" || r.valore !== 0);
  const totaleAttivo = [...a.perVoce.values()].reduce((t, v) => t + v, 0) / 100;
  const totalePassivo = [...p.perVoce.values()].reduce((t, v) => t + v, 0) / 100;
  const nonIndicate = [...a.sconosciute.map((v) => `Attivo ${v}`), ...p.sconosciute.map((v) => `Passivo ${v}`), ...ce.sconosciute.map((v) => `C.E. ${v}`)];
  for (const [nome, m, lista] of [["Attivo", a.perVoce, attivo], ["Passivo", p.perVoce, passivo]] as const) {
    const ignote = [...m.entries()].filter(([k]) => !(nome === "Attivo" ? VOCI_SPA : VOCI_SPP).some(([c]) => c === k));
    for (const [k, v] of ignote) lista.push({ codice: k, etichetta: `Voce non indicata (${k})`, valore: v / 100, livello: "voce" });
  }
  return { attivo, passivo, contoEconomico, totaleAttivo, totalePassivo, utile: utile / 100, vociNonIndicate: nonIndicate };
}

const euro = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", useGrouping: "always" }).format(n);

export function htmlBilancioVerifica(d: { azienda: AziendaIntestazione; verifica: BilancioVerifica; periodo: string; avviso?: string }): string {
  return htmlDocumentoContabile<SaldoConto>({
    titolo: "Bilancio di verifica",
    periodo: d.periodo,
    sottotitolo: [
      d.verifica.quadra ? "Totale dare e totale avere coincidono." : "ATTENZIONE: totale dare e totale avere non coincidono.",
      d.avviso ?? "",
    ].filter(Boolean).join(" "),
    azienda: d.azienda,
    colonne: [
      { intestazione: "Codice", valore: (s) => s.conto.codice, compatta: true, larghezza: "9%" },
      { intestazione: "Conto", valore: (s) => s.conto.descrizione, larghezza: "39%" },
      { intestazione: "Dare", valore: (s) => euro(s.dare), allinea: "destra", compatta: true, larghezza: "13%" },
      { intestazione: "Avere", valore: (s) => euro(s.avere), allinea: "destra", compatta: true, larghezza: "13%" },
      { intestazione: "Saldo dare", valore: (s) => (s.saldo > 0 ? euro(s.saldo) : ""), allinea: "destra", compatta: true, larghezza: "13%" },
      { intestazione: "Saldo avere", valore: (s) => (s.saldo < 0 ? euro(-s.saldo) : ""), allinea: "destra", compatta: true, larghezza: "13%" },
    ],
    righe: d.verifica.righe,
    totali: [
      { etichetta: "Totale dare / avere", valore: `${euro(d.verifica.totaleDare)} / ${euro(d.verifica.totaleAvere)}` },
      { etichetta: "Saldi dare / avere", valore: `${euro(d.verifica.saldiDare)} / ${euro(d.verifica.saldiAvere)}`, forte: true },
    ],
    vuoto: "Nessun conto movimentato.",
  });
}

export function htmlBilancioCee(d: { azienda: AziendaIntestazione; bilancio: BilancioCee; periodo: string; avviso?: string }): string {
  const b = d.bilancio;
  const righe: Array<RigaCee & { parte: string }> = [
    { parte: "", codice: "SPA", etichetta: "STATO PATRIMONIALE — ATTIVO", valore: b.totaleAttivo, livello: "totale" },
    ...b.attivo.map((r) => ({ ...r, parte: "Attivo" })),
    { parte: "", codice: "SPP", etichetta: "STATO PATRIMONIALE — PASSIVO", valore: b.totalePassivo, livello: "totale" },
    ...b.passivo.map((r) => ({ ...r, parte: "Passivo" })),
    { parte: "", codice: "CE", etichetta: "CONTO ECONOMICO", valore: b.utile, livello: "totale" },
    ...b.contoEconomico.map((r) => ({ ...r, parte: "C.E." })),
  ];
  const differenza = Math.round((b.totaleAttivo - b.totalePassivo) * 100) / 100;
  return htmlDocumentoContabile<RigaCee & { parte: string }>({
    titolo: "Bilancio d'esercizio — schema CEE",
    periodo: d.periodo,
    sottotitolo: [
      "Stato patrimoniale (art. 2424 c.c.) e conto economico (art. 2425 c.c.) dalle scritture in partita doppia, in forma abbreviata.",
      d.avviso ?? "",
      differenza !== 0 ? `ATTENZIONE: attivo e passivo differiscono di ${euro(differenza)}.` : "",
      b.vociNonIndicate.length ? `Conti senza una voce CEE riconosciuta: ${b.vociNonIndicate.join(", ")}.` : "",
    ].filter(Boolean).join(" "),
    azienda: d.azienda,
    colonne: [
      { intestazione: "Voce", valore: (r) => (r.livello === "voce" ? `\u00a0\u00a0\u00a0${r.etichetta}` : r.etichetta), larghezza: "78%" },
      { intestazione: "Importo", valore: (r) => euro(r.valore), allinea: "destra", compatta: true, larghezza: "22%" },
    ],
    righe,
    evidenzia: (r) => r.livello !== "voce",
    totali: [
      { etichetta: "Totale attivo", valore: euro(b.totaleAttivo) },
      { etichetta: "Totale passivo e netto", valore: euro(b.totalePassivo) },
      { etichetta: "Utile (perdita) dell'esercizio", valore: euro(b.utile), forte: true },
    ],
    vuoto: "Nessuna scrittura: il bilancio nasce dalla contabilità generale.",
  });
}

/**
 * Bilancio a sezioni contrapposte (11/11/2026): stato patrimoniale (attivo | passivo e netto) e
 * conto economico (costi | ricavi), conto per conto e raggruppati per mastro. È la lettura che fa lo
 * studio sul piano dei conti dell'azienda; lo schema CEE resta per il deposito.
 *
 * La sezione è quella del conto (sezioneDi); nel conto economico costi e ricavi si dividono per natura.
 * L'utile chiude le due parti: nel passivo come utile dell'esercizio, nei costi (se utile) o nei
 * ricavi (se perdita) come pareggio. Così ogni parte ha lo stesso totale dei due lati.
 */
export type ParteBilancio = "attivo" | "passivo" | "costi" | "ricavi";

export interface ContoInBilancio { codice: string; descrizione: string; importo: number }
export interface MastroInBilancio {
  codice: string;
  descrizione: string;
  totale: number;
  conti: ContoInBilancio[];
  /** Conti dell'altro lato col saldo di segno contrario: una banca in rosso fra i debiti, un fornitore a credito. */
  contrario?: boolean;
}
export interface LatoBilancio { parte: ParteBilancio; mastri: MastroInBilancio[]; totale: number }

export interface BilancioSezioni {
  attivo: LatoBilancio;
  passivo: LatoBilancio;
  costi: LatoBilancio;
  ricavi: LatoBilancio;
  /** Ricavi meno costi; positivo = utile. */
  utile: number;
  /** Attivo meno (passivo + utile): zero se il piano dei conti è coerente. */
  differenzaPatrimoniale: number;
}

function parteDi(c: ContoContabile): ParteBilancio {
  const s = sezioneDi(c);
  if (s === "SPA") return "attivo";
  if (s === "SPP") return "passivo";
  return c.natura === "ricavo" ? "ricavi" : c.natura === "costo" ? "costi" : (c.voce_cee ?? "").startsWith("A") || c.voce_cee === "C.16" ? "ricavi" : "costi";
}

export function bilancioASezioni(saldi: readonly SaldoConto[], conti: readonly ContoContabile[], opzioni: { dettaglioPartitari?: boolean } = {}): BilancioSezioni {
  const perId = new Map(conti.map((c) => [c.id, c]));
  const lati: Record<ParteBilancio, Map<string, MastroInBilancio>> = { attivo: new Map(), passivo: new Map(), costi: new Map(), ricavi: new Map() };
  const centesimi: Record<ParteBilancio, number> = { attivo: 0, passivo: 0, costi: 0, ricavi: 0 };
  for (const s of saldi) {
    if (cent(s.saldo) === 0) continue;
    const dove = collocazione(s);
    const parte = dove.contrario ? (dove.sezione === "SPA" ? "attivo" : "passivo") : parteDi(s.conto);
    // Attivo e costi si leggono in dare, passivo e ricavi in avere.
    const importo = parte === "attivo" || parte === "costi" ? s.saldo : -s.saldo;
    const mastro = s.conto.mastro_id ? perId.get(s.conto.mastro_id) : undefined;
    const chiave = `${mastro?.id ?? ""}${dove.contrario ? ":contrario" : ""}`;
    const m: MastroInBilancio = lati[parte].get(chiave) ?? { codice: mastro?.codice ?? "", descrizione: mastro?.descrizione ?? "Senza mastro", totale: 0, conti: [],
      ...(dove.contrario ? { contrario: true } : {}) };
    // Il bilancio tiene i totali del raggruppamento Italia/estero del piano.
    // I singoli soggetti restano consultabili nei partitari, senza sommarli due volte.
    const aggrega = !opzioni.dettaglioPartitari && !!mastro && /\b(clienti|fornitori)\b/i.test(mastro.descrizione)
      && (parte === "attivo" || parte === "passivo");
    if (!aggrega) m.conti.push({ codice: s.conto.codice, descrizione: s.conto.descrizione, importo });
    m.totale = (cent(m.totale) + cent(importo)) / 100;
    lati[parte].set(chiave, m);
    centesimi[parte] += cent(importo);
  }
  const lato = (parte: ParteBilancio): LatoBilancio => ({
    parte,
    // In fondo i saldi venuti dall'altro lato, poi i conti senza mastro.
    mastri: [...lati[parte].values()].sort((a, b) => (!a.codice ? 1 : 0) - (!b.codice ? 1 : 0) || Number(!!a.contrario) - Number(!!b.contrario)
      || a.codice.localeCompare(b.codice, "it", { numeric: true })),
    totale: centesimi[parte] / 100,
  });
  const utile = centesimi.ricavi - centesimi.costi;
  return {
    attivo: lato("attivo"),
    passivo: lato("passivo"),
    costi: lato("costi"),
    ricavi: lato("ricavi"),
    utile: utile / 100,
    differenzaPatrimoniale: (centesimi.attivo - centesimi.passivo - utile) / 100,
  };
}

export function htmlBilancioSezioni(d: { azienda: AziendaIntestazione; bilancio: BilancioSezioni; periodo: string; avviso?: string }): string {
  const b = d.bilancio;
  type Riga = { testo: string; importo: string; forte: boolean };
  const righe: Riga[] = [];
  const titolo = (t: string, v: number) => righe.push({ testo: t, importo: euro(v), forte: true });
  const lato = (l: LatoBilancio) => {
    for (const m of l.mastri) {
      righe.push({ testo: `${m.codice ? `${m.codice} ` : ""}${m.descrizione}${m.contrario ? ` — ${l.parte === "attivo" ? "a credito" : "a debito"}` : ""}`, importo: euro(m.totale), forte: true });
      for (const c of m.conti) righe.push({ testo: `\u00a0\u00a0\u00a0${c.codice} ${c.descrizione}`, importo: euro(c.importo), forte: false });
    }
  };
  const utile = b.utile >= 0 ? "Utile dell'esercizio" : "Perdita dell'esercizio";
  titolo("STATO PATRIMONIALE — ATTIVO", b.attivo.totale); lato(b.attivo);
  titolo("STATO PATRIMONIALE — PASSIVO E NETTO", b.passivo.totale + b.utile); lato(b.passivo);
  righe.push({ testo: utile, importo: euro(b.utile), forte: true });
  titolo("CONTO ECONOMICO — COSTI", b.costi.totale); lato(b.costi);
  titolo("CONTO ECONOMICO — RICAVI", b.ricavi.totale); lato(b.ricavi);
  righe.push({ testo: utile, importo: euro(b.utile), forte: true });
  return htmlDocumentoContabile<Riga>({
    titolo: "Bilancio a sezioni contrapposte",
    periodo: d.periodo,
    sottotitolo: [
      "Stato patrimoniale e conto economico dal piano dei conti, conto per conto e per mastro.",
      d.avviso ?? "",
      b.differenzaPatrimoniale !== 0 ? `ATTENZIONE: attivo e passivo più risultato differiscono di ${euro(b.differenzaPatrimoniale)}.` : "",
    ].filter(Boolean).join(" "),
    azienda: d.azienda,
    colonne: [
      { intestazione: "Conto", valore: (r) => r.testo, larghezza: "78%" },
      { intestazione: "Importo", valore: (r) => r.importo, allinea: "destra", compatta: true, larghezza: "22%" },
    ],
    righe,
    evidenzia: (r) => r.forte,
    totali: [
      { etichetta: "Totale attivo", valore: euro(b.attivo.totale) },
      { etichetta: "Totale passivo e netto", valore: euro(b.passivo.totale + b.utile) },
      { etichetta: utile, valore: euro(b.utile), forte: true },
    ],
    vuoto: "Nessuna scrittura: il bilancio nasce dalla contabilità generale.",
  });
}

export interface RicaviCostiMese {
  mese: number;
  ricavi: number;
  costi: number;
}

/**
 * Ricavi e costi di ogni mese dell'esercizio, dalle stesse regole del bilancio
 * a sezioni (epilogo di chiusura escluso): il conto economico a fine mese meno
 * quello a fine del mese prima.
 */
export function ricaviECostiPerMese(scritture: readonly Scrittura[], conti: readonly ContoContabile[], anno: number): RicaviCostiMese[] {
  const out: RicaviCostiMese[] = [];
  let prima = { ricavi: 0, costi: 0 };
  for (let m = 1; m <= 12; m++) {
    // «-31» va bene per ogni mese: le date si confrontano come testo.
    const fine = `${anno}-${String(m).padStart(2, "0")}-31`;
    const s = bilancioASezioni(saldiPerConto(scritture, conti, fine), conti);
    const ora = { ricavi: cent(s.ricavi.totale), costi: cent(s.costi.totale) };
    out.push({ mese: m, ricavi: (ora.ricavi - prima.ricavi) / 100, costi: (ora.costi - prima.costi) / 100 });
    prima = ora;
  }
  return out;
}
