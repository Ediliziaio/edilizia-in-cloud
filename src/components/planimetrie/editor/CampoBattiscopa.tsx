import { UniformSelect } from "@/components/ui/uniform-select";
import { useId } from "react";
import { Input } from "@/components/ui/input";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { battiscopaEffettivo, MATERIALI_BATTISCOPA, MISURE_BATTISCOPA, profiloBattiscopa, type MaterialeBattiscopa, type ProfiloBattiscopa } from "../../../../shared/planimetrie/battiscopa.ts";
import { eAmbienteInterno, type Finiture } from "../../../../shared/planimetrie/modello.ts";

type Props = {
  locale: { destinazione: string; aperto?: boolean; finiture?: Finiture };
  onChange: (valore: Finiture["battiscopa"]) => void;
};

export function CampoBattiscopa({ locale, onChange }: Props) {
  const t = useT();
  const id = useId();
  if (!eAmbienteInterno(locale)) return null;
  const selezionato = locale.finiture?.battiscopa;
  const effettivo = battiscopaEffettivo(locale);
  const automatico: Props["locale"] = { ...locale, finiture: { ...locale.finiture, battiscopa: undefined } };
  const base = battiscopaEffettivo(automatico);
  const misura = (campo: "altezza" | "spessore", profilo: ProfiloBattiscopa) => {
    const limiti = MISURE_BATTISCOPA[campo];
    return <label className="flex-1 text-xs" key={campo}>{campo === "altezza" ? t("Altezza (cm)") : t("Spessore (cm)")}
      <Input key={profilo[campo]} aria-label={campo === "altezza" ? t("Altezza battiscopa (cm)") : t("Spessore battiscopa (cm)")}
        className="mt-1 h-8 text-xs" type="number" step="0.1" min={limiti.min} max={limiti.max} defaultValue={profilo[campo]}
        onBlur={e => {
          const n = e.currentTarget.valueAsNumber;
          if (e.currentTarget.value && e.currentTarget.validity.valid && n !== profilo[campo]) onChange({ ...profilo, [campo]: n });
          else e.currentTarget.value = String(profilo[campo]);
        }} onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }} />
    </label>;
  };
  return <fieldset className="space-y-2 border-t pt-2">
    <label htmlFor={id} className="text-xs font-medium">{t("Battiscopa")}</label>
    <UniformSelect id={id} className="h-9 w-full rounded-md border bg-background px-2 text-xs" value={selezionato === undefined ? "automatico" : selezionato?.materiale ?? "nessuno"}
      onChange={e => {
        const materiale = e.target.value;
        if (materiale === "automatico") onChange(undefined);
        else if (materiale === "nessuno") onChange(null);
        else onChange({ ...profiloBattiscopa(materiale as MaterialeBattiscopa), ...(effettivo?.posa && { posa: effettivo.posa }) });
      }}>
      <option value="automatico">{t("Automatico")} · {base ? t(MATERIALI_BATTISCOPA[base.materiale].nome) : t("Nessuno")}</option>
      <option value="nessuno">{t("Nessun battiscopa")}</option>
      {Object.entries(MATERIALI_BATTISCOPA).map(([chiave, mat]) => <option value={chiave} key={chiave}>{t(mat.nome)}</option>)}
    </UniformSelect>
    {effettivo && <label className="flex items-center justify-between gap-2 text-xs">{t("Posa del battiscopa")}
      <UniformSelect aria-label={t("Posa del battiscopa")} className="h-8 rounded border bg-background px-2" value={effettivo.posa ?? "applicato"}
        onChange={e=>onChange({ ...effettivo, posa:e.target.value==="filomuro"?"filomuro":undefined })}>
        <option value="applicato">{t("Applicato")}</option><option value="filomuro">{t("A filo muro")}</option>
      </UniformSelect>
    </label>}
    {effettivo && <div className="flex items-end gap-2">
      <span aria-hidden="true" className="mb-1 h-6 w-6 shrink-0 rounded border" style={{backgroundColor:MATERIALI_BATTISCOPA[effettivo.materiale].colore}} />
      {misura("altezza", effettivo)}{misura("spessore", effettivo)}
    </div>}
  </fieldset>;
}
