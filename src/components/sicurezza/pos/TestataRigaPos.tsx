import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

/** Testata comune delle righe nel pannello in alto al POS: icona, titolo e una riga di spiegazione. */
export function TestataRigaPos({ icona: Icona, titolo, sotto, daFare }: {
  icona: LucideIcon; titolo: string; sotto?: ReactNode; daFare?: boolean;
}) {
  return (
    <span className="flex min-w-0 flex-1 items-start gap-3">
      <span className={`flex size-8 shrink-0 items-center justify-center rounded-lg ${daFare ? "bg-orange-50 text-orange-800 dark:bg-orange-950/50 dark:text-orange-300" : "bg-muted text-muted-foreground"}`}>
        <Icona className="size-4" aria-hidden />
      </span>
      <span className="min-w-0">
        <span className="block text-sm font-semibold leading-5">{titolo}</span>
        {sotto && <span className="block text-xs font-normal leading-5 text-muted-foreground">{sotto}</span>}
      </span>
    </span>
  );
}
