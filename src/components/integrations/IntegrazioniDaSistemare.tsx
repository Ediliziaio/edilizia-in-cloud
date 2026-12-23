/**
 * «Da sistemare»: in cima alla pagina Integrazioni, tutto quello che non
 * funziona, una riga per problema con il pulsante che lo risolve.
 *
 * Prima i problemi erano sparsi in cinque pannelli (calendari, caselle,
 * domini, banca, schede) e per trovarli bisognava scorrere tutta la pagina
 * (05/10/2026). Senza problemi il riquadro non c'è.
 *
 * Sul telefono righe sottili e solo i primi due problemi, con «Vedi tutti»: sei righe riempivano lo schermo prima
 * ancora delle schede (22/12/2026). Il messaggio intero si legge aprendo l'elenco.
 */
import { useState } from "react";
import { AlertTriangle, ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { renderLogo, type IntegrationItem } from "./IntegrationsCatalog";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/** Quanti problemi si vedono sul telefono prima di «Vedi tutti». */
const VISIBILI_TELEFONO = 2;

export type VoceDaSistemare = {
  id: string;
  Logo: IntegrationItem["Logo"];
  /** Di cosa si parla: «Caselle email», «Qonto», «Facebook e Instagram». */
  titolo: string;
  /** Cosa succede e cosa comporta, in una frase. */
  messaggio: string;
  /** Il pulsante: «Ricollega», «Vedi», «Risolvi». */
  azione: string;
  onAzione: () => void;
};

export function IntegrazioniDaSistemare({
  voci,
  conAzioni = true,
}: {
  voci: VoceDaSistemare[];
  /** Senza permesso di modifica le righe si leggono ma non hanno pulsanti. */
  conAzioni?: boolean;
}) {
  const t = useT();
  const [tutte, setTutte] = useState(false);
  const nascoste = voci.length - VISIBILI_TELEFONO;
  if (voci.length === 0) return null;
  return (
    <section
      aria-labelledby="da-sistemare-titolo"
      className="overflow-hidden rounded-xl border border-amber-200 bg-amber-50/50 dark:border-amber-900/60 dark:bg-amber-950/15"
    >
      {/* div, non header: sul telefono una regola generale dà agli header il doppio dell'altezza. */}
      <div className="flex items-center gap-2 border-b border-amber-200/80 px-4 py-2.5 max-sm:px-3 max-sm:py-1.5 dark:border-amber-900/60">
        <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400" aria-hidden="true" />
        <h2 id="da-sistemare-titolo" className="text-sm font-semibold">{t("Da sistemare")}</h2>
        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium tabular-nums text-amber-800 dark:bg-amber-900/50 dark:text-amber-200">
          {voci.length}
        </span>
      </div>
      <ul className="divide-y divide-amber-200/70 dark:divide-amber-900/50">
        {voci.map((v, i) => (
          <li key={v.id} className={cn("flex items-center gap-3 px-4 py-2.5 max-sm:gap-2 max-sm:px-3 max-sm:py-1.5", !tutte && i >= VISIBILI_TELEFONO && "max-sm:hidden")}>
            {renderLogo(v.Logo, "h-8 w-8 shadow-none max-sm:h-7 max-sm:w-7", "h-5 w-5 max-sm:h-4 max-sm:w-4")}
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium leading-snug">{v.titolo}</p>
              <p className={cn("text-xs text-muted-foreground", !tutte && nascoste > 0 && "max-sm:line-clamp-1")}>{v.messaggio}</p>
            </div>
            {conAzioni && (
              <Button size="sm" variant="outline" className="h-8 shrink-0 bg-background max-sm:h-7 max-sm:px-2.5 max-sm:text-xs" onClick={v.onAzione}>
                {v.azione}
              </Button>
            )}
          </li>
        ))}
      </ul>
      {nascoste > 0 && (
        <button
          type="button"
          aria-expanded={tutte}
          onClick={() => setTutte((v) => !v)}
          className="flex w-full items-center justify-center gap-1 border-t border-amber-200/70 py-2 text-xs font-medium text-amber-800 sm:hidden dark:border-amber-900/50 dark:text-amber-200"
        >
          {tutte ? "Mostra meno" : `Vedi tutti (${voci.length})`}
          <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", tutte && "rotate-180")} aria-hidden="true" />
        </button>
      )}
    </section>
  );
}
