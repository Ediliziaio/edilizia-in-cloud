import { useId } from "react";
import { Input } from "@/components/ui/input";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function AttivitaAffidamento({ value, onChange, esistenti, disabled }: {
  value: string; onChange: (value: string) => void; esistenti: readonly (string | null | undefined)[]; disabled?: boolean;
}) {
  const id = useId();
  const t = useT();
  return <div className="space-y-1.5 rounded-lg border bg-muted/20 p-3">
    <label htmlFor={id} className="text-sm font-medium">{t("Attività da affidare")}</label>
    <Input id={id} list={`${id}-attivita`} value={value} disabled={disabled} maxLength={120}
      placeholder={t("Es. montaggio, noleggio, smontaggio")}
      onChange={e => onChange(e.target.value)} />
    <datalist id={`${id}-attivita`}>{[...new Set(esistenti.filter((x): x is string => !!x))].map(x => <option key={x} value={x} />)}</datalist>
    <p className="text-xs text-muted-foreground">{t("Lascia vuoto per ripartire la lavorazione per quantità. Per attività diverse sulla stessa voce, indica cosa farà la ditta: ogni attività ha le proprie quantità e i propri prezzi.")}</p>
  </div>;
}
