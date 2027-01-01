import { leggiMotiviPerdita } from "@/lib/preventivi/motivoPerdita";
import { eScaduto, mapClassicoStato } from "@/lib/preventivi/statoUnificato";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { conCostiDalleRighe } from "@/lib/preventivi/costiDaRighe";
import { enrichCommercialOpportunities } from "@/lib/commercial/api";
import { giornoLocale, leggiReport, punteggiReport } from "@/lib/reporting/reportRows";
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";

import { supabase } from "@/integrations/supabase/client";
import {
  buildCommercialPerformanceReport,
  type CommercialAppointmentRow,
  type CommercialContactRow,
  type CommercialOpportunityRow,
  type CommercialOrderRow,
  type CommercialQuoteRow,
} from "@/lib/reporting/commercialPerformanceReport";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const table = (name: string) => (supabase as any).from(name);

export function useCommercialPerformanceReport({
  companyId,
  daysBack = 180,
  monthlyTargetCents,
  fromDate: fromDateProp,
  toDate: toDateProp,
  soloConfronto = false,
}: {
  companyId?: string;
  daysBack?: number;
  monthlyTargetCents?: number;
  fromDate?: string;
  toDate?: string;
  /** Il periodo di confronto guarda solo contatti e preventivi: il resto non si rilegge. */
  soloConfronto?: boolean;
}) {
  const { user, role, viewAsUserId } = useAuth();
  const { canViewMargins } = usePermissions();
  const { fromIso, toIso } = useMemo(() => {
    if (fromDateProp) {
      return { fromIso: fromDateProp, toIso: toDateProp ?? null };
    }
    const date = new Date();
    date.setUTCDate(date.getUTCDate() - daysBack);
    return { fromIso: date.toISOString(), toIso: null as string | null };
  }, [fromDateProp, toDateProp, daysBack]);

  const query = useQuery({
    queryKey: ["commercial-performance-report", companyId, fromIso, toIso, monthlyTargetCents, user?.id, role, viewAsUserId, soloConfronto, canViewMargins],
    queryFn: async () => {
      if (!companyId) {
        return emptyData();
      }

      const [contacts, appointments, quotes, opportunities, orders] = await Promise.all([
        fetchContacts(companyId, fromIso, toIso),
        soloConfronto ? [] : fetchAppointments(companyId, fromIso, toIso),
        fetchQuotes(companyId, fromIso, toIso, canViewMargins),
        soloConfronto ? [] : fetchOpportunities(companyId),
        soloConfronto ? [] : fetchOrders(companyId, fromIso, toIso),
      ]);

      return { contacts, appointments, quotes, opportunities, orders };
    },
    enabled: !!companyId,
    staleTime: 60_000,
  });

  const report = useMemo(
    () =>
      buildCommercialPerformanceReport({
        contacts: query.data?.contacts ?? [],
        appointments: query.data?.appointments ?? [],
        quotes: query.data?.quotes ?? [],
        opportunities: query.data?.opportunities ?? [],
        orders: query.data?.orders ?? [],
        monthlyTargetCents,
      }),
    [monthlyTargetCents, query.data],
  );

  return {
    report,
    rows: query.data ?? emptyData(),
    isLoading: query.isLoading,
    error: query.isError ? "Dati commerciali non disponibili" : null,
    refetch: query.refetch,
  };
}

function emptyData() {
  return {
    contacts: [] as CommercialContactRow[],
    appointments: [] as CommercialAppointmentRow[],
    quotes: [] as CommercialQuoteRow[],
    opportunities: [] as CommercialOpportunityRow[],
    orders: [] as CommercialOrderRow[],
  };
}

async function fetchContacts(companyId: string, fromDate: string, toDate: string | null): Promise<CommercialContactRow[]> {
    let q = table("marketing_contacts")
      .select("id, created_at, source, source_campaign_id, attr_source, attr_campaign, city, province, assigned_to, call_center_id, stato, tags, last_score_update, icp_score, lead_score, ai_score")
      .eq("company_id", companyId)
      .gte("created_at", fromDate)
      .is("deleted_at", null);
    if (toDate) q = q.lte("created_at", toDate);
    q = q.order("created_at", { ascending: false }).order("id");
    const rows = await leggiReport<CommercialContactRow>((da, a) => q.range(da, a));
    if (!rows.some(c => !c.last_score_update && [c.icp_score, c.lead_score].some(v => v != null && Number(v) === 0))) return rows;
    const { data, error } = await supabase.from("lead_scoring_config").select("company_id")
      .eq("company_id", companyId).maybeSingle();
    if (error) throw error;
    return rows.map(c => punteggiReport(c, !!data));
}

async function fetchAppointments(companyId: string, fromDate: string, toDate: string | null): Promise<CommercialAppointmentRow[]> {
    let q = table("appointments")
      .select("id, contact_id, assigned_to, appointment_date, appointment_type, order_id, status, is_completed, is_blocked_slot, calendar_id")
      .eq("company_id", companyId)
      .gte("appointment_date", giornoLocale(fromDate));
    if (toDate) q = q.lte("appointment_date", giornoLocale(toDate));
    q = q.order("appointment_date", { ascending: false }).order("id");
    return leggiReport<CommercialAppointmentRow>((da, a) => q.range(da, a));
}

async function fetchQuotes(companyId: string, fromDate: string, toDate: string | null, conMargini: boolean): Promise<CommercialQuoteRow[]> {
    let q = table("quotes")
      .select("id, contact_id, opportunity_id, quote_number, title, status, total, subtotal, discount_amount, discount_percent, prezzo_manuale, created_at, sent_at, signed_at, refused_at, refused_reason, salesperson_id, assigned_to, source, margine_totale_percentuale, margine_pct_snapshot, totale_costo_interno, totale_overhead")
      .eq("company_id", companyId)
      .gte("created_at", fromDate)
      .is("deleted_at", null);
    if (toDate) q = q.lte("created_at", toDate);
    q = q.order("created_at", { ascending: false }).order("id");
    const [lette, perdite] = await Promise.all([leggiReport<CommercialQuoteRow>((da, a) => q.range(da, a)), leggiMotiviPerdita(companyId)]);
    // Il motivo scritto dall'ufficio vale se è ancora perso e il cliente non ne ha dato uno.
    const righe = lette.map((r) => {
      const ufficio = perdite.get(r.id);
      return r.refused_reason || !ufficio || mapClassicoStato(r.status) !== "perso" || eScaduto(r.status) ? r : { ...r, refused_reason: ufficio.motivo };
    });
    // Il costo che manca in testata si somma dalle righe, solo per chi vede i margini: il report non mostra altro.
    return conMargini ? conCostiDalleRighe(supabase, companyId, righe) : righe;
}

async function fetchOpportunities(companyId: string): Promise<CommercialOpportunityRow[]> {
    const q = table("marketing_opportunities")
      // La probabilità della fase serve al forecast (stessa regola di vendite_opportunita).
      .select("id, pipeline_id, name, contact_id, assigned_to, status, value, probability, expected_close_date, next_action, next_action_date, updated_at, won_at, lost_at, created_at, source, lost_reason, loss_reason, lost_reason_category, competitor_won, fase:marketing_pipeline_stages!marketing_opportunities_stage_id_fkey(win_probability)")
      .eq("company_id", companyId)
      .is("deleted_at", null)
      .order("updated_at", { ascending: false })
      .order("id");
    const data = await leggiReport((da, a) => q.range(da, a));
    const visibili = await enrichCommercialOpportunities(data as CommercialOpportunityRow[],companyId);
    return (visibili as Array<CommercialOpportunityRow & { fase?: { win_probability?: number | null } | null }>).map(
      ({ fase, ...riga }) => ({ ...riga, stage_win_probability: fase?.win_probability ?? null }),
    );
}

async function fetchOrders(companyId: string, fromDate: string, toDate: string | null): Promise<CommercialOrderRow[]> {
    let q = table("orders")
      .select("id, order_code, opportunity_id, quote_id, quote_number, order_type, total_amount, created_at, status, fulfillment_status")
      .eq("company_id", companyId)
      .gte("created_at", fromDate)
      .is("deleted_at", null)
      .or("quote_id.not.is.null,opportunity_id.not.is.null");
    if (toDate) q = q.lte("created_at", toDate);
    q = q.order("created_at", { ascending: false }).order("id");
    const righe = await leggiReport<CommercialOrderRow>((da, a) => q.range(da, a));
    return righe.filter(o=>!/^(cancelled|canceled|annullato|annullata|void|deleted)$/i.test(o.status ?? ""));
}
