import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { agentiAiAuthorization } from "@/lib/authorization/commercialiAccess";
import { usePermissions } from "@/hooks/usePermissions";
import { supabase } from "@/integrations/supabase/client";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { callElevenLabsProxy, requireAgentProxyV2 } from "@/modules/ai-agents/hooks/useElevenLabsProxy";
import { logger } from "@/utils/logger";
import { withClientTimeout } from "@/lib/query-timeout";
import { toast } from "sonner";
import { duplicateAgentConfiguration } from "@/lib/aiAgents";
import { callFishAgent } from "@/lib/fishAgentProxy";
import type {
  UnifiedAgent,
  UnifiedAgentInsert,
  AICompanyStats,
} from "@/types/unifiedAgent.types";

const QUERY_KEY = "unified-ai-agents";

const normalizeText = (value: unknown) => String(value ?? "").trim();

const clampNumber = (value: unknown, min: number, max: number, fallback: number) => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
};

const assertAgentBaseConfig = (agent: Pick<UnifiedAgentInsert, "nome" | "system_prompt">) => {
  if (!normalizeText(agent.nome)) {
    throw new Error("Inserisci un nome per l'agente AI.");
  }
  if (normalizeText(agent.system_prompt).length < 20) {
    throw new Error("Completa il prompt di sistema prima di salvare l'agente.");
  }
};

const assertAgentReadyForActivation = (agent: Partial<UnifiedAgent>) => {
  assertAgentBaseConfig({
    nome: agent.nome ?? "",
    system_prompt: agent.system_prompt ?? "",
  });

  if ((agent.tipo === "vocale" || agent.tipo === "campagna") && !agent.elevenlabs_agent_id) {
    throw new Error("L'agente vocale non è collegato a ElevenLabs: completa la configurazione prima di attivarlo.");
  }
};

// ─── List agents ───
export function useUnifiedAgents(filters?: {
  tipo?: string;
  stato?: string;
  cerca?: string;
}) {
  const companyId = useEffectiveCompanyId();

  return useQuery({
    queryKey: [QUERY_KEY, companyId, filters],
    enabled: !!companyId,
    queryFn: async (): Promise<UnifiedAgent[]> => {
      let q = supabase
        .from("ai_agents_v2" as never)
        .select("*")
        .eq("company_id", companyId!)
        .order("creato_il", { ascending: false });

      if (filters?.tipo && filters.tipo !== "tutti") {
        q = q.eq("tipo", filters.tipo);
      }
      if (filters?.stato && filters.stato !== "tutti") {
        q = q.eq("stato", filters.stato);
      }
      if (filters?.cerca) {
        q = q.ilike("nome", `%${filters.cerca}%`);
      }

      const { data, error } = await withClientTimeout(q, "Caricamento agenti AI");
      if (error) throw error;
      return (data ?? []) as unknown as UnifiedAgent[];
    },
    staleTime: 5 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
  });
}

// ─── Get single agent ───
export function useUnifiedAgent(id: string | undefined) {
  const companyId = useEffectiveCompanyId();

  return useQuery({
    queryKey: [QUERY_KEY, "detail", companyId, id],
    enabled: !!id && !!companyId,
    queryFn: async (): Promise<UnifiedAgent> => {
      const { data, error } = await withClientTimeout(
        supabase
        .from("ai_agents_v2" as never)
        .select("*")
        .eq("company_id", companyId!)
        .eq("id", id!)
        .single(),
        "Caricamento agente AI",
      );
      if (error) throw error;
      return data as unknown as UnifiedAgent;
    },
    staleTime: 5 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
  });
}

// ─── Create agent ───
export function useCreateUnifiedAgent() {
  const queryClient = useQueryClient();
  const companyId = useEffectiveCompanyId();
  const agentiAi = agentiAiAuthorization(usePermissions());

  return useMutation({
    mutationFn: async (input: UnifiedAgentInsert) => {
      // Prima del fornitore esterno: il database rifiuterebbe dopo, ad agente già cambiato.
      if (!agentiAi.configura) throw new Error("Non ti è consentito creare o configurare agenti AI.");
      if (!companyId) throw new Error("Nessuna azienda associata");
      assertAgentBaseConfig(input);

      const isFish = input.tools_config?.voice_provider === "fish_audio";
      const needsElevenLabs = !isFish && (input.tipo === "vocale" || input.tipo === "campagna");
      const { data: user } = await supabase.auth.getUser();

      const insertPayload: Record<string, unknown> = {
          ...(isFish && input.client_id ? { id: input.client_id } : {}),
          company_id: companyId,
          nome: normalizeText(input.nome),
          tipo: input.tipo,
          stato: "bozza",
          descrizione: normalizeText(input.descrizione) || null,
          system_prompt: normalizeText(input.system_prompt),
          primo_messaggio: normalizeText(input.primo_messaggio),
          lingua: input.lingua || "it",
          llm_model: input.llm_model || "gemini-2.5-flash",
          elevenlabs_agent_id: null,
          elevenlabs_voice_id: input.elevenlabs_voice_id || null,
          creato_da: user?.user?.id || null,
          ...(input.tools_config ? { tools_config: { ...input.tools_config, elevenlabs_tool_ids: [] } } : {}),
      };

      // Persist wizard-collected fields
      if (input.temperatura !== undefined) insertPayload.temperatura = clampNumber(input.temperatura, 0, 1, 0.7);
      if (input.voice_nome) insertPayload.voice_nome = input.voice_nome;
      if (input.risposta_automatica !== undefined) insertPayload.risposta_automatica = input.risposta_automatica;
      if (input.registra_chiamate !== undefined) insertPayload.registra_chiamate = input.registra_chiamate;
      if (input.trascrivi_chiamate !== undefined) insertPayload.trascrivi_chiamate = input.trascrivi_chiamate;
      if (input.rileva_segreteria !== undefined) insertPayload.rileva_segreteria = input.rileva_segreteria;
      if (input.squillo_max !== undefined) insertPayload.squillo_max = clampNumber(input.squillo_max, 1, 20, 6);
      if (input.durata_max_secondi !== undefined) insertPayload.durata_max_secondi = clampNumber(input.durata_max_secondi, 30, 3600, 300);
      if (input.widget_titolo) insertPayload.widget_titolo = input.widget_titolo;
      if (input.widget_colore) insertPayload.widget_colore = input.widget_colore;
      if (input.widget_posizione) insertPayload.widget_posizione = input.widget_posizione;

      let { data, error } = await supabase
        .from("ai_agents_v2" as never)
        .insert(insertPayload as never)
        .select("id")
        .single();

      if(error?.code === "23505" && isFish && input.client_id) {
        const recovered=await supabase.from("ai_agents_v2" as never).select("id").eq("company_id",companyId).eq("id",input.client_id).single();
        data=recovered.data;error=recovered.error;
      }

      if (error || !data) throw error || new Error("Bozza non salvata");
      const draft = data as unknown as { id: string };
      // Local ownership exists before provisioning; the backend binds the
      // remote ID atomically. A failed provisioning leaves a recoverable draft.
      if (isFish) {
        try {
          const fishConfig=input.tools_config?.fish as {voice_id?:string}|undefined;
          await callFishAgent(companyId,draft.id,"configure",{voice_id:fishConfig?.voice_id || "0e36e185d0654d5bac3d24331562a0cc"});
        } catch {
          toast.warning("Assistente salvato. La preparazione della prova vocale è da riprovare: puoi riprenderla dalla guida.");
        }
      }
      if (needsElevenLabs) {
        try {
          await requireAgentProxyV2(companyId);
          await callElevenLabsProxy({ action: "create_agent", company_id: companyId, payload: { local_agent_id: draft.id } });
        } catch (e) {
          logger.warn("ElevenLabs provisioning failed; draft retained:", e);
          toast.warning("Bozza salvata, collegamento vocale non completato: " +
            (e instanceof Error ? e.message : "errore sconosciuto") +
            ". Apri l'agente e riprova il collegamento.");
        }
      }
      return draft;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [QUERY_KEY] });
      queryClient.invalidateQueries({ queryKey: ["ai-company-stats", companyId] });
      queryClient.invalidateQueries({ queryKey: ["ai-analytics", companyId] });
      toast.success("Bozza agente creata");
    },
    onError: (err: Error) => {
      toast.error(err.message || "Errore nella creazione dell'agente");
    },
  });
}

// ─── Delete agent ───
export function useDeleteUnifiedAgent() {
  const queryClient = useQueryClient();
  const companyId = useEffectiveCompanyId();
  const agentiAi = agentiAiAuthorization(usePermissions());

  return useMutation({
    mutationFn: async (id: string) => {
      // Prima del fornitore esterno: il database rifiuterebbe dopo, ad agente già cambiato.
      if (!agentiAi.configura) throw new Error("Non ti è consentito eliminare agenti AI.");
      if (!companyId) throw new Error("Nessuna azienda associata");

      const { data: agent, error: fetchError } = await supabase
        .from("ai_agents_v2" as never)
        .select("elevenlabs_agent_id, stato, tools_config")
        .eq("company_id", companyId)
        .eq("id", id)
        .single();
      if (fetchError) throw fetchError;

      const elId = (agent as any)?.elevenlabs_agent_id;
      if ((agent as any)?.stato === "attivo") {
        throw new Error("Metti in pausa l'agente prima di eliminarlo.");
      }
      if ((agent as any)?.tools_config?.voice_provider === "fish_audio") {
        await callFishAgent(companyId, id, "delete");
      }

      if (elId) {
        // The proxy verifies local ownership: delete remotely while the row
        // still exists, and keep it available for retry if the provider fails.
        await requireAgentProxyV2(companyId);
        await callElevenLabsProxy({ action: "delete_agent", company_id: companyId, agent_id: elId });
      }
      const { data: removed, error } = await supabase.from("ai_agents_v2" as never).delete()
        .eq("company_id", companyId).eq("id", id).select("id").single();
      if (error || !removed) throw error || new Error("Agente non eliminato");
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [QUERY_KEY] });
      toast.success("Agente eliminato");
      queryClient.invalidateQueries({ queryKey: ["ai-company-stats", companyId] });
      queryClient.invalidateQueries({ queryKey: ["ai-analytics", companyId] });
    },
    onError: (err: Error) => {
      toast.error(err.message || "Errore nell'eliminazione");
    },
  });
}

// ─── Update status ───
export function useUpdateUnifiedAgentStatus() {
  const queryClient = useQueryClient();
  const companyId = useEffectiveCompanyId();
  const agentiAi = agentiAiAuthorization(usePermissions());

  return useMutation({
    mutationFn: async ({ id, stato }: { id: string; stato: string }) => {
      // Prima del fornitore esterno: il database rifiuterebbe dopo, ad agente già cambiato.
      if (!agentiAi.attiva) throw new Error("Non ti è consentito attivare o sospendere agenti AI.");
      if (!companyId) throw new Error("Nessuna azienda associata");
      {
        const { data, error } = await supabase
          .from("ai_agents_v2" as never)
          .select("nome,tipo,system_prompt,elevenlabs_agent_id,tools_config")
          .eq("company_id", companyId)
          .eq("id", id)
          .single();
        if (error) throw error;
        const current = data as unknown as Partial<UnifiedAgent>;
        if (current.tools_config?.voice_provider === "fish_audio" && ["attivo", "pausa"].includes(stato)) {
          await callFishAgent(companyId, id, stato === "attivo" ? "activate" : "pause");
          return;
        }
        if (current.tools_config?.voice_provider === "fish_audio" && stato === "archiviato") throw new Error("Scollega prima le linee Fish e metti l'agente in pausa.");
        if (stato === "attivo") assertAgentReadyForActivation(current);
      }

      const { data: saved, error } = await supabase
        .from("ai_agents_v2" as never)
        .update({ stato } as never)
        .eq("company_id", companyId)
        .eq("id", id).select("id").single();
      if (error || !saved) throw error || new Error("Stato agente non aggiornato");
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [QUERY_KEY] });
      queryClient.invalidateQueries({ queryKey: ["ai-company-stats", companyId] });
      queryClient.invalidateQueries({ queryKey: ["ai-analytics", companyId] });
    },
    onError: (err: Error) => {
      toast.error(err.message || "Errore nell'aggiornamento stato");
    },
  });
}

// ─── Duplicate agent ───
export function useDuplicateUnifiedAgent() {
  const queryClient = useQueryClient();
  const companyId = useEffectiveCompanyId();
  const agentiAi = agentiAiAuthorization(usePermissions());

  return useMutation({
    mutationFn: async (sourceId: string) => {
      // Prima del fornitore esterno: il database rifiuterebbe dopo, ad agente già cambiato.
      if (!agentiAi.configura) throw new Error("Non ti è consentito creare o configurare agenti AI.");
      if (!companyId) throw new Error("Nessuna azienda associata");

      const { data: source, error: fetchError } = await supabase
        .from("ai_agents_v2" as never)
        .select("*")
        .eq("company_id", companyId)
        .eq("id", sourceId)
        .single();

      if (fetchError || !source) throw fetchError || new Error("Agente non trovato");

      const s = source as unknown as UnifiedAgent;
      const { data: user } = await supabase.auth.getUser();

      const { data, error } = await supabase
        .from("ai_agents_v2" as never)
        .insert({
          company_id: companyId,
          ...duplicateAgentConfiguration(s as unknown as Record<string, unknown>),
          creato_da: user?.user?.id || null,
        } as never)
        .select("id")
        .single();

      if (error) throw error;
      return data as unknown as { id: string };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [QUERY_KEY] });
      toast.success("Agente duplicato come bozza");
    },
    onError: (err: Error) => {
      toast.error(err.message || "Errore nella duplicazione");
    },
  });
}

// ─── Company stats ───
export function useAICompanyStats() {
  const companyId = useEffectiveCompanyId();

  return useQuery({
    queryKey: ["ai-company-stats", companyId],
    enabled: !!companyId,
    refetchInterval: 60_000,
    queryFn: async (): Promise<AICompanyStats | null> => {
      const { data, error } = await withClientTimeout(
        supabase.rpc("get_ai_company_stats" as never, {
          p_company_id: companyId!,
          p_giorni: 30,
        } as never),
        "Caricamento statistiche agenti AI",
      );
      if (error) {
        logger.warn("Stats RPC failed:", error);
        throw error;
      }
      if (!data) return null;
      const row = Array.isArray(data) ? data[0] : data;
      return row as unknown as AICompanyStats;
    },
  });
}
