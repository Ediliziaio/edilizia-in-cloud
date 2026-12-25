import { giornoLocale } from "./reportRows";
// ============================================================================
// commercialAnalytics — statistiche diagnostiche per la reportistica CRM-vendite.
// Lavora sulle righe GIÀ scaricate (nessuna query nuova). Stesse unità della lib
// report (importi in euro → cents con ×100). Riusa isOpenOpportunity per coerenza.
// ============================================================================
import {
  isMarketingCalendarAppointment,
  isOpenOpportunity,
  isSalesAppointment,
  quoteMarginPesato,
  type CommercialAppointmentRow,
  type CommercialContactRow,
  type CommercialOpportunityRow,
  type CommercialOrderRow,
  type CommercialQuoteRow,
} from "@/lib/reporting/commercialPerformanceReport";
import { mediaPesata, percentuale } from "@/lib/kpi/definizioniComuni";

function toNum(value: number | string | null | undefined): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}
function toCents(value: number | string | null | undefined): number {
  const n = toNum(value);
  return n === null ? 0 : Math.round(n * 100);
}
function parseDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}
function roundOne(n: number): number {
  return Math.round(n * 10) / 10;
}
function cleanSource(value: string | null | undefined): string {
  const v = (value ?? "").trim();
  return v === "" ? "Diretto / Altro" : v;
}

/** Un appuntamento di vendita del calendario commerciale: non una consegna né un inizio lavori. */
const diVendita = (a: CommercialAppointmentRow) => isMarketingCalendarAppointment(a) && isSalesAppointment(a);

// ── A) Conversioni per stadio (funnel a coorte di contatti) ────────────────
export interface FunnelConversion {
  lead: number;
  appuntamenti: number; // PRIMI appuntamenti: contatti distinti con ≥1 appuntamento marketing
  appuntamentiTotali: number; // tutti gli appuntamenti marketing (primi + follow-up)
  preventivi: number;
  vinti: number;
  convLeadAppt: number | null; // %
  convApptQuote: number | null;
  convQuoteWon: number | null;
}

export function gruppiVolumi(rows: {
  contacts: CommercialContactRow[];
  appointments: CommercialAppointmentRow[];
  quotes: CommercialQuoteRow[];
  orders: CommercialOrderRow[];
  /** Le opportunità vinte nel periodo (`venditeDelPeriodo`). */
  vendite?: CommercialOpportunityRow[];
}) {
  const quoteById = new Map(rows.quotes.map((q) => [q.id, q]));
  // Solo appuntamenti del CALENDARIO MARKETING. "appuntamenti" = PRIMI (contatti
  // distinti): un lead con 3 appuntamenti conta 1 (il suo primo), non 3.
  const marketingAppts = rows.appointments.filter(diVendita);
  const apptContacts = new Set(marketingAppts.map((a) => a.contact_id).filter(Boolean));
  const quoteContacts = new Set(rows.quotes.map((q) => q.contact_id).filter(Boolean));
  // Un cliente è chi ha una trattativa vinta; vale anche la commessa nata dal suo preventivo, dove le trattative non si usano.
  const wonContacts = new Set([
    ...(rows.vendite ?? []).map((o) => o.contact_id),
    ...rows.orders.map((o) => quoteById.get(o.quote_id ?? "")?.contact_id),
  ].filter(Boolean));

  return [rows.contacts.map(c=>c.id), [...apptContacts], [...quoteContacts], [...wonContacts]]
    .map(ids=>ids.filter((id): id is string=>!!id));
}

export function buildFunnelConversion(rows: Parameters<typeof gruppiVolumi>[0]): FunnelConversion {
  const [leads, apptContacts, quoteContacts, wonContacts] = gruppiVolumi(rows);
  const lead = leads.length;
  const appuntamenti = apptContacts.length;
  const appuntamentiTotali = rows.appointments.filter(diVendita).length;
  const preventivi = quoteContacts.length;
  const vinti = wonContacts.length;
  const pct = (n: number, d: number) => {
    const p = percentuale(n, d);
    return p === null ? null : roundOne(p);
  };

  return {
    lead,
    appuntamenti,
    appuntamentiTotali,
    preventivi,
    vinti,
    convLeadAppt: pct(appuntamenti, lead),
    convApptQuote: pct(preventivi, appuntamenti),
    convQuoteWon: pct(vinti, preventivi),
  };
}

// ── B) Fatturato + margine per fonte ───────────────────────────────────────
export interface SourceBreakdownRow {
  source: string;
  lead: number;
  vinti: number;
  /** Il venduto. `null` se un importo non si può vedere. */
  fatturatoCents: number | null;
  marginePct: number | null;
}

export function buildSourceBreakdown(
  contacts: CommercialContactRow[],
  quotes: CommercialQuoteRow[],
  /** Le opportunità vinte nel periodo (`venditeDelPeriodo`). */
  vendite: CommercialOpportunityRow[],
): SourceBreakdownRow[] {
  const sourceOf = (c: CommercialContactRow) => cleanSource(c.source ?? c.attr_source);
  const contactSource = new Map(contacts.map((c) => [c.id, sourceOf(c)]));

  // margini: % e valore di ogni preventivo della fonte, per la media pesata sul valore
  type Acc = { lead: number; vinti: number; fatturatoCents: number | null; margini: Array<{ pct: number; valore: number }> };
  const acc = new Map<string, Acc>();
  const ensure = (s: string): Acc => {
    let entry = acc.get(s);
    if (!entry) {
      entry = { lead: 0, vinti: 0, fatturatoCents: 0, margini: [] };
      acc.set(s, entry);
    }
    return entry;
  };

  for (const c of contacts) ensure(sourceOf(c)).lead += 1;
  for (const q of quotes) {
    const s = contactSource.get(q.contact_id ?? "") ?? "Diretto / Altro";
    const m = quoteMarginPesato(q);
    if (m) ensure(s).margini.push(m);
  }
  // La fonte della trattativa, poi quella del contatto: come `vendite_per_fonte`.
  for (const o of vendite) {
    const e = ensure(o.source?.trim() || contactSource.get(o.contact_id ?? "") || cleanSource(null));
    e.vinti += 1;
    e.fatturatoCents = e.fatturatoCents === null || o.value_visible === false ? null : e.fatturatoCents + toCents(o.value);
  }

  return [...acc.entries()]
    .map(([source, v]) => {
      // pesata sul valore dei preventivi, non la media semplice delle percentuali
      const m = mediaPesata(v.margini, (r) => r.pct, (r) => r.valore);
      return {
        source,
        lead: v.lead,
        vinti: v.vinti,
        fatturatoCents: v.fatturatoCents,
        marginePct: m === null ? null : roundOne(m),
      };
    })
    .sort((a, b) => (b.fatturatoCents ?? 0) - (a.fatturatoCents ?? 0) || b.lead - a.lead);
}

// ── C) Sales velocity: tolta il 25/11/2026. Era una seconda velocity, con regole diverse da
// get_sales_velocity; quella vera sta in Reportistica → Oggi.

// ── D) Pipeline ferma (aging) ──────────────────────────────────────────────
export interface PipelineAging {
  stale60: number;
  stale90: number;
  staleValueCents: number;
}

export function buildPipelineAging(
  opportunities: CommercialOpportunityRow[],
  now: Date = new Date(),
): PipelineAging {
  const open = opportunities.filter((o) => isOpenOpportunity(o.status));
  let stale60 = 0;
  let stale90 = 0;
  let staleValueCents = 0;
  for (const o of open) {
    const ref = parseDate(o.updated_at) ?? parseDate(o.created_at);
    if (!ref) continue;
    const ageDays = (now.getTime() - ref.getTime()) / 86_400_000;
    if (ageDays > 60) stale60 += 1;
    if (ageDays > 90) {
      stale90 += 1;
      staleValueCents += toCents(o.value);
    }
  }
  return { stale60, stale90, staleValueCents };
}

// Ogni fase richiede quella precedente sullo stesso contatto, nel periodo.
// Il calendario conserva solo il giorno. A parità di giorno ammettiamo la sequenza.
export function gruppiPercorso(rows: Parameters<typeof buildFunnelConversion>[0]) {
  const valid = (date?: string | null): date is string => !!date && Number.isFinite(Date.parse(date));
  const leads = new Map(rows.contacts.map(c => [c.id, c.created_at]));
  const primi = new Map<string, string>();
  let incontri = 0;
  for (const a of rows.appointments) {
    const id = a.contact_id;
    if (!id || !diVendita(a) ||
        /^(cancelled|canceled|annullato|annullata)$/i.test(a.status ?? "") || !valid(a.appointment_date)) continue;
    const ingresso = leads.get(id);
    const giorno = giornoLocale(a.appointment_date);
    if (!valid(ingresso) || giorno < giornoLocale(ingresso)) continue;
    incontri++;
    if (giorno < (primi.get(id) ?? "9999-12-31")) primi.set(id, giorno);
  }
  const offerte = new Map<string, { id: string; quando: number }>();
  for (const q of rows.quotes) {
    const id = q.contact_id;
    if (!id || !primi.has(id) || !valid(q.created_at) || giornoLocale(q.created_at) < primi.get(id)!) continue;
    if (Date.parse(q.created_at) < Date.parse(leads.get(id)!)) continue;
    offerte.set(q.id, {id, quando: Date.parse(q.created_at)});
  }
  const clienti = new Set([...offerte.values()].map(q => q.id));
  const vinti = new Set<string>();
  for (const o of rows.orders) {
    const q = offerte.get(o.quote_id ?? "");
    if (q && valid(o.created_at) && Date.parse(o.created_at) >= q.quando && !/^(cancelled|canceled|annullato|annullata)$/i.test(o.status ?? "")) vinti.add(q.id);
  }
  for (const o of rows.vendite ?? []) {
    const id = o.contact_id;
    if (id && clienti.has(id) && valid(o.won_at) && giornoLocale(o.won_at) >= primi.get(id)!) vinti.add(id);
  }
  return { ids:[[...leads.keys()], [...primi.keys()], [...clienti], [...vinti]], incontri };
}

export function percorsoLead(rows: Parameters<typeof buildFunnelConversion>[0]): FunnelConversion {
  const {ids:[leads,primi,clienti,vinti],incontri} = gruppiPercorso(rows);
  const pct = (n: number, d: number) => d ? roundOne(100*n/d) : null;
  return { lead: leads.length, appuntamenti: primi.length, appuntamentiTotali: incontri, preventivi: clienti.length, vinti: vinti.length,
    convLeadAppt: pct(primi.length, leads.length), convApptQuote: pct(clienti.length, primi.length), convQuoteWon: pct(vinti.length, clienti.length) };
}

export function simulaObiettivo(targetCents:number, ordiniCents:number, ticketCents:number, chiusura:number, prenotazione:number) {
  if (!Number.isSafeInteger(targetCents) || targetCents<=0 || !Number.isSafeInteger(ordiniCents)) return null;
  const gap = Math.max(0, targetCents-ordiniCents);
  const clienti = !gap ? 0 : ticketCents>0 && Number.isSafeInteger(ticketCents) ? Math.ceil(gap/ticketCents) : null;
  const necessari = (n:number|null, pct:number) => n===0 ? 0 : n!==null && pct>0 && pct<=100 ? Math.ceil(n*100/pct) : null;
  const appuntamenti = necessari(clienti,chiusura);
  return {gap, clienti, appuntamenti, lead:necessari(appuntamenti,prenotazione)};
}
