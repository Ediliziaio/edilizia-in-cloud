/**
 * La data del documento, scelta al momento dell'emissione (01/12/2026).
 *
 * Una bozza senza numero prendeva sempre la data di oggi: chi il 1º dicembre
 * deve emettere le fatture di fine novembre non aveva modo di datarle 30/11.
 * Qui la data si sceglie, e il numero resta quello che il server assegna in
 * quel momento. Il server rifiuta comunque le date nel futuro e quelle
 * incoerenti col progressivo.
 *
 * L'invio allo SDI è un passaggio a parte: per una fattura immediata si ha
 * tempo 12 giorni dalla data del documento, e il promemoria lo dice.
 */
import { useMemo } from "react";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { CalendarIcon } from "lucide-react";
import { format, parseISO, differenceInCalendarDays } from "date-fns";
import { dateFnsCampo, useT } from "@/lib/campo/lingua/LinguaCampo";

/** Giorni entro cui una fattura immediata va trasmessa allo SDI. */
export const GIORNI_INVIO_SDI = 12;

export const oggiIso = () => format(new Date(), "yyyy-MM-dd");

/** I giorni che restano per mandarla allo SDI; negativo = termine passato. */
export function giorniPerInviare(dataIso: string, oggi = oggiIso()): number {
  return GIORNI_INVIO_SDI - differenceInCalendarDays(parseISO(oggi), parseISO(dataIso));
}

/** Traduce: `t` di useT(). */
type Traduttore = (testo: string, valori?: Readonly<Record<string, string | number>>) => string;

/**
 * I giorni che restano, in parole. Oltre il termine lo dice e basta: la
 * fattura si manda lo stesso, col suo numero e la sua data, e quel che segue
 * non lo decide il gestionale.
 */
export function testoGiorniSdi(restano: number, t: Traduttore): string {
  if (restano < 0) return t("I 12 giorni per mandarla allo SDI sono passati da {n}: si può inviare lo stesso.", { n: restano === -1 ? t("un giorno") : t("{n} giorni", { n: -restano }) });
  if (restano === 0) return t("Oggi è l'ultimo dei 12 giorni per mandarla allo SDI.");
  if (restano === 1) return t("Resta un giorno per mandarla allo SDI: l'invio è un passaggio a parte.");
  return t("Restano {n} giorni per mandarla allo SDI: l'invio è un passaggio a parte.", { n: restano });
}

interface Props {
  /** «yyyy-MM-dd». */
  valore: string;
  onChange: (data: string) => void;
  disabled?: boolean;
}

export function ScegliDataEmissione({ valore, onChange, disabled }: Props) {
  const t = useT();
  const restano = useMemo(() => giorniPerInviare(valore), [valore]);

  return (
    <div className="rounded-md border bg-muted/40 p-2.5 text-left">
      <div className="flex flex-wrap items-center gap-2">
        <Label className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
          {t("Data del documento")}
        </Label>
        <Popover>
          <PopoverTrigger asChild>
            <Button variant="outline" size="sm" className="h-8 gap-1.5 text-xs font-normal" disabled={disabled} data-testid="data-emissione-scelta">
              <CalendarIcon className="h-3.5 w-3.5 shrink-0" />
              {format(parseISO(valore), "dd/MM/yyyy", { locale: dateFnsCampo() })}
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-auto p-0" align="start">
            <Calendar
              mode="single"
              selected={parseISO(valore)}
              onSelect={(d) => d && onChange(format(d, "yyyy-MM-dd"))}
              disabled={{ after: new Date() }}
              autoFocus
              className="pointer-events-auto p-3"
            />
          </PopoverContent>
        </Popover>
      </div>
      <p className="mt-1.5 text-[11px] leading-snug text-muted-foreground">
        {testoGiorniSdi(restano, t)}
      </p>
    </div>
  );
}
