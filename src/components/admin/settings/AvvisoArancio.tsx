/** Un avviso che resta scritto in pagina: riquadro arancione basso, con il titolo e una riga di spiegazione. */
import type { ReactNode } from "react";
import { TriangleAlert, type LucideIcon } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";

export function AvvisoArancio({ titolo, icona: Icona = TriangleAlert, children }: { titolo?: ReactNode; icona?: LucideIcon; children: ReactNode }) {
  return (
    <Alert className="border-orange-200 bg-orange-50 p-3 text-orange-800 dark:border-orange-900 dark:bg-orange-950/30 dark:text-orange-200 [&>svg]:left-3 [&>svg]:top-3 [&>svg]:text-orange-600">
      <Icona aria-hidden="true" className="h-4 w-4" />
      {titolo && <AlertTitle className="text-sm leading-snug">{titolo}</AlertTitle>}
      <AlertDescription className="text-xs">{children}</AlertDescription>
    </Alert>
  );
}
