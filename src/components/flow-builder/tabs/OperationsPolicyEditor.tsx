import { UniformSelect } from "@/components/ui/uniform-select";
import { OPERATIONS_ACTIONS, readOperationsPolicy, type OperationsPolicy } from "../../../../supabase/functions/_shared/operationsAutomationPolicy";
import { OperationsApprovalLevels } from "./OperationsApprovalLevels";
import type { OperationsApprover } from "@/hooks/useOperationsApprovers";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function OperationsPolicyEditor({ config, onChange, disabled = false, approvalModes = [], approvers, approversReady = false, multilevelAvailable = false }: {
  config: Record<string, unknown>;
  onChange: (config: Record<string, unknown>) => void;
  disabled?: boolean;
  approvalModes?: string[];
  approvers?: OperationsApprover[];
  approversReady?: boolean;
  multilevelAvailable?: boolean;
}) {
  const t = useT();
  const policy = readOperationsPolicy(config);
  const optedIn = Object.hasOwn(config, "operations_policy");
  const update = (patch: Partial<OperationsPolicy>) => onChange({ ...config, operations_policy: {
    schema_version: 1, mode: "off", channel: "whatsapp_meta", allowed_actions: [], ...policy, ...patch,
  } });
  const descriptions: Record<OperationsPolicy["mode"], string> = {
    off: "Non esegue azioni e non invia messaggi.",
    simulation: "Mostra il percorso in Prova flusso, senza creare attività o inviare messaggi.",
    manual: "Parte solo con un comando esplicito; ogni azione richiede la conferma dell’autore.",
    proposal: "Prepara le singole azioni e aspetta la conferma dell’autore prima di eseguirle.",
    approval: "Prepara le singole azioni e aspetta tutte le conferme previste prima di eseguirle.",
    automatic: "Esegue le azioni consentite quando si verificano le condizioni del flusso, rispettando permessi e orari.",
  };
  return <section className="space-y-4" aria-label={t("Governance Operations OS")}>
    <div><h3 className="text-sm font-semibold">{t("Come deve lavorare")}</h3></div>
    {!optedIn ? <>
      <p className="text-xs text-muted-foreground">{t("Questo flusso mantiene le impostazioni attuali. Per scegliere nuove regole di esecuzione, configuralo e salva. Inizierà disattivato.")}</p>
      <Button variant="outline" size="sm" disabled={disabled} onClick={() => update({ mode: "off" })}>{t("Scegli come eseguirlo")}</Button>
    </> : <>
      {!policy && <p role="alert" className="text-sm text-destructive">{t("Policy non valida: esecuzione bloccata. Scegli una modalità per correggerla.")}</p>}
      <label className="block space-y-1.5 text-xs font-medium">{t("Modalità di esecuzione")}
        <UniformSelect className="mt-1.5 block h-9 w-full rounded-md border bg-background px-3 text-sm" value={policy?.mode ?? "off"} onChange={event => update({ mode: event.target.value as OperationsPolicy["mode"], ...(event.target.value !== "approval" ? { approval_levels: undefined, approval_reminder_minutes: undefined, approval_escalation_minutes: undefined } : {}) })} disabled={disabled}>
          <option value="off">{t("Disattivato")}</option>
          <option value="simulation">{t("Simulazione — prova senza effetti")}</option>
          <option value="automatic">{t("Automatico — esegue le azioni consentite")}</option>
          <option value="manual" disabled={!approvalModes.includes("manual")}>{t("Manuale — avvio e conferma dell’autore")}</option>
          <option value="proposal" disabled={!approvalModes.includes("proposal")}>{t("Proposta — conferma dell’autore")}</option>
          <option value="approval" disabled={!approvalModes.includes("approval")}>{t("Approvazione — amministratore autorizzato")}</option>
        </UniformSelect>
      </label>
      {policy && <p className="text-sm text-slate-600">{t(descriptions[policy.mode])}</p>}
      <fieldset disabled={disabled} className="grid gap-x-6 gap-y-2 sm:grid-cols-2"><legend className="mb-1 text-xs font-medium">{t("Azioni consentite")}</legend>
        <p className="mb-2 text-xs text-muted-foreground sm:col-span-2">{t("Spuntare un’azione la autorizza: viene eseguita solo se presente nel disegno e secondo la modalità scelta.")}</p>
        {OPERATIONS_ACTIONS.map(action => <label key={action.id} className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={policy?.allowed_actions.includes(action.id) ?? false} onChange={event => update({ allowed_actions: event.target.checked ? [...(policy?.allowed_actions ?? []), action.id] : (policy?.allowed_actions ?? []).filter(id => id !== action.id) })} />{t(action.label)}
        </label>)}
      </fieldset>
      {policy && ["manual", "proposal", "approval"].includes(policy.mode) && <div className="space-y-3 border-t pt-3">
        <label className="block text-xs font-medium">{t("Scadenza della conferma")}<UniformSelect className="mt-1 block h-9 w-full rounded-md border bg-background px-3 text-sm" value={policy.approval_ttl_minutes ?? 60} disabled={disabled} onChange={event => { const ttl = Number(event.target.value); update({ approval_ttl_minutes: ttl, ...((policy.approval_reminder_minutes ?? 0) >= ttl ? { approval_reminder_minutes: undefined } : {}), ...((policy.approval_escalation_minutes ?? 0) >= ttl ? { approval_escalation_minutes: undefined } : {}) }); }}>
          <option value={15}>{t("15 minuti")}</option><option value={60}>{t("Un’ora")}</option><option value={1440}>{t("24 ore")}</option>
        </UniformSelect></label>
        {policy.mode === "approval" && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={policy.separate_approver ?? false} disabled={disabled} onChange={event => update({ separate_approver: event.target.checked })} />{t("Richiedi un amministratore diverso dall’autore")}</label>}
        {policy.mode === "approval" && (multilevelAvailable || policy.approval_levels) && <OperationsApprovalLevels levels={policy.approval_levels} approvers={approvers} ready={approversReady} available={multilevelAvailable} disabled={disabled} onChange={levels => update({ approval_levels: levels, ...(levels ? {} : { notify_approvers: undefined, approval_reminder_minutes: undefined, approval_escalation_minutes: undefined }), approver_ids: levels ? [] : policy.approval_levels?.[0] ? [policy.approval_levels[0].approver_id] : policy.approver_ids })} />}
        {policy.mode === "approval" && policy.approval_levels && <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={policy.notify_approvers !== false} disabled={disabled} onChange={event => update({ notify_approvers: event.target.checked ? undefined : false, ...(event.target.checked ? {} : { approval_reminder_minutes: undefined, approval_escalation_minutes: undefined }) })} /><span>{t("Avvisa nella campanella chi deve approvare")}<span className="block text-xs text-muted-foreground">{t("Un solo avviso per persona, quando arriva il suo turno. Nessun messaggio WhatsApp. Cambiare questa scelta richiede di confermare di nuovo le richieste in corso.")}</span></span></label>}
        {policy.mode === "approval" && policy.approval_levels && policy.notify_approvers !== false && <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-xs font-medium">{t("Promemoria a chi deve approvare")}
            <UniformSelect className="mt-1 block h-9 w-full rounded-md border bg-background px-3 text-sm" disabled={disabled} value={policy.approval_reminder_minutes ?? ""}
              onChange={event => { const value = event.target.value ? Number(event.target.value) : undefined; update({ approval_reminder_minutes: value, ...(value !== undefined && (policy.approval_escalation_minutes ?? Infinity) <= value ? { approval_escalation_minutes: undefined } : {}) }); }}>
              <option value="">{t("Nessun promemoria")}</option>
              {[[15, "Dopo 15 minuti"], [60, "Dopo un’ora"], [240, "Dopo 4 ore"], [720, "Dopo 12 ore"]].filter(([m]) => Number(m) < (policy.approval_ttl_minutes ?? 60)).map(([m, label]) => <option key={m} value={m}>{t(String(label))}</option>)}
            </UniformSelect></label>
          <label className="block text-xs font-medium">{t("Avvisa chi ha creato il flusso se resta ferma")}
            <UniformSelect className="mt-1 block h-9 w-full rounded-md border bg-background px-3 text-sm" disabled={disabled} value={policy.approval_escalation_minutes ?? ""}
              onChange={event => update({ approval_escalation_minutes: event.target.value ? Number(event.target.value) : undefined })}>
              <option value="">{t("Non avvisare")}</option>
              {[[30, "Dopo 30 minuti"], [120, "Dopo 2 ore"], [480, "Dopo 8 ore"], [1200, "Dopo 20 ore"]].filter(([m]) => Number(m) < (policy.approval_ttl_minutes ?? 60) && Number(m) > (policy.approval_reminder_minutes ?? 0)).map(([m, label]) => <option key={m} value={m}>{t(String(label))}</option>)}
            </UniformSelect></label>
          <p className="text-xs text-muted-foreground sm:col-span-2">{t("Promemoria e avviso informano soltanto: non cambiano chi decide. Chi ha creato il flusso riceve anche l’esito della richiesta.")}</p>
        </div>}
        {policy.mode === "approval" && !policy.approval_levels && <fieldset className="space-y-2" disabled={disabled || !approversReady}>
          <legend className="text-xs font-medium">{t("Chi può approvare")}</legend>
          <p className="text-xs text-muted-foreground">{t("Senza selezioni può approvare qualsiasi amministratore autorizzato. Seleziona uno o più nomi per restringere le approvazioni; basta la decisione di uno di loro.")}</p>
          {!approversReady ? <p role="status" className="text-xs text-muted-foreground">{t("Nomi non disponibili: selezioni conservate, configurazione non salvabile.")}</p> : <>
            {!approvers?.length && <p className="text-xs">{t("Nessun amministratore attualmente idoneo per questo flusso.")}</p>}
            <div className="max-h-44 space-y-2 overflow-y-auto">
              {approvers?.map(person => <label key={person.id} className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={policy.approver_ids?.some(id => id.toLowerCase() === person.id.toLowerCase()) ?? false}
                  disabled={disabled || (!policy.approver_ids?.some(id => id.toLowerCase() === person.id.toLowerCase()) && (policy.approver_ids?.length ?? 0) >= 20)}
                  onChange={event => update({ approver_ids: event.target.checked ? [...(policy.approver_ids ?? []), person.id] : (policy.approver_ids ?? []).filter(id => id.toLowerCase() !== person.id.toLowerCase()) })} />{person.name}
              </label>)}
              {(policy.approver_ids ?? []).filter(id => !approvers?.some(person => person.id.toLowerCase() === id.toLowerCase())).map((id, index) => <label key={id} className="flex items-start gap-2 text-sm text-amber-800">
                <input type="checkbox" checked onChange={() => update({ approver_ids: policy.approver_ids?.filter(value => value !== id) })} />
                {t("Approvatore selezionato non più verificabile")} {index + 1}
              </label>)}
            </div>
            {!!policy.approver_ids?.length && <p className="text-xs text-muted-foreground">{policy.approver_ids.length}/20 {t("selezionati. Rimuovere l’ultima selezione permette a tutti gli amministratori autorizzati di approvare.")}</p>}
          </>}
          <p className="text-xs text-muted-foreground">{t("I nomi selezionati devono avere ancora i permessi necessari quando confermano e quando parte l’azione.")}</p>
        </fieldset>}
        <p className="text-xs text-muted-foreground">{t("Puoi confermare attività con un responsabile scelto e messaggi WhatsApp Meta con testo fisso al contatto del flusso. Messaggi con variabili o modelli non sono ancora disponibili con conferma.")}</p>
      </div>}
      <p className="text-xs leading-relaxed text-muted-foreground">{t("Salva per applicare le modifiche. I casi già avviati con la versione precedente richiederanno un nuovo riesame. WhatsApp usa Meta / Business API.")}</p>
    </>}
  </section>;
}
