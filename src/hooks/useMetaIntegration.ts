import { useCallback } from "react";
import { useMetaCompanyId } from "@/components/integrations/metaCompanyContext";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { queryKeys } from "@/lib/queryKeys";
import { fetchWithTimeout } from "@/lib/utils/fetchWithTimeout";
import { toast } from "sonner";
import type { Integration, MetaAsset, MetaLeadForm, IntegrationFieldMapping } from "@/types/integrations";

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;

export function useMetaIntegration(integration: Integration | null) {
  // L'azienda la decide chi apre il wizard (nel superadmin: il CRM della
  // piattaforma); senza indicazioni, quella in cui si sta lavorando.
  const companyId = useMetaCompanyId();
  const queryClient = useQueryClient();

  // Fetch assets (pages).
  // Interroghiamo per company_id (sempre disponibile) e NON dipendiamo da
  // integration.id: al primo collegamento la prop `integration` può essere
  // ancora null anche dopo che il callback ha creato la riga + le pagine →
  // il picker restava vuoto. Un'azienda ha una sola integrazione Meta, quindi
  // gli asset pagina sono comunque i suoi; se l'id è noto lo usiamo come
  // filtro extra.
  const { data: assets = [], refetch: refetchAssets, isLoading: isLoadingAssets, isFetching: isFetchingAssets } = useQuery({
    queryKey: queryKeys.metaAds.assets(companyId, integration?.id),
    queryFn: async () => {
      if (!companyId) return [];
      let q = supabase.from("meta_assets").select("*").eq("company_id", companyId);
      if (integration?.id) q = q.eq("integration_id", integration.id);
      const { data, error } = await q.order("asset_name");
      if (error) throw error;
      return (data || []) as MetaAsset[];
    },
    enabled: !!companyId,
    staleTime: 5 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
  });

  // Fetch lead forms
  const { data: forms = [], refetch: refetchForms } = useQuery({
    queryKey: queryKeys.metaForms.forms(companyId, integration?.id),
    queryFn: async () => {
      if (!companyId || !integration?.id) return [];
      const { data, error } = await supabase
        .from("meta_lead_forms")
        .select("*")
        .eq("company_id", companyId)
        .eq("integration_id", integration.id)
        .order("form_name");
      if (error) throw error;
      return (data || []) as MetaLeadForm[];
    },
    enabled: !!companyId && !!integration?.id,
    staleTime: 5 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
  });

  // Fetch field mappings
  const { data: mappings = [], refetch: refetchMappings } = useQuery({
    queryKey: queryKeys.metaAds.mappings(companyId, integration?.id),
    queryFn: async () => {
      if (!companyId || !integration?.id) return [];
      const { data, error } = await supabase
        .from("integration_field_mappings")
        .select("*")
        .eq("company_id", companyId)
        .eq("integration_id", integration.id);
      if (error) throw error;
      return (data || []) as unknown as IntegrationFieldMapping[];
    },
    enabled: !!companyId && !!integration?.id,
    staleTime: 5 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
  });

  // Start OAuth
  const startOAuth = useCallback(async () => {
    if (!companyId) {
      toast.error("Company not found");
      return;
    }

    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData?.session?.access_token;
      if (!token) {
        toast.error("Sessione scaduta. Effettua di nuovo l'accesso.");
        return null;
      }

      const res = await fetchWithTimeout(
        `${SUPABASE_URL}/functions/v1/meta-oauth-start`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ company_id: companyId }),
          timeoutMs: 15_000,
          context: "meta.oauth-start",
        }
      );

      const result = await res.json().catch(() => ({}));
      if (result.error) {
        toast.error(result.error);
        return null;
      }
      // Senza indirizzo non si apre niente: prima il pulsante restava lì, senza dire perché.
      if (!result.oauth_url) {
        toast.error(res.status === 501
          ? "Facebook non si può collegare da questa copia di prova: funziona solo sul sito pubblicato."
          : "Facebook non risponde: riprova tra poco.");
        return null;
      }

      return result.oauth_url as string;
    } catch (error: any) {
      toast.error(`Errore avvio OAuth: ${error.message}`);
      return null;
    }
  }, [companyId]);

  // Call meta-api-proxy
  const callProxy = useCallback(
    async (action: string, params: Record<string, any> = {}) => {
      if (!companyId || !integration?.id) throw new Error("Missing context");

      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData?.session?.access_token;
      if (!token) {
        throw new Error("Sessione scaduta. Effettua di nuovo l'accesso.");
      }

      const res = await fetchWithTimeout(
        `${SUPABASE_URL}/functions/v1/meta-api-proxy`,
        {
          method: "POST",
          timeoutMs: 30_000,
          context: `meta.proxy.${action}`,
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            action,
            company_id: companyId,
            integration_id: integration.id,
            ...params,
          }),
        }
      );

      const result = await res.json();
      if (result.error) throw new Error(result.error);
      return result;
    },
    [companyId, integration?.id]
  );

  // Toggle page selection
  const togglePageSelection = useMutation({
    mutationFn: async ({ assetId, selected }: { assetId: string; selected: boolean }) => {
      const { error } = await supabase
        .from("meta_assets")
        .update({ selected, updated_at: new Date().toISOString() })
        .eq("id", assetId)
        .eq("company_id", companyId);
      if (error) throw error;
    },
    onSuccess: () => {
      refetchAssets();
    },
    onError: () => { toast.error("Scelta non salvata. Riprova."); },
  });

  // Save form status
  const updateFormStatus = useMutation({
    mutationFn: async ({
      formId,
      formName,
      pageAssetId,
      status,
      syncMode,
    }: {
      formId: string;
      formName?: string;
      pageAssetId?: string;
      status: string;
      syncMode?: string;
    }) => {
      if (!companyId || !integration?.id) throw new Error("Missing context");

      // Upsert form record
      const { error } = await supabase
        .from("meta_lead_forms")
        .upsert(
          {
            company_id: companyId,
            integration_id: integration.id,
            form_id: formId,
            form_name: formName || formId,
            page_asset_id: pageAssetId || null,
            status,
            sync_mode: syncMode || "new_only",
            // «Solo i nuovi» senza una data da cui partire non filtrava nulla:
            // il recupero poteva tornare indietro a prima che il modulo fosse
            // collegato. La data si fissa qui, all'attivazione.
            ...(status === "active" ? { since_date: new Date().toISOString().slice(0, 10) } : {}),
            updated_at: new Date().toISOString(),
          },
          { onConflict: "company_id,form_id" }
        );
      if (error) throw error;
    },
    onSuccess: () => {
      refetchForms();
      toast.success("Modulo aggiornato");
    },
    onError: () => { toast.error("Modulo non salvato. Riprova."); },
  });

  // Save field mapping
  const saveMapping = useMutation({
    mutationFn: async ({ formId, rules }: { formId: string; rules: any }) => {
      if (!companyId || !integration?.id) throw new Error("Missing context");

      // Get current version
      const existing = mappings.find((m) => m.form_id === formId);
      const newVersion = (existing?.mapping_version || 0) + 1;

      const { error } = await supabase
        .from("integration_field_mappings")
        .upsert(
          {
            company_id: companyId,
            integration_id: integration.id,
            form_id: formId,
            mapping_version: newVersion,
            rules,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "company_id,integration_id,form_id" }
        );
      if (error) throw error;
    },
    onSuccess: () => {
      refetchMappings();
      toast.success("Mappatura salvata");
    },
    onError: (err: Error) => {
      // Senza questo toast un salvataggio fallito (RLS, contesto mancante…)
      // era invisibile: l'utente credeva di aver mappato i campi e i lead
      // arrivavano senza nome/email.
      toast.error(`Mappatura NON salvata: ${err.message}`);
    },
  });

  // Disconnect
  const disconnect = useMutation({
    mutationFn: async () => {
      await callProxy("disconnect");
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.integrations.all });
      queryClient.invalidateQueries({ queryKey: queryKeys.metaAds.assetsAll });
      queryClient.invalidateQueries({ queryKey: queryKeys.metaAds.formsAll });
      toast.success("Integrazione disconnessa");
    },
    onError: (err: Error) => {
      toast.error(`Errore disconnessione: ${err.message}`);
    },
  });

  const getMetaStatus = useCallback(async (): Promise<{ connected: boolean; updatedAt: string | null }> => {
    if (!companyId) return { connected: false, updatedAt: null };
    const { data } = await supabase
      .from("integrations")
      .select("status, updated_at")
      .eq("company_id", companyId)
      .eq("provider", "meta")
      .maybeSingle();
    return {
      connected: data?.status === "connected",
      updatedAt: (data as { updated_at?: string } | null)?.updated_at ?? null,
    };
  }, [companyId]);

  return {
    assets,
    forms,
    mappings,
    pages: assets.filter((a) => a.asset_type === "page"),
    selectedPages: assets.filter((a) => a.asset_type === "page" && a.selected),
    isLoadingPages: isLoadingAssets || isFetchingAssets,
    companyId,
    // Stato in DB dell'integrazione Meta (status + updated_at). È la rete di
    // sicurezza per quando il popup OAuth non riesce ad avvisare il wizard
    // (Facebook mette header COOP che spezzano window.opener → il
    // postMessage non arriva mai). `updated_at` distingue una connessione
    // NUOVA da una già esistente, per non avanzare prematuramente.
    getMetaStatus,
    startOAuth,
    callProxy,
    togglePageSelection,
    updateFormStatus,
    saveMapping,
    disconnect,
    refetchAssets,
    refetchForms,
    refetchMappings,
  };
}
