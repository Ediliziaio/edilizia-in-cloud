import { appuntamentoDiVendita } from "@/lib/reporting/definizioniReport";
import { giornoLocale, leggiReport, perContatti, type FinestraAds } from "@/lib/reporting/reportRows";
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";

import { supabase } from "@/integrations/supabase/client";
import {
  buildAdsCallCenterReportRows,
  contattoDaAnnuncio,
  summarizeAdsCallCenterReportRows,
  type AdsCallCenterAppointmentRow,
  type AdsCallCenterCallRow,
  type AdsCallCenterContactRow,
  type AdsCallCenterProviderFilter,
} from "@/lib/reporting/adsCallCenterReport";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const table = (name: string) => (supabase as any).from(name);

export function useAdsCallCenterReport({
  companyId,
  daysBack = 180, finestra,
  provider = "all",
}: {
  companyId?: string;
  daysBack?: number; finestra?: FinestraAds;
  provider?: AdsCallCenterProviderFilter;
}) {
  const fromDefault = useMemo(() => {
    const date = new Date();
    date.setUTCDate(date.getUTCDate() - daysBack);
    return date.toISOString();
  }, [daysBack]);

  const fromDate = finestra?.da ?? fromDefault;
  const toDate = finestra?.a;
  const query = useQuery({
    queryKey: ["ads-callcenter-report", companyId, daysBack, provider, finestra?.da, toDate],
    queryFn: async () => {
      if (!companyId) {
        return {
          contacts: [] as AdsCallCenterContactRow[],
          calls: [] as AdsCallCenterCallRow[],
          appointments: [] as AdsCallCenterAppointmentRow[],
        };
      }

      const contacts = await fetchContacts(companyId, fromDate, toDate);
      // Solo i contatti arrivati dagli annunci: il report scarta gli altri, inutile leggerne le chiamate.
      const contactIds = contacts.filter(contattoDaAnnuncio).map((contact) => contact.id).filter(Boolean);
      const [calls, appointments] = await Promise.all([
        fetchCalls(companyId, contactIds, fromDate, toDate),
        fetchAppointments(companyId, contactIds, fromDate, toDate),
      ]);

      return { contacts, calls, appointments };
    },
    enabled: !!companyId,
    staleTime: 60_000,
  });

  const rows = useMemo(
    () =>
      buildAdsCallCenterReportRows({
        contacts: query.data?.contacts ?? [],
        calls: query.data?.calls ?? [],
        appointments: query.data?.appointments ?? [],
        provider,
      }),
    [provider, query.data],
  );
  const totals = useMemo(() => summarizeAdsCallCenterReportRows(rows, provider), [provider, rows]);

  return {
    rows,
    totals,
    isLoading: query.isLoading,
    error: query.isError ? "Dati delle campagne non disponibili" : null,
    refetch: query.refetch,
  };
}

async function fetchContacts(companyId: string, fromDate: string, toDate?: string): Promise<AdsCallCenterContactRow[]> {
  const fullSelect =
    "id, source, source_campaign_id, attr_source, attr_medium, attr_campaign, attr_content, meta_campaign_id, meta_adset_id, meta_ad_id, google_campaign_id, google_ad_group_id, google_ad_id, gclid, wbraid, gbraid, created_at";
  const fallbackSelect =
    "id, source, source_campaign_id, attr_source, attr_medium, attr_campaign, attr_content, created_at";


  const load = (fields: string) => leggiReport<AdsCallCenterContactRow>((da, a) => {
    let q = table("marketing_contacts").select(fields).eq("company_id", companyId).is("deleted_at", null).gte("created_at", fromDate);
    if (toDate) q = q.lte("created_at", toDate);
    return q.order("created_at").order("id").range(da, a);
  });
  try { return await load(fullSelect); } catch (error) {
    if (!isSchemaFallbackError(error)) throw error;
    return load(fallbackSelect);
  }
}

async function fetchAppointments(companyId: string, ids: string[], fromDate: string, toDate?: string) {
  return (await perContatti(ids, lotto => leggiReport<AdsCallCenterAppointmentRow>((da, a) => {
    let q = table("appointments").select("id, contact_id, status, is_completed, appointment_type, order_id, is_blocked_slot, calendar_id").eq("company_id", companyId).in("contact_id", lotto);
    if (toDate) q = q.gte("appointment_date", giornoLocale(fromDate)).lte("appointment_date", giornoLocale(toDate));
    return q.order("id").range(da, a);
  }))).filter(appuntamentoDiVendita);
}


function fetchCalls(companyId: string, ids: string[], fromDate: string, toDate?: string) {
  return perContatti(ids, lotto => leggiReport<AdsCallCenterCallRow>((da, a) => {
    let q = table("call_logs").select("id, contact_id, outcome, started_at, duration_sec").eq("company_id", companyId)
      .in("contact_id", lotto).gte("started_at", fromDate);
    if (toDate) q = q.lte("started_at", toDate);
    return q.order("id").range(da, a);
  }));
}

function isSchemaFallbackError(err: unknown) {
  const msg = String((err as Error)?.message ?? err);
  return msg.includes("schema cache") || msg.includes("does not exist") || msg.includes("column");
}
