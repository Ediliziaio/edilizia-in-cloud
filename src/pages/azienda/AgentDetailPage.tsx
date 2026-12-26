import { Dato, FasciaNumeri } from "@/components/shared/FasciaNumeri";
import { cn } from "@/lib/utils";
import { WorkspaceTabs } from "@/components/ui/workspace-tabs";
import { TestataScheda } from "@/components/orders/TestataScheda";
import {AttivitaNumero} from "@/components/agenti/AttivitaNumero";
import {ChatConversazioniTab} from "@/components/agenti/ChatConversazioniTab";
import { useState, type ReactNode } from "react";
import { agentiAiAuthorization } from "@/lib/authorization/commercialiAccess";
import { usePermissions } from "@/hooks/usePermissions";
import { Link, Navigate, useParams, useNavigate, useSearchParams } from "react-router-dom";
import { centralinoHistoryHref } from "@/lib/centralinoNavigation";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { VOICE_AGENT_TEMPLATES, templatesPerCategoria } from "@/lib/voice-agent-templates";
import { Switch } from "@/components/ui/switch";
import {
  ArrowLeft, Bot, CreditCard, Phone, Pause, Power,
  Loader2, Save, Clock, TrendingUp, CheckCircle2,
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
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import { CANALE_AGENTE, STRUMENTI_CHIAMATA } from "@/lib/cosaPuoFareAgente";
import { CosaPuoFare, PrimaDiAttivare } from "@/components/agenti/PrimaDiAttivare";
import { useUpdateUnifiedAgentStatus } from "@/hooks/useUnifiedAgents";

type Sezione = "chi" | "dice" | "fare" | "motore";
type SubTab = "panoramica" | "configurazione" | "conversazioni" | "statistiche";

const safeNumber = (value: unknown, fallback = 0) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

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
  const [confermaAttiva, setConfermaAttiva] = useState(false);
  const cambiaStato = useUpdateUnifiedAgentStatus();
  const aggiornaStato = (stato: "attivo" | "pausa") => cambiaStato.mutate({ id: agent.id, stato }, { onSuccess: () => {
    setConfermaAttiva(false);
    queryClient.invalidateQueries({ queryKey: ["agent-detail", companyId, agentId] });
  } });
  // Una sezione per volta; restano tutte montate, così passando da una all'altra non si perde niente di scritto.
  const sezione = (["chi", "dice", "fare", "motore"].includes(params.get("sezione") ?? "") ? params.get("sezione") : "chi") as Sezione;
  const apriSezione = (id: Sezione) => setParams((prima) => { const next = new URLSearchParams(prima); next.set("tab", "configurazione"); next.set("sezione", id); return next; }, { replace: true });
  const daSalvare = editNome !== agent.nome || editDescrizione !== (agent.descrizione || "") || editPrompt !== (agent.system_prompt || "")
    || editPrimoMsg !== (agent.primo_messaggio || "") || editLingua !== (agent.lingua || "it") || editModel !== (agent.llm_model || "gemini-2.5-flash")
    || editTemp !== safeNumber(agent.temperatura, 0.7) || STRUMENTI_CHIAMATA.some((s) => !!editTools[s.id] !== !!cfg.edilizia_tools?.[s.id]?.enabled)
    || editTrasferisci !== !!cfg.system_tools?.transfer_number || editNumeroOperatore !== (cfg.trasferimento?.numero ?? "");

  const agentiAi = agentiAiAuthorization(usePermissions());
  const updateAgent = useMutation({
    mutationFn: async () => {
      if (!companyId) throw new Error(tr("Nessuna azienda associata"));
      // Prima del fornitore esterno: il database rifiuterebbe dopo, ad agente già cambiato.
      if (!agentiAi.configura) throw new Error(tr("Non ti è consentito creare o configurare agenti AI."));
      const nome = editNome.trim();
      const prompt = editPrompt.trim();
      if (!nome) throw new Error(tr("Inserisci un nome per l'agente AI."));
      if (prompt.length < 20) throw new Error(tr("Istruzioni troppo brevi: scrivi come deve comportarsi"));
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
    editPrompt.trim().length < 20 ? tr("Istruzioni troppo brevi: scrivi come deve comportarsi") : null,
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

  const attivo = agent.stato === "attivo";
  const statoInParole = attivo ? tr("Attivo") : agent.stato === "pausa" ? tr("In pausa") : agent.stato === "archiviato" ? tr("Archiviato") : tr("Bozza");
  const sottoTitolo = <><span>{tr(CANALE_AGENTE[agent.tipo]?.dove ?? "")}</span> · <span className={cn("font-medium", attivo ? "text-emerald-700 dark:text-emerald-300" : "text-orange-700 dark:text-orange-300")}>{statoInParole}</span></>;
  const euro = (v: unknown) => safeNumber(v).toLocaleString(intlCampo(), { style: "currency", currency: "EUR" });
  const schede = [
    { id: "panoramica", label: tr("Panoramica") },
    ...(isMobile ? [] : [{ id: "configurazione", label: tr("Configurazione") }]),
    ...(historyHref ? [] : [{ id: "conversazioni", label: isVoice ? tr("Chiamate") : tr("Conversazioni") }]),
    { id: "statistiche", label: tr("Statistiche") },
  ];
  const sezioni: { id: Sezione; label: string }[] = [
    { id: "chi", label: tr("Chi è") },
    { id: "dice", label: tr("Cosa dice") },
    ...(isVoice || agent.tipo === "whatsapp" ? [{ id: "fare" as const, label: tr("Cosa può fare") }] : []),
    { id: "motore", label: tr("Modello e voce") },
  ];
  const aperta = sezioni.some((s) => s.id === sezione) ? sezione : "chi";
  const linkChiamate = historyHref && <Link to={historyHref} className="inline-flex min-h-9 items-center text-sm font-medium text-primary hover:underline"><Phone aria-hidden="true" className="mr-1.5 size-4" />{tr("Chiamate nel Centralino")}</Link>;

  return (
    <div className="eic-workspace space-y-3">
      {isMobile ? <TestataScheda titolo={agent.nome} icona={Bot} indietro={{ etichetta: tr("Agenti"), onClick: () => navigate(basePath) }} sotto={sottoTitolo} /> : (
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2">
            <Button size="icon" variant="ghost" className="size-9 shrink-0" onClick={() => navigate(basePath)} aria-label={tr("Torna agli agenti")}><ArrowLeft className="size-4" /></Button>
            <span className="eic-workspace-icon eic-icona-pagina"><Bot aria-hidden="true" className="size-5" /></span>
            <div className="min-w-0">
              <h1 className="break-words text-xl font-bold leading-tight tracking-tight">{agent.nome}</h1>
              <p className="text-xs text-muted-foreground">{sottoTitolo}</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {linkChiamate}
            {/* WhatsApp: si accende da «Cosa può fare», insieme al numero e al calendario. */}
            {agent.tipo === "whatsapp" && basePath.startsWith("/azienda/")
              ? <Button size="sm" variant="outline" onClick={() => apriSezione("fare")}>{attivo ? tr("Numero e calendario") : tr("Collega e attiva")}</Button>
              : <Button size="sm" variant="outline" disabled={cambiaStato.isPending} onClick={() => attivo ? aggiornaStato("pausa") : setConfermaAttiva(true)}>
                  {attivo ? <Pause /> : <Power />}{attivo ? tr("Metti in pausa") : tr("Attiva")}
                </Button>}
          </div>
        </header>
      )}

      <PrimaDiAttivare agente={confermaAttiva ? agent : null} inCorso={cambiaStato.isPending} onChiudi={() => setConfermaAttiva(false)}
        onApri={() => { setConfermaAttiva(false); setActiveTab("configurazione"); }} onAttiva={() => aggiornaStato("attivo")} />

      {isVoice && !agent.elevenlabs_agent_id && agent.tools_config?.voice_provider !== "fish_audio" && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-orange-200 bg-orange-50 p-3 text-sm text-orange-900 dark:border-orange-900 dark:bg-orange-950/50 dark:text-orange-200">
          <p className="min-w-0 flex-1 basis-72">{tr("Bozza non collegata: l'agente non può ancora chiamare o rispondere. Salva le modifiche alla configurazione prima di collegarlo.")}</p>
          <Button size="sm" variant="outline" onClick={() => connectAgent.mutate()}
            disabled={connectAgent.isPending || updateAgent.isPending}>
            {connectAgent.isPending && <Loader2 className="animate-spin" />}
            {tr("Collega agente vocale")}
          </Button>
        </div>
      )}

      <Tabs value={schedaVisibile} onValueChange={(v) => setActiveTab(v as SubTab)}>
        <div className="eic-barra-fissa"><WorkspaceTabs label={agent.nome} selected={schedaVisibile} onCambia={(v) => setActiveTab(v as SubTab)} items={schede} /></div>
        {isMobile && linkChiamate}

        {/* Panoramica */}
        <TabsContent value="panoramica" className="mt-3 space-y-4">
          {isVoice && <FasciaNumeri>
            <StatCard icon={Phone} label={tr("Chiamate")} value={safeNumber(agent.chiamate_totali)} />
            <StatCard icon={CheckCircle2} label={tr("Completate")} value={safeNumber(agent.chiamate_completate)} />
            <StatCard icon={TrendingUp} label={tr("Tasso completamento")} value={completionRate} />
            <StatCard icon={Clock} label={tr("Minuti")} value={Math.round(safeNumber(agent.minuti_totali))} />
            <StatCard icon={CreditCard} label={tr("Costo")} value={euro(agent.costo_totale_crediti)} />
          </FasciaNumeri>}
          {whatsapp && companyId && <AttivitaNumero key={agent.id} azienda={companyId} agente={agent.id}/>}
          <div className="max-w-3xl space-y-4">
            {agent.descrizione && <p className="text-sm">{agent.descrizione}</p>}
            <CosaPuoFare agente={agent} />
            {agent.primo_messaggio && <section className="border-t pt-3 text-sm"><h2 className="font-semibold">{tr("Comincia così")}</h2><p className="mt-1 whitespace-pre-line break-words text-foreground/85">«{agent.primo_messaggio}»</p></section>}
            {!isVoice && !whatsapp && <p className="text-sm text-muted-foreground">{tr("Il lavoro e il costo di questo agente non sono misurati uno per uno: il totale è in Statistiche e Crediti degli agenti.")}</p>}
            <p className="border-t pt-3 text-xs text-muted-foreground">{[tr("Lingua") + ": " + (agent.lingua || "it").toUpperCase(), tr("Modello") + ": " + (agent.llm_model || tr("Non impostato")), agent.voice_nome ? tr("Voce") + ": " + agent.voice_nome : null].filter(Boolean).join(" · ")}</p>
          </div>
        </TabsContent>

        {/* Configurazione: una sezione per volta */}
        <TabsContent value="configurazione" className="mt-3">
          <div className="max-w-3xl space-y-4">
            <div role="group" aria-label={tr("Sezioni della configurazione")} className="flex flex-wrap gap-2">
              {sezioni.map((s) => <Button key={s.id} type="button" size="sm" variant={aperta === s.id ? "scelta" : "outline"} aria-pressed={aperta === s.id} onClick={() => apriSezione(s.id)}>{s.label}</Button>)}
            </div>

            <section hidden={aperta !== "chi"} className="space-y-4">
              <Campo id="agente-nome" nome={tr("Nome")}><Input id="agente-nome" value={editNome} onChange={(e) => setEditNome(e.target.value)} /></Campo>
              <Campo id="agente-descrizione" nome={tr("Cosa fa")} aiuto={tr("Una riga per i colleghi: compare nell'elenco degli agenti.")}><Textarea id="agente-descrizione" value={editDescrizione} onChange={(e) => setEditDescrizione(e.target.value)} rows={2} /></Campo>
              <Campo id="agente-lingua" nome={tr("Lingua")}>
                <Select value={editLingua} onValueChange={setEditLingua}>
                  <SelectTrigger id="agente-lingua" className="max-w-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="it">Italiano</SelectItem>
                    <SelectItem value="en">English</SelectItem>
                    <SelectItem value="de">Deutsch</SelectItem>
                    <SelectItem value="fr">Français</SelectItem>
                    <SelectItem value="es">Español</SelectItem>
                  </SelectContent>
                </Select>
              </Campo>
            </section>

            <section hidden={aperta !== "dice"} className="space-y-4">
              <div>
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
                  <SelectTrigger aria-label={tr("Parti da un modello già scritto")} className="h-9 w-full max-w-sm">
                    <SelectValue placeholder={tr("Parti da un modello già scritto")} />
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
              <Campo id="agente-saluto" nome={tr("Primo messaggio")}><Textarea id="agente-saluto" value={editPrimoMsg} onChange={(e) => setEditPrimoMsg(e.target.value)} rows={3} /></Campo>
              <Campo id="agente-istruzioni" nome={tr("Istruzioni")} aiuto={tr("Come si comporta, cosa chiede, cosa non deve dire. Almeno 20 caratteri.")}><Textarea id="agente-istruzioni" value={editPrompt} onChange={(e) => setEditPrompt(e.target.value)} rows={14} className="text-[13px] leading-relaxed" /></Campo>
            </section>

            <section hidden={aperta !== "fare"} className="space-y-4">
              {agent.tipo === "whatsapp" && companyId && (
                <AgenteWhatsAppLeadPanel key={agent.id} agentId={agent.id} companyId={companyId} toolsConfig={agent.tools_config} stato={agent.stato ?? null} />
              )}
              {isVoice && <>
                <p className="text-sm text-muted-foreground">{tr("Cosa può fare davvero l'agente durante la telefonata, con i dati reali dell'azienda. Si attivano al salvataggio, senza configurazioni tecniche.")}</p>
                <div className="divide-y rounded-xl border bg-card px-4">
                  {STRUMENTI_CHIAMATA.map((t) => (
                    <div key={t.id} className="flex items-center justify-between gap-3 py-2.5">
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

                  <div className="space-y-2 py-2.5">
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
                </div>
              </>}
            </section>

            <section hidden={aperta !== "motore"} className="space-y-4">
              {isVoice && companyId && <>
                {!showFish && agent.tools_config?.voice_provider !== "fish_audio" && <Button variant="outline" onClick={() => setShowFish(true)}>{tr("Configura Fish Audio come motore vocale")}</Button>}
                {(showFish || agent.tools_config?.voice_provider === "fish_audio") && <FishAgentPanel key={`${companyId}:${agent.id}`} companyId={companyId} agentId={agent.id} agent={agent} />}
              </>}
              <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="text-sm font-medium mb-1 block">{tr("Modello")}</label>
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
            </section>

            {/* WhatsApp salva numero e calendario col suo bottone: qui sotto resta solo se c'è altro da salvare. */}
            {(aperta !== "fare" || isVoice || daSalvare) && <div className="flex flex-wrap items-center gap-3 border-t pt-4">
              <Button variant={aperta === "fare" && !isVoice ? "outline" : "default"} onClick={() => updateAgent.mutate()} disabled={updateAgent.isPending || !canSaveConfig}>
                {updateAgent.isPending ? <Loader2 className="animate-spin" /> : <Save />}
                {tr("Salva configurazione")}
              </Button>
              <p role="status" className={cn("text-sm", configIssues.length || daSalvare ? "text-orange-700 dark:text-orange-300" : "text-muted-foreground")}>
                {configIssues.length ? configIssues.join(" · ") : daSalvare ? tr("Modifiche da salvare") : tr("Tutto salvato")}
              </p>
            </div>}
          </div>
        </TabsContent>

        {/* Conversazioni */}
        {!historyHref && <TabsContent value="conversazioni" className="mt-3">
          {isVoice ? <ConversazioniTab agentIdFilter={agentId} /> : whatsapp && companyId ?
            <AttivitaNumero key={agent.id} azienda={companyId} agente={agent.id} storico/> :
            <ChatConversazioniTab key={agent.id} agentId={agent.id}/>}
        </TabsContent>}

        {/* Statistiche */}
        <TabsContent value="statistiche" className="mt-3">
          {isVoice && <FasciaNumeri>
            <StatCard icon={Phone} label={tr("Chiamate totali")} value={safeNumber(agent.chiamate_totali)} />
            <StatCard icon={CheckCircle2} label={tr("Completate")} value={safeNumber(agent.chiamate_completate)} />
            <StatCard icon={Clock} label={tr("Minuti totali")} value={Math.round(safeNumber(agent.minuti_totali))} />
            <StatCard icon={CreditCard} label={tr("Costo")} value={euro(agent.costo_totale_crediti)} />
          </FasciaNumeri>}
          {whatsapp && companyId ? <AttivitaNumero key={agent.id} azienda={companyId} agente={agent.id}/> :
            <p className="mt-4 text-sm text-muted-foreground">{isVoice ? tr("Totali registrati per questo agente dall’attivazione.") : tr("Il lavoro e il costo di questo agente non sono misurati uno per uno: il totale è in Statistiche e Crediti degli agenti.")}</p>}
        </TabsContent>
      </Tabs>
    </div>
  );
}

function Campo({ id, nome, aiuto, children }: { id: string; nome: string; aiuto?: string; children: ReactNode }) {
  return <div className="space-y-1">
    <label htmlFor={id} className="block text-sm font-medium">{nome}</label>
    {children}
    {aiuto && <p className="text-xs text-muted-foreground">{aiuto}</p>}
  </div>;
}

function StatCard({ icon: Icon, label, value }: { icon: typeof Phone; label: string; value: string | number }) {
  return <Dato nome={label} valore={value} icona={Icon} />;
}
