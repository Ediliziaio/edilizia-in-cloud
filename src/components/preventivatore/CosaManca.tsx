/**
 * «Mancano 2 cose», nel piede: si apre l'elenco e ogni riga porta al passo in cui si completa.
 * Non blocca niente: il preventivo si può mandare anche così, ma lo si sa prima.
 */
import { useState } from "react";
import { ArrowRight, ListChecks } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import type { Mancanza } from "@/lib/preventivatore/mancanze";
import type { PassoPreventivatore } from "./BarraFasi";

interface Props {
  mancanze: Mancanza[];
  passi: PassoPreventivatore[];
  onVai: (passo: string) => void;
}

export function CosaManca({ mancanze, passi, onVai }: Props) {
  const t = useT();
  const [aperto, setAperto] = useState(false);
  if (mancanze.length === 0) return null;
  return (
    <Popover open={aperto} onOpenChange={setAperto}>
      <PopoverTrigger asChild>
        <button type="button" className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-md px-2 text-xs font-medium segno-avviso text-orange-700 hover:bg-orange-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:text-orange-300 dark:hover:bg-orange-500/15">
          <ListChecks className="h-4 w-4" aria-hidden="true" />
          {mancanze.length === 1 ? t("Manca 1 cosa") : t("Mancano {n} cose", { n: mancanze.length })}
        </button>
      </PopoverTrigger>
      <PopoverContent side="top" align="start" className="w-80 p-1.5">
        <p className="px-2 py-1.5 text-xs text-muted-foreground">{t("Da completare prima di inviare")}</p>
        <ul>
          {mancanze.map((m) => {
            const passo = passi.find((p) => p.key === m.passo);
            return (
              <li key={m.passo + m.testo}>
                <button type="button" onClick={() => { setAperto(false); onVai(m.passo); }}
                  className="flex min-h-11 w-full items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium">{t(m.testo, m.valori)}</span>
                    {passo && <span className="block text-xs text-muted-foreground">{passo.breve ?? passo.label}</span>}
                  </span>
                  <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ul>
      </PopoverContent>
    </Popover>
  );
}
