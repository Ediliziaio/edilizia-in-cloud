import type { SurveyDetail } from "@/lib/api/surveys";
import { orderedSurveyElements } from "@/lib/surveys/elementWorkflow";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/** «Elemento 2 di 4 · 2 da completare»: a che punto è il giro, senza uscire dalla scheda. */
export function AvanzamentoElementi({ detail, elementId }: { detail: SurveyDetail; elementId: string }) {
  const t = useT();
  const elementi = orderedSurveyElements(detail);
  const qui = elementi.findIndex((e) => e.id === elementId);
  if (elementi.length < 2 || qui < 0) return null;
  const mancano = elementi.filter((e) => !e.is_complete).length;
  return (
    <div className="space-y-1.5">
      <p className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
        <span className="font-medium text-foreground">{t("Elemento {n} di {totale}", { n: qui + 1, totale: elementi.length })}</span>
        <span>{mancano ? t("{n} da completare", { n: mancano }) : t("Tutti completi")}</span>
      </p>
      <div aria-hidden="true" className="flex gap-1">
        {elementi.map((e, i) => (
          <span key={e.id} className={cn("h-1.5 min-w-0 flex-1 rounded-full", e.is_complete ? "bg-emerald-500" : "bg-muted-foreground/25", i === qui && "ring-2 ring-primary ring-offset-1 ring-offset-background")} />
        ))}
      </div>
    </div>
  );
}
