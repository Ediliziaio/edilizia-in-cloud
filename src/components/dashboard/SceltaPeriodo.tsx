/** Il periodo delle dashboard: elenco pronto e calendario nello stesso posto. Vale per tutte (`usePeriodoCruscotti`). */
import { useState } from "react";
import { CalendarDays, Check, ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useIsMobile } from "@/hooks/use-mobile";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { PERIODI, intervalloInParole, usePeriodoCruscotti } from "@/lib/cruscotto/periodoCruscotti";
import { cn } from "@/lib/utils";

export function SceltaPeriodo() {
  const t = useT();
  const isMobile = useIsMobile();
  const { preset, da, a, nome, scegli, scegliGiorni } = usePeriodoCruscotti();
  const [aperto, setAperto] = useState(false);
  // Il primo giorno toccato sul calendario. I numeri si rileggono solo quando c'è anche l'ultimo.
  const [inizio, setInizio] = useState<Date | null>(null);
  const date = intervalloInParole(da, a);
  const apri = (si: boolean) => {
    setAperto(si);
    setInizio(null);
  };

  return (
    <Popover open={aperto} onOpenChange={apri}>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" className="h-8 gap-1.5 px-2.5 text-xs" aria-label={t("Periodo: {nome}, {date}", { nome: t(nome), date })}>
          <CalendarDays aria-hidden="true" className="h-3.5 w-3.5 text-muted-foreground" />
          <span className="font-semibold">{preset === "custom" ? date : t(nome)}</span>
          {preset !== "custom" && <span className="font-normal text-muted-foreground max-lg:hidden">{date}</span>}
          <ChevronDown aria-hidden="true" className="h-3.5 w-3.5 text-muted-foreground" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="flex w-auto p-0">
        <div className="flex w-44 flex-col gap-0.5 p-2">
          {PERIODI.map((p) => (
            <button
              key={p.id}
              type="button"
              aria-pressed={preset === p.id}
              onClick={() => { scegli(p.id); apri(false); }}
              className={cn(
                "flex items-center justify-between rounded-md px-2.5 py-1.5 text-left text-sm hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                preset === p.id && "bg-muted font-semibold",
              )}
            >
              {t(p.nome)}
              {preset === p.id && <Check aria-hidden="true" className="h-3.5 w-3.5" />}
            </button>
          ))}
        </div>
        {/* Dal telefono bastano i periodi pronti. */}
        {!isMobile && (
          <div className="border-l">
            <Calendar
              mode="range"
              selected={inizio ? { from: inizio, to: inizio } : { from: da, to: a }}
              defaultMonth={inizio ?? a}
              disabled={{ after: new Date() }}
              onSelect={(_, giorno) => {
                if (!inizio) { setInizio(giorno); return; }
                scegliGiorni(giorno < inizio ? giorno : inizio, giorno < inizio ? inizio : giorno);
                apri(false);
              }}
            />
            <p className="border-t px-3 py-2 text-xs text-muted-foreground">{inizio ? t("Ora scegli l'ultimo giorno") : t("Oppure scegli il primo giorno sul calendario")}</p>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
