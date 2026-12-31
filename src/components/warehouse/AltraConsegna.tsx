import { Checkbox } from "@/components/ui/checkbox";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/** Compare quando la stessa merce risulta già entrata: chi carica dice che questa è in più, e il carico passa. */
export function AltraConsegna({ checked, onChange, disabled }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  const t = useT();
  return (
    <label className="flex items-start gap-2 rounded-lg border border-orange-200 bg-card p-3 text-sm">
      <Checkbox className="mt-0.5" checked={checked} disabled={disabled} onCheckedChange={(v) => onChange(v === true)} />
      {t("È un’altra consegna: la merce è arrivata in più, caricala.")}
    </label>
  );
}
