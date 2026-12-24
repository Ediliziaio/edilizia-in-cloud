/**
 * L'elenco vuoto e l'attesa delle schede di Commesse → Rapportini, uguali in tutte (24/12/2026): prima ogni scheda
 * aveva il suo riquadro — tratteggiato, grigio, bianco con l'icona da 64px — e passando dall'una all'altra cambiava tutto.
 */
import type { ElementType, ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function DocumentiVuoti({ icona: Icona, children, mesePrima, tuttiIPeriodi }: {
  icona: ElementType;
  /** Cosa manca, in una frase. */
  children: ReactNode;
  mesePrima?: { etichetta: string; vai: () => void } | null;
  tuttiIPeriodi?: (() => void) | null;
}) {
  const t = useT();
  return (
    <div className="rounded-xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
      <Icona className="mx-auto h-8 w-8 text-slate-300" aria-hidden="true" />
      <p role="status" className="mt-2 text-sm font-medium text-slate-700">{children}</p>
      {(mesePrima || tuttiIPeriodi) && (
        <div className="mt-3 flex flex-wrap justify-center gap-2">
          {mesePrima && <Button variant="outline" size="sm" onClick={mesePrima.vai}>{mesePrima.etichetta}</Button>}
          {tuttiIPeriodi && <Button variant="outline" size="sm" onClick={tuttiIPeriodi}>{t("Tutti i periodi")}</Button>}
        </div>
      )}
    </div>
  );
}

/** Mentre arriva il codice della scheda: numeri, filtri ed elenco già alla loro altezza, così non salta niente. */
export function AttesaDocumenti() {
  return (
    <div className="space-y-3">
      <Skeleton className="h-[52px] w-full rounded-xl" />
      <Skeleton className="h-[54px] w-full rounded-xl" />
      <Skeleton className="h-64 w-full rounded-xl" />
    </div>
  );
}
