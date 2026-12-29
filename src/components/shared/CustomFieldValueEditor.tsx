import { vuoto } from "@/lib/custom-fields/anagrafica";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { CustomFieldInput } from "./CustomFieldInput";
import { serializeFieldValue, validateFieldValue } from "@/lib/custom-fields/values";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/** Commit is explicit and awaited: no premature success icon or discarded failed draft. */
export function CustomFieldValueEditor({ fieldId, label, type, options, value, required, helpText, disabled = false, compatto = false, onSave }: {
  fieldId: string; label: string; type: string; options?: string[] | null; value: unknown;
  required?: boolean; helpText?: string | null; disabled?: boolean;
  /** In una colonna stretta con molti campi: senza riquadro e, da computer, con il campo più basso. */
  compatto?: boolean; onSave: (value: string) => Promise<unknown>;
}) {
  const t = useT();
  const storedValue = serializeFieldValue(value);
  const [editing, setEditing] = useState<{ draft: unknown; observed: string; confirmed: string | null }>(() => ({ draft: value ?? "", observed: storedValue, confirmed: null }));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const lock = useRef(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  // Adjust only when the external value changes. Preserve unsaved edits without
  // an effect/setState render cascade; successful writes are acknowledged locally.
  if (editing.observed !== storedValue) {
    const clean = serializeFieldValue(editing.draft) === (editing.confirmed ?? editing.observed);
    setEditing({ draft: clean ? value ?? "" : editing.draft, observed: storedValue, confirmed: null });
    // Il primo valore che torna dopo il salvataggio è il nostro, anche se il database l'ha riscritto (1,5 → 1.5):
    // la conferma resta. Sparisce se intanto si sta scrivendo o se il valore cambia da un'altra parte.
    if (saved && !(clean && editing.confirmed !== null)) setSaved(false);
  }
  const draft = editing.draft;
  const dirty = serializeFieldValue(draft) !== (editing.confirmed ?? storedValue);
  const save = async () => {
    if (disabled || lock.current || !dirty || type === "file") return;
    const problem = required && vuoto(draft) ? t("Compila questo campo.") : validateFieldValue(type, draft);
    if (problem) { setError(problem); return; }
    lock.current = true; setPending(true); setError(null); setSaved(false);
    const submitted = serializeFieldValue(draft);
    try { await onSave(submitted); if (alive.current) { setEditing(prev => ({ ...prev, confirmed: submitted })); setSaved(true); } }
    catch { if (alive.current) setError(t("Il campo non è stato salvato. La modifica resta qui: riprova.")); }
    finally { lock.current = false; if (alive.current) setPending(false); }
  };
  return <div className={compatto
    ? "space-y-1 py-1 [&_label]:text-xs [&_label]:font-normal [&_label]:leading-tight [&_label]:text-muted-foreground lg:[&_input:not([type=checkbox])]:h-8 lg:[&_input]:text-xs lg:[&_[role=combobox]]:h-8 lg:[&_[role=combobox]]:text-xs lg:[&_textarea]:text-xs"
    : "space-y-2 rounded-lg border p-3"}>
    <CustomFieldInput required={required} helpText={helpText} fieldId={fieldId} label={label} type={type} options={options} value={draft} disabled={disabled || pending} onChange={v => { setEditing(prev => ({ ...prev, draft: v })); setSaved(false); setError(null); }} />
    {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
    {!disabled && type !== "file" && dirty && <div className="flex gap-2"><Button size="sm" onClick={() => void save()} disabled={pending}>{pending ? t("Salvataggio…") : t("Salva campo")}</Button><Button variant="ghost" size="sm" disabled={pending} onClick={() => { setEditing(prev => ({ ...prev, draft: prev.confirmed ?? value ?? "" })); setError(null); setSaved(false); }}>{t("Annulla modifica")}</Button></div>}
    {saved && <p role="status" className="text-xs text-blue-700">{t("Campo salvato")}</p>}
  </div>;
}
