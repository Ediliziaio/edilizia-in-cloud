import type { UseFormRegister, UseFormWatch } from "react-hook-form";
import type { HrProfilo } from "@/types/hr";
import { Input } from "@/components/ui/input";
import { UniformSelect } from "@/components/ui/uniform-select";
import { normalizzaOrario } from "@/lib/personale/orarioLavoro";
import { tipiOrario } from "@/lib/personale/schedaPersona";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { Campo, GrigliaCampi, SezioneScheda } from "./scheda/CampiScheda";

const GIORNI = [["Lun", "Lunedì"], ["Mar", "Martedì"], ["Mer", "Mercoledì"], ["Gio", "Giovedì"], ["Ven", "Venerdì"], ["Sab", "Sabato"], ["Dom", "Domenica"]] as const;

export function OrarioPersonaFields({ register, watch }: {
  register: UseFormRegister<Partial<HrProfilo>>;
  watch: UseFormWatch<Partial<HrProfilo>>;
}) {
  const t = useT();
  const values = watch();
  let riepilogo = t("Indica l’intervallo della pausa per calcolare le ore nette.");
  let error = false;
  let calcolate: number | undefined;
  let pausaCalcolata: number | undefined;
  try {
    const result = normalizzaOrario(values);
    calcolate = result.ore_giornaliere;
    pausaCalcolata = result.pausa_pranzo_minuti;
    if (calcolate != null) riepilogo = t("{ore} ore nette al giorno · {minuti} minuti di pausa", {
      ore: new Intl.NumberFormat("it-IT", { maximumFractionDigits: 2 }).format(calcolate), minuti: pausaCalcolata ?? values.pausa_pranzo_minuti ?? 0,
    });
  } catch (e) { riepilogo = t((e as Error).message); error = true; }
  return (
    <SezioneScheda titolo={t("Orario e pausa pranzo")}
      descrizione={t("Le ore nette escludono la pausa. Se il CCNL ha un calendario con decorrenza, per ferie e presenze vale quello.")}>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">{t("Giorni lavorativi")}</legend>
        <div className="flex flex-wrap gap-x-4 gap-y-2">
          {GIORNI.map(([value, label]) => (
            <label key={value} className="flex items-center gap-2 text-sm max-sm:min-h-9">
              <input type="checkbox" className="h-4 w-4 accent-primary" value={value} {...register("giorni_lavorativi")} />{t(label)}
            </label>
          ))}
        </div>
      </fieldset>
      <GrigliaCampi>
        <Campo id="orario_inizio" etichetta={t("Inizio lavoro")}><Input type="time" {...register("orario_inizio")} /></Campo>
        <Campo id="orario_fine" etichetta={t("Fine lavoro")}><Input type="time" {...register("orario_fine")} /></Campo>
        <Campo id="pausa_pranzo_inizio" etichetta={t("Inizio pausa pranzo")}><Input type="time" {...register("pausa_pranzo_inizio")} /></Campo>
        <Campo id="pausa_pranzo_fine" etichetta={t("Fine pausa pranzo")}><Input type="time" {...register("pausa_pranzo_fine")} /></Campo>
        {/* Durata e ore si scrivono a mano solo quando gli orari non bastano a calcolarle: altrimenti le dice il riepilogo. */}
        {pausaCalcolata == null && <Campo id="pausa_pranzo_minuti" etichetta={t("Durata pausa (min)")}><Input type="number" min="0" {...register("pausa_pranzo_minuti", { valueAsNumber: true })} /></Campo>}
        {calcolate == null && <Campo id="ore_giornaliere" etichetta={t("Ore giornaliere nette")}><Input type="number" min="0" step="0.25" {...register("ore_giornaliere", { valueAsNumber: true })} /></Campo>}
        <Campo id="ore_settimanali" etichetta={t("Ore settimanali")}><Input type="number" min="0" step="0.25" {...register("ore_settimanali", { valueAsNumber: true })} /></Campo>
        <Campo id="orario_tipo" etichetta={t("Tipo di orario")}>
          <UniformSelect className="w-full" {...register("orario_tipo")}>
            <option value="">{t("Da definire")}</option>
            {tipiOrario(watch("orario_tipo")).map((o) => <option key={o.value} value={o.value}>{t(o.label)}</option>)}
          </UniformSelect>
        </Campo>
      </GrigliaCampi>
      <p role={error ? "alert" : "status"} className={error ? "text-sm text-destructive" : "text-sm font-medium"}>{riepilogo}</p>
    </SezioneScheda>
  );
}
