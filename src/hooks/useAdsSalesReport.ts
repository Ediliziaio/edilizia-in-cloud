import { appuntamentoDiVendita, venditeDelPeriodo, isWonStatus } from "@/lib/reporting/definizioniReport";
import { enrichCommercialOpportunities } from "@/lib/commercial/api";
import { giornoLocale, leggiReport, perContatti, type FinestraAds } from "@/lib/reporting/reportRows";
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";

import { supabase } from "@/integrations/supabase/client";
import {
  buildAdsSalesReportRows,
  summarizeAdsSalesReportRows,
  type AdsSalesAppointmentRow,
  type AdsSalesContactRow,
  type AdsSalesCostRow,
  type AdsSalesOpportunityRow,
  type AdsSalesProviderFilter,
} from "@/lib/reporting/adsSalesReport";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const table = (name: string) => (supabase as any).from(name);

export function useAdsSalesReport({
  companyId,
  daysBack = 180, finestra,
  provider = "all",
}: {
  companyId?: string;
  daysBack?: number; finestra?: FinestraAds;
  provider?: AdsSalesProviderFilter;
}) {
  const fromDefault = useMemo(() => {
    const date = new Date();
    date.setUTCDate(date.getUTCDate() - daysBack);
    return date.toISOString();
  }, [daysBack]);

  const fromDate = finestra?.da ?? fromDefault;
  const toDate = finestra?.a;
  const query = useQuery({
    queryKey: ["ads-sales-report", companyId, daysBack, provider, finestra?.da, toDate],
    queryFn: async () => {
      if (!companyId) {
        return {
          contacts: [] as AdsSalesContactRow[],
          opportunities: [] as AdsSalesOpportunityRow[],
          appointments: [] as AdsSalesAppointmentRow[],
          costs: [] as AdsSalesCostRow[],
        };
      }

      const contacts = await fetchContacts(companyId, fromDate, toDate);
      const contactIds = contacts.map((contact) => contact.id).filter(Boolean);
      const [opportunities, appointments, costs] = await Promise.all([
        fetchOpportunities(companyId, contactIds, fromDate, toDate),
        fetchAppointments(companyId, contactIds, fromDate, toDate),
        fetchCosts(companyId, fromDate, toDate),
      ]);

      return { contacts, opportunities, appointments, costs };
    },
    enabled: !!companyId,
    staleTime: 60_000,
  });

  const rows = useMemo(
    () =>
      buildAdsSalesReportRows({
        contacts: query.data?.contacts ?? [],
        opportunities: query.data?.opportunities ?? [],
        appointments: query.data?.appointments ?? [],
        costs: query.data?.costs ?? [],
        provider,
      }),
    [provider, query.data],
  );
  const totals = useMemo(() => summarizeAdsSalesReportRows(rows, provider), [provider, rows]);

  return {
    rows,
    totals,
    isLoading: query.isLoading,
    error: query.isError ? "Dati delle campagne non disponibili" : null,
    refetch: query.refetch,
  };
}

async function fetchContacts(companyId: string, fromDate: string, toDate?: string): Promise<AdsSalesContactRow[]> {
  const fullSelect =
    "id, source, source_campaign_id, attr_source, attr_medium, attr_campaign, attr_content, meta_campaign_id, meta_adset_id, meta_ad_id, google_campaign_id, google_ad_group_id, google_ad_id, gclid, wbraid, gbraid, created_at";
  const fallbackSelect =
    "id, source, source_campaign_id, attr_source, attr_medium, attr_campaign, attr_content, created_at";


  const load = (fields: string) => leggiReport<AdsSalesContactRow>((da, a) => {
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
  return (await perContatti(ids, lotto => leggiReport<AdsSalesAppointmentRow>((da, a) => {
    let q = table("appointments").select("id, contact_id, status, is_completed, appointment_type, order_id, is_blocked_slot, calendar_id").eq("company_id", companyId).in("contact_id", lotto);
    if (toDate) q = q.gte("appointment_date", giornoLocale(fromDate)).lte("appointment_date", giornoLocale(toDate));
    return q.order("id").range(da, a);
  }))).filter(appuntamentoDiVendita);
}


/** Trattative dei contatti arrivati nel periodo; delle vinte, solo quelle vinte nel periodo (`venditeDelPeriodo`). */
async function fetchOpportunities(companyId: string, ids: string[], fromDate: string, toDate?: string) {
  const righe = await perContatti(ids, lotto => leggiReport<AdsSalesOpportunityRow>((da, a) => {
    let q = table("marketing_opportunities").select("id, pipeline_id, contact_id, status, value, won_at, created_at").eq("company_id", companyId)
      .is("deleted_at", null).in("contact_id", lotto);
    if (toDate) q = q.lte("created_at", toDate);
    return q.order("id").range(da, a);
  }));
  const vinte = venditeDelPeriodo(righe, new Date(fromDate), toDate ? new Date(toDate) : new Date());
  // Solo per le vinte serve sapere se chi guarda può vederne l'importo.
  return [...righe.filter((o) => !isWonStatus(o.status)), ...await enrichCommercialOpportunities(vinte, companyId)];
}

function fetchCosts(companyId: string, fromDate: string, toDate?: string) {
  return leggiReport<AdsSalesCostRow>((da, a) => {
    let q = table("campaign_costs").select("source, campaign_name, spend_amount").eq("company_id", companyId)
      .gte("date", giornoLocale(fromDate));
    if (toDate) q = q.lte("date", giornoLocale(toDate));
    return q.order("id").range(da, a);
  });
}

function isSchemaFallbackError(err: unknown) {
  const msg = String((err as Error)?.message ?? err);
  return msg.includes("schema cache") || msg.includes("does not exist") || msg.includes("column");
}
