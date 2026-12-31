/** «Come si arriva a questo numero?»: formula, origine, periodo ed esclusioni di un KPI, a un clic. */
import { CircleHelp } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { DIZIONARIO_KPI } from "@/lib/agenzia/kpi";

export function SpiegaKpi({ voce, children }: { voce: keyof typeof DIZIONARIO_KPI; children: React.ReactNode }) {
  const v = DIZIONARIO_KPI[voce];
  return (
    <span className="inline-flex max-w-full items-center gap-1 whitespace-normal">
      {children}
      <Popover>
        <PopoverTrigger asChild>
          <button type="button" aria-label={`Come si calcola: ${v.nome}`} className="inline-flex size-5 shrink-0 items-center justify-center rounded-full opacity-70 hover:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300">
            <CircleHelp aria-hidden="true" className="size-3.5" />
          </button>
        </PopoverTrigger>
        <PopoverContent className="w-80 max-w-[calc(100vw-1rem)] text-xs" align="start">
          <p className="text-sm font-semibold">{v.nome}</p>
          <dl className="mt-2 space-y-1.5">
            <div><dt className="text-muted-foreground">Come si calcola</dt><dd>{v.formula}</dd></div>
            <div><dt className="text-muted-foreground">Da dove viene</dt><dd>{v.origine}</dd></div>
            <div><dt className="text-muted-foreground">Quale data conta</dt><dd>{v.periodo}</dd></div>
            <div><dt className="text-muted-foreground">Cosa resta fuori</dt><dd>{v.esclusioni}</dd></div>
          </dl>
        </PopoverContent>
      </Popover>
    </span>
  );
}
