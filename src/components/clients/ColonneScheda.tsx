/**
 * Il corpo delle schede cliente, committente e contatto.
 * Da computer l'anagrafica è sempre in vista a sinistra; a destra le sezioni col loro nome; in mezzo
 * il diario, quando c'è posto (dai 1400 px), altrimenti è la prima delle sezioni accanto.
 * La colonna destra si chiude a ogni larghezza da computer (28/12/2026): resta una striscia di icone e il diario
 * prende tutto il posto. Sotto i 1400 px il diario non si smonta, così quello che si sta scrivendo resta.
 * Da telefono e tablet: le sezioni, anagrafica compresa, e sotto il diario.
 */
import type { ReactNode } from "react";
import { PannelloLateraleScheda, StrisciaSezioni, SEZIONE_ANAGRAFICA, type SezioneLaterale } from "@/components/clients/PannelloLateraleScheda";
import { useSchermoStretto } from "@/hooks/useSchermoStretto";
import { useSottoLarghezza } from "@/hooks/useSottoLarghezza";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const SEZIONE_DIARIO = "diario";

export function ColonneScheda({
  id, sezioni, attiva, onCambia, aperto, onAperto, anagrafica, diario, className, children,
}: {
  id?: string;
  /** Senza l'anagrafica: la mette qui dove non ha la sua colonna. */
  sezioni: SezioneLaterale[];
  attiva: string;
  onCambia: (key: string) => void;
  /** La colonna destra: chiusa resta una striscia di icone e il diario si allarga. */
  aperto: boolean;
  onAperto: (aperto: boolean) => void;
  anagrafica: ReactNode;
  diario: ReactNode;
  /** L'altezza da computer: ogni colonna scorre dentro di sé. */
  className?: string;
  children: ReactNode;
}) {
  const t = useT();
  const stretto = useSchermoStretto();
  const senzaTerza = useSottoLarghezza(1400);
  const diarioNelPannello = !stretto && senzaTerza;
  const chiusa = !stretto && !aperto;

  const elenco: SezioneLaterale[] = [...sezioni];
  if (stretto) elenco.splice(1, 0, { key: SEZIONE_ANAGRAFICA, label: "Anagrafica" });
  if (diarioNelPannello) elenco.splice(1, 0, { key: SEZIONE_DIARIO, label: "Diario" });
  // Una sezione che a questa larghezza ha la sua colonna non può restare quella scelta.
  const scelta = elenco.some((s) => s.key === attiva) ? attiva : elenco[0].key;

  return (
    <div className={cn("flex min-w-0 flex-col gap-3 lg:flex-row", className)}>
      {!stretto && (
        <aside aria-label={t("Anagrafica")} className="flex w-72 shrink-0 flex-col overflow-hidden rounded-xl border bg-card 2xl:w-80">
          <h3 className="shrink-0 border-b px-3 py-2 text-sm font-semibold">{t("Anagrafica")}</h3>
          <div className="barra-sempre-visibile min-h-0 flex-1 space-y-3 overflow-y-auto p-2">{anagrafica}</div>
        </aside>
      )}
      {!diarioNelPannello && (
        <div className="order-2 flex min-h-[22rem] min-w-0 flex-1 flex-col overflow-hidden rounded-xl border bg-card lg:order-none lg:min-h-0">{diario}</div>
      )}
      {(!chiusa || diarioNelPannello) && (
      <PannelloLateraleScheda
        onChiudi={stretto ? undefined : () => onAperto(false)}
        senzaMenu={chiusa}
        id={id}
        sezioni={elenco}
        attiva={chiusa ? SEZIONE_DIARIO : scelta}
        onCambia={onCambia}
        largo={diarioNelPannello}
        fissa={stretto ? { key: SEZIONE_ANAGRAFICA, contenuto: anagrafica } : diarioNelPannello ? { key: SEZIONE_DIARIO, contenuto: diario, pieno: true } : undefined}
      >
        {children}
      </PannelloLateraleScheda>
      )}
      {chiusa && (
        <StrisciaSezioni sezioni={sezioni} onApri={() => onAperto(true)} onScegli={(k) => { onCambia(k); onAperto(true); }} />
      )}
    </div>
  );
}
