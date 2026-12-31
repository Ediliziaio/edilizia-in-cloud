import { Link } from "react-router-dom";
import { format, parseISO } from "date-fns";
import { AlertTriangle, ExternalLink } from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { calendarWorkLocation } from "@/lib/calendar/navigation";
import type { CalendarConflictGroup } from "@/lib/calendar/conflicts";
import { dateFnsCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  groups: CalendarConflictGroup[];
  onMap?: (id: string, date: string) => void;
  onAppointment: (id: string) => void;
}
export function CalendarConflictsPanel({
  open,
  onOpenChange,
  groups,
  onAppointment, onMap,
}: Props) {
  const t = useT();
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-md">
        <SheetHeader>
          <SheetTitle className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-orange-700" />
            {t("Assegnazioni da verificare ({n})", { n: groups.length })}
          </SheetTitle>
          <SheetDescription>
            {t("Giorni consecutivi con la stessa sovrapposizione sono raggruppati. Apri gli eventi per verificare date, persone e orari.")}
          </SheetDescription>
          {/* Cosa conta come conflitto (21/10/2026): la parola da sola non diceva niente. */}
          <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-muted-foreground">
            <li>
              <strong className="font-medium text-foreground">{t("Stessa persona o squadra")}</strong>{" "}
              {t("su più lavori o appuntamenti nello stesso giorno, con orari che si accavallano.")}
            </li>
            <li>
              <strong className="font-medium text-foreground">{t("Orari mancanti")}</strong>:{" "}
              {t("due impegni nello stesso giorno senza ora non si possono confrontare. Basta mettere gli orari.")}
            </li>
            <li>
              <strong className="font-medium text-foreground">{t("Fuori squadra")}</strong>:{" "}
              {t("un appuntamento di lavoro (inizio lavori, posa, collaudo…) assegnato a chi non è nella squadra della commessa. È un avviso.")}
            </li>
          </ul>
        </SheetHeader>
        <div className="mt-4 space-y-3">
          {groups.map((group, i) => (
            <article
              key={i}
              className={cn(
                "space-y-2 rounded-lg border p-3",
                group.severity === "warning"
                  ? "border-orange-200 bg-orange-50/50"
                  : "border-destructive/20 bg-destructive/5",
              )}
            >
              <h3 className="text-sm font-semibold">{group.resourceName}</h3>
              <p className="text-xs text-muted-foreground">
                {format(parseISO(group.date), "d MMM", { locale: dateFnsCampo() })}
                {group.to !== group.date &&
                  ` — ${format(parseISO(group.to), "d MMM", { locale: dateFnsCampo() })}`}{" "}
                · {t(group.days === 1 ? "{n} giorno" : "{n} giorni", { n: group.days })}
              </p>
              <p className="text-xs">{group.reason}</p>
              <div className="space-y-1">
                {group.events.map((event, j) =>
                  event.type === "order" ? (
                    <div key={j} className="rounded border bg-background">
                    <Link
                      to={calendarWorkLocation(event.orderId || event.id)}
                      onClick={() => onOpenChange(false)}
                      className="flex items-start justify-between gap-2 rounded bg-background p-2 text-xs text-primary hover:underline"
                    >
                      <span>
                        {event.label}
                        {event.start && (
                          <span className="block text-muted-foreground">
                            {event.start.slice(0, 5)}
                            {event.end && `–${event.end.slice(0, 5)}`}
                          </span>
                        )}
                      </span>
                      <ExternalLink className="h-3 w-3 shrink-0" />
                    </Link>
                    {onMap && <Button type="button" className="min-h-10 w-full" size="sm" variant="ghost"
                      onClick={() => { onOpenChange(false); onMap(event.orderId || event.id, group.date); }}>
                      {t("Cerca alternative sulla mappa")}
                    </Button>}
                    </div>
                  ) : (
                    <Button
                      key={j}
                      variant="ghost"
                      size="sm"
                      className="h-auto w-full justify-between whitespace-normal bg-background px-2 py-2 text-left text-xs text-primary"
                      onClick={() => {
                        onOpenChange(false);
                        onAppointment(event.id);
                      }}
                    >
                      <span>
                        {event.label}
                        {event.start && (
                          <span className="block text-muted-foreground">
                            {event.start.slice(0, 5)}
                            {event.end && `–${event.end.slice(0, 5)}`}
                          </span>
                        )}
                      </span>
                      <ExternalLink className="h-3 w-3 shrink-0" />
                    </Button>
                  ),
                )}
              </div>
            </article>
          ))}
          {!groups.length && (
            <p className="py-6 text-center text-sm text-muted-foreground">
              {t("Nessuna sovrapposizione da verificare nel periodo.")}
            </p>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
