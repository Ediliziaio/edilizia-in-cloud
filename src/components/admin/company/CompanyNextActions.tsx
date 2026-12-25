import { Lightbulb } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { cosaFareAzienda, type CosaFare, type SituazioneAzienda } from "@/lib/admin/cosaFareAzienda";
import { cn } from "@/lib/utils";

const COLORE: Record<CosaFare["priority"], string> = {
  high: "text-destructive",
  medium: "text-orange-600 dark:text-orange-400",
  low: "text-muted-foreground",
};

/** Cosa fare adesso con l'azienda: una riga, ogni voce porta dove si risolve. */
export function CompanyNextActions({ onNavigateToTab, ...situazione }: SituazioneAzienda & { onNavigateToTab?: (tab: string) => void }) {
  const cose = cosaFareAzienda(situazione);
  if (cose.length === 0) return null;
  return (
    <Card>
      <CardContent className="flex flex-wrap items-center gap-x-5 gap-y-1.5 px-3 py-2 text-sm">
        <h2 className="flex items-center gap-1.5 font-semibold"><Lightbulb className="h-4 w-4 text-orange-600" />Da fare adesso</h2>
        {cose.map(({ icon: Icona, message, priority, tab }) => (
          <span key={message} className="flex items-center gap-1.5">
            <Icona className={cn("h-4 w-4 shrink-0", COLORE[priority])} />
            {onNavigateToTab ? <button type="button" className="text-left underline-offset-4 hover:underline" onClick={() => onNavigateToTab(tab)}>{message}</button> : message}
          </span>
        ))}
      </CardContent>
    </Card>
  );
}
