import { supabase } from "@/integrations/supabase/client";

// Fonti con una misura aziendale diretta. Non equivalgono a sessioni o accessi.
export const activitySources = {
  modulo_bagni_attivo: "bgn_progetti",
  modulo_climatizzazione_attivo: "clm_progetti",
  modulo_elettrico_attivo: "ele_progetti",
  modulo_fotovoltaico_attivo: "fv_progetti",
  modulo_termoidraulico_attivo: "idr_progetti",
  modulo_pavimenti_attivo: "pav_progetti",
  modulo_piscine_attivo: "pis_progetti",
  modulo_ristrutturazione_attivo: "rst_progetti",
  modulo_serramenti_attivo: "sr_progetti",
  modulo_tetti_attivo: "tet_progetti",
  email_marketing: "email_campaigns",
  sms_marketing: "sms_campaigns",
  whatsapp: "whatsapp_messages",
  preventivi_crm: "quotes",
  render_ai: "render_sessions",
} as const;
export type ActivityKey = keyof typeof activitySources;
export const unitFor = (key: string, count: number) =>
  (
    ({
      email_marketing: count === 1 ? "campagna" : "campagne",
      sms_marketing: count === 1 ? "campagna" : "campagne",
      whatsapp: count === 1 ? "messaggio" : "messaggi",
      preventivi_crm: count === 1 ? "preventivo" : "preventivi",
      render_ai: count === 1 ? "sessione" : "sessioni",
    }) as Record<string, string>
  )[key] ?? (count === 1 ? "progetto" : "progetti");

export async function readActivity(companyId: string, keys: string[]) {
  const since = new Date(Date.now() - 30 * 86400000).toISOString();
  const result: Record<string, number | null> = {};
  const pending = Object.keys(activitySources).filter((key) =>
    keys.includes(key),
  ) as ActivityKey[];
  async function worker() {
    for (let key = pending.pop(); key; key = pending.pop()) {
      const table = activitySources[key];
      try {
        const query = supabase
          .from(table)
          .select("id", { head: true, count: "exact" })
          .eq("company_id", companyId)
          .gte("created_at", since);
        if (table.endsWith("_progetti") || table === "quotes")
          query.is("deleted_at", null);
        const { count, error } = await query;
        result[key] = error ? null : count;
      } catch {
        result[key] = null;
      }
    }
  }
  await Promise.all([worker(), worker(), worker()]);
  return result;
}

export type PlanRule = {
  feature_key: string;
  access_level?: string | null;
  is_enabled: boolean;
};
export function planLabel(
  flag: { key: string; plans_included: string[] | null },
  rules: PlanRule[] | undefined,
  slug: string | null,
) {
  if (!rules) return "Da verificare";
  const rule = rules.find((r) => r.feature_key === flag.key);
  if (rule)
    return rule.access_level === "preview"
      ? "Anteprima"
      : (rule.access_level ? rule.access_level === "enabled" : rule.is_enabled)
        ? "Inclusa"
        : "Esclusa";
  if (!slug && flag.plans_included?.length) return "Da verificare";
  return slug && flag.plans_included?.includes(slug) ? "Inclusa" : "Generale";
}

// Chiavi usate dalle pagine indipendentemente dal catalogo dei moduli vendita.
export const runtimeFeatures = [
  "cantieri_avanzati",
  "controllo_gestione_v1",
  "crm_modulo",
  "documenti",
  "export_pdf",
  "sales_os",
  "crm_advanced_access",
  "crm_public_calendars",
  "crm_self_booking",
  "dashboard_builder_v1",
  "fatturazione",
  "preventivi_analisi_costi",
  "surveys_module",
  "crm_advanced_attribution",
  "crm_booking_branding",
  "crm_channel_analytics",
  "crm_multiple_google_calendars",
  "crm_private_calendars",
  "silvio_crea_commessa",
  ...Object.keys(activitySources),
];
