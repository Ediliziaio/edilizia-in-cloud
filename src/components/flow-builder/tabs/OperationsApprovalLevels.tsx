import { UniformSelect } from "@/components/ui/uniform-select";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { OperationsApprover } from "@/hooks/useOperationsApprovers";
import type { OperationsApprovalLevel } from "../../../../supabase/functions/_shared/operationsAutomationPolicy";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

type Props = { levels?: OperationsApprovalLevel[]; approvers?: OperationsApprover[]; ready: boolean; available: boolean; disabled: boolean; onChange: (levels: OperationsApprovalLevel[] | undefined) => void };
const initial = (): OperationsApprovalLevel[] => [{ label: "Primo controllo", approver_id: "" }, { label: "Conferma finale", approver_id: "" }];
export function OperationsApprovalLevels({ levels, approvers = [], ready, available, disabled, onChange }: Props) {
  const t = useT();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(initial);
  const name = (id: string) => approvers.find(person => person.id.toLowerCase() === id.toLowerCase())?.name;
  const valid = ready && draft.length >= 2 && draft.length <= 3 && draft.every(level => level.label.trim() && Array.from(level.label).length <= 60 && !!name(level.approver_id))
    && new Set(draft.map(level => level.approver_id.toLowerCase())).size === draft.length;
  const edit = () => { setDraft(levels ? levels.map(level => ({ ...level })) : initial()); setEditing(true); };
  return <section aria-label={t("Ordine delle approvazioni")} className="space-y-3 border-t pt-3">
    <div><h4 className="text-sm font-medium">{t("Una persona o più passaggi?")}</h4><p className="mt-1 text-xs text-muted-foreground">{t("Con più passaggi, ogni persona approva dopo la precedente. L’azione parte solo dopo l’ultima conferma. Un rifiuto la ferma.")}</p></div>
    {!editing && <>
      {levels ? <ol className="space-y-1 text-sm">{levels.map((level, index) => <li key={index}><span className="font-medium">{index + 1}. {level.label}</span> · {ready ? name(level.approver_id) || t("Persona non più verificabile") : t("Verifica della persona…")}</li>)}</ol> : <p className="text-xs text-muted-foreground">{t("Al momento basta una sola persona autorizzata.")}</p>}
      {!available && levels && <p role="status" className="text-xs text-amber-800">{t("Questi passaggi richiedono un backend compatibile. Le scelte sono conservate.")}</p>}
      <div className="flex flex-wrap gap-2"><Button type="button" size="sm" variant="outline" disabled={disabled || !ready || !available} onClick={edit}>{t(levels ? "Modifica i passaggi" : "Richiedi più approvazioni")}</Button>
        {levels && <Button type="button" size="sm" variant="ghost" disabled={disabled || !ready || !available} onClick={() => onChange(undefined)}>{t("Torna alla sola prima persona")}</Button>}
      </div>
    </>}
    {editing && <fieldset disabled={disabled || !ready || !available} className="space-y-3">
      {draft.map((level, index) => <div key={index} className="grid items-start gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
        <label className="space-y-1 text-xs"><span>{t("Passaggio")} {index + 1}</span><input aria-label={`${t("Nome passaggio")} ${index + 1}`} maxLength={120} value={level.label} onChange={event => setDraft(value => value.map((row, at) => at === index ? { ...row, label: Array.from(event.target.value).slice(0, 60).join("") } : row))} className="h-9 w-full rounded-md border bg-background px-2 text-sm" /></label>
        <label className="space-y-1 text-xs"><span>{t("Chi approva")}</span><UniformSelect aria-label={`${t("Approvatore passaggio")} ${index + 1}`} value={level.approver_id} onChange={event => setDraft(value => value.map((row, at) => at === index ? { ...row, approver_id: event.target.value } : row))} className="h-9 w-full rounded-md border bg-background px-2 text-sm">
          <option value="">{t("Scegli una persona")}</option>
          {level.approver_id && !name(level.approver_id) && <option value={level.approver_id}>{t("Persona non più verificabile")}</option>}
          {approvers.map(person => <option key={person.id} value={person.id} disabled={draft.some((other, at) => at !== index && other.approver_id.toLowerCase() === person.id.toLowerCase())}>{person.name}</option>)}
        </UniformSelect></label>
        {draft.length === 3 && <Button type="button" size="sm" variant="ghost" className="sm:mt-5" aria-label={`${t("Rimuovi passaggio")} ${index + 1}`} onClick={() => setDraft(value => value.filter((_, at) => at !== index))}>{t("Rimuovi")}</Button>}
      </div>)}
      <div className="flex flex-wrap gap-2">{draft.length < 3 && <Button type="button" size="sm" variant="ghost" onClick={() => setDraft(value => [...value.slice(0, -1), { label: "Secondo controllo", approver_id: "" }, value[value.length - 1]])}>{t("Aggiungi un passaggio")}</Button>}
        <Button type="button" size="sm" disabled={!valid} onClick={() => { if (!valid) return; onChange(draft.map(level => ({ ...level, label: level.label.trim() }))); setEditing(false); }}>{t("Usa questi passaggi")}</Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(false)}>{t("Annulla")}</Button>
      </div>
      <p className="text-xs text-muted-foreground">{t("Scegli persone diverse. Dopo aver impostato i passaggi, salva le modifiche del flusso.")}</p>
    </fieldset>}
  </section>;
}
