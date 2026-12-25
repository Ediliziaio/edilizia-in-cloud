import type { QualitaRender as Qualita } from "../../../shared/render-quality/quality.ts";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function QualitaRender({ value, onChange, disabled = false }: {
  value?: Qualita;
  onChange: (value: Qualita) => void;
  disabled?: boolean;
}) {
  const t = useT();
  return <fieldset className="space-y-2" disabled={disabled}>
    <legend className="text-sm font-semibold">{t("Qualità del render")}</legend>
    <div className="grid grid-cols-2 gap-2">
      {([["standard", "Standard", "Per le prime proposte"], ["alta", "Alta", "Più dettaglio nei materiali; richiede più tempo"]] as const).map(([id, title, description]) =>
        <button key={id} type="button" aria-pressed={(value ?? 'standard') === id} onClick={() => onChange(id)} className={`rounded-lg border p-3 text-left text-sm disabled:opacity-50 ${((value ?? 'standard') === id) ? 'border-orange-500 bg-orange-50 dark:bg-orange-500/15' : 'border-border'}`}>
          <span className="block font-semibold">{t(title)}</span><span className="block text-xs text-muted-foreground">{t(description)}</span>
        </button>)}
    </div>
  </fieldset>;
}
