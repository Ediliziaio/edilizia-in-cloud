/**
 * Come si leggono i numeri del Call Center (Dashboard e Report). `null` vuol dire «non misurabile»:
 * una pagina che scrive 0% dove nessuno ha registrato niente dice una cosa falsa sull'operatore.
 *
 * Le formule stanno in `@/lib/kpi/definizioniComuni`: qui c'è solo l'arrotondamento per lo schermo
 * e il modo di sommare gli operatori in un team (sui totali, mai media delle medie).
 */
import type { NumeriCallCenter } from "@/hooks/useCallCenterDashboard";
import type { CallCenterKPI } from "@/hooks/useCallCenterReport";
import {
  giornoLocale,
  mediaPesata,
  percentuale as percentualeComune,
  rapporto,
  tassiCommerciali,
} from "@/lib/kpi/definizioniComuni";

/** Sotto questa quota di appuntamenti con esito, la percentuale di presenza non vuol dire niente. */
export const QUOTA_MINIMA_ESITI = 0.5;

type Numero = number | null | undefined;

/** Arrotonda per lo schermo; «nessun dato» resta «nessun dato». */
export function arrotonda(v: Numero, decimali = 1): number | null {
  if (typeof v !== "number" || !Number.isFinite(v)) return null;
  const f = 10 ** decimali;
  return Math.round(v * f) / f;
}

/** Percentuale a un decimale; `null` se il totale è zero o manca. */
export function percentuale(parte: Numero, totale: Numero): number | null {
  return arrotonda(percentualeComune(parte, totale), 1);
}

/** «42,5%» oppure «—» quando il dato non c'è. */
export function testoPercento(v: Numero, locale?: string): string {
  return typeof v === "number" && Number.isFinite(v) ? `${v.toLocaleString(locale)}%` : "—";
}

/** Un numero con la sua unità, oppure «—» quando il dato non c'è. */
export function testoNumero(v: Numero, unita = "", locale?: string): string {
  return typeof v === "number" && Number.isFinite(v) ? `${v.toLocaleString(locale)}${unita}` : "—";
}

/**
 * Il colore di un tasso rispetto a due soglie. Senza dato non c'è giudizio: `null`
 * (chi disegna usa un colore neutro, mai rosso né verde).
 */
export function fasciaSoglie(
  v: Numero,
  soglie: readonly [number, number],
  meglioSeMinore = false,
): "buono" | "medio" | "scarso" | null {
  if (typeof v !== "number" || !Number.isFinite(v)) return null;
  if (meglioSeMinore) return v <= soglie[0] ? "buono" : v <= soglie[1] ? "medio" : "scarso";
  return v >= soglie[1] ? "buono" : v >= soglie[0] ? "medio" : "scarso";
}

/**
 * Il giorno di calendario da passare alle funzioni del report (`YYYY-MM-DD`).
 * Non `toISOString()`: il primo del mese a mezzanotte, in Italia, in UTC è ancora
 * l'ultimo giorno del mese prima, e il periodo partiva un giorno indietro.
 */
export function giornoPeriodo(d: Date): string {
  return giornoLocale(d);
}

export function presenza(n: NumeriCallCenter): number | null {
  const conEsito = n.svolti_presentati + n.svolti_assenti;
  if (!n.svolti_totale || conEsito / n.svolti_totale < QUOTA_MINIMA_ESITI) return null;
  return percentuale(n.svolti_presentati, conEsito);
}

export function indicatori(n: NumeriCallCenter) {
  return {
    contatto: percentuale(n.contatti_raggiunti, n.contatti_chiamati),
    appSuRaggiunti: percentuale(n.appuntamenti_fissati, n.contatti_raggiunti),
    appSuAssegnati: percentuale(n.lead_con_appuntamento, n.lead_assegnati),
    entro5Min: percentuale(n.entro_5_min, n.lead_chiamati),
    chiamateAlGiorno: arrotonda(rapporto(n.chiamate, n.giorni_attivi), 1),
    tentativiPerContatto: arrotonda(rapporto(n.chiamate, n.contatti_chiamati), 1),
    presenza: presenza(n),
  };
}

export function formattaMinuti(minuti: number | null): string {
  if (minuti == null) return "—";
  if (minuti < 60) return `${Math.round(minuti)} min`;
  if (minuti < 60 * 24) return `${Math.round(minuti / 6) / 10} ore`;
  return `${Math.round(minuti / 144) / 10} giorni`;
}

// ───────────────────────── Report: KPI per operatore ─────────────────────────

/**
 * I tassi di un operatore (o del team) ricalcolati dai suoi conteggi, ognuno con
 * il suo denominatore scritto nel nome:
 *  - `tasso_contatto` è sui lead LAVORATI (quelli chiamati almeno una volta);
 *  - `contattoSuiLead` è la definizione comune: contattati ogni 100 lead assegnati;
 *  - fissaggio (`tasso_app_su_assegnati`) sui lead, show rate sui fissati.
 */
export function tassiOperatore(k: Pick<CallCenterKPI,
  "lead_assegnati" | "lead_lavorati" | "lead_contattati" | "tentativi_totali" | "appuntamenti_fissati" | "show_up_count">) {
  const comuni = tassiCommerciali({
    lead: k.lead_assegnati,
    contattati: k.lead_contattati,
    appuntamentiFissati: k.appuntamenti_fissati,
    appuntamentiSvolti: k.show_up_count,
  });
  return {
    pct_lead_lavorati: percentuale(k.lead_lavorati, k.lead_assegnati),
    tasso_contatto: percentuale(k.lead_contattati, k.lead_lavorati),
    contattoSuiLead: arrotonda(comuni.tassoContatto, 1),
    tentativi_per_contatto: arrotonda(rapporto(k.tentativi_totali, k.lead_contattati), 2),
    tasso_app_su_contattati: percentuale(k.appuntamenti_fissati, k.lead_contattati),
    tasso_app_su_assegnati: arrotonda(comuni.tassoFissaggio, 1),
    tasso_show_up: arrotonda(comuni.showRate, 1),
  };
}

/**
 * Il KPI del team dall'elenco per operatore. I conteggi si sommano e i tassi si
 * calcolano sui totali. I tempi medi e le quote «entro 5 minuti» arrivano dal
 * database già come medie per operatore: si pesano sui lead che ognuno ha
 * lavorato (o contattato, per la durata), così chi ha gestito 200 lead non conta
 * quanto chi ne ha gestiti 3. La mediana di un team non si ricava dalle mediane
 * degli operatori: resta `null`, salvo quando un solo operatore ha il dato.
 */
export function aggregaKpiTeam(kpiList: ReadonlyArray<CallCenterKPI> | null | undefined): CallCenterKPI | null {
  if (!kpiList?.length) return null;
  const somma = (campo: keyof CallCenterKPI) =>
    kpiList.reduce((s, k) => s + (Number(k[campo]) || 0), 0);

  const conteggi = {
    lead_assegnati: somma("lead_assegnati"),
    lead_lavorati: somma("lead_lavorati"),
    lead_contattati: somma("lead_contattati"),
    tentativi_totali: somma("tentativi_totali"),
    appuntamenti_fissati: somma("appuntamenti_fissati"),
    show_up_count: somma("show_up_count"),
  };
  const pesataSuiLavorati = (campo: keyof CallCenterKPI) =>
    arrotonda(mediaPesata(kpiList, (k) => k[campo] as Numero, (k) => k.lead_lavorati), 1);
  const conMediana = kpiList.filter((k) => typeof k.median_speed_to_lead_min === "number");

  return {
    operatore_id: "tutti",
    nome_operatore: "Tutto il Team",
    email_operatore: "",
    ...conteggi,
    ...tassiOperatore(conteggi),
    avg_speed_to_lead_min: pesataSuiLavorati("avg_speed_to_lead_min"),
    median_speed_to_lead_min: conMediana.length === 1 ? conMediana[0].median_speed_to_lead_min : null,
    pct_entro_5min: pesataSuiLavorati("pct_entro_5min"),
    pct_entro_1ora: pesataSuiLavorati("pct_entro_1ora"),
    pct_oltre_24ore: pesataSuiLavorati("pct_oltre_24ore"),
    durata_media_min: arrotonda(
      mediaPesata(kpiList, (k) => k.durata_media_min, (k) => k.lead_contattati),
      1,
    ),
    // Ogni operatore divide per gli stessi giorni lavorativi del periodo: la somma è il ritmo del team.
    chiamate_per_giorno: arrotonda(somma("chiamate_per_giorno"), 1) ?? 0,
    giorni_lavorati: kpiList.reduce((m, k) => Math.max(m, k.giorni_lavorati ?? 0), 0),
  };
}

/** Giorni dal lunedì al venerdì fra due giorni di calendario (`YYYY-MM-DD`), estremi compresi. */
export function giorniLavorativi(inizio: string, fine: string): number {
  const [a, m, g] = inizio.slice(0, 10).split("-").map(Number);
  const [a2, m2, g2] = fine.slice(0, 10).split("-").map(Number);
  const ultimo = Date.UTC(a2, m2 - 1, g2);
  let n = 0;
  for (let t = Date.UTC(a, m - 1, g); t <= ultimo; t += 86_400_000) {
    const giorno = new Date(t).getUTCDay();
    if (giorno !== 0 && giorno !== 6) n += 1;
  }
  return n;
}

/**
 * Chiamate al giorno sui giorni lavorativi GIÀ PASSATI del periodo (18/12/2026).
 * Il database divide per i giorni dell'intero periodo: il 3 del mese «Mese corrente»
 * divideva le chiamate di tre giorni per ventidue, e la media usciva un settimo del vero.
 * Qui il periodo si ferma a oggi; un periodo tutto nel passato non cambia.
 */
export function conChiamateAlGiorno<T extends Pick<CallCenterKPI, "tentativi_totali" | "chiamate_per_giorno">>(
  righe: T[], inizio: string, fine: string, oggi: string,
): T[] {
  const fineVera = fine < oggi ? fine : oggi;
  if (fineVera < inizio) return righe;
  const giorni = Math.max(1, giorniLavorativi(inizio, fineVera));
  return righe.map((r) => ({ ...r, chiamate_per_giorno: arrotonda((r.tentativi_totali ?? 0) / giorni, 1) ?? 0 }));
}

