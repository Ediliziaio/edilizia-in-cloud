import { AlertTriangle, CheckCircle2, Ruler } from "lucide-react";
import type { SurveyDetail } from "@/lib/api/surveys";
import { dateSurvey } from "@/lib/surveys/report";
import { misureImprobabili } from "@/lib/surveys/misureImprobabili";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/** Provvisorie o definitive, chi e quando, quanti elementi mancano: la prima cosa da sapere prima di usare le misure. */
export function StatoMisure({ detail, incaricati, onRevisione }: { detail: SurveyDetail; incaricati?: string[]; onRevisione?: () => void }) {
  const t = useT();
  const { survey, elements } = detail;
  const definitive = survey.ruolo_misure ? survey.ruolo_misure === "definitivo" : (survey as { tipo?: string | null }).tipo !== "commerciale";
  const inCorso = ["draft", "in_progress"].includes(survey.status);
  const mancano = elements.filter((e) => !e.is_complete).length;
  const strane = elements.reduce((n, e) => n + misureImprobabili(detail.template.schema.element_types.find((x) => x.key === e.element_type), e.values ?? {}).length, 0);
  const ultima = elements.map((e) => e.updated_at).filter(Boolean).sort().at(-1);
  // «Luca Marchetti · Tecnico»: qui basta il nome.
  const nomi = (incaricati ?? []).map((a) => a.split(" · ")[0]).join(", ");
  return (
    <section aria-label={t("Stato delle misure")} className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-xl border bg-card px-4 py-3 text-sm">
      <span className="inline-flex items-center gap-2 font-semibold">
        <Ruler className="h-4 w-4 text-muted-foreground" />
        {definitive ? t("Misure definitive") : t("Misure provvisorie")}
      </span>
      <span dir="auto" className="text-muted-foreground">
        {!definitive ? `${t("Vanno bene per l'offerta, non per ordinare")} · ` : ""}
        {[
          nomi && t("Incaricato: {nome}", { nome: nomi }),
          survey.completed_at && !inCorso
            ? t("Consegnate il {data}", { data: dateSurvey(survey.completed_at, true) })
            : ultima && t("Ultima modifica: {data}", { data: dateSurvey(ultima, true) }),
        ].filter(Boolean).join(" · ")}
      </span>
      {elements.length > 0 && (
        <span className={`inline-flex items-center gap-1.5 font-medium ${mancano ? "text-orange-800 dark:text-orange-300" : "text-emerald-700 dark:text-emerald-300"}`}>
          {mancano ? <AlertTriangle className="h-4 w-4" /> : <CheckCircle2 className="h-4 w-4" />}
          {mancano ? t("{n} elementi su {totale} da completare", { n: mancano, totale: elements.length }) : t("Tutti completi")}
        </span>
      )}
      {strane > 0 && <span className="font-medium text-orange-800 dark:text-orange-300">{t(strane === 1 ? "{n} misura da ricontrollare" : "{n} misure da ricontrollare", { n: strane })}</span>}
      {onRevisione && <button type="button" onClick={onRevisione} className="min-h-9 font-medium text-primary underline-offset-4 hover:underline sm:ms-auto">{t("Vai alla revisione")}</button>}
    </section>
  );
}
