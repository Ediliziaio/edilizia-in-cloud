/**
 * Cruscotto → Marketing: i conti che la pagina fa sui dati già letti (23/12/2026).
 * Niente letture qui: si provano con i numeri a mano (`marketingCruscotto.test.ts`).
 */
import { format, parseISO } from "date-fns";
import type { FunnelStage, SalesPerformance, SourceAnalysis } from "@/hooks/useMarketingDashboard";
import { vinteSuChiuseRiga } from "@/components/marketing/dashboard/tassiDashboard";
import { dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";
import { formatEuroRiquadro } from "@/lib/controlloGestione/formatCG";
import { percentuale, rapporto } from "@/lib/kpi/definizioniComuni";
import { quotaPresenti } from "@/lib/kpi/presenze";

type Traduci = (testo: string, valori?: Record<string, string | number>) => string;

// ───────────────────────── Da fare adesso ─────────────────────────

/** La risposta di `marketing_da_fare`: i totali sono interi, le voci al massimo dieci. */
export interface DaFareMarketing {
  lead_da_contattare: { totale: number; voci: Array<{ id: string; nome: string | null; fonte: string | null; arrivato_il: string; commerciale: string | null }> };
  appuntamenti_da_esitare: { totale: number; voci: Array<{ id: string; titolo: string | null; data: string; contact_id: string | null; commerciale: string | null }> };
  preventivi_in_attesa: { totale: number; valore: number; voci: Array<{ id: string; titolo: string | null; imponibile: number; inviato_il: string; contact_id: string | null; commerciale: string | null }> };
  opportunita_ferme: { totale: number; valore: number; voci: Array<{ id: string; nome: string | null; fase: string | null; giorni: number; valore: number | null; contact_id: string | null; commerciale: string | null }> };
}

/** Le pagine che chi guarda può aprire: una riga che porta a un «accesso negato» non serve. */
export interface AccessiMarketing {
  lead: boolean;
  appuntamenti: boolean;
  preventivi: boolean;
  opportunita: boolean;
}

export interface RigaDaFare {
  id: "lead" | "appuntamenti" | "preventivi" | "opportunita";
  gravita: "urgente" | "attenzione";
  titolo: string;
  dettaglio: string;
  url: string;
  voci: Array<{ id: string; testo: string; url: string }>;
}

const VOCI_IN_VISTA = 3;
const ORA = 3_600_000;

/** «9 gg», «1 g», «4 h»: quanto aspetta, corto. */
function attesaCorta(dal: string, adesso: Date, t: Traduci): string {
  const ore = Math.max(0, Math.floor((adesso.getTime() - parseISO(dal).getTime()) / ORA));
  if (ore < 24) return t("{n} h", { n: ore });
  const giorni = Math.floor(ore / 24);
  return t(giorni === 1 ? "{n} g" : "{n} gg", { n: giorni });
}

/** La stessa attesa, scritta per intero dentro una frase. */
function attesaLunga(dal: string, adesso: Date, t: Traduci): string {
  const ore = Math.max(0, Math.floor((adesso.getTime() - parseISO(dal).getTime()) / ORA));
  if (ore < 24) return t(ore === 1 ? "{n} ora" : "{n} ore", { n: ore });
  const giorni = Math.floor(ore / 24);
  return t(giorni === 1 ? "{n} giorno" : "{n} giorni", { n: giorni });
}

/** I filtri con cui sono stati contati i numeri: il collegamento li porta con sé. */
export interface FiltriDaFare {
  persone: readonly string[];
  pipeline: string | null;
}

/** Preventivi e Opportunità filtrano una persona per volta: con due si aprono intere. */
const personaUnica = (persone: readonly string[]) => (persone.length === 1 ? persone[0] : null);
export const urlMaiContattati = (persone: readonly string[]) => `/azienda/marketing/contatti?filter=mai_contattati${persone.length > 0 ? `&assegnati=${persone.join(",")}` : ""}`;
export const urlPreventiviInAttesa = (persone: readonly string[]) => `/azienda/marketing/preventivi?stato=in_corso${personaUnica(persone) ? `&comm=${personaUnica(persone)}` : ""}`;

/** Una lista sola, dal più urgente: prima gli stessi lead comparivano in tre avvisi diversi. */
export function daFareMarketing(
  d: DaFareMarketing, puo: AccessiMarketing, t: Traduci, adesso: Date, filtri: FiltriDaFare = { persone: [], pipeline: null },
): RigaDaFare[] {
  const righe: RigaDaFare[] = [];
  const unica = personaUnica(filtri.persone);
  const giorno = (g: string) => format(parseISO(g), "d MMM", { locale: dateFnsCampo() });

  const lead = d.lead_da_contattare;
  if (puo.lead && lead.totale > 0) {
    const primo = lead.voci[0];
    const attesa = primo ? attesaLunga(primo.arrivato_il, adesso, t) : "";
    righe.push({
      id: "lead", gravita: "urgente",
      url: urlMaiContattati(filtri.persone),
      titolo: t(lead.totale === 1 ? "{n} lead mai contattato" : "{n} lead mai contattati", { n: lead.totale }),
      dettaglio: !primo ? "" : t(lead.totale === 1 ? "Aspetta da {tempo}" : "Il primo aspetta da {tempo}", { tempo: attesa }),
      voci: lead.voci.slice(0, VOCI_IN_VISTA).map((v) => ({
        id: v.id, url: `/azienda/marketing/contatti/${v.id}`,
        testo: `${v.nome || t("Senza nome")} · ${attesaCorta(v.arrivato_il, adesso, t)}`,
      })),
    });
  }

  const app = d.appuntamenti_da_esitare;
  if (puo.appuntamenti && app.totale > 0) {
    const apri = (v: { id: string; data: string }) => `/azienda/marketing/calendario?appuntamento=${v.id}&giorno=${v.data.slice(0, 10)}`;
    righe.push({
      // Il calendario si apre su oggi, dove un appuntamento passato non c'è: si va dritti al più recente.
      id: "appuntamenti", gravita: "attenzione", url: app.voci[0] ? apri(app.voci[0]) : "/azienda/marketing/calendario",
      titolo: t(app.totale === 1 ? "{n} appuntamento senza esito" : "{n} appuntamenti senza esito", { n: app.totale }),
      dettaglio: t("Segna se il cliente è venuto e com'è andata"),
      voci: app.voci.slice(0, VOCI_IN_VISTA).map((v) => ({
        id: v.id, url: apri(v),
        testo: `${v.titolo || t("Appuntamento")} · ${giorno(v.data)}`,
      })),
    });
  }

  const prev = d.preventivi_in_attesa;
  if (puo.preventivi && prev.totale > 0) {
    righe.push({
      id: "preventivi", gravita: "attenzione",
      url: urlPreventiviInAttesa(filtri.persone),
      titolo: t(prev.totale === 1 ? "{n} preventivo in attesa di risposta" : "{n} preventivi in attesa di risposta", { n: prev.totale }),
      dettaglio: Number(prev.valore) > 0
        ? t("Valgono {importo}, IVA esclusa", { importo: formatEuroRiquadro(Number(prev.valore)) })
        : t("Inviati, il cliente non ha ancora risposto"),
      voci: prev.voci.slice(0, VOCI_IN_VISTA).map((v) => ({
        id: v.id, url: `/azienda/marketing/preventivi/${v.id}`,
        testo: `${v.titolo || t("Preventivo")} · ${Number(v.imponibile) > 0 ? formatEuroRiquadro(Number(v.imponibile)) : giorno(v.inviato_il)}`,
      })),
    });
  }

  const opp = d.opportunita_ferme;
  if (puo.opportunita && opp.totale > 0) {
    righe.push({
      id: "opportunita", gravita: "attenzione",
      url: `/azienda/marketing/opportunita?status=open&ferme=1${unica ? `&assigned_to=${unica}` : ""}${filtri.pipeline ? `&pipeline=${filtri.pipeline}` : ""}`,
      titolo: t(opp.totale === 1 ? "{n} opportunità ferma" : "{n} opportunità ferme", { n: opp.totale }),
      dettaglio: Number(opp.valore) > 0
        ? t("Valgono {importo}: nessun contatto da troppo tempo", { importo: formatEuroRiquadro(Number(opp.valore)) })
        : t("Nessun contatto da troppo tempo"),
      voci: opp.voci.slice(0, VOCI_IN_VISTA).map((v) => ({
        id: v.id, url: `/azienda/marketing/opportunita?apri=${v.id}`,
        testo: `${v.nome || t("Senza nome")} · ${t(v.giorni === 1 ? "{n} g" : "{n} gg", { n: v.giorni })}`,
      })),
    });
  }
  return righe;
}

/**
 * I Contatti con dentro proprio i lead contati: stesso periodo, stesse persone, stessa fonte.
 * La pagina filtra una fonte per volta: con due o più il collegamento non c'è, invece di aprirne altri.
 */
export function indirizzoLead({ da, a, persone, fonti }: { da: Date; a: Date; persone: readonly string[]; fonti: readonly string[] }): string | undefined {
  if (fonti.length > 1) return undefined;
  const giorno = (d: Date) => format(d, "yyyy-MM-dd");
  return `/azienda/marketing/contatti?mese=${giorno(da)}..${giorno(a)}`
    + (persone.length > 0 ? `&assegnati=${persone.join(",")}` : "")
    + (fonti.length === 1 ? `&source=${encodeURIComponent(fonti[0])}` : "");
}

// ───────────────────────── Dal lead al contratto ─────────────────────────

export interface PassoPercorso {
  id: "arrivati" | "contattati" | "appuntamento" | "preventivo" | "contratto";
  valore: number;
  /** Quanti ogni cento lead arrivati; `null` sul primo passo e senza lead. */
  quota: number | null;
}

export function passiDelPercorso(t: { arrivati: number; presi: number; appuntamenti: number; preventivi: number; vinti: number }): PassoPercorso[] {
  const quota = (n: number) => {
    const p = percentuale(n, t.arrivati);
    return p === null ? null : Math.round(p);
  };
  return [
    { id: "arrivati", valore: t.arrivati, quota: null },
    { id: "contattati", valore: t.presi, quota: quota(t.presi) },
    { id: "appuntamento", valore: t.appuntamenti, quota: quota(t.appuntamenti) },
    { id: "preventivo", valore: t.preventivi, quota: quota(t.preventivi) },
    { id: "contratto", valore: t.vinti, quota: quota(t.vinti) },
  ];
}

// ───────────────────────── Le liste corte ─────────────────────────

/** Sette righe si leggono con un'occhiata: oltre, le sei più grandi e «le altre» insieme. */
const RIGHE_IN_VISTA = 7;
/** Le fonti stanno in un anello, un colore a testa: cinque tinte, cinque fonti. */
const FONTI_IN_VISTA = 5;
/** Il nome con cui il database raccoglie i contatti senza una fonte scritta: non è una fonte, è grigio. */
export const SENZA_FONTE = "Non specificata";

export interface RigaFase {
  /** Il nome della fase, oppure «altre» e «senza-fase». */
  id: string;
  nome: string;
  quante: number;
  valore: number;
  /** Solo su «altre»: quante fasi ci sono dentro. */
  altre?: number;
}

/** Le opportunità aperte oggi per fase; la somma è sempre il totale del riquadro in alto. */
export function fasiInFila(funnel: ReadonlyArray<Pick<FunnelStage, "name" | "position" | "count" | "total_value">>, aperte: number): RigaFase[] {
  const perNome = new Map<string, RigaFase & { posizione: number }>();
  for (const f of funnel) {
    const quante = Number(f.count) || 0;
    if (quante <= 0) continue;
    const nome = f.name.trim();
    const chiave = nome.toLowerCase();
    const prima = perNome.get(chiave);
    perNome.set(chiave, {
      id: chiave, nome: prima?.nome ?? nome,
      quante: (prima?.quante ?? 0) + quante,
      valore: (prima?.valore ?? 0) + (Number(f.total_value) || 0),
      posizione: Math.min(prima?.posizione ?? Infinity, f.position),
    });
  }
  const tutte = [...perNome.values()];
  const inOrdine = (righe: typeof tutte) => [...righe].sort((a, b) => a.posizione - b.posizione).map(({ posizione: _, ...r }): RigaFase => r);
  let righe = inOrdine(tutte);
  if (tutte.length > RIGHE_IN_VISTA) {
    const perQuantita = [...tutte].sort((a, b) => b.quante - a.quante);
    const resto = perQuantita.slice(RIGHE_IN_VISTA - 1);
    righe = [
      ...inOrdine(perQuantita.slice(0, RIGHE_IN_VISTA - 1)),
      { id: "altre", nome: "", quante: resto.reduce((s, r) => s + r.quante, 0), valore: resto.reduce((s, r) => s + r.valore, 0), altre: resto.length },
    ];
  }
  const mancanti = aperte - tutte.reduce((s, r) => s + r.quante, 0);
  return mancanti > 0 ? [...righe, { id: "senza-fase", nome: "", quante: mancanti, valore: 0 }] : righe;
}

export interface RigaCanale {
  id: string;
  nome: string;
  lead: number;
  contratti: number;
  costoPerLead: number | null;
  /** Speso su una fonte che non ha portato nessun lead. */
  spesaAVuoto?: number;
  altre?: number;
}

/** Da dove arrivano i lead. La spesa delle campagne non si divide per persona: col filtro sparisce il costo. */
export function canaliInFila(fonti: ReadonlyArray<Pick<SourceAnalysis, "source" | "leads" | "contracts_won" | "spend">>, { conSpesa }: { conSpesa: boolean }): RigaCanale[] {
  const riga = (id: string, nome: string, parti: typeof fonti): RigaCanale => {
    const lead = parti.reduce((s, f) => s + (Number(f.leads) || 0), 0);
    const spesa = conSpesa ? parti.reduce((s, f) => s + (Number(f.spend) || 0), 0) : 0;
    return {
      id, nome, lead,
      contratti: parti.reduce((s, f) => s + (Number(f.contracts_won) || 0), 0),
      costoPerLead: spesa > 0 ? rapporto(spesa, lead) : null,
      ...(spesa > 0 && lead === 0 ? { spesaAVuoto: spesa } : {}),
    };
  };
  const vive = fonti
    .filter((f) => Number(f.leads) > 0 || Number(f.contracts_won) > 0 || (conSpesa && Number(f.spend) > 0))
    .sort((a, b) => Number(b.leads) - Number(a.leads) || Number(b.contracts_won) - Number(a.contracts_won) || a.source.localeCompare(b.source));
  const vere = vive.filter((f) => f.source !== SENZA_FONTE);
  if (vere.length <= FONTI_IN_VISTA) return vive.map((f) => riga(f.source, f.source, [f]));
  const resto = vere.slice(FONTI_IN_VISTA - 1);
  return [
    ...vive.filter((f) => !resto.includes(f)).map((f) => riga(f.source, f.source, [f])),
    // Il costo di fonti diverse messe insieme non dice niente su nessuna.
    { ...riga("altre", "", resto), costoPerLead: null, altre: resto.length },
  ];
}

// ───────────────────────── I commerciali ─────────────────────────

/** Una persona di `marketing_attivita_team`, i campi che servono qui. */
export interface PersonaAttiva {
  user_id: string;
  name: string;
  chiamate: number;
  note: number;
  messaggi: number;
  /** Chiamate, note, messaggi e cambi di fase, contati una volta. */
  interventi: number;
  appuntamenti: number;
  effettuati: number;
  no_show: number;
  da_esitare: number;
  ultima_attivita: string | null;
}

export interface LeadPersona {
  user_id: string | null;
  name: string;
  arrivati: number;
  ore_presa_mediana: number | null;
}

/** `null` = dato non letto o senza base: si scrive «—», mai zero. */
export interface RigaCommerciale {
  id: string;
  nome: string;
  lead: number | null;
  orePrimoContatto: number | null;
  appuntamenti: number;
  presenti: number | null;
  contratti: number;
  valore: number;
  vinteSuChiuse: number | null;
  attivita: number | null;
}

const NESSUNO = "nessuno";

/** Vendite, lead ricevuti e lavoro della stessa persona su una riga: prima erano tre tabelle in tre schede. */
export function righeCommerciali({ vendite, lead, attivita, callCenter }: {
  vendite: readonly SalesPerformance[];
  lead: readonly LeadPersona[] | undefined;
  attivita: readonly PersonaAttiva[] | undefined;
  /** Gli operatori del call center: con sole telefonate non sono una riga, hanno la loro dashboard. */
  callCenter?: ReadonlySet<string>;
}): RigaCommerciale[] {
  const nomi = new Map<string, string>();
  const segna = (id: string | null, nome: string) => { const k = id ?? NESSUNO; if (!nomi.has(k)) nomi.set(k, nome); };
  vendite.forEach((v) => segna(v.user_id, v.name));
  lead?.forEach((l) => segna(l.user_id, l.name));
  attivita?.forEach((p) => segna(p.user_id, p.name));

  const righe = [...nomi].map(([id, nome]): RigaCommerciale => {
    const v = vendite.find((x) => (x.user_id ?? NESSUNO) === id);
    const l = lead?.find((x) => (x.user_id ?? NESSUNO) === id);
    const p = attivita?.find((x) => x.user_id === id);
    const presenti = p && quotaPresenti({ presentati: p.effettuati, assenti: p.no_show, senzaEsito: p.da_esitare });
    return {
      id, nome,
      lead: lead ? l?.arrivati ?? 0 : null,
      orePrimoContatto: l?.ore_presa_mediana ?? null,
      appuntamenti: Number(v?.appointments_set) || 0,
      presenti: presenti == null ? null : Math.round(presenti),
      contratti: Number(v?.contracts_won) || 0,
      valore: Number(v?.revenue) || 0,
      vinteSuChiuse: v ? vinteSuChiuseRiga(v) : null,
      attivita: attivita ? (id === NESSUNO ? null : p?.interventi ?? 0) : null,
    };
  });
  return righe
    .filter((r) => r.lead || r.appuntamenti || r.contratti || r.valore || r.vinteSuChiuse !== null || (r.attivita && !callCenter?.has(r.id)))
    .sort((a, b) => Number(a.id === NESSUNO) - Number(b.id === NESSUNO)
      || b.valore - a.valore || b.contratti - a.contratti || b.appuntamenti - a.appuntamenti
      || (b.lead ?? 0) - (a.lead ?? 0) || a.nome.localeCompare(b.nome));
}
