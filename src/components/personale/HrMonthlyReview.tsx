import { ArrowRight, CalendarCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useHrMonthClosure } from "@/hooks/useHrMonthClosure";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";

export function HrMonthlyReview({ mese, onApri }: { mese: string; onApri: () => void }) {
  const t = useT();
  const { query } = useHrMonthClosure(mese);
  const chiuso = query.data?.stato === "chiuso";
  const stato = query.isError ? t("Stato non disponibile") : query.isPending ? t("Lettura dello stato…")
    : chiuso ? t("Mese HR chiuso") : t("Mese HR aperto");

  return (
    <section aria-label={t("Controllo mensile")} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-xl border bg-white px-3 py-2 sm:px-4">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <CalendarCheck aria-hidden="true" className="h-4 w-4 text-slate-500" />
        <h3 className="text-sm font-semibold">{t("Controllo mensile")}</h3>
        <span aria-live="polite"
          className={cn("rounded px-2 py-0.5 text-xs font-medium", chiuso && !query.isError ? "bg-emerald-50 text-emerald-800" : "bg-slate-100 text-slate-700")}>
          {stato}
        </span>
      </div>
      <Button variant="outline" size="sm" className="min-h-11 gap-2" onClick={onApri}>
        {t("Apri prospetto")}<ArrowRight aria-hidden="true" className="h-4 w-4" />
      </Button>
    </section>
  );
}
