import { automationScopeError, destinationFlows } from "@/lib/automations/automationScope";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { useState, useCallback, useMemo, useRef, useEffect } from "react";
import { useBeforeUnload } from "@/hooks/useBeforeUnload";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { queryKeys } from "@/lib/queryKeys";
import { emailSenzaOggettoOTesto } from "@/lib/flow-node-catalog";
import { filterErrors, automationTriggerConfigErrors } from "../../supabase/functions/_shared/automationFilters";
import { actionConfigErrors, conditionConfigErrors, delayConfigErrors, graphHasCycle } from "../../supabase/functions/_shared/automationValidation";
import type { AutomationFlow, AutomationNode, AutomationConnection, RestoredAutomationGraph } from "@/types/automationBuilder";

interface BuilderState {
  nodes: AutomationNode[];
  connections: AutomationConnection[];
}

const MAX_HISTORY = 50;
/** Entro questo tempo le modifiche allo stesso campo sono un gesto solo: «Annulla» toglie la parola, non la lettera. */
const STESSO_GESTO_MS = 1500;
const PUBLISHABLE_NODE_TYPES = new Set(["action", "condition", "delay", "goal", "split"]);

type AutomationConfig = Record<string, unknown>;

function getNodeConfig(node: AutomationNode): AutomationConfig {
  return (node.config_json ?? {}) as AutomationConfig;
}

function isPersistableNode(node: AutomationNode): boolean {
  return node.node_type !== ("end" as AutomationNode["node_type"]);
}

/** Il nome di un'automazione nuova finché chi la crea non lo cambia: resta così com'è nei dati. */
const NOME_NUOVA = "Nuova Automazione";

/**
 * `nuova`: l'automazione non è ancora nel database. `flowId` è già il suo, ma la riga nasce col primo salvataggio:
 * chi apre «Nuova automazione» e se ne va non lascia niente.
 */
export function useAutomationBuilder(flowId: string | undefined, nuova = false) {
  const { effectiveCompany, user } = useAuth();
  const queryClient = useQueryClient();
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saveAllRef = useRef<() => Promise<boolean>>(async () => false);
  const savedRevisionRef = useRef<string | null>(null);
  const saveInFlightRef = useRef(false);
  const dirtyRevisionRef = useRef(0);
  const dirtyRef = useRef(false);
  useEffect(() => { savedRevisionRef.current = null; }, [flowId]);
  // Il riferimento dice com'è adesso anche a chi è partito prima del salvataggio (accendere salva e poi continua).
  const daCreareRef = useRef(nuova);
  const [daCreare, setDaCreare] = useState(nuova);
  const [nomeNuova, setNomeNuova] = useState(NOME_NUOVA);
  const [isSaving, setIsSaving] = useState(false);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  useEffect(() => { dirtyRef.current = false; dirtyRevisionRef.current = 0; setHasUnsavedChanges(false); }, [flowId]);
  useBeforeUnload(hasUnsavedChanges);

  // Use refs for history to avoid callback recreation cascades
  const historyRef = useRef<BuilderState[]>([]);
  const historyIndexRef = useRef(-1);
  const historySeededRef = useRef(false);
  const ultimoGestoRef = useRef<{ nome: string; quando: number } | null>(null);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);

  const updateUndoRedoState = useCallback(() => {
    setCanUndo(historyIndexRef.current > 0);
    setCanRedo(historyIndexRef.current < historyRef.current.length - 1);
  }, []);

  // Cleanup timer on unmount
  useEffect(() => {
    return () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, []);

  const companyId = effectiveCompany?.id;

  // Load flow — Bug 2 fix: add company_id filter
  const { data: flowSalvato, isLoading: flowLoading } = useQuery({
    queryKey: queryKeys.automations.flow(flowId),
    queryFn: async () => {
      if (!flowId || flowId === "nuova" || !companyId) return null;
      const { data, error } = await supabase
        .from("automation_flows")
        .select("*")
        .eq("id", flowId)
        .eq("company_id", companyId)
        .single();
      if (error) throw error;
      return data as AutomationFlow;
    },
    enabled: !!flowId && flowId !== "nuova" && !!companyId && !daCreare,
    staleTime: 5 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
  });

  const flow = useMemo(() => (daCreare && flowId && companyId
    ? { id: flowId, company_id: companyId, name: nomeNuova, status: "draft", version: 1 } as AutomationFlow
    : flowSalvato), [daCreare, flowId, companyId, nomeNuova, flowSalvato]);

  // Load nodes — Bug 2 fix: add company_id filter
  const { data: dbNodes, isLoading: nodesLoading, error: nodesError, refetch: rileggiPassi } = useQuery({
    queryKey: queryKeys.automations.nodes(flowId),
    queryFn: async () => {
      if (!flowId || flowId === "nuova" || !companyId) return [];
      const { data, error } = await supabase
        .from("automation_nodes")
        .select("*")
        .eq("flow_id", flowId)
        .eq("company_id", companyId)
        .order("created_at");
      if (error) throw error;
      return data as AutomationNode[];
    },
    enabled: !!flowId && flowId !== "nuova" && !!companyId && !daCreare,
    staleTime: 5 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
  });

  // Load connections — Bug 2 fix: add company_id filter
  const { data: dbConnections, isLoading: connectionsLoading, error: connectionsError, refetch: rileggiCollegamenti } = useQuery({
    queryKey: queryKeys.automations.connections(flowId),
    queryFn: async () => {
      if (!flowId || flowId === "nuova" || !companyId) return [];
      const { data, error } = await supabase
        .from("automation_connections")
        .select("*")
        .eq("flow_id", flowId)
        .eq("company_id", companyId);
      if (error) throw error;
      return data as AutomationConnection[];
    },
    enabled: !!flowId && flowId !== "nuova" && !!companyId && !daCreare,
    staleTime: 5 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
  });

  // Il flusso da salvare è uno solo: `grafoRef` è la copia di adesso, lo stato serve a ridisegnare.
  const [grafo, setGrafo] = useState<BuilderState>({ nodes: [], connections: [] });
  const grafoRef = useRef(grafo);
  const { nodes, connections } = grafo;
  /** I passi salvati sono arrivati: prima di allora «vuoto» vuol dire «non ancora letto». */
  const [letto, setLetto] = useState<string | null>(nuova ? flowId ?? null : null);
  const mostra = useCallback((g: BuilderState) => { grafoRef.current = g; setGrafo(g); setLetto(flowId ?? null); }, [flowId]);
  useEffect(() => { if (flow && savedRevisionRef.current == null) savedRevisionRef.current = flow.updated_at; }, [flow]);

  // Sync from DB
  useEffect(() => {
    if (!dbNodes || !dbConnections || !flowId || !companyId) return;
    if (!dirtyRef.current) mostra({ nodes: dbNodes, connections: dbConnections });
  }, [dbNodes, dbConnections, flowId, companyId, mostra]);

  // History: reset al cambio flusso e seed del baseline caricato dal DB.
  // Senza il seed la prima entry di history è la PRIMA MODIFICA (indice 0,
  // canUndo=false): lo stato appena caricato non è mai raggiungibile con
  // Ctrl+Z e la prima modifica non è annullabile.
  useEffect(() => {
    historyRef.current = [];
    historyIndexRef.current = -1;
    historySeededRef.current = false;
    ultimoGestoRef.current = null;
    updateUndoRedoState();
  }, [flowId, updateUndoRedoState]);
  useEffect(() => {
    if (historySeededRef.current) return;
    if (!daCreare && (!dbNodes || !dbConnections)) return;
    historyRef.current = [{ nodes: dbNodes ?? [], connections: dbConnections ?? [] }];
    historyIndexRef.current = 0;
    historySeededRef.current = true;
    updateUndoRedoState();
  }, [daCreare, dbNodes, dbConnections, updateUndoRedoState]);

  const segnaDaSalvare = useCallback(() => {
    dirtyRevisionRef.current++;
    dirtyRef.current = true;
    setHasUnsavedChanges(true);
  }, []);

  /**
   * L'unico modo di cambiare il flusso: un gesto, una voce di cronologia. `gesto` riconosce chi sta ancora scrivendo
   * nello stesso campo dello stesso passo.
   */
  const applica = useCallback((g: BuilderState, gesto?: string) => {
    const ora = Date.now();
    const ultimo = ultimoGestoRef.current;
    const continua = !!gesto && ultimo?.nome === gesto && ora - ultimo.quando < STESSO_GESTO_MS && historyIndexRef.current > 0;
    ultimoGestoRef.current = gesto ? { nome: gesto, quando: ora } : null;
    const passate = historyRef.current.slice(0, historyIndexRef.current + (continua ? 0 : 1));
    historyRef.current = [...passate, g].slice(-MAX_HISTORY);
    historyIndexRef.current = historyRef.current.length - 1;
    mostra(g);
    segnaDaSalvare();
    updateUndoRedoState();
  }, [mostra, segnaDaSalvare, updateUndoRedoState]);

  const vaiA = useCallback((indice: number) => {
    const g = historyRef.current[indice];
    if (!g) return;
    historyIndexRef.current = indice;
    ultimoGestoRef.current = null;
    mostra(g);
    segnaDaSalvare();
    updateUndoRedoState();
  }, [mostra, segnaDaSalvare, updateUndoRedoState]);
  const undo = useCallback(() => vaiA(historyIndexRef.current - 1), [vaiA]);
  const redo = useCallback(() => vaiA(historyIndexRef.current + 1), [vaiA]);

  // Immediate save (bypasses debounce)
  const saveImmediate = useCallback(() => {
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    return saveAllRef.current();
  }, []);

  const canPersist = Boolean(flowId && flowId !== "nuova" && flow && !daCreare);

  // Validation before publishing
  const validateForPublish = useCallback((): string[] => {
    const errors: string[] = [];
    const persistableNodes = nodes.filter(isPersistableNode);
    const hasTrigger = persistableNodes.some(n => n.node_type === "trigger");
    const hasPublishableStep = persistableNodes.some(n => PUBLISHABLE_NODE_TYPES.has(n.node_type));
    // Senza trigger il flusso è "ricevente": si pubblica se ha almeno uno step
    // (ci si entra dall'azione "Passa a un'altra automazione").
    if (!hasTrigger && !hasPublishableStep) errors.push("Il flusso è vuoto: scegli da cosa parte e aggiungi almeno un'azione.");
    if (hasTrigger && !hasPublishableStep) errors.push("Aggiungi almeno un'azione dopo la partenza.");

    const incompleteAction = persistableNodes.find(n => {
      if (n.node_type !== "action") return false;
      const config = getNodeConfig(n);
      return !config.itemId && !config.item_id && !config.action_type;
    });
    if (incompleteAction) errors.push("Completa tutte le azioni prima di pubblicare.");

    // Validazione per canale: un'email senza oggetto/corpo o un SMS senza testo
    // fallirebbero in esecuzione — meglio bloccare qui con un messaggio chiaro.
    // Campi: il builder salva gli id italiani del catalogo (oggetto/corpo, testo);
    // i nodi legacy possono usare gli alias inglesi normalizzati dall'engine.
    const hasText = (v: unknown): boolean => typeof v === "string" && v.trim().length > 0;
    let emailIncompleta = false;
    let smsIncompleto = false;
    for (const n of persistableNodes) {
      const config = getNodeConfig(n);
      if (n.node_type === "condition") errors.push(...conditionConfigErrors(config));
      if (n.node_type === "goal") errors.push(...conditionConfigErrors(config));
      if (n.node_type === "delay") errors.push(...delayConfigErrors(config));
      if (n.node_type === "trigger") errors.push(...automationTriggerConfigErrors(config));
      const filters = getNodeConfig(n).trigger_filters ?? getNodeConfig(n).filters;
      for (const message of filterErrors(filters as any)) errors.push(`${n.label || "Partenza"}: ${message}`);
      if (n.node_type !== "action") continue;
      errors.push(...actionConfigErrors(config));
      const actionId = String(config.action_type ?? config.itemId ?? config.item_id ?? "");
      if (emailSenzaOggettoOTesto(actionId, config)) emailIncompleta = true;
      if (actionId.includes("sms")) {
        const hasMessage = hasText(config.testo) || hasText(config.sms_body) || hasText(config.message);
        if (!hasMessage) smsIncompleto = true;
      }
    }
    if (emailIncompleta) errors.push("Un'azione email non ha oggetto o testo.");
    if (smsIncompleto) errors.push("Un'azione SMS non ha il testo del messaggio.");

    if (graphHasCycle(connections.map(c => ({ source: c.from_node_id, target: c.to_node_id })))) {
      errors.push("Il flusso contiene connessioni circolari: rimuovi il collegamento che torna a un passo precedente.");
    }

    return errors;
  }, [nodes, connections]);

  // Save all nodes + connections — Bug 4 fix: invalidate flows list after save.
  // Ritorna true se il salvataggio è andato a buon fine (usato da togglePublish
  // per NON pubblicare un canvas non salvato).
  const saveAll = useCallback(async (): Promise<boolean> => {
    if (saveInFlightRef.current) return false;
    if (!flowId || flowId === "nuova") return false;
    const persistCompanyId = effectiveCompany?.id ?? flow?.company_id;
    if (!persistCompanyId) {
      toast.error("Impossibile salvare", { description: "Nessuna azienda attiva." });
      return false;
    }
    const { nodes, connections } = grafoRef.current;
    if (nodes.length === 0) {
      toast("Bozza vuota", { description: "Scegli almeno da cosa parte il flusso." });
    }
    setIsSaving(true);
    saveInFlightRef.current = true;
    const savingRevision = dirtyRevisionRef.current;
    let appenaNata = false;
    try {
      if (daCreareRef.current) {
        if (!user) throw new Error("Utente non autenticato.");
        let { data: riga, error: erroreRiga } = await supabase.from("automation_flows")
          .insert({ id: flowId, name: nomeNuova, company_id: persistCompanyId, created_by: user.id }).select().single();
        // C'è già: il tentativo di prima era riuscito e si era persa solo la risposta.
        if (erroreRiga?.code === "23505") {
          ({ data: riga, error: erroreRiga } = await supabase.from("automation_flows").select("*").eq("id", flowId).eq("company_id", persistCompanyId).single());
        }
        if (erroreRiga) throw erroreRiga;
        appenaNata = true;
        daCreareRef.current = false;
        savedRevisionRef.current = riga!.updated_at;
        queryClient.setQueryData(queryKeys.automations.flow(flowId), riga);
      }
      const persistableNodes = nodes.filter(isPersistableNode);
      const persistableNodeIds = new Set(persistableNodes.map(n => n.id));
      const persistableConnections = connections.filter(c => persistableNodeIds.has(c.from_node_id) && persistableNodeIds.has(c.to_node_id));

      const { data: saved, error } = await (supabase as any).rpc("save_automation_graph", {
        p_flow_id: flowId, p_company_id: persistCompanyId,
        p_expected_updated_at: savedRevisionRef.current ?? flow?.updated_at,
        p_nodes: persistableNodes.map(n => ({ id: n.id, node_type: n.node_type, position_x: n.position_x,
          position_y: n.position_y, config_json: n.config_json, label: n.label })),
        p_connections: persistableConnections.map(c => ({ id: c.id, from_node_id: c.from_node_id, to_node_id: c.to_node_id, label: c.label })),
      });
      if (error) {
        if (error.code === "PGRST202") throw new Error("Salvataggio protetto non ancora disponibile sul server: applicare l’aggiornamento automazioni prima di salvare.");
        throw error;
      }
      savedRevisionRef.current = saved.updated_at;
      queryClient.setQueryData(queryKeys.automations.flow(flowId), (current: any) => current ? { ...current, updated_at: saved.updated_at, version: saved.version } : current);
      queryClient.invalidateQueries({ queryKey: ["flow-versions", flowId] });

      // Le due letture tornano una per volta: senza questo, per un attimo i passi nuovi starebbero coi collegamenti vecchi.
      queryClient.setQueryData(queryKeys.automations.nodes(flowId), persistableNodes);
      queryClient.setQueryData(queryKeys.automations.connections(flowId), persistableConnections);
      const changedDuringSave = dirtyRevisionRef.current !== savingRevision;
      dirtyRef.current = changedDuringSave;
      // Solo adesso si legge dal database: prima troverebbe la riga ancora senza passi.
      setDaCreare(false);
      setHasUnsavedChanges(changedDuringSave);
      toast.success("Salvato con successo");
      queryClient.invalidateQueries({ queryKey: queryKeys.automations.nodes(flowId) });
      queryClient.invalidateQueries({ queryKey: queryKeys.automations.connections(flowId) });
      queryClient.invalidateQueries({ queryKey: ["automation-node-summaries", persistCompanyId] });
      // Bug 4 fix: invalidate flows list so updated_at refreshes
      queryClient.invalidateQueries({ queryKey: queryKeys.automations.all });
      queryClient.invalidateQueries({ queryKey: ["automation-flows", persistCompanyId] });
      return !changedDuringSave;
    } catch (err: any) {
      if (appenaNata) {
        // I passi non sono entrati: la riga vuota si toglie, e il prossimo «Salva» riparte da capo.
        const { error: resta } = await supabase.rpc("automazione_elimina_definitivamente", { p_flow_id: flowId });
        if (!resta) { daCreareRef.current = true; savedRevisionRef.current = null; }
      }
      toast.error("Salvataggio non riuscito", { description: messaggioErrore(err) });
      return false;
    } finally {
      saveInFlightRef.current = false;
      setIsSaving(false);
    }
  }, [flowId, effectiveCompany, flow, queryClient, user, nomeNuova]);

  // Keep saveAllRef in sync
  useEffect(() => {
    saveAllRef.current = saveAll;
  }, [saveAll]);

  // Update flow name/description - with input validation
  const updateFlowMutation = useMutation({
    mutationFn: async (updates: Partial<AutomationFlow>) => {
      if (!flowId || flowId === "nuova") return;
      const persistCompanyId = effectiveCompany?.id ?? flow?.company_id;
      if (!persistCompanyId) throw new Error("Nessuna azienda attiva.");
      const safeUpdates = { ...updates };
      if (safeUpdates.name) {
        safeUpdates.name = safeUpdates.name.trim().slice(0, 100);
        if (!safeUpdates.name) delete safeUpdates.name;
      }
      if (daCreareRef.current && !saveInFlightRef.current) {
        // Niente ancora da aggiornare: il nome si scrive col primo salvataggio.
        if (safeUpdates.name) { setNomeNuova(safeUpdates.name); segnaDaSalvare(); }
        return;
      }
      if (saveInFlightRef.current) throw new Error("Attendi la fine del salvataggio prima di modificare le impostazioni.");
      const { data, error } = await supabase
        .from("automation_flows")
        .update(safeUpdates)
        .eq("id", flowId)
        .eq("company_id", persistCompanyId)
        .eq("updated_at", savedRevisionRef.current ?? flow!.updated_at)
        .select("*").maybeSingle();
      if (error) throw error;
      if (!data) throw new Error("Il flusso è stato modificato altrove. Ricarica prima di continuare.");
      savedRevisionRef.current = data.updated_at;
      queryClient.setQueryData(queryKeys.automations.flow(flowId), data);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.automations.flow(flowId) });
      queryClient.invalidateQueries({ queryKey: queryKeys.automations.all });
      queryClient.invalidateQueries({ queryKey: ["automation-flows", effectiveCompany?.id] });
    },
    onError: (error: any) => {
      toast.error("Errore", { description: messaggioErrore(error, "Operazione non riuscita. Riprova.") });
    },
  });

  // Bug 1 fix: Publish / Unpublish — save canvas before publishing
  const togglePublish = useCallback(async () => {
    if (!flow) {
      toast.error("Flow non ancora pronto");
      return;
    }
    if (updateFlowMutation.isPending) return;
    try {
      const newStatus = flow.status === "published" ? "draft" : "published";
      if (newStatus === "published") {
        const errors = validateForPublish();
        if (errors.length > 0) {
          toast.error("Impossibile pubblicare", { description: errors[0] });
          return;
        }
        if(/custom_field\.|cf:|\.custom_|campo_custom_aggiornato/.test(JSON.stringify(nodes))){
          const {data,error}=await supabase.functions.invoke("process-automation",{method:"GET"});
          if(error||data?.capabilities?.custom_fields!==1)throw new Error("Le nuove funzioni dei campi personalizzati non sono ancora attive sul server. Salva la bozza e completa prima il rilascio del servizio e del database.");
        }
        // Bug 1 fix: save all unsaved changes before publishing.
        // Se il salvataggio fallisce NON pubblicare: si pubblicherebbe la
        // versione vecchia del canvas (diversa da quella a schermo).
        if (hasUnsavedChanges) {
          let saved = false;
          try {
            saved = await saveAll();
          } catch {
            saved = false;
          }
          if (!saved) {
            toast.error("Salvataggio fallito — risolvi prima di pubblicare");
            return;
          }
        }
      }
      const currentFlow = queryClient.getQueryData<AutomationFlow>(queryKeys.automations.flow(flowId)) ?? flow;
      if (newStatus === "published") {
        const problem = automationScopeError(nodes, currentFlow.config_json?.commercial_scope);
        if (problem) {
          toast.error("Impossibile pubblicare", { description: problem });
          return;
        }
        const targets = destinationFlows(nodes);
        if (targets.length) {
          if (targets.some(id => !id || id === flowId || id === "__tutte__")) {
            throw new Error("Seleziona una diversa automazione di destinazione.");
          }
          const { data, error } = await supabase.from("automation_flows")
            .select("id").eq("company_id", currentFlow.company_id).eq("status", "published")
            .is("deleted_at", null).in("id", targets);
          if (error || data?.length !== targets.length) {
            throw new Error("Verifica che ogni automazione di destinazione sia accessibile e pubblicata.");
          }
        }
      }
      const newVersion = newStatus === "published" ? currentFlow.version + 1 : currentFlow.version;
      // «Accesa dal» (18/12/2026): i controlli a tempo contano solo ciò che succede da qui in poi,
      // così un'automazione appena accesa non parte per tutto l'arretrato (vedi automationGuards).
      const accensione = newStatus === "published"
        ? { config_json: { ...((currentFlow.config_json ?? {}) as Record<string, unknown>), attivo_dal: new Date().toISOString() } }
        : {};
      await updateFlowMutation.mutateAsync({ status: newStatus, version: newVersion, ...accensione });
      toast.success(newStatus === "published" ? "Automazione pubblicata" : "Automazione in bozza");
    } catch (err: any) {
      toast.error("Non sono riuscito a cambiare lo stato", { description: messaggioErrore(err) });
    }
  }, [flow, updateFlowMutation, validateForPublish, hasUnsavedChanges, saveAll, nodes, queryClient, flowId]);

  const isLoading = flowLoading || nodesLoading || connectionsLoading;
  const applyRestoredGraph = useCallback((snapshot: RestoredAutomationGraph) => {
    dirtyRef.current = false;
    dirtyRevisionRef.current++;
    savedRevisionRef.current = snapshot.updated_at;
    setHasUnsavedChanges(false);
    mostra({ nodes: snapshot.nodes, connections: snapshot.connections });
    ultimoGestoRef.current = null;
    historyRef.current = [{ nodes: snapshot.nodes, connections: snapshot.connections }];
    historyIndexRef.current = 0;
    historySeededRef.current = true;
    updateUndoRedoState();
    queryClient.setQueryData(queryKeys.automations.nodes(flowId), snapshot.nodes);
    queryClient.setQueryData(queryKeys.automations.connections(flowId), snapshot.connections);
    queryClient.setQueryData(queryKeys.automations.flow(flowId), (current: AutomationFlow | undefined) => current ? { ...current, updated_at: snapshot.updated_at, version: snapshot.version } : current);
  }, [flowId, queryClient, updateUndoRedoState, mostra]);

  // `remoteEmpty` è calcolato sui DATI GREZZI della query (dbNodes/dbConnections),
  // non sullo state `nodes` che viene sincronizzato un render dopo. Serve al builder
  // per distinguere "il flusso è davvero vuoto" da "i nodi stanno ancora arrivando":
  // senza questo, una race mostrava il placeholder vuoto su flussi che HANNO nodi.
  const remoteEmpty =
    !!companyId && !!flowId && !isLoading && dbNodes !== undefined && dbConnections !== undefined
    && dbNodes.length === 0 && dbConnections.length === 0;

  return {
    flow, nodes, connections, isLoading, remoteEmpty, isSaving, hasUnsavedChanges, canPersist, daCreare,
    letto: !!flowId && letto === flowId,
    /** La lettura dei passi non è riuscita: non è un flusso vuoto. */
    erroreLettura: nodesError ?? connectionsError ?? null,
    rileggi: () => Promise.all([rileggiPassi(), rileggiCollegamenti()]),
    applica, undo, redo, canUndo, canRedo,
    saveAll, saveImmediate, updateFlowMutation, togglePublish, validateForPublish, applyRestoredGraph,
    effectiveCompany, user,
  };
}
