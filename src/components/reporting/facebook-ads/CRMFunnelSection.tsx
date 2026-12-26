import { useAuth } from "@/contexts/AuthContext";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Filter } from "lucide-react";
import { Attesa, BarreConfronto, DatoNonLetto, Pannello, Vuoto } from "@/components/dashboard/PezziCruscotti";
import { numeroReport, useDurata } from "@/components/reporting/PezziReport";
import { format } from "date-fns";
import type { DateRange } from "@/hooks/useMetaAdsReport";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { percentuale } from "@/lib/kpi/definizioniComuni";
import { preventivoAccettato } from "@/lib/reporting/commercialPerformanceReport";

interface Props {
  dateRange: DateRange;
  isConnected: boolean;
}

// regola comune: senza base «—», mai 0%
const fmtPct = (num: number, den: number) => {
  const p = percentuale(num, den);
  return p === null ? "—" : `${Math.round(p)}%`;
};

/**
 * Gli id passano nell'indirizzo della richiesta: con qualche centinaio di
 * contatti un solo `.in()` supera la lunghezza ammessa e la lettura fallisce in
 * silenzio (0 opportunità, 0 preventivi). Fino a 200 contatti resta una
 * richiesta sola, come prima.
 */
const ID_PER_RICHIESTA = 200;
export function aBlocchi<T>(valori: T[], quanti = ID_PER_RICHIESTA): T[][] {
  const blocchi: T[][] = [];
  for (let i = 0; i < valori.length; i += quanti) blocchi.push(valori.slice(i, i + quanti));
  return blocchi;
}

export default function CRMFunnelSection({ dateRange, isConnected }: Props) {
  const t = useT();
  const durata = useDurata();
  const { effectiveCompany } = useAuth();
  const companyId = (effectiveCompany as any)?.id;

  const dateStart = format(dateRange.from, "yyyy-MM-dd");
  const dateEnd = format(dateRange.to, "yyyy-MM-dd");

  // Lead events received in period
  const { data: funnelData, isLoading, isError, refetch } = useQuery({
    queryKey: ["meta-crm-funnel", companyId, dateStart, dateEnd],
    queryFn: async () => {
      if (!companyId) return null;

      // 1. Webhook events ricevuti (lead da Meta)
      const { count: eventsReceived, error: erroreEventi } = await supabase
        .from("integration_webhook_events")
        .select("id", { count: "exact", head: true })
        .eq("company_id", companyId)
        .eq("provider", "meta")
        .eq("event_type", "leadgen")
        .gte("received_at", `${dateStart}T00:00:00`)
        .lte("received_at", `${dateEnd}T23:59:59`);

      // 2. Contatti creati da Meta nel periodo
      const { data: contacts, count: contactsCreated, error: erroreContatti } = await supabase
        .from("marketing_contacts")
        .select("id, created_at", { count: "exact" })
        .eq("company_id", companyId)
        .eq("source", "Meta Lead Ads")
        .gte("created_at", `${dateStart}T00:00:00`)
        .lte("created_at", `${dateEnd}T23:59:59`);

      if (erroreEventi || erroreContatti) throw erroreEventi ?? erroreContatti;
      const contactIds = (contacts || []).map((c) => c.id);

      // 3. Opportunità create da contatti Meta nel periodo
      let opportunitiesCount = 0;
      if (contactIds.length > 0) {
        const conteggi = await Promise.all(aBlocchi(contactIds).map((ids) => supabase
          .from("marketing_opportunities")
          .select("id", { count: "exact", head: true })
          .eq("company_id", companyId)
          .is("deleted_at", null)
          .in("contact_id", ids)));
        if (conteggi.some((r) => r.error)) throw conteggi.find((r) => r.error)!.error;
        opportunitiesCount = conteggi.reduce((s, r) => s + (r.count || 0), 0);
      }

      // 4. Preventivi creati da contatti Meta nel periodo
      let preventiviCount = 0;
      let preventiviAccettati = 0;
      if (contactIds.length > 0) {
        // La tabella "marketing_quotes" non esiste: i preventivi stanno su
        // "quotes". Con l'errore ingoiato il funnel Meta mostrava sempre 0.
        const letture = await Promise.all(aBlocchi(contactIds).map((ids) => supabase
          .from("quotes")
          .select("id, status, signed_at")
          .eq("company_id", companyId)
          .is("deleted_at", null)
          .in("contact_id", ids)));
        if (letture.some((r) => r.error)) throw letture.find((r) => r.error)!.error;
        const quotes = letture.flatMap((r) => r.data || []);
        preventiviCount = quotes.length;
        // Gli stati veri sono al femminile: "accettata" e "convertita" (accettato
        // e già diventato commessa). Qui si cercava "accettato"/"firmato", che non
        // esistono: «Chiusi» restava a 0 per tutti. Stessa regola del report
        // commerciale (stato accettata/convertita, oppure firmato).
        preventiviAccettati = quotes.filter((q) => preventivoAccettato(q)).length;
      }

      // 5. Speed-to-lead: media secondi tra received_at e created_at del contatto
      let avgSpeedToLead: number | null = null;
      try {
        const { data: auditLogs } = await supabase
          .from("integration_audit_log")
          .select("metadata")
          .eq("company_id", companyId)
          .eq("action", "lead_processed")
          .gte("created_at", `${dateStart}T00:00:00`)
          .lte("created_at", `${dateEnd}T23:59:59`)
          .limit(100);

        const speeds = (auditLogs || [])
          .map((l) => (l.metadata as any)?.speed_to_lead_seconds)
          .filter((s) => typeof s === "number" && s > 0);

        if (speeds.length > 0) {
          avgSpeedToLead = speeds.reduce((a, b) => a + b, 0) / speeds.length;
        }
      } catch (_) {
        // speed_to_lead not available
      }

      return {
        eventsReceived: eventsReceived || 0,
        contactsCreated: contactsCreated || 0,
        opportunitiesCount,
        preventiviCount,
        preventiviAccettati,
        avgSpeedToLead,
      };
    },
    enabled: !!companyId && isConnected,
    staleTime: 2 * 60 * 1000,
  });

  if (!isConnected) return null;

  const f = funnelData;
  // Ogni passo con la quota del passo prima.
  const passi: [string, number, number | null][] = f ? [
    [t("Lead ricevuti da Meta"), f.eventsReceived, null],
    [t("Contatti nel CRM"), f.contactsCreated, f.eventsReceived],
    [t("Trattative"), f.opportunitiesCount, f.contactsCreated],
    [t("Preventivi"), f.preventiviCount, f.opportunitiesCount],
    [t("Preventivi accettati"), f.preventiviAccettati, f.preventiviCount],
  ] : [];

  return (
    <Pannello icona={Filter} titolo={t("Dal lead alla vendita")} tinta="cielo"
      nota={f?.avgSpeedToLead != null ? t("un lead entra nel CRM in {tempo}", { tempo: f.avgSpeedToLead < 60 ? t("{n} secondi", { n: Math.round(f.avgSpeedToLead) }) : durata(f.avgSpeedToLead / 60) }) : undefined}>
      {isLoading ? <Attesa righe={5} /> : isError ? <DatoNonLetto testo={t("Questi dati non sono arrivati: non vuol dire che sono zero.")} onRiprova={() => void refetch()} />
        : !passi.some(([, n]) => n > 0) ? <Vuoto>{t("Nessun lead arrivato da Meta nel periodo.")}</Vuoto>
        : <BarreConfronto righe={passi.map(([nome, n, prima]) => ({ id: nome, nome, valore: n, testo: numeroReport(n), nota: prima ? t("{percentuale} del passo prima", { percentuale: fmtPct(n, prima) }) : undefined }))} />}
    </Pannello>
  );
}
