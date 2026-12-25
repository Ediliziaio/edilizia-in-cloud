import { confrontoOreFase, type AssegnazioneOreFase, type PianoOreFase } from "@/lib/personale/hrConfrontoOre";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";

export function HrOreFase({ name, assignments, plan, incompletePlan = false, general = false }: {
  name: string; assignments: readonly AssegnazioneOreFase[]; plan?: PianoOreFase | null; incompletePlan?: boolean; general?: boolean;
}) {
  const t = useT();
  const result = confrontoOreFase(assignments, plan);
  const hours = (n: number | null) => n == null ? t("Da verificare") : `${n.toLocaleString(intlCampo(), { maximumFractionDigits: 6 })} h`;
  // Le ore generali sono una riga di servizio sotto la tabella: tre numeri, la spiegazione al passaggio del mouse.
  if (general) return <section aria-label={t("Confronto ore di {fase}", { fase: name })} className="flex flex-wrap items-baseline gap-x-5 gap-y-1 rounded-lg border px-3 py-2 text-xs"
    title={t("Ore non attribuite a una fase: restano nel totale della commessa e non vengono ripartite automaticamente.")}>
    <h4 className="text-[13px] font-medium">{t("Ore generali della commessa")}</h4>
    <dl className="contents">
      <div className="flex gap-1.5"><dt className="text-muted-foreground">{t("Ore previste")}</dt><dd className="font-semibold tabular-nums">{incompletePlan ? t("Da verificare") : hours(result.plannedHours)}</dd></div>
      <div className="flex gap-1.5"><dt className="text-muted-foreground">{t("Ore consuntivate")}</dt><dd className="font-semibold tabular-nums">{hours(result.actualHours)}</dd></div>
      <div className="flex gap-1.5"><dt className="text-muted-foreground">{t("Scostamento ore")}</dt><dd className="font-semibold tabular-nums">{incompletePlan ? "—" : hours(result.deltaHours)}</dd></div>
    </dl>
    {!incompletePlan && result.overBudget && <p role="status" className="font-medium text-orange-800 dark:text-orange-300">{t("Le ore registrate superano il previsto: verifica il lavoro residuo della fase.")}</p>}
    {(incompletePlan || result.plannedHours == null) && <p className="text-muted-foreground">{t("Previsione delle ore incompleta: completa il previsionale o le ore assegnate. Il budget mancante non è zero.")}</p>}
    <p className="sr-only">{t("Ore non attribuite a una fase: restano nel totale della commessa e non vengono ripartite automaticamente.")}</p>
  </section>;
  return <section aria-label={t("Confronto ore di {fase}", { fase: name })} className="space-y-1.5 rounded-xl border px-3 py-2">
    <h4 className="text-[13px] font-semibold">{t("Ore previste ed effettive")}</h4>
    <dl className="flex flex-wrap gap-x-6 gap-y-2">
      <div><dt className="text-xs text-muted-foreground">{t("Ore previste")}</dt><dd className="text-sm font-semibold tabular-nums text-primary">{incompletePlan ? t("Da verificare") : hours(result.plannedHours)}</dd></div>
      <div><dt className="text-xs text-muted-foreground">{t("Ore consuntivate")}</dt><dd className="text-sm font-semibold tabular-nums text-primary">{hours(result.actualHours)}</dd></div>
      <div><dt className="text-xs text-muted-foreground">{t("Scostamento ore")}</dt><dd className="text-sm font-semibold tabular-nums text-primary">{incompletePlan ? "—" : hours(result.deltaHours)}</dd></div>
    </dl>
    {!incompletePlan && result.overBudget && <p role="status" className="text-xs font-medium text-orange-800 dark:text-orange-300">{t("Le ore registrate superano il previsto: verifica il lavoro residuo della fase.")}</p>}
    {(incompletePlan || result.plannedHours == null) && <p className="text-xs text-muted-foreground">{t("Previsione delle ore incompleta: completa il previsionale o le ore assegnate. Il budget mancante non è zero.")}</p>}
    <p className="text-xs text-muted-foreground">{t("Confronto cumulativo dell’intera fase. Il previsionale di dettaglio assorbe le ore già previste per la stessa persona; le ore generali della commessa non sono distribuite tra le fasi.")}</p>
  </section>;
}
