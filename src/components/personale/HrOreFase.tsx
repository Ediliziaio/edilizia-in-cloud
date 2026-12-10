import { confrontoOreFase, type AssegnazioneOreFase, type PianoOreFase } from "@/lib/personale/hrConfrontoOre";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";

export function HrOreFase({ name, assignments, plan, incompletePlan = false, general = false }: {
  name: string; assignments: readonly AssegnazioneOreFase[]; plan?: PianoOreFase | null; incompletePlan?: boolean; general?: boolean;
}) {
  const t = useT();
  const result = confrontoOreFase(assignments, plan);
  const hours = (n: number | null) => n == null ? t("Da verificare") : `${n.toLocaleString(intlCampo(), { maximumFractionDigits: 6 })} h`;
  return <section aria-label={t("Confronto ore di {fase}", { fase: name })} className="space-y-2 rounded-lg border p-3 text-sm">
    <h4 className="font-medium">{general ? t("Ore generali della commessa") : t("Ore previste ed effettive")}</h4>
    <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      <div><dt className="text-muted-foreground">{t("Ore previste")}</dt><dd className="font-semibold tabular-nums">{incompletePlan ? t("Da verificare") : hours(result.plannedHours)}</dd></div>
      <div><dt className="text-muted-foreground">{t("Ore consuntivate")}</dt><dd className="font-semibold tabular-nums">{hours(result.actualHours)}</dd></div>
      <div><dt className="text-muted-foreground">{t("Scostamento ore")}</dt><dd className="font-semibold tabular-nums">{incompletePlan ? "—" : hours(result.deltaHours)}</dd></div>
    </dl>
    {!incompletePlan && result.overBudget && <p role="status" className="text-amber-900">{t("Le ore registrate superano il previsto: verifica il lavoro residuo della fase.")}</p>}
    {(incompletePlan || result.plannedHours == null) && <p className="text-muted-foreground">{t("Previsione delle ore incompleta: completa il previsionale o le ore assegnate. Il budget mancante non è zero.")}</p>}
    <p className="text-xs text-muted-foreground">{general
      ? t("Ore non attribuite a una fase: restano nel totale della commessa e non vengono ripartite automaticamente.")
      : t("Confronto cumulativo dell’intera fase. Il previsionale di dettaglio assorbe le ore già previste per la stessa persona; le ore generali della commessa non sono distribuite tra le fasi.")}</p>
  </section>;
}
