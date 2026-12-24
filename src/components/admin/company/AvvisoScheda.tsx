import type { ReactNode } from "react";
import { AlertTriangle, Info } from "lucide-react";
import { cn } from "@/lib/utils";

const TONI = {
  errore: "border-red-200 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300",
  attenzione: "border-orange-200 bg-orange-50 text-orange-800 dark:border-orange-900 dark:bg-orange-950/40 dark:text-orange-300",
  neutro: "bg-card",
};

/** Riga di avviso della scheda azienda: rossa solo per gli errori, arancio per ciò che va sistemato. */
export function AvvisoScheda({ tono = "neutro", azione, children, className }: {
  tono?: keyof typeof TONI; azione?: ReactNode; children: ReactNode; className?: string;
}) {
  const Icona = tono === "neutro" ? Info : AlertTriangle;
  return (
    <div role={tono === "errore" ? "alert" : "note"} className={cn("flex flex-wrap items-center gap-2 rounded-xl border px-3 py-2 text-sm", TONI[tono], className)}>
      <Icona className="h-4 w-4 shrink-0" aria-hidden="true" />
      <div className="min-w-0 flex-1 basis-60">{children}</div>
      {azione}
    </div>
  );
}
