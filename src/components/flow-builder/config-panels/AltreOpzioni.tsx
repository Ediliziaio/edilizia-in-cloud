import { useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/** I campi che servono di rado: chiusi finché sono vuoti, già aperti se dentro c'è qualcosa di scelto. */
export function AltreOpzioni({ compilate, children }: { compilate: boolean; children: ReactNode }) {
  const t = useT();
  const [aperte, setAperte] = useState(compilate);
  return (
    <div className="border-t pt-1">
      <button type="button" aria-expanded={aperte} onClick={() => setAperte(!aperte)}
        className="flex min-h-10 w-full items-center gap-2 rounded text-left text-sm font-medium text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <ChevronDown aria-hidden="true" className={`h-4 w-4 transition-transform ${aperte ? "" : "-rotate-90"}`} />
        {t("Altre opzioni")}
      </button>
      {aperte && <div className="space-y-4 pb-1 pt-2">{children}</div>}
    </div>
  );
}
