import { useState } from "react";
import { Calendar as IconaCalendario, ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { cn } from "@/lib/utils";
import { dateFnsCampo, useT } from "@/lib/campo/lingua/LinguaCampo";

/** «Oggi», avanti e indietro, data: gli stessi comandi nello stesso posto in tutti i calendari. */
export function ComandiPeriodo({ giorno, etichetta, oggi, onOggi, onIndietro, onAvanti, onGiorno }: {
  giorno: Date;
  /** Il periodo in parole: «21 – 27 dic 2026». */
  etichetta: string;
  /** Oggi è già in vista: il pulsante lo dice. */
  oggi: boolean;
  onOggi: () => void;
  onIndietro: () => void;
  onAvanti: () => void;
  onGiorno: (giorno: Date) => void;
}) {
  const t = useT();
  const [aperto, setAperto] = useState(false);
  return (
    <>
      <Button type="button" variant="outline" size="sm" className={cn(BOTTONE_SECONDARIO, "shrink-0 max-sm:h-11")} onClick={onOggi} aria-pressed={oggi}>{t("Oggi")}</Button>
      <div className="flex h-8 shrink-0 items-center rounded-md border max-sm:h-11">
        <Button type="button" variant="ghost" size="icon" className="h-full w-8 max-sm:w-10 rounded-r-none" onClick={onIndietro} aria-label={t("Periodo precedente")}>
          <ChevronLeft className="h-3.5 w-3.5" />
        </Button>
        <div className="h-5 w-px bg-border" />
        <Button type="button" variant="ghost" size="icon" className="h-full w-8 max-sm:w-10 rounded-l-none" onClick={onAvanti} aria-label={t("Periodo successivo")}>
          <ChevronRight className="h-3.5 w-3.5" />
        </Button>
      </div>
      <Popover open={aperto} onOpenChange={setAperto}>
        <PopoverTrigger asChild>
          <button
            type="button"
            title={t("Apri selezione data")}
            className="flex h-8 min-w-0 items-center gap-1.5 rounded-md px-2 text-sm font-semibold transition-colors hover:bg-muted/50 hover:text-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-orange-500 max-sm:h-9 max-sm:flex-1 max-sm:px-1"
          >
            <IconaCalendario className="h-3.5 w-3.5 shrink-0 opacity-60 max-sm:hidden" aria-hidden="true" />
            <span className="truncate first-letter:uppercase" aria-live="polite">{etichetta}</span>
          </button>
        </PopoverTrigger>
        <PopoverContent className="w-auto p-0" align="start">
          <Calendar mode="single" selected={giorno} defaultMonth={giorno} locale={dateFnsCampo()} className="pointer-events-auto p-3"
            onSelect={(d) => { if (d) { onGiorno(d); setAperto(false); } }} />
        </PopoverContent>
      </Popover>
    </>
  );
}
