import { cn } from "@/lib/utils";
import { WorkspaceTabs } from "@/components/ui/workspace-tabs";
import { TestataScheda } from "@/components/orders/TestataScheda";
import {AttivitaNumero} from "@/components/agenti/AttivitaNumero";
import {ChatConversazioniTab} from "@/components/agenti/ChatConversazioniTab";
import { useState } from "react";
import { agentiAiAuthorization } from "@/lib/authorization/commercialiAccess";
import { usePermissions } from "@/hooks/usePermissions";
import { Link, Navigate, useParams, useNavigate, useSearchParams } from "react-router-dom";
import { centralinoHistoryHref } from "@/lib/centralinoNavigation";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { VOICE_AGENT_TEMPLATES, templatesPerCategoria } from "@/lib/voice-agent-templates";
import { Switch } from "@/components/ui/switch";
import {
  ArrowLeft, Bot, Settings2, MessageSquare, Phone, BarChart3,
  Loader2, Save, Mic, Zap, Clock, TrendingUp, CheckCircle2, Wrench,
} from "lucide-react";
import { toast } from "sonner";
import { ConversazioniTab } from "@/components/agenti/ConversazioniTab";
import { AgenteWhatsAppLeadPanel } from "@/components/agenti/AgenteWhatsAppLeadPanel";
import { useAiAgentsBasePath } from "@/hooks/useAiAgentsBasePath";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { callElevenLabsProxy, requireAgentProxyV2 } from "@/modules/ai-agents/hooks/useElevenLabsProxy";
import type { UnifiedAgent } from "@/types/unifiedAgent.types";
import { useIsMobile } from "@/hooks/use-mobile";
import { FishAgentPanel } from "@/components/agenti/FishAgentPanel";
import { callFishAgent } from "@/lib/fishAgentProxy";
import { FISH_LLM_MODELS } from "../../../supabase/functions/_shared/fishAgentConfig";
import { FishAgentWorkspace } from "@/components/agenti/FishAgentWorkspace";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

type SubTab = "panoramica" | "configurazione" | "conversazioni" | "statistiche";

const safeNumber = (value: unknown, fallback = 0) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

// Strumenti in-chiamata con backend reale (edge agent-tools): l'URL del webhook
// lo genera il server (elevenlabs-proxy) — qui solo on/off. Gli id coincidono
// con BACKED_EDILIZIA_TOOLS del proxy.
const STRUMENTI_CHIAMATA: Array<{ id: string; label: string; descrizione: string }> = [
  { id: "get_lead_info", label: "Riconosci il cliente", descrizione: "Sa chi sta chiamando: nome, lavori e preventivi aperti" },
  { id: "stato_consegna", label: "Stato consegna", descrizione: "Risponde a \"quando arriva la merce?\" con i dati della commessa" },
  { id: "stato_preventivo", label: "Stato preventivo", descrizione: "Dice se il preventivo è stato inviato, accettato o è scaduto" },
  { id: "create_appointment", label: "Fissa appuntamenti", descrizione: "Controlla l'agenda e prenota sopralluoghi negli slot liberi" },
  { id: "get_availability", label: "Disponibilità agenda", descrizione: "Propone gli orari liberi di una giornata" },
  { id: "crea_ticket", label: "Apri segnalazioni", descrizione: "Crea un ticket di assistenza col racconto del cliente" },
  { id: "assign_to_user", label: "Richiesta di richiamo", descrizione: "Lascia un'attività all'ufficio quando serve una persona vera" },
  { id: "search_products", label: "Cerca nel listino", descrizione: "Conferma se un prodotto o materiale è in catalogo" },
  { id: "passa_a_operatore", label: "Cerca un collega libero", descrizione: "Prima di passare la chiamata controlla chi è disponibile e gli fa comparire la scheda del cliente" },
];

type EdiliziaToolCfg = { enabled?: boolean; webhook_url?: string };

/** Nome canonico dello strumento (come nei prompt) → id del toggle in UI. */
const CANONICO_A_UI: Record<string, string> = {
  info_cliente: "get_lead_info",
  stato_consegna: "stato_consegna",
  stato_preventivo: "stato_preventivo",
  fissa_appuntamento: "create_appointment",
  disponibilita: "get_availability",
  crea_ticket: "crea_ticket",
  richiesta_richiamo: "assign_to_user",
  info_prodotto: "search_products",
  passa_a_operatore: "passa_a_operatore",
};

export default function AgentDetailPage() {
  const tr = useT();
  const { agentId } = useParams<{ agentId: string }>();
  const navigate = useNavigate();
  const companyId = useEffectiveCompanyId();
  const basePath = useAiAgentsBasePath();
  const { data: agent, isLoading, isError, error, refetch } = useQuery({
    queryKey: ["agent-detail", companyId, agentId],
    enabled: !!agentId && !!companyId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("ai_agents_v2")
        .select("*")
        .eq("company_id", companyId!)
        .eq("id", agentId!)
        .single();
      if (error) throw error;
      return data as unknown as UnifiedAgent;
    },
  });

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (isError) return <div role="alert" className="py-8 text-center">
    <p>{tr("Impossibile caricare l'agente: {message}", { message: String(error.message ?? "") })}</p>
    <Button variant="outline" className="mt-3" onClick={() => refetch()}>{tr("Riprova")}</Button>
  </div>;
  if (!agent) {
    return (
      <div className="p-6 text-center">
        <p className="text-muted-foreground">{tr("Agente non trovato.")}</p>
        <Button variant="outline" className="mt-4 hidden md:inline-flex" onClick={() => navigate(basePath)}>
          <ArrowLeft className="h-4 w-4 mr-1.5" /> {tr("Torna agli agenti")}
        </Button>
      </div>
    );
  }

  return <DettaglioAgente key={companyId+"-"+agent.id} agent={agent}/>;
}

function DettaglioAgente({agent}:{agent:UnifiedAgent}) {
  const agentId=agent.id;
  const tr=useT();
  const navigate=useNavigate();
  const queryClient = useQueryClient();
  const companyId = useEffectiveCompanyId();
  // Prefix dinamico: preserva contesto admin vs azienda sui link "Torna agli agenti"
  const basePath = useAiAgentsBasePath();
  const [params, setParams] = useSearchParams();
  const requestedTab = params.get("tab");
  const activeTab: SubTab = ["configurazione", "conversazioni", "statistiche"].includes(requestedTab ?? "") ? requestedTab as SubTab : "panoramica";
  const setActiveTab = (tab: SubTab) => setParams(previous => { const next = new URLSearchParams(previous); next.set("tab", tab); return next; }, { replace: true });
  // Telefono: l'agente si guarda (panoramica e chiamate); configurazione e
  // statistiche si usano da computer o tablet.
  const isMobile = useIsMobile();
  const schedaVisibile: SubTab =
    isMobile && activeTab === "configurazione" ? "panoramica" : activeTab;

  // La chiave azienda/agente separa le bozze. Un refetch non sovrascrive i campi.
  const cfg = (agent.tools_config ?? {}) as {
    edilizia_tools?: Record<string, EdiliziaToolCfg>;
    system_tools?: Record<string, boolean>;
    trasferimento?: { numero?: string };
  };
  const [editNome, setEditNome] = useState(agent.nome);
  const [editDescrizione, setEditDescrizione] = useState(agent.descrizione || "");
  const [editPrompt, setEditPrompt] = useState(agent.system_prompt || "");
  const [editPrimoMsg, setEditPrimoMsg] = useState(agent.primo_messaggio || "");
  const [editLingua, setEditLingua] = useState(agent.lingua || "it");
  const [editModel, setEditModel] = useState(agent.llm_model || "gemini-2.5-flash");
  const [editTemp, setEditTemp] = useState(safeNumber(agent.temperatura,0.7));
  const [editTools, setEditTools] = useState<Record<string,boolean>>(()=>Object.fromEntries(
    STRUMENTI_CHIAMATA.map(t=>[t.id,!!cfg.edilizia_tools?.[t.id]?.enabled])));
  const [editTrasferisci, setEditTrasferisci] = useState(!!cfg.system_tools?.transfer_number);
  const [editNumeroOperatore, setEditNumeroOperatore] = useState(cfg.trasferimento?.numero ?? "");
  const [showFish, setShowFish] = useState(false);

  const agentiAi = agentiAiAuthorization(usePermissions());
  const updateAgent = useMutation({
    mutationFn: async () => {
      if (!companyId) throw new Error(tr("Nessuna azienda associata"));
      // Prima del fornitore esterno: il database rifiuterebbe dopo, ad agente già cambiato.
      if (!agentiAi.configura) throw new Error(tr("Non ti è consentito creare o configurare agenti AI."));
      const nome = editNome.trim();
      const prompt = editPrompt.trim();
      if (!nome) throw new Error(tr("Inserisci un nome per l'agente AI."));
      if (prompt.length < 20) throw new Error(tr("Completa il prompt di sistema prima di salvare."));
      const numeroOperatore = editNumeroOperatore.replace(/\s/g, "");
      // Un trasferimento senza numero fa dire all'agente "le passo un collega"
      // e poi non passa nessuno: meglio fermarsi al salvataggio.
      if (editTrasferisci && !/^\+\d{8,15}$/.test(numeroOperatore)) {
        throw new Error(tr("Indica il numero dell'operatore in formato internazionale, per esempio +39 02 1234567."));
      }

      // Merge non distruttivo: i toggle governano `enabled`, ma un webhook_url
      // configurato a mano (o altri rami di tools_config) restano intatti.
      const prevConfig = (agent?.tools_config ?? {}) as Record<string, unknown> & {
        edilizia_tools?: Record<string, EdiliziaToolCfg>;
        system_tools?: Record<string, boolean>;
        trasferimento?: Record<string, unknown>;
      };
      const newToolsConfig = {
        ...prevConfig,
        edilizia_tools: {
          ...(prevConfig.edilizia_tools ?? {}),
          ...Object.fromEntries(STRUMENTI_CHIAMATA.map((t) => [t.id, {
            ...(prevConfig.edilizia_tools?.[t.id] ?? {}),
            enabled: !!editTools[t.id],
            webhook_url: prevConfig.edilizia_tools?.[t.id]?.webhook_url ?? "",
          }])),
        },
        // Gli altri strumenti di sistema (fine chiamata, segreteria...) restano
        // come sono: qui si governa solo il passaggio a una persona.
        system_tools: { ...(prevConfig.system_tools ?? {}), transfer_number: editTrasferisci },
        trasferimento: { ...(prevConfig.trasferimento ?? {}), numero: numeroOperatore },
      };

      const isFish = agent?.tools_config?.voice_provider === "fish_audio";
      // Pause first: a failed save/sync must never leave the published agent
      // answering calls with an older version of the company's rules.
      if (isFish) await callFishAgent(companyId, agentId!, "pause");
      let syncedToolIds: string[] | undefined;
      if (agent?.elevenlabs_agent_id && agent.tools_config?.voice_provider !== "fish_audio") {
        await requireAgentProxyV2(companyId);
        const synced = await callElevenLabsProxy<{ elevenlabs_tool_ids?: string[] }>({
          action: "update_agent",
          company_id: companyId,
          agent_id: agent.elevenlabs_agent_id,
          payload: {
            name: nome,
            system_prompt: prompt,
            first_message: editPrimoMsg.trim() || "",
            language: editLingua,
            llm_model: editModel,
            temperature: Math.min(1, Math.max(0, safeNumber(editTemp, 0.7))),
            tools_config: newToolsConfig,
          },
        });
        syncedToolIds = synced.elevenlabs_tool_ids;
      }

      const { data: saved, error } = await supabase
        .from("ai_agents_v2")
        .update({
          nome,
          descrizione: editDescrizione.trim() || null,
          system_prompt: prompt,
          primo_messaggio: editPrimoMsg.trim() || null,
          lingua: editLingua,
          llm_model: editModel,
          temperatura: Math.min(1, Math.max(0, safeNumber(editTemp, 0.7))),
          ...(agent.tipo==="whatsapp" ? {} : {tools_config: { ...newToolsConfig, ...(syncedToolIds ? { elevenlabs_tool_ids: syncedToolIds } : {}) }}),
        } as never)
        .eq("company_id", companyId)
        .eq("id", agentId!).select("id").single();
      if (error || !saved) throw error || new Error(tr("Agente non aggiornato"));
      if (isFish) {
        try { await callFishAgent(companyId, agentId!, "configure"); }
        catch { throw new Error(tr("Modifiche salvate nel gestionale. Fish resta in pausa: ripeti la sincronizzazione della bozza prima di pubblicare e riattivare.")); }
      }
    },
    onSuccess: () => {
      toast.success(tr("Agente aggiornato"));
      queryClient.invalidateQueries({ queryKey: ["agent-detail", companyId, agentId] });
      queryClient.invalidateQueries({ queryKey: ["unified-ai-agents"] });
    },
    onError: (err) => {
      toast.error(err.message);
      queryClient.invalidateQueries({ queryKey: ["agent-detail", companyId, agentId] });
      queryClient.invalidateQueries({ queryKey: ["fish-agent", companyId, agentId] });
      queryClient.invalidateQueries({ queryKey: ["unified-ai-agents"] });
    },
  });

  const connectAgent = useMutation({
    mutationFn: async () => {
      if (!companyId || !agentId) throw new Error("Azienda o agente mancanti");
      if (!agentiAi.configura) throw new Error(tr("Non ti è consentito creare o configurare agenti AI."));
      await requireAgentProxyV2(companyId);
      await callElevenLabsProxy({ action: "create_agent", company_id: companyId, payload: { local_agent_id: agentId } });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["agent-detail", companyId, agentId] });
      queryClient.invalidateQueries({ queryKey: ["unified-ai-agents", companyId] });
      toast.success(tr("Agente collegato a ElevenLabs"));
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const whatsapp = agent.tipo==="whatsapp" && basePath.startsWith("/azienda/");
  const isVoice = agent.tipo === "vocale" || agent.tipo === "campagna";
  const historyHref = isVoice && basePath.startsWith("/azienda/") ? centralinoHistoryHref(agent.id) : undefined;
  if (historyHref && (requestedTab === "conversazioni" || requestedTab === "chiamate")) {
    return <Navigate to={historyHref} replace />;
  }
  const completionRate = safeNumber(agent.chiamate_totali) > 0
    ? `${Math.round((safeNumber(agent.chiamate_completate) / safeNumber(agent.chiamate_totali)) * 100)}%`
    : "–";
  const configIssues = [
    !editNome.trim() ? tr("Nome mancante") : null,
    editPrompt.trim().length < 20 ? tr("Prompt di sistema troppo breve") : null,
    (isVoice && agent.stato === "attivo" && !agent.elevenlabs_agent_id && agent.tools_config?.voice_provider !== "fish_audio") ? tr("Collegamento vocale mancante") : null,
  ].filter(Boolean);
  const canSaveConfig = configIssues.length === 0;

  if (isVoice && agent.tools_config?.voice_provider === "fish_audio" && companyId) {
    const fromTelephony = params.get("origine") === "telefonia";
    const changeWorkspaceTab = (tab: string) => setParams(previous => {
      const next = new URLSearchParams(previous);
      if (tab === "configurazione") next.delete("tab");
      else next.set("tab", tab);
      next.delete("prova");
      next.delete("scenario");
      return next;
    });
    const closePreview = (mode: "ascolta" | "voce") => {
      if (params.get("prova") !== mode) return;
      setParams(previous => {
        const next = new URLSearchParams(previous);
        next.delete("prova");
        next.delete("scenario");
        return next;
      }, { replace: true });
    };
    return (
      <FishAgentWorkspace key={`${companyId}:${agent.id}`} agent={agent} companyId={companyId} historyHref={historyHref}
        requestedTab={requestedTab} onTabChange={changeWorkspaceTab} onClosePreview={closePreview}
        backLabel={fromTelephony ? tr("Torna a Telefonia") : tr("Torna agli agenti")}
        onBack={() => navigate(fromTelephony ? `${basePath}?tab=telefonia` : basePath)} />
    );
  }

  const distintivi = <>
                <Badge variant="secondary" className="text-[10px]">{agent.tipo}</Badge>
                <Badge
                  variant={agent.stato === "attivo" ? "default" : "outline"}
                  className="text-[10px]"
                >
                  {agent.stato}
                </Badge>
                {(agent.elevenlabs_agent_id || agent.tools_config?.voice_provider === "fish_audio") && (
                  <Badge variant="outline" className="text-[10px]">
                    <Zap className="h-2.5 w-2.5 mr-0.5" /> {agent.tools_config?.voice_provider === "fish_audio" ? "Fish Audio" : "ElevenLabs"}
                  </Badge>
                )}
  </>;

  return (
    <div className={cn("eic-tinta space-y-0", isMobile && "eic-workspace space-y-3")}>
      {/* Header */}
      {isMobile ? <TestataScheda titolo={agent.nome} icona={Bot} indietro={{ etichetta: tr("Agenti"), onClick: () => navigate(basePath) }} /> : <div className="px-6 pt-6 pb-4 max-md:px-0 max-md:pb-3 max-md:pt-0">
        <div className="flex items-center gap-3 mb-3 max-md:hidden">
          <Button variant="ghost" size="sm" className="hidden md:inline-flex" onClick={() => navigate(basePath)}>
            <ArrowLeft className="h-4 w-4 mr-1" /> {tr("Agenti")}
          </Button>
        </div>
        <div className="flex items-start justify-between">
          <div className="flex items-center gap-3">
            <div className="h-12 w-12 rounded-xl bg-primary/10 flex items-center justify-center max-md:hidden">
              <Bot className="h-6 w-6 text-primary" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-foreground max-md:text-lg">{agent.nome}</h1>
              <div className="flex items-center gap-2 mt-0.5">{distintivi}</div>
            </div>
          </div>
        </div>
      </div>}

      {isVoice && !agent.elevenlabs_agent_id && agent.tools_config?.voice_provider !== "fish_audio" && (
        <div role="status" className="mx-6 mb-4 rounded-lg border border-amber-200 bg-amber-50 p-4 max-md:mx-0">
          <p className="text-sm">{tr("Bozza non collegata: l'agente non può ancora chiamare o rispondere. Salva le modifiche alla configurazione prima di collegarlo.")}</p>
          <Button className="mt-3" variant="outline" onClick={() => connectAgent.mutate()}
            disabled={connectAgent.isPending || updateAgent.isPending}>
            {connectAgent.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {tr("Collega agente vocale")}
          </Button>
        </div>
      )}

      {/* Tabs */}
      <Tabs value={schedaVisibile} onValueChange={(v) => setActiveTab(v as SubTab)}>
        {isMobile ? <div className="eic-barra-fissa"><WorkspaceTabs label={agent.nome} selected={schedaVisibile} onCambia={(v) => setActiveTab(v as SubTab)} items={[
          { id: "panoramica", label: tr("Panoramica") }, ...(historyHref ? [] : [{ id: "conversazioni", label: isVoice ? tr("Chiamate") : tr("Conversazioni") }]), { id: "statistiche", label: tr("Statistiche") },
        ]} /></div> : <div className="px-6 border-b border-border max-md:px-0">
          <TabsList className="bg-transparent h-auto p-0 gap-0 max-md:w-full">
            {[
              { key: "panoramica", label: tr("Panoramica"), icon: BarChart3 },
              { key: "configurazione", label: tr("Configurazione"), icon: Settings2 },
              { key: "conversazioni", label: isVoice ? tr("Chiamate") : tr("Conversazioni"), icon: isVoice ? Phone : MessageSquare },
              { key: "statistiche", label: tr("Statistiche"), icon: TrendingUp },
            ].map((tab) => {
              if (historyHref && tab.key === "conversazioni") return null;
              const Icon = tab.icon;
              return (
                <TabsTrigger
                  key={tab.key}
                  value={tab.key}
                  className={`rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none px-4 py-2.5 text-sm max-md:flex-1 max-md:px-2 max-md:text-[13px] ${
                    tab.key === "configurazione" ? "max-md:hidden" : ""
                  }`}
                >
                  <Icon className="h-4 w-4 mr-1.5 max-md:hidden" />
                  {tab.label}
                </TabsTrigger>
              );
            })}
          </TabsList>
          {historyHref && (
            <Button asChild variant="ghost" size="sm" className="ml-1">
              <Link to={historyHref}><Phone className="mr-1.5 h-4 w-4" /> {tr("Chiamate nel Centralino")}</Link>
            </Button>
          )}
        </div>}
        {isMobile && <div className="mt-3 flex flex-wrap items-center gap-2">{distintivi}{historyHref && <Link to={historyHref} className="ml-auto inline-flex min-h-10 items-center text-sm font-medium text-primary"><Phone className="mr-1.5 h-4 w-4" />{tr("Chiamate nel Centralino")}</Link>}</div>}

        {/* Panoramica */}
        <TabsContent value="panoramica" className="mt-0 p-6 max-md:px-0 max-md:py-3">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 mb-6 max-md:mb-3 max-md:grid-cols-2 max-md:gap-2">
            {!whatsapp && <StatCard icon={isVoice ? Phone : MessageSquare} label={isVoice ? tr("Chiamate") : tr("Chat")} value={isVoice ? safeNumber(agent.chiamate_totali) : safeNumber(agent.chat_totali)} />}
            {isVoice && <StatCard icon={Clock} label={tr("Minuti")} value={Math.round(safeNumber(agent.minuti_totali))} />}
            {isVoice && <StatCard icon={CheckCircle2} label={tr("Completate")} value={safeNumber(agent.chiamate_completate)} />}
            {isVoice && <StatCard
              icon={TrendingUp}
              label={tr("Tasso completamento")}
              value={completionRate}
            />}
          </div>

          {whatsapp && companyId && <AttivitaNumero key={agent.id} azienda={companyId} agente={agent.id}/>}
          {agent.descrizione && (
            <Card>
              <CardContent className="p-4">
                <p className="text-sm text-muted-foreground">{agent.descrizione}</p>
              </CardContent>
            </Card>
          )}

          <div className="grid grid-cols-2 gap-4 mt-4 max-md:mt-3 max-md:grid-cols-1 max-md:gap-2">
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-sm">{tr("Dettagli")}</CardTitle></CardHeader>
              <CardContent className="space-y-2 text-sm">
                <div className="flex justify-between"><span className="text-muted-foreground">{tr("Lingua")}</span><span>{(agent.lingua || "it").toUpperCase()}</span></div>
                <div className="flex justify-between"><span className="text-muted-foreground">{tr("Modello LLM")}</span><span>{agent.llm_model || tr("Non impostato")}</span></div>
                <div className="flex justify-between"><span className="text-muted-foreground">{tr("Temperatura")}</span><span>{safeNumber(agent.temperatura, 0.7)}</span></div>
                {agent.voice_nome && (
                  <div className="flex justify-between"><span className="text-muted-foreground">{tr("Voce")}</span><span className="flex items-center gap-1"><Mic className="h-3 w-3" />{agent.voice_nome}</span></div>
                )}
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-sm">{tr("Costi")}</CardTitle></CardHeader>
              <CardContent className="space-y-2 text-sm">
                <div className="flex justify-between"><span className="text-muted-foreground">{tr("Crediti usati")}</span><span>{safeNumber(agent.costo_totale_crediti).toFixed(2)}</span></div>
            {isVoice && <div className="flex justify-between"><span className="text-muted-foreground">{tr("Min. totali")}</span><span>{safeNumber(agent.minuti_totali).toFixed(1)}</span></div>}
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        {/* Configurazione */}
        <TabsContent value="configurazione" className="mt-0 p-6">
          {isVoice && companyId && <div className="mb-6 space-y-3">
            {!showFish && agent.tools_config?.voice_provider !== "fish_audio" && <Button variant="outline" onClick={() => setShowFish(true)}>{tr("Configura Fish Audio come motore vocale")}</Button>}
            {(showFish || agent.tools_config?.voice_provider === "fish_audio") && <FishAgentPanel key={`${companyId}:${agent.id}`} companyId={companyId} agentId={agent.id} agent={agent} />}
          </div>}
          <div className="max-w-2xl space-y-4">
            <Card className={configIssues.length ? "border-amber-200 bg-amber-50/60" : "border-emerald-200 bg-emerald-50/60"}>
              <CardContent className="p-4">
                <p className="text-sm font-medium text-foreground">
                  {configIssues.length ? tr("Configurazione non pronta") : tr("Configurazione pronta per il salvataggio")}
                </p>
                <p className="text-xs text-muted-foreground mt-1">
                  {tr("Gli agenti restano controllabili: nome e prompt sono obbligatori prima del salvataggio e dell'attivazione.")}
                </p>
                {configIssues.length > 0 && (
                  <ul className="mt-2 text-xs text-amber-800 list-disc pl-4 space-y-1">
                    {configIssues.map((issue) => <li key={String(issue)}>{issue}</li>)}
                  </ul>
                )}
              </CardContent>
            </Card>
            <div>
              <label className="text-sm font-medium mb-1 block">{tr("Nome")}</label>
              <Input value={editNome} onChange={(e) => setEditNome(e.target.value)} />
            </div>
            <div>
              <label className="text-sm font-medium mb-1 block">{tr("Descrizione")}</label>
              <Textarea value={editDescrizione} onChange={(e) => setEditDescrizione(e.target.value)} rows={2} />
            </div>
            <div>
              <div className="flex items-center justify-between mb-1 gap-2">
                <label className="text-sm font-medium block">System Prompt</label>
                {/* Un textarea vuoto è il motivo per cui gli agenti nascono
                    generici: 5 mestieri già scritti coi 6 blocchi ElevenLabs
                    (Personalità/Contesto/Tono/Obiettivo/Limiti/Strumenti). */}
                <Select
                  value=""
                  onValueChange={(id) => {
                    const t = VOICE_AGENT_TEMPLATES.find((x) => x.id === id);
                    if (!t) return;
                    setEditPrompt(t.systemPrompt);
                    setEditPrimoMsg(t.primoMessaggio);
                    // Il prompt cita strumenti: senza abilitarli l'agente
                    // promette al modello cose che non puo' fare.
                    setEditTools((prev) => ({
                      ...prev,
                      ...Object.fromEntries(t.strumenti.map((c) => [CANONICO_A_UI[c] ?? c, true])),
                    }));
                    toast.info(tr("Template \"{nome}\" applicato", { nome: String(t.nome ?? "") }), {
                      description: t.variabili.length
                        ? tr("Variabili da passare in chiamata: {elenco}", { elenco: t.variabili.map((v) => `{{${v}}}`).join(", ") })
                        : undefined,
                    });
                  }}
                >
                  <SelectTrigger className="h-8 w-auto max-w-[280px] text-xs">
                    <SelectValue placeholder={tr("Parti da un template edilizia…")} />
                  </SelectTrigger>
                  <SelectContent>
                    {templatesPerCategoria().map((g) => (
                      <SelectGroup key={g.categoria}>
                        <SelectLabel>{g.categoria}</SelectLabel>
                        {g.templates.map((t) => (
                          <SelectItem key={t.id} value={t.id}>{t.nome}</SelectItem>
                        ))}
                      </SelectGroup>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <Textarea value={editPrompt} onChange={(e) => setEditPrompt(e.target.value)} rows={8} className="font-mono text-xs" />
            </div>
            <div>
              <label className="text-sm font-medium mb-1 block">{tr("Primo messaggio")}</label>
              <Textarea value={editPrimoMsg} onChange={(e) => setEditPrimoMsg(e.target.value)} rows={3} />
            </div>
            {agent.tipo === "whatsapp" && companyId && (
              <AgenteWhatsAppLeadPanel key={agent.id} agentId={agent.id} companyId={companyId} toolsConfig={agent.tools_config} stato={agent.stato ?? null} />
            )}
            {isVoice && (
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm flex items-center gap-1.5">
                    <Wrench className="h-4 w-4" /> {tr("Strumenti in chiamata")}
                  </CardTitle>
                  <p className="text-xs text-muted-foreground">
                    {tr("Cosa può fare davvero l'agente durante la telefonata, con i dati reali dell'azienda. Si attivano al salvataggio, senza configurazioni tecniche.")}
                  </p>
                </CardHeader>
                <CardContent className="space-y-1">
                  {STRUMENTI_CHIAMATA.map((t) => (
                    <div key={t.id} className="flex items-center justify-between gap-3 py-1.5">
                      <div className="min-w-0">
                        <p className="text-sm font-medium">{tr(t.label)}</p>
                        <p className="text-xs text-muted-foreground">{tr(t.descrizione)}</p>
                      </div>
                      <Switch
                        checked={!!editTools[t.id]}
                        onCheckedChange={(v) => setEditTools((prev) => ({ ...prev, [t.id]: v }))}
                        aria-label={tr(t.label)}
                      />
                    </div>
                  ))}

                  <div className="border-t pt-3 mt-2 space-y-2">
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-medium">{tr("Passa la chiamata a una persona")}</p>
                        <p className="text-xs text-muted-foreground">
                          {tr("Quando il cliente è interessato o chiede di parlare con qualcuno, l'agente gira la telefonata al numero che indichi.")}
                        </p>
                      </div>
                      <Switch
                        checked={editTrasferisci}
                        onCheckedChange={setEditTrasferisci}
                        aria-label={tr("Passa la chiamata a una persona")}
                      />
                    </div>
                    {editTrasferisci && (
                      <div className="space-y-1">
                        <label className="text-xs font-medium block" htmlFor="numero-operatore">
                          {tr("Numero dell'operatore")}
                        </label>
                        <Input
                          id="numero-operatore"
                          value={editNumeroOperatore}
                          onChange={(e) => setEditNumeroOperatore(e.target.value)}
                          placeholder="+39 02 1234567"
                          inputMode="tel"
                          className="max-w-xs"
                        />
                        <p className="text-xs text-muted-foreground">
                          {tr("In formato internazionale. Squilla su questo numero mentre il cliente resta in linea.")}
                        </p>
                      </div>
                    )}
                  </div>
                </CardContent>
              </Card>
            )}
            <div className="grid grid-cols-3 gap-4">
              <div>
                <label className="text-sm font-medium mb-1 block">{tr("Lingua")}</label>
                <Select value={editLingua} onValueChange={setEditLingua}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="it">Italiano</SelectItem>
                    <SelectItem value="en">English</SelectItem>
                    <SelectItem value="de">Deutsch</SelectItem>
                    <SelectItem value="fr">Français</SelectItem>
                    <SelectItem value="es">Español</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <label className="text-sm font-medium mb-1 block">{tr("Modello LLM")}</label>
                <Select value={editModel} onValueChange={setEditModel}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {(showFish || agent.tools_config?.voice_provider === "fish_audio") ? FISH_LLM_MODELS.map(model => <SelectItem key={model.id} value={model.id}>{model.label}</SelectItem>) : <><SelectItem value="gemini-2.5-flash">Gemini 2.5 Flash</SelectItem>
                    <SelectItem value="gemini-2.5-pro">Gemini 2.5 Pro</SelectItem>
                    <SelectItem value="gpt-4o">GPT-4o</SelectItem>
                    <SelectItem value="gpt-4o-mini">GPT-4o Mini</SelectItem>
                    <SelectItem value="claude-3.5-sonnet">Claude 3.5 Sonnet</SelectItem></>}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <label className="text-sm font-medium mb-1 block">{tr("Temperatura ({valore})", { valore: String(editTemp ?? "") })}</label>
                <input
                  type="range"
                  disabled={showFish || agent.tools_config?.voice_provider === "fish_audio"}
                  min="0"
                  max="1"
                  step="0.1"
                  value={editTemp}
                  onChange={(e) => setEditTemp(parseFloat(e.target.value))}
                  className="w-full mt-2"
                />
                {(showFish || agent.tools_config?.voice_provider === "fish_audio") && <p className="text-xs text-muted-foreground">{tr("Fish gestisce la temperatura del modello. La scelta del modello può cambiare il costo del provider: verifica la tariffa prima di attivare.")}</p>}
              </div>
            </div>
            <Button onClick={() => updateAgent.mutate()} disabled={updateAgent.isPending || !canSaveConfig}>
              {updateAgent.isPending ? <Loader2 className="h-4 w-4 animate-spin mr-1.5" /> : <Save className="h-4 w-4 mr-1.5" />}
              {tr("Salva configurazione")}
            </Button>
          </div>
        </TabsContent>

        {/* Conversazioni */}
        {!historyHref && <TabsContent value="conversazioni" className="mt-0 p-6 max-md:px-0 max-md:py-3">
          {isVoice ? <ConversazioniTab agentIdFilter={agentId} /> : whatsapp && companyId ?
            <AttivitaNumero key={agent.id} azienda={companyId} agente={agent.id} storico/> :
            <ChatConversazioniTab key={agent.id} agentId={agent.id}/>}
        </TabsContent>}

        {/* Statistiche */}
        <TabsContent value="statistiche" className="mt-0 p-6">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            {!whatsapp && <StatCard icon={isVoice ? Phone : MessageSquare} label={isVoice ? tr("Chiamate totali") : tr("Chat totali")} value={isVoice ? safeNumber(agent.chiamate_totali) : safeNumber(agent.chat_totali)} />}
            {isVoice && <StatCard icon={CheckCircle2} label={tr("Completate")} value={safeNumber(agent.chiamate_completate)} />}
            {isVoice && <StatCard icon={Clock} label={tr("Minuti totali")} value={Math.round(safeNumber(agent.minuti_totali))} />}
            <StatCard icon={TrendingUp} label={tr("Crediti")} value={safeNumber(agent.costo_totale_crediti).toFixed(2)} />
          </div>
          {whatsapp && companyId ? <AttivitaNumero key={agent.id} azienda={companyId} agente={agent.id}/> :
            <p className="mt-4 text-sm text-muted-foreground">{tr("Totali registrati per questo agente dall’attivazione.")}</p>}
        </TabsContent>
      </Tabs>
    </div>
  );
}

function StatCard({ icon: Icon, label, value }: { icon: typeof Phone; label: string; value: string | number }) {
  return (
    <Card>
      <CardContent className="p-4 flex items-center gap-3 max-md:px-2.5 max-md:py-2">
        <div className="h-10 w-10 rounded-lg bg-primary/10 flex items-center justify-center max-md:hidden">
          <Icon className="h-5 w-5 text-primary" />
        </div>
        <div className="max-md:min-w-0">
          <p className="text-xl font-bold text-foreground max-md:text-base">{value}</p>
          <p className="text-xs text-muted-foreground max-md:truncate max-md:text-[11px]">{label}</p>
        </div>
      </CardContent>
    </Card>
  );
}
