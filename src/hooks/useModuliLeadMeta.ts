/**
 * I moduli lead di Facebook e Instagram di un'azienda: quali sono, quanti contatti hanno portato, se la ricezione è viva,
 * e l'importazione dei contatti passati.
 *
 * Lo usano la pagina delle aziende (Impostazioni → Lead Facebook e Instagram) e la scheda Facebook del superadmin
 * (Impostazioni → Integrazioni), che lavora per il CRM della piattaforma: l'azienda la dice chi chiama.
 */
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { queryKeys } from "@/lib/queryKeys";
import { userErrorMessage } from "@/lib/userErrorMessage";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;

export function useModuliLeadMeta(companyId: string | undefined, integrationId: string | undefined) {
  const t = useT();
  const [backfillingFormId, setBackfillingFormId] = useState<string | null>(null);

  // Get forms
  const { data: forms = [], isLoading, isError: formsError } = useQuery({
    queryKey: queryKeys.metaForms.forms(companyId, integrationId),
    queryFn: async () => {
      if (!companyId || !integrationId) return [];
      const { data, error } = await supabase
        .from("meta_lead_forms")
        .select("*")
        .eq("company_id", companyId)
        .eq("integration_id", integrationId)
        .order("form_name");
      if (error) throw error;
      return data || [];
    },
    enabled: !!companyId && !!integrationId,
  });

  // Quanti contatti ha portato ogni modulo, e quando è arrivato l'ultimo. Una richiesta piccola per modulo (un
  // conteggio esatto e la data più recente) invece di scaricare tutti gli eventi con il loro contenuto: una risposta si
  // ferma a 1.000 righe e un'azienda ne ha 1.726, quindi i totali erano troppo bassi e la pagina pesante.
  const formIds = useMemo(() => forms.map((f) => String(f.form_id)), [forms]);
  const { data: leadCounts = {}, isError: leadCountsError } = useQuery({
    queryKey: [...queryKeys.metaForms.leadCounts(companyId), "per-modulo", formIds],
    queryFn: async () => {
      const coppie = await Promise.all(
        formIds.map(async (formId) => {
          const totale = await supabase
            .from("integration_webhook_events")
            .select("id", { count: "exact", head: true })
            .eq("company_id", companyId)
            .eq("provider", "meta")
            .eq("event_type", "leadgen")
            .eq("status", "processed")
            .eq("payload->>form_id", formId);
          const ultimo = await supabase
            .from("integration_webhook_events")
            .select("received_at")
            .eq("company_id", companyId)
            .eq("provider", "meta")
            .eq("event_type", "leadgen")
            .eq("status", "processed")
            .eq("payload->>form_id", formId)
            .order("received_at", { ascending: false })
            .limit(1);
          if (totale.error) throw totale.error;
          if (ultimo.error) throw ultimo.error;
          return [formId, { total: totale.count ?? 0, lastAt: (ultimo.data?.[0]?.received_at as string | undefined) ?? null }] as const;
        }),
      );
      return Object.fromEntries(coppie) as Record<string, { total: number; lastAt: string | null }>;
    },
    enabled: !!companyId && formIds.length > 0,
  });

  // Get pages for name lookup
  const { data: pages = [] } = useQuery({
    queryKey: queryKeys.metaForms.pages(companyId, integrationId),
    queryFn: async () => {
      if (!companyId || !integrationId) return [];
      const { data, error } = await supabase
        .from("meta_assets")
        .select("id, asset_id, asset_name, selected")
        .eq("company_id", companyId)
        .eq("integration_id", integrationId)
        .eq("asset_type", "page");
      if (error) throw error;
      return data || [];
    },
    enabled: !!companyId && !!integrationId,
  });

  // Ricezione dei contatti: l'ultimo contatto arrivato da Meta e quanti negli ultimi 7 giorni (solo contatti già
  // entrati nel CRM, gli stessi che si contano per modulo).
  const { data: webhookHealth } = useQuery({
    queryKey: [...queryKeys.metaForms.leadCounts(companyId), "health"],
    queryFn: async () => {
      if (!companyId) return null;
      const sevenDaysAgo = new Date(Date.now() - 7 * 86400000).toISOString();
      const { data, count, error } = await supabase
        .from("integration_webhook_events")
        .select("id, received_at, status", { count: "exact" })
        .eq("company_id", companyId)
        .eq("provider", "meta")
        .eq("event_type", "leadgen")
        .eq("status", "processed")
        .gte("received_at", sevenDaysAgo)
        .order("received_at", { ascending: false })
        .limit(1);
      if (error) throw error;
      const lastEvent = data?.[0] || null;
      const recentCount = count ?? 0;
      // Health determination: >0 events in 7d = healthy; no events = unknown; last event >48h = warn
      const hoursSinceLast = lastEvent
        ? (Date.now() - new Date(lastEvent.received_at).getTime()) / 3600000
        : null;
      const health: "healthy" | "warn" | "unknown" =
        !lastEvent ? "unknown" :
        hoursSinceLast !== null && hoursSinceLast > 48 ? "warn" : "healthy";
      return { lastEvent, recentCount, hoursSinceLast, health };
    },
    enabled: !!companyId,
    staleTime: 2 * 60 * 1000,
  });

  const getPageName = (pageAssetId: string | null) => {
    if (!pageAssetId) return "—";
    const page = pages.find((p) => p.id === pageAssetId);
    return page?.asset_name || "Pagina sconosciuta";
  };

  const importaPassati = async (formId: string) => {
    setBackfillingFormId(formId);
    try {
      const { data: session } = await supabase.auth.getSession();
      if (!session?.session?.access_token) throw new Error("Sessione scaduta, ricarica la pagina");
      if (!integrationId) throw new Error("Integrazione non trovata");
      const res = await fetch(`${SUPABASE_URL}/functions/v1/meta-api-proxy`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.session.access_token}`,
          apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
        },
        body: JSON.stringify({
          action: "backfill-leads",
          form_id: formId,
          company_id: companyId,
          integration_id: integrationId,
        }),
      });
      if (!res.ok) {
        let msg = `Meta non ha risposto (errore ${res.status})`;
        try {
          const body = await res.json();
          if (body?.error) msg = body.error;
        } catch { /* no-op */ }
        throw new Error(msg);
      }
      toast.success(t("Importazione avviata"), {
        description: t("I contatti passati arrivano nei prossimi minuti: ricarica la pagina tra un paio di minuti."),
      });
    } catch (err) {
      toast.error(t("Importazione non riuscita"), {
        description: userErrorMessage(err, "Riprova tra poco."),
      });
    } finally {
      setBackfillingFormId(null);
    }
  };

  return {
    forms, isLoading, formsError, leadCounts, leadCountsError, pages, webhookHealth, getPageName, backfillingFormId, importaPassati,
  };
}
