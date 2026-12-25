/**
 * Esportazione del Controllo di gestione: ogni sezione si legge dal database con le stesse
 * funzioni delle schede (cgRpc) e diventa una o più tabelle, che si scaricano in Excel (un
 * foglio per tabella), CSV (un file, o uno ZIP con un file per tabella), PDF (stampa del
 * browser) o JSON (i dati come arrivano dal database).
 *
 * Le sezioni senza un formato su misura si appiattiscono da sole: i valori diventano righe
 * «Voce / Valore», gli elenchi diventano tabelle. Così una voce nuova nel database finisce nel
 * file senza toccare questo codice.
 */
import { cgRpc, type CgRpcName } from "@/hooks/controlloGestione/cgRpc";
import type { SPResult } from "@/hooks/controlloGestione/useStatoPatrimoniale";
import { buildAttivo, buildPassivo } from "@/lib/controlloGestione/spRighe";
import { NOMI, valoreLeggibile, type Nomi } from "@/lib/controlloGestione/nomiEsportazione";
import { costruisciBudget, etichettaMesiChiusi, mesiChiusi, type RiepilogoBudget } from "@/lib/controlloGestione/budgetCE";
import { etichettaVoce } from "@/lib/controlloGestione/contoEconomico";
import type { CommessaRiga, MarginalitaCommesseResult } from "../../../supabase/functions/_shared/marginalitaCommesse.ts";
import { supabase } from "@/integrations/supabase/client";
import type { VoceCE } from "@/hooks/controlloGestione/useCEriclassificato";
import { righeEsportazione, type RendicontoCassa } from "@/lib/controlloGestione/rendicontoCassa";
import { messaggioErrore } from "@/lib/messaggioErrore";

export type Cella = string | number | null;

export interface Tabella {
  titolo: string;
  colonne: string[];
  righe: Cella[][];
  /** Indici delle righe di totale, da mettere in evidenza. */
  forti?: number[];
}

export interface SezioneEsportata {
  chiave: string;
  titolo: string;
  tabelle: Tabella[];
  dati: unknown;
  errore?: string;
}

export interface DefinizioneSezione {
  chiave: string;
  titolo: string;
  /** La funzione del database da leggere, oppure `leggi` quando i dati vengono da più letture. */
  rpc?: CgRpcName;
  args?: (anno: number) => Record<string, unknown>;
  leggi?: (anno: number, companyId: string) => Promise<unknown>;
  /** Titolo corto per i fogli: Excel ne tiene 31 caratteri. */
  breve?: string;
  /** Nomi leggibili delle chiavi, per le sezioni senza un formato su misura. */
  nomi?: Nomi;
  tabelle?: (dati: unknown, titolo: string) => Tabella[];
}

export type FormatoEsportazione = "xlsx" | "csv" | "pdf" | "json";

// ── Appiattimento ──────────────────────────────────────────────────────────

const ETICHETTE: Record<string, string> = {
  ce: "CE", sp: "SP", pfn: "PFN", dso: "DSO", dpo: "DPO", dio: "DIO", ebitda: "EBITDA", ebit: "EBIT",
  roe: "ROE", roi: "ROI", ros: "ROS", dscr: "DSCR", bep: "BEP", iva: "IVA", tfr: "TFR", ires: "IRES",
  irap: "IRAP", pct: "%", mlt: "oltre 12 mesi", id: "ID",
};

/** «debiti_fornitori» → «Debiti fornitori»; «meta.patrimonio.tfr_iniziale» → «Meta › Patrimonio › TFR iniziale». */
export function etichetta(percorso: string): string {
  return percorso
    .split(".")
    .filter(Boolean)
    .map((parte) => {
      const parole = parte.split("_").map((p) => ETICHETTE[p.toLowerCase()] ?? p);
      const testo = parole.join(" ").trim();
      return testo.charAt(0).toUpperCase() + testo.slice(1);
    })
    .join(" › ");
}

function cellaDa(v: unknown): Cella {
  if (v === null || v === undefined) return null;
  if (typeof v === "number") {
    if (!Number.isFinite(v)) return null;
    // Al centesimo; i rapporti sotto l'unità tengono quattro cifre.
    const scala = Math.abs(v) < 1 ? 10_000 : 100;
    return Math.round(v * scala) / scala;
  }
  if (typeof v === "boolean") return v ? "sì" : "no";
  // I numeri del database arrivano già come numeri; una stringa resta testo (codici come «06»).
  if (typeof v === "string") return dataItaliana(v);
  return JSON.stringify(v);
}

const MESI_BREVI = ["Gen", "Feb", "Mar", "Apr", "Mag", "Giu", "Lug", "Ago", "Set", "Ott", "Nov", "Dic"];

/** «2026-08-14» → «14/08/2026»; il resto torna com'è. */
function dataItaliana(v: string): string {
  const d = /^(\d{4})-(\d{2})-(\d{2})(?:T[\d:.]+(?:Z|[+-]\d{2}:?\d{2})?)?$/.exec(v);
  return d ? `${d[3]}/${d[2]}/${d[1]}` : v;
}

/** Codici interni e orari di calcolo: servono ai programmi (restano nel JSON), non a chi legge. */
const chiaveInterna = (k: string) => /^(id|generato_il)$|_id$/.test(k);

const eOggetto = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

function tabellaDaElenco(titolo: string, elenco: Record<string, unknown>[], nomi: Nomi, base: string): Tabella {
  const chiavi: string[] = [];
  const righePiatte = elenco.map((el) => {
    const piatta: Record<string, unknown> = {};
    const scendi = (o: Record<string, unknown>, pref: string, livello: number) => {
      for (const [k, v] of Object.entries(o)) {
        if (chiaveInterna(k)) continue;
        const chiave = pref ? `${pref}.${k}` : k;
        if (eOggetto(v) && livello < 2) scendi(v, chiave, livello + 1);
        else piatta[chiave] = v;
      }
    };
    scendi(el, "", 0);
    for (const k of Object.keys(piatta)) if (!chiavi.includes(k)) chiavi.push(k);
    return piatta;
  });
  const visibili = chiavi.filter((k) => nomi[`${base}.${k}`] !== null);
  return {
    titolo,
    colonne: visibili.map((k) => nomi[`${base}.${k}`] ?? etichetta(k)),
    righe: righePiatte.map((r) => visibili.map((k) => leggibile(r[k]))),
  };
}

const leggibile = (v: unknown): Cella => cellaDa(typeof v === "string" ? valoreLeggibile(v) : v);

/** Qualsiasi risposta del database in tabelle: riepilogo dei valori più una tabella per elenco. */
export function appiattisci(dati: unknown, titolo: string, nomi: Nomi = {}): Tabella[] {
  const scalari: [string, Cella][] = [];
  const tabelle: Tabella[] = [];
  const nome = (percorso: string) => nomi[percorso] ?? etichetta(percorso.replace(/^meta\./, ""));
  const visita = (v: unknown, percorso: string) => {
    if (nomi[percorso] === null) return;
    if (Array.isArray(v)) {
      if (v.length === 0) return;
      if (v.every(eOggetto)) {
        tabelle.push(tabellaDaElenco(percorso ? `${titolo} · ${nome(percorso).toLowerCase()}` : titolo, v, nomi, percorso));
      } else {
        scalari.push([percorso, v.map((x) => (eOggetto(x) || Array.isArray(x) ? JSON.stringify(x) : String(x))).join(" ")]);
      }
    } else if (eOggetto(v)) {
      for (const [k, figlio] of Object.entries(v)) if (!chiaveInterna(k)) visita(figlio, percorso ? `${percorso}.${k}` : k);
    } else {
      scalari.push([percorso || "valore", leggibile(v)]);
    }
  };
  visita(dati, "");
  // Nell'ordine in cui sono scritti i nomi: prima il risultato, poi i dettagli.
  const ordine = Object.keys(nomi);
  const posto = (k: string) => { const i = ordine.indexOf(k); return i < 0 ? ordine.length : i; };
  scalari.sort((a, b) => posto(a[0]) - posto(b[0]));
  const riepilogo: Tabella[] = scalari.length
    ? [{ titolo, colonne: ["Voce", "Valore"], righe: scalari.map(([k, v]) => [nome(k), v]) }]
    : [];
  return [...riepilogo, ...tabelle];
}

// ── Sezioni con un formato su misura ───────────────────────────────────────

/** Conto economico con i nomi della pagina e la percentuale su ogni riga. */
export function tabellaCE(voci: { codice: string; label: string; valore: number; tipo?: string }[], titolo: string): Tabella {
  const base = Number(voci.find((v) => v.codice === "A")?.valore) || 0;
  return {
    titolo,
    colonne: ["Codice", "Voce", "Importo (€)", "% sul valore della produzione"],
    righe: voci.map((v) => [v.codice, etichettaVoce(v.codice, v.label), cellaDa(v.valore), base ? cellaDa((v.valore / base) * 100) : null]),
    forti: indiciForti(voci, (v) => /^[A-Z]$/.test(v.codice)),
  };
}

export const indiciForti = <T,>(righe: readonly T[], forte: (r: T) => boolean) => righe.flatMap((r, i) => (forte(r) ? [i] : []));

const STATO_COMMESSA: Record<string, string> = { open: "In corso", completed: "Completata", support: "Assistenza", cancelled: "Annullata" };
const GIUDIZIO: Record<string, string> = { verde: "In linea", giallo: "Margine basso", rosso: "In perdita", grigio: "Non valutabile" };

/** Elenco dei cantieri come nella pagina: dove mancano i costi il margine resta vuoto, non diventa il 100%. */
export function tabellaCommesse(righe: readonly CommessaRiga[], titolo: string, altre: { colonna: string; valore: (r: CommessaRiga) => number | null }[] = []): Tabella {
  return {
    titolo,
    colonne: ["Codice", "Commessa", "Cliente", "Stato", "Inizio", "Fine", "Avanzamento %", "Preventivo (€)", "Costi finora (€)", "di cui manodopera (€)",
      "Contratto − costi (€)", "Contratto − costi %", "Costo a fine lavori (€)", "Margine a fine lavori (€)", "Margine a fine lavori %", "Giudizio", ...altre.map((a) => a.colonna)],
    righe: righe.map((r) => [
      r.order_code, r.description?.trim() ?? "", r.cliente?.trim() ?? "", STATO_COMMESSA[r.work_state ?? ""] ?? "", cellaDa(r.work_start), cellaDa(r.work_end),
      cellaDa(r.pct_avanzamento * 100), cellaDa(r.preventivo), cellaDa(r.consuntivo), cellaDa(r.costo_manodopera),
      r.dati_economici_completi ? cellaDa(r.margine) : null, r.dati_economici_completi ? cellaDa(r.margine_perc) : null,
      cellaDa(r.costo_atteso), cellaDa(r.margine_atteso), cellaDa(r.margine_atteso_perc), GIUDIZIO[r.semaforo] ?? "",
      ...altre.map((a) => cellaDa(a.valore(r))),
    ]),
  };
}

function tabelleCommesse(dati: unknown, titolo: string): Tabella[] {
  const { kpi, righe } = dati as MarginalitaCommesseResult;
  if (!righe || !kpi) return appiattisci(dati, titolo);
  return [
    {
      titolo: `${titolo} · riepilogo`,
      colonne: ["Voce", "Valore"],
      righe: [
        ["Commesse", kpi.n_commesse], ["In corso", kpi.n_in_corso], ["Completate", kpi.n_completate],
        ["Con costi mancanti", kpi.n_da_completare], ["In perdita a fine lavori", kpi.n_in_perdita],
        ["Preventivo totale (€)", cellaDa(kpi.preventivo_totale)], ["Costi finora (€)", cellaDa(kpi.consuntivo_totale)],
        ["Contratto − costi (€)", cellaDa(kpi.margine_totale)], ["Margine a fine lavori (€)", cellaDa(kpi.margine_atteso_totale)],
      ],
    },
    tabellaCommesse(righe, titolo),
  ];
}

interface DatiPareggio {
  ricavi_consuntivi: number; costi_fissi: number; costi_variabili: number;
  bep_fatturato_minimo: number | null; bep_data: string | null; gia_raggiunto?: boolean; giorni_residui?: number | null;
}

/** Punto di pareggio; con `daClassificare` i costi senza voce stanno a parte, come nella pagina. */
export function tabellaPareggio(d: DatiPareggio, titolo: string, daClassificare?: number): Tabella {
  return {
    titolo,
    colonne: ["Voce", "Valore"],
    righe: [
      ["Fatturato per andare in pari (€)", cellaDa(d.bep_fatturato_minimo)],
      ["Ricavi (€)", cellaDa(d.ricavi_consuntivi)],
      ...(daClassificare === undefined
        ? [["Costi fissi, compresi quelli da classificare (€)", cellaDa(d.costi_fissi)]] as Cella[][]
        : [["Costi fissi (€)", cellaDa(Math.max(d.costi_fissi - daClassificare, 0))], ["Costi da classificare (€)", cellaDa(daClassificare)]] as Cella[][]),
      ["Costi variabili (€)", cellaDa(d.costi_variabili)],
      ["Giorno del pareggio", d.bep_data ? cellaDa(d.bep_data) : "Non raggiunto"],
      ["Già raggiunto", d.gia_raggiunto ? "sì" : "no"],
    ],
    forti: [0],
  };
}

function tabelleCE(dati: unknown, titolo: string): Tabella[] {
  const d = dati as { voci?: { codice: string; label: string; valore: number; tipo?: string }[]; meta?: unknown };
  return [tabellaCE(d.voci ?? [], titolo), ...appiattisci(d.meta ?? {}, `${titolo} · note`, NOMI.ce)];
}

/** Una riga per voce, una colonna per mese: le stesse voci della vista «Mese per mese». */
function tabelleCEMensile(dati: unknown, titolo: string): Tabella[] {
  const mesi = [...((dati as { mesi?: { mese: number; voci: { codice: string; label: string; valore: number }[] }[] }).mesi ?? [])]
    .sort((a, b) => a.mese - b.mese);
  if (!mesi.length) return [];
  const valore = (m: (typeof mesi)[number], codice: string) => Number(m.voci.find((v) => v.codice === codice)?.valore) || 0;
  return [{
    titolo,
    colonne: ["Codice", "Voce", ...mesi.map((m) => MESI_BREVI[m.mese - 1] ?? String(m.mese)), "Totale (€)"],
    righe: mesi[0].voci.map((v) => {
      const valori = mesi.map((m) => valore(m, v.codice));
      return [v.codice, etichettaVoce(v.codice, v.label), ...valori, Math.round(valori.reduce((s, x) => s + x, 0) * 100) / 100];
    }),
    forti: indiciForti(mesi[0].voci, (v) => /^[A-Z]$/.test(v.codice)),
  }];
}

function tabelleSP(dati: unknown, titolo: string): Tabella[] {
  const d = dati as SPResult;
  if (!d?.attivo || !d?.passivo) return appiattisci(dati, titolo);
  const righe = (rr: ReturnType<typeof buildAttivo>) => rr.map((r) => [r.label, cellaDa(r.valore), r.spiegazione ?? ""]);
  const forti = (rr: ReturnType<typeof buildAttivo>) => indiciForti(rr, (r) => r.livello !== "voce");
  const colonne = ["Voce", "Importo (€)", "Come si calcola"];
  const attivo = buildAttivo(d.attivo), passivo = buildPassivo(d.passivo);
  return [
    { titolo: `${titolo} · impieghi`, colonne, righe: righe(attivo), forti: forti(attivo) },
    { titolo: `${titolo} · fonti`, colonne, righe: righe(passivo), forti: forti(passivo) },
    ...appiattisci({ quadratura: d.quadratura, meta: d.meta }, `${titolo} · note`, NOMI.sp),
  ];
}

function tabelleVersamenti(dati: unknown, titolo: string): Tabella[] {
  const d = dati as { scadenze?: { scadenza: string; atteso: number; pagato_banca: number; pagato_f24: number; stato: string; voci?: { voce: string; importo: number; fonte: string }[] }[] };
  const scadenze = d.scadenze ?? [];
  return [
    {
      titolo,
      colonne: ["Scadenza", "Dovuto (€)", "Uscito dalla banca (€)", "F24 registrati pagati (€)", "Stato"],
      righe: scadenze.map((s) => [cellaDa(s.scadenza), cellaDa(s.atteso), cellaDa(s.pagato_banca), cellaDa(s.pagato_f24), s.stato.replace(/_/g, " ")]),
    },
    {
      titolo: `${titolo} · voci`,
      colonne: ["Scadenza", "Voce", "Importo (€)", "Fonte"],
      righe: scadenze.flatMap((s) => (s.voci ?? []).map((v) => [cellaDa(s.scadenza), v.voce, cellaDa(v.importo), v.fonte])),
    },
    ...appiattisci(Object.fromEntries(Object.entries(d).filter(([k]) => k !== "scadenze")), `${titolo} · riepilogo`, NOMI.versamenti),
  ];
}

/** Piano industriale come lo mostra la pagina (scenario scelto): conto economico e patrimonio per anno. */
export function tabellePiano(piano: { meta: unknown; periodi: readonly unknown[] } | null): Tabella[] {
  if (!piano) return [];
  const p = piano.periodi as Record<string, unknown>[];
  const riga = (voce: string, chiave: string): Cella[] => [voce, ...p.map((x) => cellaDa(x[chiave]))];
  return [
    {
      titolo: "Piano industriale · previsioni",
      colonne: ["Voce", ...p.map((x) => `${x.anno} (${x.tipo === "consuntivo" ? "consuntivo" : "previsione"})`)],
      righe: [
        riga("Ricavi", "ricavi"), riga("Costi variabili", "costi_var"), riga("Costi fissi", "costi_fissi"),
        riga("EBITDA", "ebitda"), riga("Ammortamenti", "ammortamenti"), riga("Oneri finanziari", "oneri_finanziari"),
        riga("Utile", "utile"), riga("Cespiti", "cespiti"), riga("Patrimonio netto", "mezzi_propri"),
        riga("Debito oltre 12 mesi", "debito_mlt"), riga("Investimento dell'anno", "investimento_anno"),
        riga("Crescita dei ricavi %", "crescita_ricavi_pct"), riga("Punteggio rating", "rating_score"),
        riga("Classe di rating", "rating_classe"),
      ],
    },
    ...appiattisci(piano.meta, "Piano industriale · ipotesi", NOMI.piano),
  ];
}

/** Budget voce per voce, come la tabella della pagina. */
export function tabellaBudget(d: RiepilogoBudget, titolo: string): Tabella {
  return {
    titolo,
    colonne: ["Codice", "Voce", "Budget (€)", d.mesiChiusi ? `Consuntivo ${etichettaMesiChiusi(d.mesiChiusi)} (€)` : "Consuntivo (€)", "Previsione fine anno (€)", "Scostamento (€)", "Scostamento %"],
    righe: d.righe.map((v) => [v.codice, v.label, v.budgetDefinito ? v.budget : null, v.consuntivo, v.previsione,
      v.confrontoDisponibile ? v.scostamento : null, v.confrontoDisponibile ? v.scostamentoPct : null]),
    forti: indiciForti(d.righe, (v) => v.tipo !== "voce"),
  };
}

async function leggiBudget(anno: number, companyId: string): Promise<RiepilogoBudget> {
  const chiusi = mesiChiusi(anno);
  const [obiettivi, ce] = await Promise.all([
    supabase.from("cg_budget").select("codice,importo").eq("company_id", companyId).eq("anno", anno),
    chiusi ? cgRpc<{ voci: VoceCE[] }>("cg_get_ce_safe", { p_anno: anno, p_mese_da: 1, p_mese_a: chiusi }) : null,
  ]);
  if (obiettivi.error) throw obiettivi.error;
  if (ce?.error) throw new Error(ce.error.message);
  return costruisciBudget(Object.fromEntries((obiettivi.data ?? []).map((r) => [r.codice, Number(r.importo) || 0])), ce?.data?.voci ?? [], chiusi);
}

const TIPO_COLONNA = { consuntivo: "consuntivo", "in-corso": "in corso", previsione: "previsione" } as Record<string, string>;

/** Il rendiconto mese per mese; con `righe` si scarica la vista scelta nella pagina. */
export function tabellaCassa(r: RendicontoCassa, titolo: string, righe = righeEsportazione(r), prima = "Voce"): Tabella {
  return {
    titolo,
    colonne: [prima, ...r.colonne.map((c) => `${MESI_BREVI[c.mese - 1]} (${TIPO_COLONNA[c.tipo] ?? c.tipo})`), "Totale"],
    righe: righe.map((riga) => [riga.voce, ...riga.valori, riga.totale]),
    forti: indiciForti(righe, (riga) => !riga.voce.startsWith("  ")),
  };
}

export const SEZIONI: DefinizioneSezione[] = [
  { chiave: "ce", titolo: "Conto economico", rpc: "cg_get_ce_safe", args: (anno) => ({ p_anno: anno }), tabelle: tabelleCE },
  { chiave: "ce_mensile", titolo: "Conto economico mese per mese", rpc: "cg_get_ce_mensile_dettaglio", args: (anno) => ({ p_anno: anno }), tabelle: tabelleCEMensile },
  { chiave: "sp", titolo: "Stato patrimoniale", rpc: "cg_get_sp_safe", args: (anno) => ({ p_anno: anno }), tabelle: tabelleSP },
  { chiave: "pfn", breve: "Posizione finanziaria", nomi: NOMI.pfn, titolo: "Posizione finanziaria netta", rpc: "cg_get_pfn_safe", args: (anno) => ({ p_anno: anno }) },
  { chiave: "aging_crediti", breve: "Crediti per scadenza", nomi: NOMI.aging, titolo: "Scadenzario crediti per anzianità", rpc: "cg_get_aging_safe", args: () => ({ p_direction: "in" }) },
  { chiave: "aging_debiti", breve: "Debiti per scadenza", nomi: NOMI.aging, titolo: "Scadenzario debiti per anzianità", rpc: "cg_get_aging_safe", args: () => ({ p_direction: "out" }) },
  { chiave: "indici", nomi: NOMI.indici, titolo: "Indici avanzati", rpc: "cg_get_indici_avanzati_safe", args: (anno) => ({ p_anno: anno }) },
  { chiave: "rating", nomi: NOMI.rating, titolo: "Rating bancario", rpc: "cg_get_rating_safe", args: (anno) => ({ p_anno: anno }) },
  { chiave: "bep", titolo: "Punto di pareggio", rpc: "cg_get_bep_safe", args: (anno) => ({ p_anno: anno }),
    tabelle: (d, titolo) => (typeof (d as DatiPareggio)?.costi_fissi === "number" ? [tabellaPareggio(d as DatiPareggio, titolo)] : appiattisci(d, titolo)) },
  { chiave: "imposte", nomi: NOMI.imposte, titolo: "Imposte stimate", rpc: "cg_get_imposte_dettaglio_safe", args: (anno) => ({ p_anno: anno }) },
  { chiave: "commesse", breve: "Commesse", titolo: "Marginalità delle commesse", tabelle: tabelleCommesse,
    // Stessa lettura della pagina: con la funzione del database da sola avanzamento e margini attesi sarebbero altri.
    leggi: async (anno, companyId) => (await import("@/hooks/controlloGestione/useMarginalitaCommesse")).leggiMarginalitaCommesse(companyId, anno, null) },
  { chiave: "budget", titolo: "Budget e consuntivo", tabelle: (d, titolo) => [tabellaBudget(d as RiepilogoBudget, titolo)], leggi: leggiBudget },
  { chiave: "cassa", titolo: "Rendiconto di cassa", tabelle: (d, titolo) => [tabellaCassa(d as RendicontoCassa, titolo)],
    leggi: async (anno, companyId) => (await import("@/hooks/controlloGestione/useRendicontoCassa")).leggiRendicontoCassa(companyId, anno) },
  { chiave: "lavori_in_corso", nomi: NOMI.lavori_in_corso, titolo: "Lavori in corso", rpc: "cg_lavori_in_corso", args: (anno) => ({ p_anno: anno }) },
  { chiave: "ricavi", nomi: NOMI.ricavi, titolo: "Provenienza dei ricavi", rpc: "cg_ricavi_provenienza", args: (anno) => ({ p_anno: anno, p_mese_da: 1, p_mese_a: 12 }) },
  { chiave: "versamenti", titolo: "Versamenti F24", rpc: "cg_get_versamenti_fiscali", args: (anno) => ({ p_anno: anno }), tabelle: tabelleVersamenti },
  { chiave: "controllo_dati", nomi: NOMI.controllo_dati, titolo: "Controllo dei dati", rpc: "cg_get_health_check_safe", args: (anno) => ({ p_anno: anno }) },
  { chiave: "riconciliazione", breve: "Confronto col bilancio", nomi: NOMI.riconciliazione, titolo: "Confronto col bilancio del commercialista", rpc: "cg_get_riconciliazione_safe", args: (anno) => ({ p_anno: anno }) },
];

/** Sezioni delle schede che chiedono il permesso «Saldi bancari e liquidità». */
export const SEZIONI_CON_SALDI = ["cassa", "sp", "pfn", "aging_crediti", "aging_debiti", "indici", "rating", "versamenti", "controllo_dati", "riconciliazione"];

async function leggiSezione(s: DefinizioneSezione, anno: number, azienda: Promise<string | null>): Promise<unknown> {
  if (s.leggi) {
    const companyId = await azienda;
    if (!companyId) throw new Error("Azienda non riconosciuta: ricarica la pagina.");
    return s.leggi(anno, companyId);
  }
  const { data, error } = await cgRpc(s.rpc!, s.args!(anno));
  if (error) throw new Error(error.message);
  return data;
}

/** Legge le sezioni scelte; una sezione che non si legge resta nel file con il motivo. */
export async function caricaSezioni(chiavi: string[], anno: number): Promise<SezioneEsportata[]> {
  const scelte = SEZIONI.filter((s) => chiavi.includes(s.chiave));
  // L'azienda che vede il database: la stessa delle altre sezioni.
  const azienda = scelte.some((s) => s.leggi)
    ? Promise.resolve(supabase.rpc("get_my_company_id")).then((r) => (r.data as string | null) ?? null, (): null => null)
    : Promise.resolve(null);
  return Promise.all(scelte.map(async (s): Promise<SezioneEsportata> => {
    try {
      const data = await leggiSezione(s, anno, azienda);
      const tabelle = (s.tabelle ? s.tabelle(data ?? {}, s.breve ?? s.titolo) : appiattisci(data ?? {}, s.breve ?? s.titolo, s.nomi)).filter((t) => t.righe.length > 0);
      return { chiave: s.chiave, titolo: s.titolo, tabelle, dati: data };
    } catch (e) {
      const errore = messaggioErrore(e);
      const vuota: SezioneEsportata = { chiave: s.chiave, titolo: s.titolo, tabelle: [], dati: null, errore };
      return vuota;
    }
  }));
}

// ── Formati ────────────────────────────────────────────────────────────────

export interface Intestazione {
  azienda?: string | null;
  titolo: string;
  /** Anno del documento, o la data quando la tabella non è di un anno solo. */
  anno: number | string;
}

const generatoIl = () => new Date().toLocaleString("it-IT", { dateStyle: "short", timeStyle: "short" });

export type FormatoNumero = "euro" | "decimale" | "intero" | "percento" | "anno";

/** Come scrivere un numero: lo dice il nome della riga («Voce / Valore») o della colonna. */
export function formatoNumero(t: Tabella, riga: Cella[], i: number): FormatoNumero {
  const v = riga[i] as number;
  const perRiga = t.colonne[0] === "Voce";
  const nome = t.colonne[i] === "Valore" && perRiga ? String(riga[0] ?? "") : t.colonne[i] ?? "";
  if (nome.includes("%") || (perRiga && /%$/.test(String(riga[0] ?? "")))) return "percento";
  if (/(^|› )(anno|anno base|mese da|mese a)$/i.test(nome)) return "anno";
  if (nome.includes("€")) return "euro";
  if (nome !== t.colonne[i]) return Number.isInteger(v) ? "intero" : "decimale";
  if (t.colonne[i] === "Trovato") return Number.isInteger(v) ? "intero" : "decimale";
  return t.righe.every((r) => typeof r[i] !== "number" || Number.isInteger(r[i])) ? "intero" : "decimale";
}

const FORMATO_EXCEL: Record<FormatoNumero, string> = {
  euro: "#,##0.00", decimale: "#,##0.00", intero: "#,##0", percento: "0.0%", anno: "0",
};

/** Da sette colonne in su serve il foglio orizzontale; oltre otto anche il carattere piccolo. */
const eLarga = (t: Tabella) => t.colonne.length > 6;
const eFitta = (t: Tabella) => t.colonne.length > 8;

/** CSV per Excel italiano: punto e virgola, virgola decimale, niente formule. */
export function tabellaInCsv(t: Tabella): string {
  const cella = (v: Cella) => {
    if (v === null) return "";
    if (typeof v === "number") return String(v).replace(".", ",");
    const sicuro = /^[=+\-@]/.test(v) ? `'${v}` : v;
    return /[";\n\r]/.test(sicuro) ? `"${sicuro.replace(/"/g, '""')}"` : sicuro;
  };
  return [t.colonne.map(cella).join(";"), ...t.righe.map((r) => r.map(cella).join(";"))].join("\r\n");
}

/** Nome di foglio Excel valido e unico (31 caratteri, niente : \ / ? * [ ]). */
export function nomeFoglio(titolo: string, usati: Set<string>): string {
  const intero = titolo.replace(/[:\\/?*[\]]/g, " ").replace(/\s+/g, " ").trim() || "Foglio";
  const taglia = (max: number) => (intero.length <= max ? intero : intero.slice(0, max + 1).replace(/[\s·]+\S*$/, "") || intero.slice(0, max)).slice(0, max);
  const base = taglia(31);
  let nome = base;
  for (let i = 2; usati.has(nome.toLowerCase()); i++) nome = `${taglia(28)} ${i}`;
  usati.add(nome.toLowerCase());
  return nome;
}

export function nomeFile(intestazione: Intestazione, estensione: string): string {
  const base = intestazione.titolo.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
  return `${base}_${intestazione.anno}.${estensione}`;
}

function scaricaBlob(blob: Blob, nome: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = nome;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/** Al centesimo in ogni formato, anche per le tabelle calcolate nella pagina. */
const pulite = (sezioni: SezioneEsportata[]): SezioneEsportata[] =>
  sezioni.map((s) => ({ ...s, tabelle: s.tabelle.map((t) => ({ ...t, righe: t.righe.map((r) => r.map((v) => (typeof v === "number" ? cellaDa(v) : v))) })) }));

export async function scaricaXlsx(sezioniLette: SezioneEsportata[], intestazione: Intestazione): Promise<void> {
  const sezioni = pulite(sezioniLette);
  const ExcelJS = (await import("exceljs")).default;
  const { neutralizeXlsxCell } = await import("@/lib/csvExport");
  const wb = new ExcelJS.Workbook();
  wb.creator = "Edilizia In Cloud";
  wb.created = new Date();
  wb.title = intestazione.titolo;
  const usati = new Set<string>();

  const indice = wb.addWorksheet(nomeFoglio("Indice", usati));
  indice.columns = [{ width: 48 }, { width: 70 }];
  indice.addRow([intestazione.azienda ?? ""]).font = { bold: true, size: 14 };
  indice.addRow([`${intestazione.titolo} · ${intestazione.anno}`]).font = { bold: true, size: 12 };
  indice.addRow([`Generato il ${generatoIl()}`]).font = { italic: true, color: { argb: "FF6B7280" } };
  indice.addRow([]);
  indice.addRow(["Sezione", "Fogli"]).font = { bold: true };

  for (const s of sezioni) {
    const fogli: string[] = [];
    for (const t of s.tabelle) {
      const nome = nomeFoglio(t.titolo, usati);
      fogli.push(nome);
      const ws = wb.addWorksheet(nome);
      ws.addRow([t.titolo]).font = { bold: true, size: 12 };
      ws.addRow([`${intestazione.azienda ?? ""} · ${intestazione.anno}`]).font = { italic: true, color: { argb: "FF6B7280" } };
      ws.addRow([]);
      const testata = ws.addRow(t.colonne);
      testata.font = { bold: true };
      testata.eachCell((c) => { c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF3F4F6" } }; });
      let indiceRiga = 0;
      for (const r of t.righe) {
        const riga = ws.addRow(r.map((v) => (typeof v === "string" ? neutralizeXlsxCell(v) : v)));
        riga.eachCell((c, n) => {
          if (typeof c.value !== "number") return;
          const formato = formatoNumero(t, r, n - 1);
          c.numFmt = FORMATO_EXCEL[formato];
          // Percentuale vera di Excel: 41,5% e non 41,5.
          if (formato === "percento") c.value = c.value / 100;
        });
        if (t.forti?.includes(indiceRiga++)) {
          riga.font = { bold: true };
          riga.eachCell({ includeEmpty: true }, (c) => { c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF9FAFB" } }; });
        }
      }
      testata.eachCell((c, n) => { if (t.righe.some((r) => typeof r[n - 1] === "number")) c.alignment = { horizontal: "right" }; });
      ws.columns.forEach((col, i) => {
        const larghezza = Math.max(t.colonne[i]?.length ?? 10, ...t.righe.slice(0, 200).map((r) => (typeof r[i] === "number" ? numeroIt(r[i] as number) : String(r[i] ?? "")).length));
        col.width = Math.min(Math.max(larghezza + 2, 10), 70);
      });
      // Scorrendo restano fermi i titoli e, nelle tabelle larghe, il nome della riga.
      ws.views = [{ state: "frozen", ySplit: 4, xSplit: eLarga(t) ? (t.colonne[0] === "Codice" ? 2 : 1) : 0 }];
      if (!t.forti && t.righe.length > 15) ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4 + t.righe.length, column: t.colonne.length } };
      ws.pageSetup = { paperSize: 9, orientation: eLarga(t) ? "landscape" : "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: "4:4" };
    }
    indice.addRow([s.titolo, s.errore ? `Non disponibile: ${s.errore}` : fogli.join(", ") || "Nessun dato"]);
  }

  const buf = await wb.xlsx.writeBuffer();
  scaricaBlob(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), nomeFile(intestazione, "xlsx"));
}

export async function scaricaCsv(sezioniLette: SezioneEsportata[], intestazione: Intestazione): Promise<void> {
  const sezioni = pulite(sezioniLette);
  const tabelle = sezioni.flatMap((s) => s.tabelle);
  const bom = "﻿";
  if (tabelle.length === 1) {
    scaricaBlob(new Blob([bom + tabellaInCsv(tabelle[0])], { type: "text/csv;charset=utf-8" }), nomeFile(intestazione, "csv"));
    return;
  }
  const JSZip = (await import("jszip")).default;
  const zip = new JSZip();
  const usati = new Set<string>();
  tabelle.forEach((t, i) => {
    const nome = `${String(i + 1).padStart(2, "0")}_${nomeFoglio(t.titolo, usati).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "_").replace(/_$/, "")}.csv`;
    zip.file(nome, bom + tabellaInCsv(t));
  });
  const errori = sezioni.filter((s) => s.errore).map((s) => `${s.titolo}: ${s.errore}`);
  if (errori.length) zip.file("sezioni_non_disponibili.txt", errori.join("\r\n"));
  scaricaBlob(await zip.generateAsync({ type: "blob" }), nomeFile(intestazione, "zip"));
}

export function scaricaJson(sezioni: SezioneEsportata[], intestazione: Intestazione): void {
  const contenuto = {
    azienda: intestazione.azienda ?? null,
    titolo: intestazione.titolo,
    anno: intestazione.anno,
    generato_il: new Date().toISOString(),
    sezioni: Object.fromEntries(sezioni.map((s) => [s.chiave, s.errore ? { errore: s.errore } : s.dati])),
  };
  scaricaBlob(new Blob([JSON.stringify(contenuto, null, 2)], { type: "application/json" }), nomeFile(intestazione, "json"));
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const numeroIt = (n: number, decimali = 2) =>
  new Intl.NumberFormat("it-IT", { minimumFractionDigits: decimali, maximumFractionDigits: decimali, useGrouping: "always" as unknown as boolean }).format(n);

/** Un numero nel documento stampato; nelle tabelle fitte gli euro vanno senza centesimi, o non ci stanno. */
function numeroStampa(t: Tabella, r: Cella[], i: number): string {
  const v = r[i] as number;
  switch (formatoNumero(t, r, i)) {
    case "anno": return String(v);
    case "intero": return numeroIt(v, 0);
    case "percento": return `${numeroIt(v, 1)}%`;
    case "euro": return numeroIt(v, eFitta(t) ? 0 : 2);
    default: return numeroIt(v, eFitta(t) && (Number.isInteger(v) || Math.abs(v) >= 100) ? 0 : 2);
  }
}

/** Documento A4 da stampare o salvare in PDF, con tutte le tabelle. */
export function htmlEsportazione(sezioni: SezioneEsportata[], intestazione: Intestazione): string {
  const corpo = pulite(sezioni).map((s) => {
    const tabelle = s.errore
      ? `<p class="nota">Non disponibile: ${escapeHtml(s.errore)}</p>`
      : s.tabelle.length === 0
        ? `<p class="nota">Nessun dato.</p>`
        : s.tabelle.map((t) => `
          <div${eFitta(t) ? ' class="fitta"' : ""}>${t.titolo === s.titolo || t.titolo === `${s.titolo} ${intestazione.anno}` ? "" : `<h3>${escapeHtml(t.titolo)}</h3>`}
          <table>
            <thead><tr>${t.colonne.map((c, i) => `<th${t.righe.some((r) => typeof r[i] === "number") ? ' class="n"' : c === "Codice" ? ' class="c"' : ""}>${escapeHtml(c)}</th>`).join("")}</tr></thead>
            <tbody>${t.righe.map((r, k) => `<tr${t.forti?.includes(k) ? ' class="forte"' : ""}>${r.map((v, i) => typeof v === "number"
              ? `<td class="n">${numeroStampa(t, r, i)}</td>`
              : `<td${t.colonne[i] === "Valore" ? ' class="v"' : ""}>${escapeHtml(v ?? "")}</td>`).join("")}</tr>`).join("")}</tbody>
          </table></div>`).join("");
    return `<section${s.tabelle.some(eLarga) ? ' class="larga"' : ""}>${s.titolo === intestazione.titolo ? "" : `<h2>${escapeHtml(s.titolo)}</h2>`}${tabelle}</section>`;
  }).join("");
  return `<!doctype html><html lang="it"><head><meta charset="utf-8"><title>${escapeHtml(intestazione.titolo)} ${intestazione.anno}</title>
<style>
  @page { size: A4; margin: 14mm 12mm; }
  @page larga { size: A4 landscape; margin: 12mm 10mm; }
  .larga { page: larga; }
  .larga th, .larga td { padding: 2px 4px; }
  .fitta table { font-size: 6.5pt; }
  .fitta th, .fitta td { padding: 2px 3px; }
  tr.forte td { font-weight: 600; background: #f9fafb; }
  th.n, td.v { text-align: right; }
  th.c { width: 1%; }
  body { font-family: -apple-system, "Segoe UI", Roboto, Arial, sans-serif; font-size: 8.5pt; color: #111827; }
  header { border-bottom: 2px solid #111827; margin-bottom: 10px; padding-bottom: 6px; }
  header h1 { font-size: 15pt; margin: 0; }
  header p { margin: 2px 0 0; color: #6b7280; }
  section { page-break-inside: auto; margin-bottom: 14px; }
  h2, h3 { break-after: avoid; }
  h2 { font-size: 12pt; margin: 0 0 6px; }
  h3 { font-size: 10pt; margin: 10px 0 4px; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 6px; }
  thead { display: table-header-group; }
  tr { page-break-inside: avoid; }
  th, td { border-bottom: 1px solid #e5e7eb; padding: 3px 4px; text-align: left; vertical-align: top; }
  th { background: #f3f4f6; font-weight: 600; }
  td.n { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .nota { color: #6b7280; font-style: italic; }
</style></head><body>
<header${sezioni[0]?.tabelle.some(eLarga) ? ' class="larga"' : ""}><h1>${escapeHtml(intestazione.titolo)} · ${intestazione.anno}</h1>
<p>${escapeHtml(intestazione.azienda ?? "")}${intestazione.azienda ? " · " : ""}generato il ${escapeHtml(generatoIl())}</p></header>
${corpo}
</body></html>`;
}
