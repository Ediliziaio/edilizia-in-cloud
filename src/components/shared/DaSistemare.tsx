/**
 * «Da sistemare N ▾» nella riga dei numeri (23/12/2026): al posto delle strisce gialle larghe quanto la pagina.
 * Il numero è arancione perché c'è qualcosa da fare; il clic apre l'elenco, la pagina sotto non si sposta.
 */
import type { ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function DaSistemare({ n, etichetta, intro, children }: {
  n: number;
  /** Se manca: «Da sistemare». */
  etichetta?: string;
  /** Una riga in testa all'elenco, piccola. */
  intro?: ReactNode;
  /** Le voci: `li` o paragrafi. */
  children: ReactNode;
}) {
  const t = useT();
  if (n <= 0) return null;
  return (
    <Popover>
      <PopoverTrigger className="voce-avviso flex items-center gap-2 rounded-lg px-1 py-0.5 text-sm transition-colors segno-avviso hover:bg-orange-50/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <span className="text-muted-foreground">{etichetta ?? t("Da sistemare")}{" "}</span>
        <span className="text-lg font-semibold leading-tight tabular-nums tracking-tight text-orange-700 dark:text-orange-300">{n}</span>
        <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
      </PopoverTrigger>
      <PopoverContent align="end" collisionPadding={12} className="w-80 max-w-[calc(100vw-1.5rem)] p-0">
        {intro && <p className="border-b px-3 py-2 text-xs text-muted-foreground">{intro}</p>}
        <ul className="max-h-72 overflow-y-auto py-1">{children}</ul>
      </PopoverContent>
    </Popover>
  );
}
