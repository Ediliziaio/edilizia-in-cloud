import { automationScopeError } from "@/lib/automations/automationScope";
import { useOperationsApprovers } from "@/hooks/useOperationsApprovers";
import { OPERATIONS_ACTIONS, operationsActionDecision, readOperationsPolicy } from "../../../../supabase/functions/_shared/operationsAutomationPolicy";
import { OperationsApprovalsPanel } from "./OperationsApprovalsPanel";
import { useAuth } from "@/contexts/AuthContext";
import { saveFlowSettings } from "@/lib/automations/saveFlowSettings";
import { CommercialAutomationScopeEditor } from "@/components/commercial/CommercialAutomationScope";
import { useLayoutEffect, useRef, useState } from "react";
import { usePermissions } from "@/hooks/usePermissions";
import { OperationsPolicyEditor } from "./OperationsPolicyEditor";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { getCatalogItem } from "@/lib/flow-node-catalog";
import { Save, Users, Mail, Clock, ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { indirizzoMittenteValido } from "../../../../supabase/functions/_shared/mittenteAutomazione";
import { regolaGiorno, scriviRegolaGiorno, type RegolaGiorno } from "../../../../supabase/functions/_shared/finestraFlusso";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface Props {
  flowId?: string;
}

export function WorkflowImpostazioni({ flowId }: Props) {
  const t = useT();
  const auth = useAuth();
  const permissions = usePermissions();
  const authority = JSON.stringify([flowId, auth.effectiveCompany?.id, auth.user?.id, auth.viewAsUserId, auth.viewAsRole, auth.role]);
  const signature = JSON.stringify(permissions);
  const enabled = !auth.isLoading && !permissions.isLoading && !permissions.loadError && !!permissions.canViewMarketingAutomations && !permissions.solaLettura;
  const current = useRef("");
  useLayoutEffect(() => {
    current.current = enabled ? `${authority}:${signature}` : "";
    return () => { current.current = ""; };
  }, [enabled, authority, signature]);
  if (auth.isLoading || permissions.isLoading) return <p role="status">{t("Caricamento autorizzazioni…")}</p>;
  if (!auth.effectiveCompany?.id || !auth.user?.id) return <p role="alert">{t("Azienda o sessione non disponibile.")}</p>;
  if (!enabled) return <p role="alert">{t("Configurazione non disponibile con le autorizzazioni correnti.")}</p>;
  const expected = `${authority}:${signature}`;
  return <WorkflowImpostazioniForm key={authority} flowId={flowId} companyId={auth.effectiveCompany.id} actorId={auth.user.id}
    authority={authority} permissionSignature={signature} canEdit={!auth.viewAsRole && !auth.viewAsUserId} isCurrent={() => current.current === expected} />;
}

function WorkflowImpostazioniForm({ flowId, companyId, actorId, authority, permissionSignature, canEdit, isCurrent }: Props & { companyId: string; actorId: string; authority: string; permissionSignature: string; canEdit: boolean; isCurrent: () => boolean }) {
  const t = useT();
  const qc = useQueryClient();
  const [form, setForm] = useState<Record<string, any>>({});
  const [isDirty, setIsDirty] = useState(false);

  const { data: settings, isPending, isError, isFetching } = useQuery({
    queryKey: ["flow-settings", flowId, companyId, actorId, authority, permissionSignature],
    queryFn: async ({ signal }) => {
      const { data, error } = await (supabase as any)
        .from("automation_flows")
        .select("company_id, name, status, updated_at, version, allow_reentry, allow_multiple_opportunities, stop_on_reply, stop_on_won_pipeline_id, timezone, time_window_active, time_window_from, time_window_to, time_window_sabato, time_window_domenica, sender_name, sender_email, config_json")
        .eq("id", flowId!).eq("company_id", companyId)
        .setHeader("x-azienda-scheda", companyId).abortSignal(signal).single();
      signal.throwIfAborted();
      if (error) throw error;
      return data;
    },
    enabled: !!flowId, staleTime: 0, gcTime: 0, retry: false, refetchOnWindowFocus: "always",
  });

  const graph = useQuery({
    queryKey: ["flow-settings-summary", flowId, companyId, actorId, authority, permissionSignature, settings?.version, settings?.updated_at],
    enabled: !!flowId && !isPending && !isError && !isFetching && settings?.company_id === companyId,
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase.from("automation_nodes").select("id,node_type,config_json")
        .eq("flow_id", flowId!).eq("company_id", companyId).order("id").limit(201)
        .setHeader("x-azienda-scheda", companyId).abortSignal(signal);
      signal.throwIfAborted();
      if (error || !Array.isArray(data) || data.length > 200 || data.some(node => !node || typeof node.id !== "string"
        || typeof node.node_type !== "string" || !node.config_json || typeof node.config_json !== "object" || Array.isArray(node.config_json))) throw new Error("Passaggi non verificabili.");
      return data as { id: string; node_type: string; config_json: Record<string, unknown> }[];
    }, staleTime: 0, gcTime: 0, retry: false, refetchOnWindowFocus: "always",
  });
  const graphReady = graph.isSuccess && !graph.isFetching && !graph.isError && !graph.isPlaceholderData;
  const savedPolicy = readOperationsPolicy(settings?.config_json);
  const savedOptedIn = Object.hasOwn(settings?.config_json ?? {}, "operations_policy");
  const savedMode = savedPolicy?.mode;
  const labelForNode = (node: { node_type: string; config_json: Record<string, unknown> }) => {
    if (node.node_type === "trigger" && node.config_json.item_id === "manuale" && node.config_json.trigger_event === "manual_run") return "Avvio manuale";
    const id = node.config_json.action_type ?? node.config_json.item_id;
    const known = typeof id === "string" ? getCatalogItem(id) : undefined;
    if (known?.kind === node.node_type) return known.label;
    const action = OPERATIONS_ACTIONS.find(item => item.id === id || (item.aliases as readonly unknown[]).includes(id));
    return (node.node_type === "action" ? action?.label : undefined) ?? (node.node_type === "trigger" ? "Evento da verificare nel disegno" : "Azione da verificare nel disegno");
  };
  const triggers = graphReady ? [...new Set(graph.data?.filter(node => node.node_type === "trigger").map(labelForNode) ?? [])] : [];
  const taskTitle = (node: { config_json: Record<string, unknown> }) => {
    const config = node.config_json;
    const id = config.action_type ?? config.item_id;
    if (!["crea_task", "create_task"].includes(String(id))) return null;
    // Same non-empty alias precedence as the executor; never render a variable as a resolved value.
    const title = config.task_title != null && config.task_title !== "" ? config.task_title
      : config.titolo != null && config.titolo !== "" ? config.titolo : "Attività automatica";
    if (typeof title !== "string" || !title.trim()) return "Testo da definire nel passo";
    return title.includes("{{") ? "Titolo con variabili · da verificare nel passo" : title;
  };
  const actions = graphReady ? graph.data?.filter(node => node.node_type === "action") ?? [] : [];
  const confirmationSummary = savedPolicy?.approval_levels ? `Servono ${savedPolicy.approval_levels.length} conferme in ordine. L’azione parte dopo l’ultima.` : !savedOptedIn ? "Segue le impostazioni del disegno esistente."
    : !savedPolicy ? "Configurazione non valida: esecuzione bloccata."
    : savedMode === "off" || savedMode === "simulation" ? "Nessuna azione viene eseguita."
    : savedMode === "automatic" ? "Nessuna conferma aggiuntiva per le azioni consentite."
    : savedMode === "approval" ? "Ogni azione consentita richiede un amministratore autorizzato."
    : "Ogni azione consentita richiede la conferma dell’autore.";

  // Pipeline dell'azienda del flusso, per «Fermati quando diventa cliente».
  const pipelineQuery = useQuery({
    queryKey: ["flow-settings-pipelines", companyId, actorId, authority, permissionSignature],
    queryFn: async ({ signal }) => {
      const { data, error } = await (supabase as any)
        .from("marketing_pipelines")
        .select("id, name")
        .eq("company_id", companyId)
        .order("name").setHeader("x-azienda-scheda", companyId).abortSignal(signal);
      if (error) throw error;
      return (data ?? []) as { id: string; name: string }[];
    },
    enabled: !!settings?.company_id && !isPending && !isError && !isFetching && settings.company_id === companyId,
    staleTime: 0, gcTime: 0, retry: false,
  });

  const pipelines = !pipelineQuery.isFetching && !pipelineQuery.isError ? pipelineQuery.data ?? [] : [];

  const capabilities = useQuery({ queryKey: ["operations-approval-capabilities", companyId, actorId, authority, permissionSignature], queryFn: async ({ signal }) => {
    const { data, error } = await (supabase as any).rpc("operations_approval_capabilities", { p_company: companyId }).setHeader("x-azienda-scheda", companyId).abortSignal(signal);
    signal.throwIfAborted();
    if (error || data?.schema_version !== 2 || !Array.isArray(data.modes)) return null;
    return data as { schema_version: number; modes: string[]; approver_selection_schema_version?: number; multilevel_schema_version?: number };
  }, enabled: !!flowId && !isPending && !isError && !isFetching && settings?.company_id === companyId, staleTime: 0, gcTime: 0, retry: false });

  const approverSelectionAvailable = capabilities.data?.approver_selection_schema_version === 1 && !capabilities.isFetching && !capabilities.isError;
  const approvers = useOperationsApprovers(companyId, flowId, approverSelectionAvailable && !isPending && !isError && !isFetching && settings?.company_id === companyId);

  const handleChange = (key: string, val: any) => {
    setForm((prev) => ({ ...prev, [key]: val }));
    setIsDirty(true);
  };

  const get = (key: string, fallback: any = false) =>
    key in form ? form[key] : settings?.[key] ?? fallback;

  const salva = useMutation({
    mutationFn: async () => {
      if (!canEdit || !isCurrent() || isFetching || isPending || isError || settings?.company_id !== companyId) throw new Error("Autorizzazione corrente non verificata. Ricarica.");
      const policy = readOperationsPolicy(form.config_json ?? settings.config_json);
      if (policy?.mode === "approval" && (!approverSelectionAvailable || !approvers.ready)) throw new Error("Elenco approvatori non verificato: nessuna configurazione modificata.");
      if (policy?.approval_levels && (capabilities.data?.multilevel_schema_version !== 1 || capabilities.isFetching || capabilities.isError)) throw new Error("Approvazioni a più passaggi non verificabili: nessuna configurazione modificata.");
      await saveFlowSettings(supabase, flowId, settings, form);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["flow-settings", flowId] });
      qc.invalidateQueries({ queryKey: ["automation-flows", settings?.company_id] });
      // The builder uses a separate detail cache: do not leave it with a stale revision.
      qc.invalidateQueries({ predicate: query => query.queryKey.includes(flowId) });
      setForm({});
      setIsDirty(false);
    },
  });

  if (!flowId) {
    return (
      <div className="flex flex-1 items-center justify-center text-muted-foreground text-sm">
        {t("Salva il flusso per configurare le impostazioni.")}
      </div>
    );
  }

  if (isPending || isFetching) {
    return <div className="flex flex-1 items-center justify-center text-muted-foreground text-sm">{t("Caricamento...")}</div>;
  }

  if (isError || !settings || settings.company_id !== companyId) {
    return <p role="alert" className="p-6 text-sm text-destructive">{t("Impostazioni non disponibili. Verifica l’azienda e le autorizzazioni, poi ricarica.")}</p>;
  }

  const scopeWarning = graphReady && graph.data
    ? automationScopeError(graph.data, get("config_json", {})?.commercial_scope)
    : null;

  return (
    <div className="mx-auto w-full max-w-5xl flex-1 space-y-6 overflow-y-auto p-4 sm:p-6">
      {!canEdit && <p role="status" className="text-sm text-muted-foreground">{t("Consultazione soltanto: torna al tuo profilo autorizzato per modificare le impostazioni.")}</p>}
      <fieldset disabled={!canEdit} className="min-w-0 space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">{t("Come funziona questa automazione")}</h2>
          <p className="text-sm text-muted-foreground">{settings.name || t("Controlla cosa parte da solo e cosa aspetta una conferma")}</p>
        </div>
        {isDirty && (
          <Button size="sm" onClick={() => salva.mutate()} disabled={salva.isPending || !canEdit}>
            <Save className="h-3.5 w-3.5 mr-1.5" />
            {salva.isPending ? t("Salvo...") : t("Salva modifiche")}
          </Button>
        )}
      </div>

      <section aria-label={t("Riepilogo automazione salvata")} className="space-y-3 border-b pb-5">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className={settings.status === "published" ? "rounded-full bg-emerald-50 px-2.5 py-1 font-medium text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300" : "rounded-full bg-muted px-2.5 py-1 font-medium text-foreground"}>
            {t(settings.status === "published" ? "Accesa" : settings.status === "draft" ? "Spenta" : settings.status === "archived" ? "Archiviata" : "Stato da verificare")}
          </span>
          {settings.status === "draft" && <span className="text-muted-foreground">{t("Finché è spenta non parte da sola.")}</span>}
          {isDirty && <span className="text-orange-800">{t("Modifiche da salvare · il riepilogo mostra la configurazione salvata")}</span>}
        </div>
        <dl className="grid gap-5 md:grid-cols-3">
          <div className="space-y-1"><dt className="text-xs font-medium text-muted-foreground">{t("Quando parte")}</dt><dd className="text-sm font-medium">
            {graphReady ? triggers.length ? triggers.map((label, index) => <p key={index}>{t(label)}</p>) : t("Nessun evento di avvio configurato") : t(graph.isError ? "Evento di avvio non verificabile" : "Verifica dei passaggi…")}
          </dd>{savedMode === "manual" && <p className="text-xs text-muted-foreground">{t("Solo con un comando esplicito, non al verificarsi dell’evento.")}</p>}
            {savedMode === "off" && <p className="text-xs text-orange-800">{t("Disattivato: nessun avvio operativo.")}</p>}
          </div>
          <div className="space-y-1"><dt className="text-xs font-medium text-muted-foreground">{t("Cosa fa")}</dt><dd className="space-y-1 text-sm font-medium">
            {graphReady ? actions.length ? actions.map(node => {
              // Describe action eligibility separately from the flow's saved mode.
              const blocked = savedOptedIn && (!savedPolicy || !operationsActionDecision({ operations_policy: { ...savedPolicy, mode: savedPolicy.approval_levels ? "approval" : "automatic" } }, "action", node.config_json).allowed);
              return <div key={node.id}><p>{t(labelForNode(node))}{blocked && <span className="ml-1 text-xs font-normal text-orange-800">{t("· non consentita")}</span>}</p>{taskTitle(node) && <p className="break-words text-sm font-normal text-slate-600">{taskTitle(node)}</p>}</div>;
            }) : t("Nessuna azione configurata") : t(graph.isError ? "Azioni non verificabili" : "Verifica delle azioni…")}
          </dd><p className="text-xs text-muted-foreground">{t("Passaggi salvati: condizioni e modalità decidono se vengono eseguiti.")}</p></div>
          <div className="space-y-1"><dt className="text-xs font-medium text-muted-foreground">{t("Cosa richiede conferma")}</dt><dd className="text-sm font-medium">{t(confirmationSummary)}</dd></div>
        </dl>
      </section>

      {capabilities.data?.schema_version === 2 && !capabilities.isError && !capabilities.isPending && !capabilities.isFetching && flowId && <OperationsApprovalsPanel key={`${companyId}:${actorId}:${flowId}`} companyId={companyId} actorId={actorId} flowId={flowId} />}

      {settings?.company_id && <OperationsPolicyEditor config={get("config_json", {})} disabled={salva.isPending || !canEdit} approvers={approvers.data} approversReady={approvers.ready} multilevelAvailable={capabilities.data?.multilevel_schema_version === 1 && !capabilities.isFetching && !capabilities.isError} approvalModes={!capabilities.isError && !capabilities.isPending && !capabilities.isFetching ? capabilities.data?.modes ?? [] : []} onChange={config => handleChange("config_json", config)} />}
      {scopeWarning && <p role="status" className="text-sm text-destructive">{t(scopeWarning)}</p>}
      <details className="group border-t pt-4"><summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-sm font-medium">{t("Ambito commerciale del flusso")}<ChevronDown className="h-4 w-4 text-muted-foreground transition-transform group-open:rotate-180" /></summary>
        <div className="pt-4">{settings?.company_id&&<CommercialAutomationScopeEditor companyId={settings.company_id} value={get("config_json",{}).commercial_scope??{pipeline_ids:[],calendar_ids:[],include_public:false}} onChange={commercial_scope=>handleChange("config_json",{...get("config_json",{}),commercial_scope})}/>}</div>
      </details>
      {salva.isError&&<p role="alert" className="text-sm text-destructive">{salva.error instanceof Error ? salva.error.message : t("Salvataggio non riuscito. Verifica le autorizzazioni e riprova.")}</p>}

      {/* Contact section */}
      <details className="group border-t pt-4"><summary className="flex cursor-pointer list-none items-center justify-between text-sm font-medium">{t("Quando fermarsi e come gestire i contatti")}<ChevronDown className="h-4 w-4 text-muted-foreground transition-transform group-open:rotate-180" /></summary>
      <section className="space-y-4 pt-4">
        <div className="flex items-center gap-2">
          <Users className="h-4 w-4 text-muted-foreground" />
          <h3 className="text-sm font-semibold">{t("Contatto")}</h3>
        </div>
        <div className="space-y-4 pl-6">
          <ToggleSetting
            titolo={t("Consenti re-iscrizione")}
            descrizione={t("I contatti possono entrare nuovamente nel flusso dopo averlo completato.")}
            valore={get("allow_reentry", true)}
            onChange={(v) => handleChange("allow_reentry", v)}
          />
          <ToggleSetting
            titolo={t("Consenti più opportunità")}
            descrizione={t("Consente opportunità aperte in pipeline diverse. Nella stessa pipeline una nuova richiesta aggiorna la scheda esistente, senza spostarla né cambiare chi la segue.")}
            valore={get("allow_multiple_opportunities", true)}
            onChange={(v) => handleChange("allow_multiple_opportunities", v)}
          />
          <ToggleSetting
            titolo={t("Interrompi su risposta")}
            descrizione={t("Si ferma se il contatto risponde a un'email, o se sposti la sua scheda oltre la prima fase della pipeline: da lì te ne occupi tu (WhatsApp, chiamata, appuntamento).")}
            valore={get("stop_on_reply", false)}
            onChange={(v) => handleChange("stop_on_reply", v)}
          />
          <div className="space-y-1.5">
            <Label className="text-sm font-medium">{t("Fermati quando diventa cliente")}</Label>
            <Select
              value={get("stop_on_won_pipeline_id", null) || "__mai__"}
              onValueChange={(v) => handleChange("stop_on_won_pipeline_id", v === "__mai__" ? null : v)}
            >
              <SelectTrigger className="h-9">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__mai__">{t("No, continua comunque")}</SelectItem>
                {pipelines.map((p) => (
                  <SelectItem key={p.id} value={p.id}>{t("Vinta in «{name}»", { name: String(p.name ?? "") })}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              {t("Il contatto esce dal flusso appena ha un'opportunità vinta in questa pipeline: un cliente non riceve più email di vendita.")}
            </p>
          </div>
        </div>
      </section>
      </details>

      {/* Communication section */}
      <details className="group border-t pt-4"><summary className="flex cursor-pointer list-none items-center justify-between text-sm font-medium">{t("Orari e mittente dei messaggi")}<ChevronDown className="h-4 w-4 text-muted-foreground transition-transform group-open:rotate-180" /></summary>
      <section className="space-y-4 pt-4">
        <div className="flex items-center gap-2">
          <Clock className="h-4 w-4 text-muted-foreground" />
          <h3 className="text-sm font-semibold">{t("Comunicazione")}</h3>
        </div>
        <div className="space-y-4 pl-6">
          <div className="space-y-1.5">
            <Label className="text-xs">{t("Fuso orario")}</Label>
            <Select value={get("timezone", "account")} onValueChange={(v) => handleChange("timezone", v)}>
              <SelectTrigger className="h-9">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="account">{t("Fuso orario Account")}</SelectItem>
                <SelectItem value="contact">{t("Fuso orario Contatto")}</SelectItem>
                <SelectItem value="Europe/Rome">{t("Europa/Roma (CET)")}</SelectItem>
                <SelectItem value="America/New_York">{t("America/New York (ET)")}</SelectItem>
              </SelectContent>
            </Select>
            <p className="text-[11px] text-muted-foreground">
              {t("Le esecuzioni dei passaggi di attesa seguiranno questo fuso orario.")}
            </p>
          </div>

          {/* Time window */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label className="text-xs">{t("Finestra oraria")}</Label>
              <Switch
                checked={get("time_window_active", false)}
                onCheckedChange={(v) => handleChange("time_window_active", v)}
              />
            </div>
            {get("time_window_active", false) && (
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-[11px] text-muted-foreground">{t("Dalle")}</Label>
                  <Input
                    type="time"
                    value={get("time_window_from", "09:00")}
                    onChange={(e) => handleChange("time_window_from", e.target.value)}
                    className="h-9"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px] text-muted-foreground">{t("Alle")}</Label>
                  <Input
                    type="time"
                    value={get("time_window_to", "18:00")}
                    onChange={(e) => handleChange("time_window_to", e.target.value)}
                    className="h-9"
                  />
                </div>
                <GiornoFinestra
                  giorno={t("Sabato")}
                  valore={get("time_window_sabato", null)}
                  onChange={(v) => handleChange("time_window_sabato", v)}
                />
                <GiornoFinestra
                  giorno={t("Domenica")}
                  valore={get("time_window_domenica", null)}
                  onChange={(v) => handleChange("time_window_domenica", v)}
                />
              </div>
            )}
          </div>

          {/* Sender */}
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <Mail className="h-3.5 w-3.5 text-muted-foreground" />
              <Label className="text-xs">{t("Dettagli mittente email")}</Label>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Input
                placeholder={t("Nome mittente")}
                value={get("sender_name", "")}
                onChange={(e) => handleChange("sender_name", e.target.value)}
                className="h-9"
              />
              <Input
                type="email"
                placeholder={t("Email mittente")}
                value={get("sender_email", "")}
                onChange={(e) => handleChange("sender_email", e.target.value)}
                className="h-9"
              />
            </div>
            {String(get("sender_email", "")).trim() && !indirizzoMittenteValido(get("sender_email", "")) ? (
              <p className="text-[11px] font-medium text-destructive">
                {t("Indirizzo non valido: le email partiranno dall'indirizzo dell'azienda.")}
              </p>
            ) : (
              <p className="text-[11px] text-muted-foreground">
                {t("Vale per le email che non hanno un mittente sul passo. Con il solo nome, partono dall'indirizzo dell'azienda con questo nome.")}
              </p>
            )}
          </div>
        </div>
      </section>
      </details>
      </fieldset>
    </div>
  );
}

/**
 * Sabato o domenica: come gli altri giorni, chiuso, oppure un orario proprio
 * (es. il sabato solo la mattina). Salvato come lo legge il motore.
 */
function GiornoFinestra({
  giorno,
  valore,
  onChange,
}: {
  giorno: string;
  valore: string | null;
  onChange: (v: string | null) => void;
}) {
  const t = useT();
  const regola = regolaGiorno(valore);
  const orario = (x: number) => `${String(Math.floor(x / 60)).padStart(2, "0")}:${String(x % 60).padStart(2, "0")}`;
  const minuti = (hhmm: string) => {
    const [o, m] = hhmm.split(":").map((n) => parseInt(n, 10));
    return (o || 0) * 60 + (m || 0);
  };
  const cambiaFascia = (da: number, a: number) => {
    // Un orario che finisce prima di iniziare non si salva: resterebbe «come gli altri giorni».
    if (a > da) onChange(scriviRegolaGiorno({ tipo: "fascia", da, a }));
  };
  const scelta = (v: string) => {
    const r: RegolaGiorno = v === "chiuso" ? { tipo: "chiuso" }
      : v === "fascia" ? { tipo: "fascia", da: 9 * 60, a: 13 * 60 }
        : { tipo: "uguale" };
    onChange(scriviRegolaGiorno(r));
  };
  return (
    <div className="col-span-2 grid grid-cols-[110px_1fr] items-center gap-3">
      <Label className="text-[11px] text-muted-foreground">{giorno}</Label>
      <div className="flex flex-wrap items-center gap-2">
        <Select value={regola.tipo} onValueChange={scelta}>
          <SelectTrigger className="h-9 w-56">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="uguale">{t("Come gli altri giorni")}</SelectItem>
            <SelectItem value="chiuso">{t("Chiuso, nessun invio")}</SelectItem>
            <SelectItem value="fascia">{t("Orario diverso")}</SelectItem>
          </SelectContent>
        </Select>
        {regola.tipo === "fascia" && (
          <>
            <Input
              type="time"
              aria-label={t("{giorno}: dalle", { giorno: String(giorno ?? "") })}
              value={orario(regola.da)}
              onChange={(e) => cambiaFascia(minuti(e.target.value), regola.a)}
              className="h-9 w-28"
            />
            <span className="text-xs text-muted-foreground">{t("alle")}</span>
            <Input
              type="time"
              aria-label={t("{giorno}: alle", { giorno: String(giorno ?? "") })}
              value={orario(regola.a)}
              onChange={(e) => cambiaFascia(regola.da, minuti(e.target.value))}
              className="h-9 w-28"
            />
          </>
        )}
      </div>
    </div>
  );
}

function ToggleSetting({
  titolo,
  descrizione,
  valore,
  onChange,
}: {
  titolo: string;
  descrizione: string;
  valore: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <div className="flex items-start gap-3">
      <Switch checked={valore} onCheckedChange={onChange} className="mt-0.5" />
      <div>
        <p className="text-sm font-medium">{titolo}</p>
        <p className="text-xs text-muted-foreground">{descrizione}</p>
      </div>
    </div>
  );
}
