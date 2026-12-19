import {
  isGoogleAttributedContact,
  isMetaAttributedContact,
  type MetaAttributedContactLike,
} from "@/lib/ads/crmAttribution";
import { percentuale, rapporto, tassiCommerciali } from "@/lib/kpi/definizioniComuni";

export type AdsCallCenterPlatform = "meta" | "google";
export type AdsCallCenterProviderFilter = AdsCallCenterPlatform | "all";

export interface AdsCallCenterContactRow extends MetaAttributedContactLike {
  id: string;
  created_at?: string | null;
}

export interface AdsCallCenterCallRow {
  id: string;
  contact_id?: string | null;
  outcome?: string | null;
  started_at?: string | null;
  duration_sec?: number | string | null;
}

export interface AdsCallCenterAppointmentRow {
  id: string;
  contact_id?: string | null;
  status?: string | null;
}

/**
 * I tassi e le medie sono `null` quando manca il divisore (nessun lead, nessuna
 * chiamata con orario, nessuna risposta con durata): «nessun dato», non 0.
 */
export interface AdsCallCenterMetrics {
  leads: number;
  calledLeads: number;
  answeredLeads: number;
  totalCalls: number;
  /** Appuntamenti non annullati dei lead della campagna. */
  appointments: number;
  /** Lead chiamati almeno una volta ogni 100 lead. */
  calledRatePct: number | null;
  /** Tasso di contatto comune: lead che hanno risposto ogni 100 lead. */
  contactRatePct: number | null;
  attemptsPerLead: number | null;
  avgSpeedToLeadMin: number | null;
  speedSamples: number;
  avgAnsweredDurationMin: number | null;
  answeredDurationSamples: number;
  /** Tasso di fissaggio comune: appuntamenti ogni 100 lead. */
  appointmentRatePct: number | null;
}

export interface AdsCallCenterReportRow {
  id: string;
  platform: AdsCallCenterPlatform;
  campaignKey: string;
  campaignName: string;
  sourceLabel: string;
  metrics: AdsCallCenterMetrics;
}

interface BuildInput {
  contacts: AdsCallCenterContactRow[];
  calls: AdsCallCenterCallRow[];
  appointments?: AdsCallCenterAppointmentRow[];
  provider?: AdsCallCenterProviderFilter;
}

interface MutableReportRow {
  platform: AdsCallCenterPlatform;
  campaignKey: string;
  campaignName: string;
  sourceLabel: string;
  contactIds: Set<string>;
  calledContactIds: Set<string>;
  answeredContactIds: Set<string>;
  totalCalls: number;
  appointments: number;
  speedSumMin: number;
  speedSamples: number;
  answeredDurationSumMin: number;
  answeredDurationSamples: number;
}

export function buildAdsCallCenterReportRows(input: BuildInput): AdsCallCenterReportRow[] {
  const provider = input.provider ?? "all";
  const rows = new Map<string, MutableReportRow>();
  const callsByContact = groupByContact(input.calls);
  const appointmentsByContact = groupByContact(input.appointments ?? []);

  for (const contact of input.contacts) {
    const platform = inferContactPlatform(contact);
    if (!platform || !providerMatches(platform, provider)) continue;

    const identity = buildCampaignIdentity(contact, platform);
    const row = ensureRow(rows, platform, identity);
    row.contactIds.add(contact.id);

    const calls = callsByContact.get(contact.id) ?? [];
    if (calls.length > 0) row.calledContactIds.add(contact.id);
    row.totalCalls += calls.length;

    if (calls.some((call) => isAnsweredOutcome(call.outcome))) {
      row.answeredContactIds.add(contact.id);
    }

    const firstCall = firstStartedCall(calls);
    const speedMin = firstCall ? minutesBetween(contact.created_at, firstCall.started_at) : null;
    if (speedMin !== null) {
      row.speedSumMin += speedMin;
      row.speedSamples += 1;
    }

    for (const call of calls) {
      if (!isAnsweredOutcome(call.outcome)) continue;
      const durationMin = Number(call.duration_sec ?? 0) / 60;
      if (Number.isFinite(durationMin) && durationMin > 0) {
        row.answeredDurationSumMin += durationMin;
        row.answeredDurationSamples += 1;
      }
    }

    row.appointments += (appointmentsByContact.get(contact.id) ?? []).filter(
      (appointment) => !isCancelledStatus(appointment.status),
    ).length;
  }

  return Array.from(rows.values())
    .map((row) => ({
      id: `${row.platform}:${row.campaignKey}`,
      platform: row.platform,
      campaignKey: row.campaignKey,
      campaignName: row.campaignName,
      sourceLabel: row.sourceLabel,
      metrics: buildMetrics({
        leads: row.contactIds.size,
        calledLeads: row.calledContactIds.size,
        answeredLeads: row.answeredContactIds.size,
        totalCalls: row.totalCalls,
        appointments: row.appointments,
        speedSumMin: row.speedSumMin,
        speedSamples: row.speedSamples,
        answeredDurationSumMin: row.answeredDurationSumMin,
        answeredDurationSamples: row.answeredDurationSamples,
      }),
    }))
    .sort((a, b) => b.metrics.appointments - a.metrics.appointments || b.metrics.answeredLeads - a.metrics.answeredLeads);
}

export function summarizeAdsCallCenterReportRows(
  rows: AdsCallCenterReportRow[],
  provider: AdsCallCenterProviderFilter = "all",
): AdsCallCenterMetrics {
  const relevantRows = provider === "all" ? rows : rows.filter((row) => row.platform === provider);
  return buildMetrics(
    relevantRows.reduce(
      (acc, row) => ({
        leads: acc.leads + row.metrics.leads,
        calledLeads: acc.calledLeads + row.metrics.calledLeads,
        answeredLeads: acc.answeredLeads + row.metrics.answeredLeads,
        totalCalls: acc.totalCalls + row.metrics.totalCalls,
        appointments: acc.appointments + row.metrics.appointments,
        // Media pesata sui campioni: si ricostruisce la somma, non si fa la media delle medie.
        speedSumMin: acc.speedSumMin + (row.metrics.avgSpeedToLeadMin ?? 0) * row.metrics.speedSamples,
        speedSamples: acc.speedSamples + row.metrics.speedSamples,
        answeredDurationSumMin:
          acc.answeredDurationSumMin + (row.metrics.avgAnsweredDurationMin ?? 0) * row.metrics.answeredDurationSamples,
        answeredDurationSamples: acc.answeredDurationSamples + row.metrics.answeredDurationSamples,
      }),
      {
        leads: 0,
        calledLeads: 0,
        answeredLeads: 0,
        totalCalls: 0,
        appointments: 0,
        speedSumMin: 0,
        speedSamples: 0,
        answeredDurationSumMin: 0,
        answeredDurationSamples: 0,
      },
    ),
  );
}

function buildMetrics(input: {
  leads: number;
  calledLeads: number;
  answeredLeads: number;
  totalCalls: number;
  appointments: number;
  speedSumMin: number;
  speedSamples: number;
  answeredDurationSumMin: number;
  answeredDurationSamples: number;
}): AdsCallCenterMetrics {
  // Contatto e fissaggio dalle definizioni comuni: tutti e due sui lead.
  const tassi = tassiCommerciali({
    lead: input.leads,
    contattati: input.answeredLeads,
    appuntamentiFissati: input.appointments,
  });
  return {
    leads: input.leads,
    calledLeads: input.calledLeads,
    answeredLeads: input.answeredLeads,
    totalCalls: input.totalCalls,
    appointments: input.appointments,
    calledRatePct: pct(input.calledLeads, input.leads),
    contactRatePct: round(tassi.tassoContatto, 1),
    attemptsPerLead: round(rapporto(input.totalCalls, input.leads), 2),
    avgSpeedToLeadMin: round(rapporto(input.speedSumMin, input.speedSamples), 1),
    speedSamples: input.speedSamples,
    avgAnsweredDurationMin: round(rapporto(input.answeredDurationSumMin, input.answeredDurationSamples), 1),
    answeredDurationSamples: input.answeredDurationSamples,
    appointmentRatePct: round(tassi.tassoFissaggio, 1),
  };
}

/** Vero se il contatto arriva da un annuncio (Meta o Google): solo di questi servono chiamate e appuntamenti. */
export function contattoDaAnnuncio(contact: AdsCallCenterContactRow): boolean {
  return inferContactPlatform(contact) !== null;
}

function inferContactPlatform(contact: AdsCallCenterContactRow): AdsCallCenterPlatform | null {
  const google = isGoogleAttributedContact(contact);
  const meta = isMetaAttributedContact(contact);
  if (google && !meta) return "google";
  if (meta && !google) return "meta";
  if (google) return "google";
  if (meta) return "meta";
  return null;
}

function buildCampaignIdentity(contact: AdsCallCenterContactRow, platform: AdsCallCenterPlatform) {
  const campaignId = platform === "google" ? contact.google_campaign_id : contact.meta_campaign_id;
  const fallbackName = platform === "google" ? "Google Ads senza campagna" : "Meta Ads senza campagna";
  const name =
    cleanLabel(contact.attr_campaign) ||
    cleanLabel(contact.source_campaign_id) ||
    cleanLabel(campaignId) ||
    cleanLabel(contact.source) ||
    fallbackName;

  return {
    key: normalizeLookup(campaignId || contact.source_campaign_id || contact.attr_campaign || name),
    name,
    sourceLabel: cleanLabel(contact.attr_source) || cleanLabel(contact.source) || platformLabel(platform),
  };
}

function ensureRow(
  rows: Map<string, MutableReportRow>,
  platform: AdsCallCenterPlatform,
  identity: { key: string; name: string; sourceLabel: string },
) {
  const campaignKey = identity.key || normalizeLookup(identity.name) || "unknown";
  const mapKey = `${platform}:${campaignKey}`;
  const existing = rows.get(mapKey);
  if (existing) return existing;

  const row: MutableReportRow = {
    platform,
    campaignKey,
    campaignName: identity.name,
    sourceLabel: identity.sourceLabel,
    contactIds: new Set(),
    calledContactIds: new Set(),
    answeredContactIds: new Set(),
    totalCalls: 0,
    appointments: 0,
    speedSumMin: 0,
    speedSamples: 0,
    answeredDurationSumMin: 0,
    answeredDurationSamples: 0,
  };
  rows.set(mapKey, row);
  return row;
}

function groupByContact<T extends { contact_id?: string | null }>(rows: T[]) {
  const grouped = new Map<string, T[]>();
  for (const row of rows) {
    if (!row.contact_id) continue;
    const list = grouped.get(row.contact_id) ?? [];
    list.push(row);
    grouped.set(row.contact_id, list);
  }
  return grouped;
}

function firstStartedCall(calls: AdsCallCenterCallRow[]) {
  return calls
    .filter((call) => Boolean(call.started_at))
    .sort((a, b) => new Date(a.started_at!).getTime() - new Date(b.started_at!).getTime())[0];
}

function minutesBetween(from: string | null | undefined, to: string | null | undefined) {
  if (!from || !to) return null;
  const fromMs = new Date(from).getTime();
  const toMs = new Date(to).getTime();
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || toMs < fromMs) return null;
  return round((toMs - fromMs) / 60_000, 1);
}

export function isAnsweredOutcome(outcome: string | null | undefined) {
  const value = normalizeLookup(outcome);
  return ["answered", "connected", "completed", "success", "contacted", "risposto", "contattato"].includes(value);
}

function isCancelledStatus(status: string | null | undefined) {
  const value = normalizeLookup(status);
  return ["cancelled", "canceled", "annullato", "no_show"].includes(value);
}

function providerMatches(platform: AdsCallCenterPlatform, provider: AdsCallCenterProviderFilter) {
  return provider === "all" || provider === platform;
}

function cleanLabel(value: string | null | undefined) {
  return typeof value === "string" && value.trim() ? value.trim() : "";
}

function platformLabel(platform: AdsCallCenterPlatform) {
  return platform === "google" ? "Google Ads" : "Meta Ads";
}

function normalizeLookup(value: unknown) {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ");
}

/** Percentuale a un decimale dalle definizioni comuni: `null` se il totale è zero. */
function pct(value: number, total: number): number | null {
  return round(percentuale(value, total), 1);
}

function round(value: number, decimals: number): number;
function round(value: number | null, decimals: number): number | null;
function round(value: number | null, decimals: number): number | null {
  if (value === null) return null;
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}
