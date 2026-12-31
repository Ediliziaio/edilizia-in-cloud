import { ModificaPasso } from "@/components/automazioni/ModificaPasso";
import { CompanyWhatsappQueueAttachment } from "./config-panels/CompanyWhatsappQueueAttachment";
import { companyWaInvoke, type CompanyWaStatus } from "@/hooks/useCompanyWhatsappLocale";
import { UniformSelect } from "@/components/ui/uniform-select";
import {InboundWebhookPicker} from './config-panels/InboundWebhookPicker';
import { Fragment, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { getCatalogItem, campiObbligatoriMancanti, NODE_KIND_STYLES, type ConfigFieldSchema } from "@/lib/flow-node-catalog";
import {
  NOTIFICATION_TEMPLATES,
  templatePerTrigger,
  variabiliNonRisolvibili,
} from "@/lib/notification-templates";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { AlertTriangle, ArrowDown, ArrowUp, CheckCircle, ChevronsUpDown, Copy, Plus, RotateCcw, Trash2, X } from "lucide-react";
import { EvidenzaObbligatoria, campoVuoto as campoVuotoTag } from "./config-panels/EvidenzaObbligatoria";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { useCompanyStaffUsers } from "@/hooks/useCompanyStaffUsers";
import { VariablePicker } from "./config-panels/VariablePicker";
import type { Node } from "@xyflow/react";

import { DelayConfigPanel } from "./config-panels/DelayConfigPanel";
import { ConditionConfigPanel } from "./config-panels/ConditionConfigPanel";
import { TaskConfigPanel } from "./config-panels/TaskConfigPanel";
import { UpdateFieldConfigPanel } from "./config-panels/UpdateFieldConfigPanel";
import { useAutomationFieldDefinitions } from "@/hooks/useAutomationFieldDefinitions";
import { EmailConfigPanel } from "./config-panels/EmailConfigPanel";
import { ModelloWhatsAppPasso } from "./config-panels/ModelloWhatsAppPasso";
import { EmailBodyEditor } from "./config-panels/EmailBodyEditor";
import { EmailPreviewActions } from "./config-panels/EmailPreviewActions";
import { TriggerConditionBuilder } from "@/components/marketing/automations/TriggerConditionBuilder";
import { TagSelector } from "@/components/marketing/TagSelector";
import type { TriggerFilters } from "@/types/automationBuilder";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { AltreOpzioni } from "./config-panels/AltreOpzioni";
import { AnteprimaMessaggio } from "./config-panels/AnteprimaMessaggio";
import { CampoConDati } from "./config-panels/CampoConDati";
import { nomeScelto, nomeVoce } from "./catalog/nomiPassi";
import { TRIGGER_CATEGORY_MAP } from "./categoriePartenze";
import { eCampoContatto, partenzaPortaContatto, SEGNAPOSTO_CONTATTO } from "./contattoDellaPartenza";
import type { WorkflowError } from "./panels/WorkflowErrorsPanel";

/** Lo stesso posto per scegliere un passo e per compilarlo; sullo schermo stretto prende tutta la larghezza. */
export const PANNELLO = "flex h-full w-[380px] shrink-0 flex-col border-l bg-background max-md:absolute max-md:inset-0 max-md:z-40 max-md:w-full max-md:border-l-0";

interface FlowBuilderConfigPanelProps {
  selectedNode: Node;
  onUpdateData: (nodeId: string, data: Record<string, any>) => void;
  onDelete: (nodeId: string) => void;
  onDuplicate?: (nodeId: string) => void;
  onMoveUp?: (nodeId: string) => void;
  onMoveDown?: (nodeId: string) => void;
  onAddAfter?: (nodeId: string) => void;
  onClose: () => void;
  problemi: WorkflowError[];
  companyId?: string;
  flowId?: string;
  triggerItemId?: string;
}

// Passi di sola regia: non «falliscono» come un invio, quindi niente scelta
// «vai avanti lo stesso».
const PASSI_SENZA_CONTINUA = new Set([
  "attendi", "vai_a", "end_automation", "wait_for_event", "drip_sequenza",
  "iscrivi_in_automazione", "rimuovi_da_automazione",
]);

const SPECIALIZED_PANELS = new Set([
  "attendi", "condition_se", "condition_multi",
  "crea_task", "aggiorna_task",
  "invia_email",
  "aggiungi_tag", "rimuovi_tag", "aggiorna_campo",
]);

/** Campi facoltativi che però decidono cosa fa il passo: restano in vista. */
const IN_VISTA: Record<string, string[]> = {
  notifica_interna: ["destinatari_utenti", "oggetto"],
  invia_notifica_inapp: ["testo"],
  invia_whatsapp: ["modello_whatsapp"],
  assegna_agente: ["agente_id", "agenti_ids"],
  crea_appuntamento: ["modo", "calendario_id", "giorni_da_oggi", "orario", "assegnato_a"],
  esegui_agente_ai: ["prompt", "ai_channel"],
  opportunita_creata: ["pipeline_id"],
  opportunita_stale: ["stale_days"],
  cantiere_lavori_conclusi: ["giorni_dopo"],
  goal: ["valore"],
};
const compilato = (v: unknown) => !(v == null || v === "" || v === false || (Array.isArray(v) && !v.length));

export function FlowBuilderConfigPanel({
  selectedNode, onUpdateData, onDelete, onDuplicate, onMoveUp, onMoveDown, onAddAfter, onClose, problemi, companyId, flowId, triggerItemId,
}: FlowBuilderConfigPanelProps) {
  const t = useT();
  const nodeData = selectedNode.data as Record<string, any>;
  const itemId = nodeData.itemId as string;
  const catalog = getCatalogItem(itemId) ?? null;
  // Aprire un passo non lo cambia: si scrive solo quando si tocca un campo.
  const handlePatch = (patch: Record<string, any>) => onUpdateData(selectedNode.id, { ...nodeData, ...patch });
  const handleChange = (fieldId: string, value: any) => handlePatch({ [fieldId]: value });

  const nota = selectedNode.type === "note";
  const isTrigger = nodeData.nodeType === "trigger" || catalog?.kind === "trigger";
  const isSpecialized = SPECIALIZED_PANELS.has(itemId);
  const triggerCategory = ["campo_custom_aggiornato", "webhook_in"].includes(itemId) ? String(nodeData.object_type ?? "contact") : TRIGGER_CATEGORY_MAP[itemId] || null;
  const triggerEntityCategory = triggerItemId ? TRIGGER_CATEGORY_MAP[triggerItemId] : undefined;
  const triggerProvidesContact = partenzaPortaContatto(triggerItemId);
  const filters: TriggerFilters = nodeData.trigger_filters || { logic: "AND", conditions: [] };

  const mancanti = new Set(campiObbligatoriMancanti(itemId, nodeData).map((f) => f.id));
  const campi = isSpecialized || nota ? [] : (catalog?.configSchema ?? []).filter((f) => !(itemId === "webhook_in" && f.id === "webhook_endpoint_id") && f.id !== "label");
  if (itemId?.startsWith("rapportino_")) campi.push({
    id: "per_commessa", type: "boolean", label: "Un solo rapportino alla volta per commessa",
    helpText: "Se attivo, finché un rapportino è in lavorazione gli altri della stessa commessa non entrano in questa automazione.",
    required: false,
  });
  const facoltativi = campi.filter((f) => !f.required && !IN_VISTA[itemId]?.includes(f.id));
  // Uno o due campi facoltativi non fanno una sezione: restano dove sono.
  const daParte = facoltativi.length > 2 ? facoltativi : [];
  const inVista = campi.filter((f) => !daParte.includes(f));
  const puoContinuare = selectedNode.type === "action" && !!itemId && !PASSI_SENZA_CONTINUA.has(itemId);
  const nomeDelPasso = nomeScelto(itemId, nodeData.label);

  const campo = (field: ConfigFieldSchema) => {
    const proposto = field.options?.find((o) => o.value === field.defaultValue)?.label;
    return (
      <EvidenzaObbligatoria key={field.id} mostra={mancanti.has(field.id)}>
        <ConfigField
          field={field}
          value={nodeData[field.id]}
          onChange={(v) => handleChange(field.id, v)}
          onPatch={handlePatch}
          nodeConfig={nodeData}
          triggerProvidesContact={triggerProvidesContact}
          companyId={companyId}
          triggerItemId={triggerItemId}
          flowId={flowId}
          nodoCorrenteId={selectedNode.id}
        />
        {/* Il valore proposto si vede nel campo ma non è scritto: lo scrive chi lo accetta. */}
        {mancanti.has(field.id) && compilato(field.defaultValue) && (
          <button type="button" className="mt-1 text-xs text-primary underline underline-offset-2" onClick={() => handleChange(field.id, field.defaultValue)}>
            {t("Usa «{valore}»", { valore: proposto ? t(proposto) : String(field.defaultValue) })}
          </button>
        )}
      </EvidenzaObbligatoria>
    );
  };

  const generali = (
    <>
          {!nota && (
            <div className="space-y-1.5">
              <Label htmlFor="nome-passo" className="text-xs font-medium">{t("Nome del passo")}</Label>
              <Input id="nome-passo" value={nomeDelPasso ?? ""} onChange={(e) => handleChange("label", e.target.value)} placeholder={t(nomeVoce(itemId))} className="h-9 text-sm" />
            </div>
          )}
          {/* Il motore legge continua_se_fallisce da sempre: su attese, salti e chiusure non ha senso. */}
          {puoContinuare && (
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-0.5">
                <Label htmlFor="continua" className="text-xs font-medium">{t("Se non riesce, vai avanti lo stesso")}</Label>
                <p className="text-xs text-muted-foreground">{t("Di norma un passo che non riesce ferma l'automazione per quella persona. Con questa scelta l'errore resta scritto nel registro e i passi successivi partono comunque.")}</p>
              </div>
              <Switch id="continua" checked={nodeData.continua_se_fallisce === true} onCheckedChange={(v) => handleChange("continua_se_fallisce", v === true)} />
            </div>
          )}
    </>
  );

  // Quello che il campo dice già sotto di sé non si ripete in cima.
  const inCima = problemi.filter((p) => !p.mancante);
  const comandi = [
    { nome: t("Sposta prima"), icona: ArrowUp, fai: onMoveUp, mostra: !isTrigger && !nota },
    { nome: t("Sposta dopo"), icona: ArrowDown, fai: onMoveDown, mostra: !isTrigger && !nota },
    { nome: t("Duplica passo"), icona: Copy, fai: onDuplicate, mostra: true },
  ];

  return (
    <aside id="pannello-passo" aria-label={t("Passo scelto")} className={PANNELLO}>
      <div className="flex items-start justify-between gap-2 border-b px-4 py-3">
        <div className="min-w-0">
          <p className="text-xs text-muted-foreground">{t(NODE_KIND_STYLES[catalog?.kind ?? "action"]?.label ?? "Passo")}</p>
          <h2 className="break-words text-sm font-semibold">{nomeDelPasso ?? t(nomeVoce(itemId))}</h2>
          {catalog?.description && <p className="mt-0.5 text-xs text-muted-foreground">{t(catalog.description)}</p>}
        </div>
        <Button variant="ghost" size="icon" onClick={onClose} className="h-8 w-8 shrink-0" aria-label={t("Chiudi pannello")}><X className="h-4 w-4" /></Button>
      </div>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
        {inCima.length > 0 && (
          <ul className="space-y-1 text-xs text-orange-700 dark:text-orange-300">
            {inCima.map((p) => <li key={p.messaggio} className="flex gap-1.5"><AlertTriangle aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0" /><span className="min-w-0 break-words">{p.messaggio}</span></li>)}
          </ul>
        )}

        {nota && (
          <div className="space-y-1.5">
            <Label htmlFor="testo-nota" className="text-xs font-medium">{t("Testo nota")}</Label>
            <Textarea id="testo-nota" value={(nodeData.note_text as string) || ""} onChange={(e) => handleChange("note_text", e.target.value)} placeholder={t("Scrivi una nota...")} className="min-h-[120px] text-sm" />
          </div>
        )}

        <ModificaPasso key={selectedNode.id} tipo={itemId} dati={nodeData} applica={handlePatch} />
        {itemId === "attendi" && <DelayConfigPanel config={nodeData} onChange={handleChange} onPatch={handlePatch} />}
        {(itemId === "condition_se" || itemId === "condition_multi") && (
          <ConditionConfigPanel config={nodeData} onChange={handleChange} companyId={companyId} triggerCategory={triggerEntityCategory} triggerItemId={triggerItemId} />
        )}
        {(itemId === "crea_task" || itemId === "aggiorna_task") && <TaskConfigPanel config={nodeData} onChange={handleChange} companyId={companyId} triggerItemId={triggerItemId} />}
        {itemId === "invia_email" && <EmailConfigPanel config={nodeData} onChange={handleChange} onPatch={handlePatch} triggerItemId={triggerItemId} companyId={companyId} altro={generali} altroCompilato={!!nomeDelPasso || nodeData.continua_se_fallisce === true} />}
        {itemId === "aggiorna_campo" && <UpdateFieldConfigPanel config={nodeData} onPatch={handlePatch} companyId={companyId} />}
        {(itemId === "aggiungi_tag" || itemId === "rimuovi_tag") && <TagActionPanel config={nodeData} onChange={handleChange} actionType={itemId === "aggiungi_tag" ? "aggiungi" : "rimuovi"} />}

        {inVista.map((field) => (
          <Fragment key={field.id}>
            {campo(field)}
            {field.id === "messaggio" && (
              <TemplateMessaggioPicker interna={itemId === "notifica_interna"} config={nodeData} onPatch={handlePatch} triggerItemId={triggerItemId} haOggetto={campi.some((f) => f.id === "oggetto")} />
            )}
          </Fragment>
        ))}

        {itemId === "invia_email_admin_azienda" && <EmailPreviewActions oggetto={nodeData.oggetto} corpo={nodeData.corpo} mittenteNome={nodeData.mittente_nome} />}
        {itemId === "webhook_in" && <InboundWebhookPicker companyId={companyId} flowId={flowId} value={nodeData.webhook_endpoint_id ?? ""} onChange={(id, type) => handlePatch({ webhook_endpoint_id: id, object_type: type })} />}
        {itemId === "campo_custom_aggiornato" && <CustomChangedPicker companyId={companyId} objectType={String(nodeData.object_type ?? "contact")} value={nodeData.custom_field_id ?? ""} onChange={(v) => handleChange("custom_field_id", v)} />}

        {isTrigger && triggerCategory && (
          <section className="space-y-2 border-t pt-4">
            <h3 className="text-sm font-medium">{t("Solo in certi casi")}</h3>
            <TriggerConditionBuilder triggerCategory={triggerCategory} filters={filters} onChange={(f) => handleChange("trigger_filters", f)} companyId={companyId} />
          </section>
        )}

        {itemId !== "invia_email" && !nota && <AltreOpzioni compilate={!!nomeDelPasso || nodeData.continua_se_fallisce === true || daParte.some((f) => compilato(nodeData[f.id]) && nodeData[f.id] !== f.defaultValue)}>
          {daParte.map(campo)}
          {generali}
        </AltreOpzioni>}
      </div>

      {/* Le modifiche valgono subito nel disegno: «Fatto» chiude, a salvare pensa il bottone in alto. */}
      <div className="flex items-center gap-1 border-t px-3 py-2">
        {comandi.filter((c) => c.mostra).map(({ nome, icona: Icona, fai }) => (
          <Button key={nome} variant="ghost" size="icon" className="h-9 w-9" aria-label={nome} title={nome} disabled={!fai} onClick={() => fai?.(selectedNode.id)}><Icona className="h-4 w-4" /></Button>
        ))}
        <Button variant="ghost" size="icon" className="h-9 w-9 text-destructive hover:text-destructive" aria-label={t("Elimina passo")} title={t("Elimina passo")} onClick={() => onDelete(selectedNode.id)}><Trash2 className="h-4 w-4" /></Button>
        <div className="flex-1" />
        {!nota && !["condition", "split"].includes(String(selectedNode.type)) && onAddAfter && (
          <Button variant="ghost" size="sm" className="h-9 text-xs" onClick={() => onAddAfter(selectedNode.id)}><Plus className="h-4 w-4" />{t("Passo dopo")}</Button>
        )}
        <Button variant="outline" size="sm" className="h-9 text-xs" onClick={onClose}>{t("Fatto")}</Button>
      </div>
    </aside>
  );
}

function CustomChangedPicker({companyId,objectType,value,onChange}:{companyId?:string;objectType:string;value:string;onChange:(v:string)=>void}){
  const t = useT();
  const {data:fields=[],isError}=useAutomationFieldDefinitions(companyId,objectType);
  return <div className="space-y-2"><Label htmlFor="changed-custom-field">{t("Campo che avvia il flusso")}</Label><UniformSelect id="changed-custom-field" className="w-full rounded border bg-background p-2 text-sm" value={value} onChange={e=>onChange(e.target.value)}><option value="">{t("Tutti i campi di questo oggetto")}</option>{value&&!fields.some(f=>f.id===value)&&<option value={value} disabled>{t("Campo non disponibile")}</option>}{fields.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}</UniformSelect>{isError&&<p role="alert" className="text-xs text-destructive">{t("Impossibile leggere i campi.")}</p>}</div>;
}

// ── Template pronti per i messaggi di notifica ──
//
// Due lavori in uno: dare un punto di partenza scritto bene (un riquadro vuoto
// resta vuoto, e a runtime il nodo fallisce) e avvisare quando il testo contiene
// una variabile che il motore non sa risolvere — quella non dà errore, lascia
// un buco nel messaggio e nessuno se ne accorge.
function TemplateMessaggioPicker({
  interna,
  config,
  onPatch,
  triggerItemId,
  haOggetto,
}: {
  config: Record<string, any>;
  onPatch: (patch: Record<string, any>) => void;
  triggerItemId?: string;
  interna: boolean;
  haOggetto: boolean;
}) {
  const tr = useT();
  const templates = useMemo(() => templatePerTrigger(triggerItemId), [triggerItemId]);
  const suggeriti = useMemo(
    () => new Set(templates.filter((t) => t.triggerSuggeriti?.includes(triggerItemId ?? "")).map((t) => t.id)),
    [templates, triggerItemId],
  );
  const buchi = useMemo(
    () => variabiliNonRisolvibili(`${config.messaggio ?? ""} ${config.oggetto ?? ""}`),
    [config.messaggio, config.oggetto],
  );

  const applica = (id: string) => {
    const t = NOTIFICATION_TEMPLATES.find((x) => x.id === id);
    if (!t) return;
    onPatch(haOggetto ? { oggetto: t.oggetto, messaggio: t.messaggio } : { messaggio: t.messaggio });
  };

  return (
    <div className="mt-2 space-y-2">
      {interna && triggerItemId === "fattura_scaduta" && config.tipo !== "app" && (
        <button type="button" className="text-left text-xs text-primary underline underline-offset-2" onClick={() => onPatch({ tipo: "app" })}>{tr("Usa solo la campanella")}</button>
      )}
      <Select value="" onValueChange={applica}>
        <SelectTrigger className="h-9 text-sm" aria-label={tr("Parti da un testo pronto")}>
          <SelectValue placeholder={config.messaggio ? tr("Sostituisci con un testo pronto…") : tr("Parti da un testo pronto…")} />
        </SelectTrigger>
        <SelectContent>
          {[...templates].sort((a, b) => Number(suggeriti.has(b.id)) - Number(suggeriti.has(a.id))).map((t) => (
            <SelectItem key={t.id} value={t.id}>{t.label}{suggeriti.has(t.id) ? ` · ${tr("consigliato")}` : ""}</SelectItem>
          ))}
        </SelectContent>
      </Select>
      {buchi.length > 0 && (
        <p className="text-xs text-orange-700 dark:text-orange-300">
          {tr("Questi dati non esistono e nel messaggio resterebbero vuoti: {campi}.", { campi: buchi.join(", ") })}
        </p>
      )}
      <AnteprimaMessaggio testo={config.messaggio} />
    </div>
  );
}

// ── Specialized panel for Aggiungi / Rimuovi tag ──

function TagActionPanel({
  config,
  onChange,
  actionType,
}: {
  config: Record<string, any>;
  onChange: (field: string, value: any) => void;
  actionType: "aggiungi" | "rimuovi";
}) {
  const tr = useT();
  const tags: string[] = Array.isArray(config.tags)
    ? config.tags
    : config.tags
    ? String(config.tags).split(",").map((s: string) => s.trim()).filter(Boolean)
    : [];

  return (
    <div className="space-y-4">
      {/* Tags */}
      <div className="space-y-2">
        <EvidenzaObbligatoria mostra={campoVuotoTag(tags)}>
        <Label className="text-xs font-medium">
          {actionType === "aggiungi" ? tr("Tag da aggiungere") : tr("Tag da rimuovere")}{" "}
          <span className="text-destructive">*</span>
        </Label>
        <TagSelector
          selectedTags={tags}
          onTagsChange={(t) => onChange("tags", t)}
        />
        </EvidenzaObbligatoria>
        <p className="text-xs text-muted-foreground">
          {tr("Vale per la persona che ha fatto partire l'automazione.")}
        </p>
      </div>
    </div>
  );
}

// ── Dynamic config field (for non-specialized types) ──

function ConfigField({
  field,
  value,
  onChange,
  onPatch,
  nodeConfig,
  triggerProvidesContact,
  companyId,
  triggerItemId,
  flowId,
  nodoCorrenteId,
}: {
  field: ConfigFieldSchema;
  value: any;
  onChange: (v: any) => void;
  onPatch?: (patch: Record<string, any>) => void;
  nodeConfig?: Record<string, any>;
  triggerProvidesContact?: boolean;
  companyId?: string;
  triggerItemId?: string;
  flowId?: string;
  nodoCorrenteId?: string;
}) {
  const tr = useT();
  const [overrideAutoFill, setOverrideAutoFill] = useState(false);
  const isAutoFillField = eCampoContatto(field.id);
  const nomeDelCampo = isAutoFillField ? tr("Per chi") : tr(field.label);
  const aiuto = field.helpText && !isAutoFillField ? tr(field.helpText) : null;
  const showAutoContact = isAutoFillField && triggerProvidesContact && !overrideAutoFill && value === SEGNAPOSTO_CONTATTO;

  const { data: companyUsers = [] } = useCompanyStaffUsers(
    field.type === "user_select" || field.type === "user_multi_select" ? companyId : undefined,
  );
  const { data: onboardingTemplates = [], isError: onboardingUnavailable } = useQuery({
    queryKey: ["automation-onboarding-templates"],
    enabled: field.type === "onboarding_template_select",
    queryFn: async () => {
      const { data, error } = await supabase.from("onboarding_templates").select("id, name, is_default").order("name");
      if (error) throw error;
      return data ?? [];
    },
  });
  const { data: platformUsers = [], isError: platformUsersUnavailable } = useQuery({
    queryKey: ["automation-platform-users"],
    enabled: field.type === "platform_user_select",
    queryFn: async () => {
      const { data: roles, error } = await supabase.from("user_roles").select("user_id").in("role", ["super_admin", "platform_support", "platform_sales"]);
      if (error) throw error;
      const ids = [...new Set((roles ?? []).map(r => r.user_id))];
      if (!ids.length) return [];
      const { data, error: profileError } = await supabase.from("profiles").select("id, first_name, last_name").in("id", ids).order("first_name");
      if (profileError) throw profileError;
      return data ?? [];
    },
  });

  // Automazioni pubblicate per il picker "flow_select" (azioni cross-flusso).
  const { data: flussiPubblicati = [] } = useQuery({
    queryKey: ["flow-select-published", companyId],
    enabled: field.type === "flow_select" && !!companyId,
    staleTime: 60 * 1000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("automation_flows")
        .select("id, name, status")
        .eq("company_id", companyId!)
        .eq("status", "published")
        .order("name");
      if (error) throw error;
      return (data ?? []) as { id: string; name: string }[];
    },
  });

  // Passi dell'automazione scelta nello stesso nodo (flow_id), per «Da quale passo».
  // Con `sameFlow` i passi sono quelli di QUESTA automazione («Vai a»).
  const flussoDeiPassi = field.type === "flow_node_select" ? (field.sameFlow ? flowId : nodeConfig?.flow_id) : undefined;
  const { data: passiFlusso = [] } = useQuery({
    // Il passo escluso fa parte della chiave: stessa chiave con elenchi diversi avvelena la cache.
    queryKey: ["flow-node-select", flussoDeiPassi, field.sameFlow ? nodoCorrenteId ?? null : null],
    enabled: typeof flussoDeiPassi === "string" && flussoDeiPassi !== "" && flussoDeiPassi !== "__tutte__",
    staleTime: 60 * 1000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("automation_nodes")
        .select("id, label, node_type, position_y")
        .eq("flow_id", flussoDeiPassi as string)
        .not("node_type", "in", "(trigger,note,end)")
        .order("position_y");
      if (error) throw error;
      return ((data ?? []) as { id: string; label: string | null; node_type: string }[])
        .filter((passo) => !(field.sameFlow && passo.id === nodoCorrenteId));
    },
  });

  // ── Dati reali per i picker stile GHL ──
  // Pagine Meta collegate (servono anche al multi-select moduli per filtrare
  // i moduli della pagina scelta: meta_lead_forms.page_asset_id → meta_assets.id).
  const wantsMetaData = field.type === "meta_page_select" || field.type === "meta_form_multi_select";
  const { data: metaPages = [] } = useQuery({
    queryKey: ["flow-meta-pages", companyId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("meta_assets")
        .select("id, asset_id, asset_name")
        .eq("company_id", companyId!)
        .eq("asset_type", "page")
        .eq("selected", true)
        .order("asset_name");
      if (error) throw error;
      return data || [];
    },
    enabled: !!companyId && wantsMetaData,
    staleTime: 5 * 60 * 1000,
  });
  const { data: metaForms = [] } = useQuery({
    queryKey: ["flow-meta-forms", companyId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("meta_lead_forms")
        .select("id, form_id, form_name, status, page_asset_id")
        .eq("company_id", companyId!)
        .order("form_name");
      if (error) throw error;
      return data || [];
    },
    enabled: !!companyId && field.type === "meta_form_multi_select",
    staleTime: 5 * 60 * 1000,
  });

  // Numeri WhatsApp Locale della piattaforma (azione "Invia WhatsApp Locale").
  const { data: numeriWhatsappLocale = [] } = useQuery({
    queryKey: ["flow-openwa-numbers"],
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("openwa_numbers")
        .select("id, display_name, numero, stato")
        .is("deleted_at", null)
        .order("display_name");
      if (error) throw error;
      return (data ?? []) as { id: string; display_name: string | null; numero: string | null; stato: string }[];
    },
    enabled: field.type === "whatsapp_locale_number_select",
    staleTime: 60 * 1000,
  });

  const {data: sessioniWhatsappAzienda}=useQuery({
    queryKey:["flow-company-openwa-sessions",companyId],
    enabled:!!companyId&&field.type==="company_whatsapp_locale_session_select",
    queryFn:()=>companyWaInvoke<CompanyWaStatus>("status",companyId!),
    staleTime:30000,
    retry:false,
  });

  // Pipeline e fasi CRM reali (azione "Crea opportunità")
  const { data: crmPipelines = [] } = useQuery({
    queryKey: ["flow-pipelines", companyId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("marketing_pipelines")
        .select("id, name")
        .eq("company_id", companyId!)
        .order("name");
      if (error) throw error;
      return data || [];
    },
    enabled: !!companyId && field.type === "pipeline_select",
    staleTime: 5 * 60 * 1000,
  });
  const stagesPipelineId = field.type === "pipeline_stage_select" ? nodeConfig?.pipeline_id : undefined;
  const { data: crmStages = [] } = useQuery({
    queryKey: ["flow-pipeline-stages", stagesPipelineId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("marketing_pipeline_stages")
        .select("id, name")
        .eq("pipeline_id", stagesPipelineId!)
        .order("position");
      if (error) throw error;
      return data || [];
    },
    enabled: !!stagesPipelineId,
    staleTime: 5 * 60 * 1000,
  });

  // Calendari di prenotazione (trigger degli appuntamenti): con più marchi
  // Gli agenti stanno in due tabelle: `ai_agents` (la vecchia, oggi vuota su
  // tutta la piattaforma) e `ai_agents_v2` (quella che la pagina Agenti AI
  // crea e mostra). Fino al 10/11/2026 qui si leggeva solo la vecchia, quindi
  // la tendina diceva sempre «Nessun agente disponibile nell'azienda» e il
  // nodo «Genera e invia con agente AI» non si poteva configurare. Su Il Bagno
  // Group il nodo era stato salvato lo stesso con l'id di «Giusy — WhatsApp
  // DVS» (che sta in v2) e il motore rispondeva «Agente AI non trovato per
  // questa azienda», tre volte il 30/10/2026, finché il nodo è stato tolto.
  const { data: automationAgents = [], isError: agentsUnavailable } = useQuery({
    queryKey: ["flow-ai-agents", companyId],
    queryFn: async () => {
      const [vecchi, nuovi] = await Promise.all([
        supabase.from("ai_agents").select("id, name").eq("company_id", companyId!),
        supabase.from("ai_agents_v2" as never).select("id, nome").eq("company_id", companyId!),
      ]);
      if (vecchi.error) throw vecchi.error;
      if (nuovi.error) throw nuovi.error;
      const elenco = [
        ...((vecchi.data ?? []) as Array<{ id: string; name: string | null }>).map((a) => ({ id: a.id, name: a.name ?? "Agente" })),
        ...((nuovi.data ?? []) as unknown as Array<{ id: string; nome: string | null }>).map((a) => ({ id: a.id, name: a.nome ?? "Agente" })),
      ];
      // Un id può stare in tutte e due: si tiene una riga sola.
      const visti = new Set<string>();
      return elenco
        .filter((a) => !visti.has(a.id) && visti.add(a.id))
        .sort((a, b) => a.name.localeCompare(b.name, "it"));
    },
    enabled: !!companyId && ["agent_id", "ai_agent_id"].includes(field.id),
    staleTime: 60_000,
  });

  // nella stessa azienda, ogni calendario è un marchio diverso.
  const { data: calendariPrenotazione = [] } = useQuery({
    queryKey: ["flow-calendars", companyId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("marketing_calendars")
        .select("id, name")
        .eq("company_id", companyId!)
        .order("name");
      if (error) throw error;
      return data || [];
    },
    enabled: !!companyId && (field.type === "calendar_select" || field.type === "calendar_multi_select"),
    staleTime: 5 * 60 * 1000,
  });

  // Fasi commessa dell'azienda (trigger "Stato ordine cambiato"). Chiave
  // propria: altre schermate leggono order_statuses con select diversi.
  const { data: fasiCommessa = [] } = useQuery({
    queryKey: ["flow-order-statuses", companyId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("order_statuses")
        .select("id, name")
        .eq("company_id", companyId!)
        .order("position");
      if (error) throw error;
      return (data || []) as Array<{ id: string; name: string }>;
    },
    enabled: !!companyId && field.type === "order_status_select",
    staleTime: 5 * 60 * 1000,
  });

  const dati = (inserisci: (tag: string) => void) => <VariablePicker onInsert={inserisci} triggerItemId={triggerItemId} companyId={companyId} />;
  const etichetta = (
    <Label className="text-xs font-medium">
      {nomeDelCampo}{field.required && <span className="ml-0.5 text-muted-foreground" title={tr("Serve per accendere")}>*</span>}
    </Label>
  );

  if (showAutoContact) {
    return (
      <div className="space-y-1">
        {etichetta}
        <p className="text-sm">
          {tr("La persona che ha fatto partire l'automazione")}{" "}
          <button type="button" className="text-xs text-primary underline underline-offset-2" onClick={() => setOverrideAutoFill(true)}>{tr("Cambia")}</button>
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-1.5">
      {etichetta}

      {(field.type === "text" || field.type === "textarea") && (field.supportsVariables ? (
        <CampoConDati value={String(value ?? field.defaultValue ?? "")} onChange={onChange} etichetta={nomeDelCampo} segnaposto={field.placeholder && !field.placeholder.includes("{{") ? tr(field.placeholder) : undefined}
          righe={field.type === "textarea" ? 4 : 1} dati={dati} />
      ) : field.type === "text" ? (
        <Input aria-label={nomeDelCampo} value={value ?? field.defaultValue ?? ""} onChange={(e) => onChange(e.target.value)} placeholder={field.placeholder} className="h-9 text-sm" />
      ) : (
        <Textarea aria-label={nomeDelCampo} value={value ?? field.defaultValue ?? ""} onChange={(e) => onChange(e.target.value)} placeholder={field.placeholder} className="min-h-[60px] text-sm" />
      ))}

      {field.type === "richhtml" && (
        <EmailBodyEditor
          value={value ?? field.defaultValue ?? ""}
          onChange={(html) => onChange(html)}
          triggerItemId={triggerItemId}
          companyId={companyId}
          variables={(getCatalogItem(triggerItemId ?? "")?.outputVariables ?? []).filter(v => v.id !== "id" && !v.id.endsWith(".id") && !v.id.endsWith("_id") && !v.id.includes("internal_notes")).map(v => ({ key: v.id, label: v.label }))}
        />
      )}

      {field.type === "number" && (
        <Input
          type="number"
          aria-label={nomeDelCampo}
          value={value ?? field.defaultValue ?? ""}
          onChange={(e) => onChange(e.target.value === "" ? "" : Number(e.target.value))}
          min={field.min}
          max={field.max}
          placeholder={field.placeholder}
          className="h-9 text-sm"
        />
      )}

      {field.type === "select" && field.options && (() => {
        const emptyOpt = field.options.find((o) => o.value === "");
        const validOpts = field.options.filter((o) => o.value !== "");
        const NONE_SENTINEL = "__none__";
        const currentVal = value ?? field.defaultValue ?? "";
        const selectVal = currentVal === "" ? NONE_SENTINEL : currentVal;
        return (
          <Select
            value={selectVal}
            onValueChange={(v) => onChange(v === NONE_SENTINEL ? "" : v)}
          >
            <SelectTrigger className="h-9 text-sm" aria-label={nomeDelCampo}>
              <SelectValue placeholder={tr(emptyOpt?.label ?? "Seleziona...")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE_SENTINEL}>
                {tr(emptyOpt?.label ?? "Nessuno")}
              </SelectItem>
              {validOpts.map((opt) => (
                <SelectItem key={opt.value} value={opt.value}>
                  {tr(opt.label)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        );
      })()}

      {field.type === "flow_select" && (
        <Select value={value ?? ""} onValueChange={onChange}>
          <SelectTrigger className="h-9 text-sm" aria-label={nomeDelCampo}>
            <SelectValue placeholder={tr("Scegli l'automazione...")} />
          </SelectTrigger>
          <SelectContent>
            {field.allowAll && <SelectItem value="__tutte__">{tr("Tutte le automazioni attive")}</SelectItem>}
            {flussiPubblicati.map((fl) => (
              <SelectItem key={fl.id} value={fl.id}>{fl.name}</SelectItem>
            ))}
            {flussiPubblicati.length === 0 && (
              <SelectItem value="__nessuna__" disabled>{tr("Nessuna automazione pubblicata")}</SelectItem>
            )}
          </SelectContent>
        </Select>
      )}

      {field.type === "flow_node_select" && (
        <Select value={value || (field.sameFlow ? "" : "__inizio__")} onValueChange={(v) => onChange(v === "__inizio__" ? null : v)} disabled={!flussoDeiPassi}>
          <SelectTrigger className="h-9 text-sm" aria-label={nomeDelCampo}>
            <SelectValue placeholder={field.sameFlow ? tr("Scegli il passo") : tr("Dall'inizio")} />
          </SelectTrigger>
          <SelectContent>
            {!field.sameFlow && <SelectItem value="__inizio__">{tr("Dall'inizio")}</SelectItem>}
            {/* Un «Vai a» salvato prima dell'elenco può puntare a un passo che non c'è più:
                resta visibile invece di sparire in silenzio. */}
            {field.sameFlow && value && !passiFlusso.some((p) => p.id === value) && (
              <SelectItem value={value}>{tr("Passo non trovato: sceglierne un altro")}</SelectItem>
            )}
            {passiFlusso.map((p) => (
              <SelectItem key={p.id} value={p.id}>{p.label || p.node_type}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}

      {field.type === "user_select" && (
        companyUsers.length > 0 ? (
          <Select value={value ?? ""} onValueChange={onChange}>
            <SelectTrigger className="h-9 text-sm" aria-label={nomeDelCampo}>
              <SelectValue placeholder={tr("Seleziona utente...")} />
            </SelectTrigger>
            <SelectContent>
              {companyUsers.map((u: any) => (
                <SelectItem key={u.id} value={u.id}>
                  {[u.first_name, u.last_name].filter(Boolean).join(" ") || u.id}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          <Input
            value={value ?? ""}
            onChange={(e) => onChange(e.target.value)}
            placeholder={field.placeholder ?? "ID utente o {{variabile}}"}
            className="h-9 text-sm"
          />
        )
      )}
      {field.type === "onboarding_template_select" && (
        <div className="space-y-1">
          <Select value={value || "standard"} onValueChange={onChange}>
            <SelectTrigger className="h-9 text-sm" aria-label={nomeDelCampo}><SelectValue placeholder={tr("Scegli un percorso reale")} /></SelectTrigger>
            <SelectContent>
              <SelectItem value="standard">{tr("Percorso predefinito")}</SelectItem>
              {value && value !== "standard" && !onboardingTemplates.some(t => t.id === value) && <SelectItem value={value}>{tr("Percorso salvato non disponibile")}</SelectItem>}
              {onboardingTemplates.map(t => <SelectItem key={t.id} value={t.id}>{t.name}{t.is_default ? ` ${tr("(predefinito)")}` : ""}</SelectItem>)}
            </SelectContent>
          </Select>
          {onboardingUnavailable && <p role="alert" className="text-xs text-destructive">{tr("Impossibile leggere i percorsi onboarding.")}</p>}
        </div>
      )}
      {field.type === "platform_user_select" && (
        <div className="space-y-1">
          <Select value={value || "__none__"} onValueChange={v => onChange(v === "__none__" ? null : v)}>
            <SelectTrigger className="h-9 text-sm" aria-label={nomeDelCampo}><SelectValue placeholder={tr("Team piattaforma")} /></SelectTrigger>
            <SelectContent>
              <SelectItem value="__none__">{tr("Nessuna assegnazione")}</SelectItem>
              {value && !platformUsers.some(u => u.id === value) && <SelectItem value={value}>{tr("Utente salvato non disponibile")}</SelectItem>}
              {platformUsers.map(u => <SelectItem key={u.id} value={u.id}>{[u.first_name, u.last_name].filter(Boolean).join(" ") || u.id}</SelectItem>)}
            </SelectContent>
          </Select>
          {platformUsersUnavailable && <p role="alert" className="text-xs text-destructive">{tr("Impossibile leggere il team piattaforma.")}</p>}
        </div>
      )}

      {field.type === "user_multi_select" && (
        companyUsers.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {companyUsers.map((u: any) => {
              const ids: string[] = Array.isArray(value) ? value : [];
              const checked = ids.includes(u.id);
              const name = [u.first_name, u.last_name].filter(Boolean).join(" ") || u.id;
              return (
                <Button
                  key={u.id}
                  type="button"
                  variant={checked ? "scelta" : "outline"}
                  size="sm"
                  className="h-7 text-xs"
                  onClick={() => onChange(checked ? ids.filter((x) => x !== u.id) : [...ids, u.id])}
                >
                  {checked && <CheckCircle className="mr-1 h-3 w-3" />}
                  {name}
                </Button>
              );
            })}
          </div>
        ) : (
          <Input
            value={Array.isArray(value) ? value.join(",") : (value ?? "")}
            onChange={(e) => onChange(e.target.value.split(",").map((s) => s.trim()).filter(Boolean))}
            placeholder={tr("ID utenti separati da virgola")}
            className="h-9 text-sm"
          />
        )
      )}

      {field.type === "entity_select" && ["agent_id", "ai_agent_id"].includes(field.id) && (
        <div className="space-y-1">
          <Select value={value || undefined} onValueChange={onChange}>
            <SelectTrigger className="h-9 text-sm" aria-label={nomeDelCampo}><SelectValue placeholder={tr("Scegli un agente dell’azienda")} /></SelectTrigger>
            <SelectContent>
              {value && !automationAgents.some(a => a.id === value) && <SelectItem value={value}>{tr("Agente salvato non disponibile")}</SelectItem>}
              {automationAgents.map(a => <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>)}
            </SelectContent>
          </Select>
          {agentsUnavailable && <p role="status" className="text-xs text-destructive">{tr("Impossibile caricare gli agenti. Riprova prima di pubblicare.")}</p>}
          {!agentsUnavailable && automationAgents.length === 0 && <p className="text-xs text-muted-foreground">{tr("Nessun agente disponibile nell’azienda.")}</p>}
        </div>
      )}
      {field.type === "entity_select" && !["agent_id", "ai_agent_id"].includes(field.id) && (
        <Input
          value={value ?? ""}
          onChange={(e) => onChange(e.target.value)}
          placeholder={field.placeholder ?? "ID entità o {{variabile}}"}
          className="h-9 text-sm"
        />
      )}

      {field.type === "meta_page_select" && (
        metaPages.length > 0 ? (
          <Select
            value={value || "__all__"}
            onValueChange={(v) => onChange(v === "__all__" ? null : v)}
          >
            <SelectTrigger className="h-9 text-sm" aria-label={nomeDelCampo}>
              <SelectValue placeholder={tr("Tutte le pagine")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__all__">{tr("Tutte le pagine collegate")}</SelectItem>
              {metaPages.map((p: any) => (
                <SelectItem key={p.asset_id} value={p.asset_id}>{p.asset_name || p.asset_id}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          <p className="rounded-lg border border-dashed px-3 py-2.5 text-xs text-muted-foreground">
            {tr("Nessuna pagina Facebook collegata. Collega Meta da Impostazioni → Integrazioni.")}
          </p>
        )
      )}

      {field.type === "meta_form_multi_select" && (() => {
        // Se è stata scelta una pagina, mostra solo i suoi moduli
        const pageUuid = nodeConfig?.page_id
          ? metaPages.find((p: any) => p.asset_id === nodeConfig.page_id)?.id
          : null;
        const visibleForms = pageUuid
          ? metaForms.filter((f: any) => f.page_asset_id === pageUuid)
          : metaForms;
        if (visibleForms.length === 0) {
          return (
            <p className="rounded-lg border border-dashed px-3 py-2.5 text-xs text-muted-foreground">
              {metaForms.length === 0
                ? tr("Nessun modulo lead trovato. Verifica il collegamento Meta in Impostazioni → Integrazioni.")
                : tr("Nessun modulo per la pagina selezionata.")}
            </p>
          );
        }
        const ids: string[] = Array.isArray(value) ? value : [];
        const toggleForm = (formId: string) =>
          onChange(ids.includes(formId) ? ids.filter((x) => x !== formId) : [...ids, formId]);
        // Dropdown ricercabile (non chips inline): con decine/centinaia di
        // moduli le chips sarebbero ingestibili.
        return (
          <div className="space-y-1.5">
            <Popover>
              <PopoverTrigger asChild>
                <Button type="button" variant="outline" className="h-9 w-full justify-between text-sm font-normal">
                  {ids.length > 0 ? tr(ids.length === 1 ? "{n} modulo selezionato" : "{n} moduli selezionati", { n: ids.length }) : tr("Tutti i moduli")}
                  <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 opacity-50" />
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-[300px] p-0" align="start">
                <Command>
                  <CommandInput placeholder={tr("Cerca modulo…")} />
                  <CommandList className="max-h-[240px]">
                    <CommandEmpty>{tr("Nessun modulo trovato.")}</CommandEmpty>
                    <CommandGroup>
                      {visibleForms.map((f: any) => (
                        <CommandItem
                          key={f.form_id}
                          value={`${f.form_name || ""} ${f.form_id}`}
                          onSelect={() => toggleForm(f.form_id)}
                        >
                          <CheckCircle className={`mr-2 h-3.5 w-3.5 shrink-0 ${ids.includes(f.form_id) ? "text-primary" : "opacity-0"}`} />
                          <span className="truncate text-sm">{f.form_name || f.form_id}</span>
                        </CommandItem>
                      ))}
                    </CommandGroup>
                  </CommandList>
                </Command>
              </PopoverContent>
            </Popover>
            {ids.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {ids.map((fid) => {
                  const f = metaForms.find((x: any) => x.form_id === fid);
                  return (
                    <span key={fid} className="inline-flex max-w-full items-center gap-1 rounded-full border bg-muted/50 px-2 py-0.5 text-[11px]">
                      <span className="truncate">{f?.form_name || fid}</span>
                      <button type="button" onClick={() => toggleForm(fid)} aria-label={tr("Rimuovi modulo")} className="shrink-0 text-muted-foreground hover:text-foreground">
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  );
                })}
              </div>
            )}
          </div>
        );
      })()}

      {field.type === "whatsapp_template_select" && (
        <ModelloWhatsAppPasso
          config={nodeConfig ?? {}}
          onPatch={(p) => onPatch?.(p)}
          companyId={companyId}
        />
      )}

      {field.type === "company_whatsapp_locale_media" && <CompanyWhatsappQueueAttachment companyId={companyId} sessionId={nodeConfig?.sessione_locale} value={value} onChange={onChange}/> }

      {field.type === "company_whatsapp_locale_session_select" && (
        <Select value={value || "__none__"} onValueChange={(v)=>{onChange(v==="__none__"?null:v);onPatch?.({sessione_locale:v==="__none__"?null:v,allegato_locale:null});}}>
          <SelectTrigger className="h-9 text-sm" aria-label={nomeDelCampo}><SelectValue placeholder={tr("Scegli il numero aziendale")}/></SelectTrigger>
          <SelectContent>
            <SelectItem value="__none__">{tr(field.required ? "Scegli il numero aziendale" : "Tutti i numeri aziendali")}</SelectItem>
            {(sessioniWhatsappAzienda?.enabled?sessioniWhatsappAzienda.sessions:[]).map((session)=><SelectItem key={session.id} value={session.id}>{session.phone?`+${session.phone}`:tr("Numero da collegare")}{session.state!=="connected"?` · ${tr("scollegato")}`:""}</SelectItem>)}
          </SelectContent>
        </Select>
      )}

      {field.type === "whatsapp_locale_number_select" && (
        <Select
          value={value || "__auto__"}
          onValueChange={(v) => onChange(v === "__auto__" ? null : v)}
        >
          <SelectTrigger className="h-9 text-sm" aria-label={nomeDelCampo}>
            <SelectValue placeholder={tr("Scelta automatica")} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="__auto__">{tr("Scelta automatica tra i numeri liberi")}</SelectItem>
            {numeriWhatsappLocale
              .filter((n) => n.numero || n.id === value)
              .map((n) => (
                <SelectItem key={n.id} value={n.id}>
                  {[n.display_name, n.numero].filter(Boolean).join(" · ")}
                  {n.stato !== "connected" ? ` ${tr("(scollegato)")}` : ""}
                </SelectItem>
              ))}
          </SelectContent>
        </Select>
      )}

      {field.type === "calendar_select" && (
        calendariPrenotazione.length > 0 ? (
          <Select
            value={value || "__tutti__"}
            onValueChange={(v) => onChange(v === "__tutti__" ? null : v)}
          >
            <SelectTrigger className="h-9 text-sm" aria-label={nomeDelCampo}>
              <SelectValue placeholder={tr("Tutti i calendari")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__tutti__">{tr("Tutti i calendari")}</SelectItem>
              {calendariPrenotazione.map((c: { id: string; name: string }) => (
                <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          <p className="rounded-lg border border-dashed px-3 py-2.5 text-xs text-muted-foreground">
            {tr("Nessun calendario trovato. Creane uno in Impostazioni → Appuntamenti e prenotazioni.")}
          </p>
        )
      )}

      {field.type === "calendar_multi_select" && (() => {
        if (calendariPrenotazione.length === 0) {
          return (
            <p className="rounded-lg border border-dashed px-3 py-2.5 text-xs text-muted-foreground">
              {tr("Nessun calendario trovato. Creane uno in Impostazioni → Appuntamenti e prenotazioni.")}
            </p>
          );
        }
        const ids: string[] = Array.isArray(value) ? value : [];
        // Elenco vuoto = nessun filtro: il flusso parte per tutti i calendari.
        const scegli = (id: string) =>
          onChange(ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]);
        const nome = (id: string) =>
          calendariPrenotazione.find((c: { id: string; name: string }) => c.id === id)?.name || id;
        return (
          <div className="space-y-1.5">
            <Popover>
              <PopoverTrigger asChild>
                <Button type="button" variant="outline" className="h-9 w-full justify-between text-sm font-normal">
                  {ids.length > 0
                    ? tr(ids.length === 1 ? "{n} calendario selezionato" : "{n} calendari selezionati", { n: ids.length })
                    : tr("Tutti i calendari")}
                  <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 opacity-50" />
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-[300px] p-0" align="start">
                <Command>
                  <CommandInput placeholder={tr("Cerca calendario…")} />
                  <CommandList className="max-h-[240px]">
                    <CommandEmpty>{tr("Nessun calendario trovato.")}</CommandEmpty>
                    <CommandGroup>
                      {calendariPrenotazione.map((c: { id: string; name: string }) => (
                        <CommandItem key={c.id} value={`${c.name} ${c.id}`} onSelect={() => scegli(c.id)}>
                          <CheckCircle className={`mr-2 h-3.5 w-3.5 shrink-0 ${ids.includes(c.id) ? "text-primary" : "opacity-0"}`} />
                          <span className="truncate text-sm">{c.name}</span>
                        </CommandItem>
                      ))}
                    </CommandGroup>
                  </CommandList>
                </Command>
              </PopoverContent>
            </Popover>
            {ids.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {ids.map((id) => (
                  <span key={id} className="inline-flex max-w-full items-center gap-1 rounded-full border bg-muted/50 px-2 py-0.5 text-[11px]">
                    <span className="truncate">{nome(id)}</span>
                    <button type="button" onClick={() => scegli(id)} aria-label={tr("Togli calendario")} className="shrink-0 text-muted-foreground hover:text-foreground">
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>
        );
      })()}

      {field.type === "pipeline_select" && (
        crmPipelines.length > 0 ? (
          <Select
            value={value || ""}
            onValueChange={(v) => {
              // Cambiare pipeline invalida le fasi scelte prima — anche quelle
              // del trigger "cambio fase" (stage_a/stage_da), che altrimenti
              // restavano puntate a una fase di un'altra pipeline.
              if (onPatch) onPatch({ [field.id]: v, stage_id: null, stage_a: null, stage_da: null });
              else onChange(v);
            }}
          >
            <SelectTrigger className="h-9 text-sm" aria-label={nomeDelCampo}>
              <SelectValue placeholder={tr("Seleziona pipeline...")} />
            </SelectTrigger>
            <SelectContent>
              {crmPipelines.map((p: any) => (
                <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          <p className="rounded-lg border border-dashed px-3 py-2.5 text-xs text-muted-foreground">
            {tr("Nessuna pipeline trovata. Creane una in CRM → Opportunità.")}
          </p>
        )
      )}

      {field.type === "pipeline_stage_select" && (
        !nodeConfig?.pipeline_id ? (
          <p className="rounded-lg border border-dashed px-3 py-2.5 text-xs text-muted-foreground">
            {tr("Seleziona prima la pipeline.")}
          </p>
        ) : (
          <Select value={value || ""} onValueChange={onChange}>
            <SelectTrigger className="h-9 text-sm" aria-label={nomeDelCampo}>
              <SelectValue placeholder={tr("Seleziona fase...")} />
            </SelectTrigger>
            <SelectContent>
              {crmStages.map((s: any) => (
                <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        )
      )}

      {field.type === "order_status_select" && (
        fasiCommessa.length === 0 ? (
          <p className="rounded-lg border border-dashed px-3 py-2.5 text-xs text-muted-foreground">
            {tr("Nessuna fase commessa. Creale in Impostazioni → Fasi e avanzamento.")}
          </p>
        ) : (
          <Select value={value || ""} onValueChange={onChange}>
            <SelectTrigger className="h-9 text-sm" aria-label={nomeDelCampo}>
              <SelectValue placeholder={tr("Seleziona fase...")} />
            </SelectTrigger>
            <SelectContent>
              {fasiCommessa.map((f) => (
                <SelectItem key={f.id} value={f.id}>{f.name}</SelectItem>
              ))}
              {/* Automazioni vecchie salvavano un nome ("confermato"): resta
                  visibile finché non si sceglie una fase vera. */}
              {value && !fasiCommessa.some((f) => f.id === value) && (
                <SelectItem value={String(value)}>{tr("{valore} (vecchia impostazione)", { valore: String(value) })}</SelectItem>
              )}
            </SelectContent>
          </Select>
        )
      )}

      {field.type === "boolean" && (
        <div><Switch aria-label={nomeDelCampo} checked={!!value} onCheckedChange={onChange} /></div>
      )}

      {(field.type === "tags" || field.type === "tag_input") && (
        <TagSelector
          selectedTags={Array.isArray(value) ? value : (value ? String(value).split(",").map((s: string) => s.trim()).filter(Boolean) : [])}
          onTagsChange={onChange}
        />
      )}

      {field.type === "json_editor" && (
        <Textarea
          value={value ?? field.defaultValue ?? ""}
          onChange={(e) => onChange(e.target.value)}
          placeholder={field.placeholder ?? "{}"}
          className="text-sm min-h-[80px] font-mono"
        />
      )}

      {field.type === "date" && (
        <Input
          type="date"
          aria-label={nomeDelCampo}
          value={value ?? field.defaultValue ?? ""}
          onChange={(e) => onChange(e.target.value)}
          className="h-9 text-sm"
        />
      )}

      {field.type === "time" && (
        <Input
          type="time"
          aria-label={nomeDelCampo}
          value={value ?? field.defaultValue ?? ""}
          onChange={(e) => onChange(e.target.value)}
          className="h-9 text-sm"
        />
      )}

      {/* Override back to auto-fill if applicable */}
      {isAutoFillField && triggerProvidesContact && overrideAutoFill && (
        <button
          type="button"
          className="flex items-center gap-1 text-[11px] text-primary hover:underline"
          onClick={() => { onChange(SEGNAPOSTO_CONTATTO); setOverrideAutoFill(false); }}
        >
          <RotateCcw className="h-3 w-3" />
          {tr("Usa la persona che ha fatto partire l'automazione")}
        </button>
      )}

      {aiuto && <p className="text-xs text-muted-foreground">{aiuto}</p>}
    </div>
  );
}
