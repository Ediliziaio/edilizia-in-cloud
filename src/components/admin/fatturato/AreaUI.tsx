/** Un elenco vuoto nelle pagine del superadmin: cosa manca e cosa fare, non solo «nessun dato». */
import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

export function StatoVuoto({ icona: Icona, titolo, testo, azione }: { icona: LucideIcon; titolo: string; testo?: string; azione?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 px-4 py-10 text-center">
      <Icona className="h-9 w-9 text-muted-foreground/40" aria-hidden="true" />
      <p className="text-sm font-medium">{titolo}</p>
      {testo && <p className="max-w-md text-sm text-muted-foreground">{testo}</p>}
      {azione}
    </div>
  );
}
