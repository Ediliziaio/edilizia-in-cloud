/**
 * La colonna destra delle schede cliente e committente: le sezioni col loro nome e il numero,
 * sempre in vista, e sotto la sezione scelta.
 * Da telefono e tablet è lo stesso pannello, a tutta larghezza sopra il diario.
 * Il contenuto lo decide la pagina; qui ci sono solo la forma e la scelta.
 */
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export interface SezioneLaterale {
  key: string;
  label: string;
  /** Il nome breve scritto sul pulsante; quello intero resta per chi legge lo schermo. */
  corto?: string;
  /** Il numero accanto al nome; senza, solo il nome. */
  conteggio?: number;
}

/** La sezione dell'anagrafica, uguale nelle due schede. */
export const SEZIONE_ANAGRAFICA = "anagrafica";

export function PannelloLateraleScheda({
  id,
  sezioni,
  attiva,
  onCambia,
  largo,
  fissa,
  children,
}: {
  id?: string;
  sezioni: SezioneLaterale[];
  attiva: string;
  onCambia: (key: string) => void;
  /** Prende tutto lo spazio che resta, invece della larghezza di una colonna. */
  largo?: boolean;
  /** Una sezione che resta montata anche quando se ne guarda un'altra: quello che si sta scrivendo non si perde. */
  fissa?: { key: string; contenuto: ReactNode; /** Riempie il pannello e scorre da sé. */ pieno?: boolean };
  /** Il contenuto della sezione attiva, quando non è quella fissa. */
  children: ReactNode;
}) {
  const t = useT();
  const sezione = sezioni.find((s) => s.key === attiva);
  const suFissa = !!fissa && attiva === fissa.key;
  return (
    <section
      id={id}
      aria-label={sezione ? t(sezione.label) : t("Pannello")}
      className={cn("flex min-w-0 scroll-mt-16 flex-col overflow-hidden rounded-xl border bg-card lg:min-h-0", largo ? "lg:flex-1" : "lg:w-[25rem] lg:shrink-0 2xl:w-[32rem]")}
    >
      <h3 className="sr-only">{sezione ? t(sezione.label) : t("Pannello")}</h3>
      {/* Da telefono una riga sola che scorre; da computer vanno a capo, così si leggono tutte. */}
      <div className="flex shrink-0 gap-1 overflow-x-auto border-b p-1.5 scrollbar-hide lg:flex-wrap lg:overflow-visible">
        {sezioni.map((s) => {
          const accesa = attiva === s.key;
          return (
            <button
              key={s.key}
              type="button"
              aria-pressed={accesa}
              aria-label={t(s.label)}
              onClick={() => onCambia(s.key)}
              className={cn(
                "inline-flex h-9 shrink-0 items-center gap-1 rounded-lg px-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:h-7",
                accesa ? "bg-orange-50 text-orange-800 dark:bg-orange-500/15 dark:text-orange-300" : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              {t(s.corto ?? s.label)}
              {!!s.conteggio && <span className="tabular-nums opacity-70">{s.conteggio}</span>}
            </button>
          );
        })}
      </div>
      {fissa && (
        <div className={cn(!suFissa && "hidden", suFissa && (fissa.pieno ? "flex min-h-0 flex-1 flex-col" : "space-y-3 p-2 lg:min-h-0 lg:flex-1 lg:overflow-y-auto"))}>{fissa.contenuto}</div>
      )}
      {!suFissa && <div className="p-2 [&_[role=tabpanel]]:mt-0 lg:min-h-0 lg:flex-1 lg:overflow-y-auto">{children}</div>}
    </section>
  );
}
