import { UniformSelect } from "@/components/ui/uniform-select";
import type { UseFormRegister, UseFormWatch } from "react-hook-form";
import type { HrProfilo } from "@/types/hr";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { normalizzaOrario } from "@/lib/personale/orarioLavoro";

export function OrarioPersonaFields({ register, watch }: {
  register: UseFormRegister<Partial<HrProfilo>>;
  watch: UseFormWatch<Partial<HrProfilo>>;
}) {
  const values = watch();
  let riepilogo = "Indica l’intervallo della pausa per calcolare le ore nette.";
  let error = false;
  let calcolate: number | undefined;
  let pausaCalcolata: number | undefined;
  try {
    const result = normalizzaOrario(values);
    calcolate = result.ore_giornaliere;
    pausaCalcolata = result.pausa_pranzo_minuti;
    if (result.ore_giornaliere != null) riepilogo = `${new Intl.NumberFormat("it-IT", { maximumFractionDigits: 2 }).format(result.ore_giornaliere)} ore nette al giorno · ${result.pausa_pranzo_minuti ?? values.pausa_pranzo_minuti} minuti di pausa`;
  } catch (e) { riepilogo = (e as Error).message; error = true; }
  return <section className="space-y-3">
    <h3 className="text-sm font-semibold">Orario e pausa pranzo</h3>
    <p className="text-xs text-muted-foreground">Le ore nette escludono la pausa. Per ferie e presenze, il calendario del contratto con decorrenza ha la precedenza sulle ore giornaliere generali.</p>
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium">Giorni lavorativi</legend>
      <div className="flex flex-wrap gap-3">
        {([['Lun', 'Lunedì'], ['Mar', 'Martedì'], ['Mer', 'Mercoledì'], ['Gio', 'Giovedì'], ['Ven', 'Venerdì'], ['Sab', 'Sabato'], ['Dom', 'Domenica']] as const).map(([value, label]) =>
          <label key={value} className="flex items-center gap-2 text-sm"><input type="checkbox" value={value} {...register('giorni_lavorativi')} />{label}</label>
        )}
      </div>
    </fieldset>
    <div className="grid grid-cols-2 gap-3">
      {([
        ["orario_inizio", "Inizio lavoro"], ["pausa_pranzo_inizio", "Inizio pausa pranzo"],
        ["pausa_pranzo_fine", "Fine pausa pranzo"], ["orario_fine", "Fine lavoro"],
      ] as const).map(([field, label]) => <div key={field}><Label htmlFor={field}>{label}</Label><Input id={field} type="time" {...register(field)} /></div>)}
      <div><Label htmlFor="pausa_pranzo_minuti">Durata pausa (min)</Label>{pausaCalcolata != null ? <Input id="pausa_pranzo_minuti" type="number" readOnly value={pausaCalcolata} /> : <Input id="pausa_pranzo_minuti" type="number" min="0" {...register("pausa_pranzo_minuti", { valueAsNumber: true })} />}</div>
      <div><Label htmlFor="ore_giornaliere">Ore giornaliere nette</Label>{calcolate != null ? <Input id="ore_giornaliere" type="number" readOnly value={Number(calcolate.toFixed(4))} /> : <Input id="ore_giornaliere" type="number" min="0" step="0.25" {...register("ore_giornaliere", { valueAsNumber: true })} />}</div>
      <div><Label htmlFor="orario_tipo">Tipo orario</Label><UniformSelect id="orario_tipo" className="flex h-10 w-full rounded-md border bg-background px-3 text-sm" {...register("orario_tipo")}><option value="">Da definire</option>{["standard", "fisso", "flessibile", "turni", "turnista", "part_time"].map(v => <option key={v} value={v}>{v.replaceAll("_", " ")}</option>)}</UniformSelect></div>
    </div>
    <p role={error ? "alert" : "status"} className={error ? "text-sm text-destructive" : "text-sm font-medium"}>{riepilogo}</p>
  </section>;
}
