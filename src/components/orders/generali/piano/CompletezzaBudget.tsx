// src/components/orders/generali/piano/CompletezzaBudget.tsx
// Il riquadro «Budget da completare»: cosa manca prima di approvare, una riga per problema e,
// accanto, l'azione che lo risolve. È l'unico posto che lo dice — l'elenco «Cosa manca» sopra
// non ripete le stime e i mesi mancanti (PianoEconomico) —: prima le stesse due frasi
// comparivano due volte, in due barre gialle e di nuovo qui.
import { useState } from "react";
import { AlertTriangle, CalendarDays, ChevronDown, PencilLine, ReceiptText } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useEliminaVoce, useModificaVoce } from "@/hooks/useGeneralePiano";
import { euro } from "./formato";
import { controllaBudget } from "@/lib/orders/generali/budgetCompletezza";
import type { VocePiano } from "@/lib/orders/generali/pianoConti";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function CompletezzaBudget({
  generaleId,
  versioneId,
  voci,
  modificabile,
  onCalendario,
  stimeAperte: stimeAperteAllInizio = false,
  spesoSenzaPrevisto = [],
}: {
  generaleId: string;
  versioneId: string;
  voci: VocePiano[];
  modificabile: boolean;
  /** Apre il calendario rapido (CalendarioPianoDialog). */
  onCalendario?: () => void;
  /** L'elenco delle voci senza stima già aperto (dalla Panoramica, ?stime=1). */
  stimeAperte?: boolean;
  /** Voci di costo senza previsto su cui ci sono già spese registrate. */
  spesoSenzaPrevisto?: { voce: VocePiano; reale: number }[];
}) {
  const t = useT();
  const modifica = useModificaVoce(generaleId, versioneId);
  const elimina = useEliminaVoce(generaleId, versioneId);
  const [stimeAperte, setStimeAperte] = useState(stimeAperteAllInizio);
  const c = controllaBudget(voci);
  const speso = spesoSenzaPrevisto.reduce((s, x) => s + x.reale, 0);
  const usaLoSpeso = () =>
    spesoSenzaPrevisto.forEach(({ voce, reale }) =>
      modifica.mutate(
        { id: voce.id, modifica: { importo: Math.round(reale * 100) / 100 } },
        { onError: (e) => toast.error(e instanceof Error ? e.message : t("Previsto non salvato")) },
      ),
    );
  if (c.completo && spesoSenzaPrevisto.length === 0)
    return (
      <p className="generale-budget-complete text-xs text-emerald-700" role="status">
        {t("Non risultano stime o scadenze mancanti nel budget.")}
      </p>
    );
  const riga = "flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-1.5";
  // Un problema solo (07/12/2026): niente testata più una riga, un avviso unico che comincia
  // col titolo. La testata resta quando i problemi sono due o più.
  const problemi =
    (spesoSenzaPrevisto.length > 0 ? 1 : 0) + (c.calendario.length > 0 ? 1 : 0) + (c.mancanti.length > 0 ? 1 : 0) + c.altri.length;
  const unico = problemi === 1;
  const titolo = c.completo ? t("Budget da controllare") : t("Budget da completare");
  const prefisso = unico ? (
    <>
      <strong id="budget-da-completare" className="font-semibold">{titolo}</strong>
      <span aria-hidden="true"> · </span>
    </>
  ) : null;
  return (
    <section
      aria-labelledby="budget-da-completare"
      className="overflow-hidden rounded-lg border border-orange-300 bg-orange-50 text-[13px] text-orange-950 dark:border-orange-500/40 dark:bg-orange-950/30 dark:text-orange-100"
    >
      {!unico && <header className="flex flex-wrap items-baseline gap-x-2 border-b border-orange-200 px-4 py-2 dark:border-orange-500/30">
        <AlertTriangle className="h-4 w-4 shrink-0 self-center" aria-hidden="true" />
        <h3 id="budget-da-completare" className="font-semibold">{titolo}</h3>
        {!c.completo && <span className="text-xs text-orange-800 dark:text-orange-200/80">{t("L'approvazione si sblocca quando non manca niente.")}</span>}
      </header>}
      <ul className="divide-y divide-orange-200 dark:divide-orange-500/30">
        {spesoSenzaPrevisto.length > 0 && (
          <li className={riga}>
            <ReceiptText className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="min-w-0 flex-1">
              {prefisso}
              <span className="font-medium">
                {spesoSenzaPrevisto.length === 1
                  ? t("1 voce ha già spese per {importo}", { importo: euro(speso) })
                  : t("{n} voci hanno già spese per {importo}", { n: spesoSenzaPrevisto.length, importo: euro(speso) })}
              </span>{" "}
              <span dir="auto">{t("ma nessun previsto: {elenco}", { elenco: spesoSenzaPrevisto.slice(0, 3).map((x) => x.voce.descrizione).join(", ") })}</span>
              {spesoSenzaPrevisto.length > 3 ? "…" : "."}
            </span>
            {modificabile && (
              <Button variant="brand" size="sm" className="h-8" disabled={modifica.isPending} onClick={usaLoSpeso}>
                {t("Usa lo speso come previsto")}
              </Button>
            )}
          </li>
        )}
        {c.calendario.length > 0 && (
          <li className={riga}>
            <CalendarDays className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="min-w-0 flex-1">
              {prefisso}
              <span className="font-medium">{c.calendario.length === 1 ? t("1 voce") : t("{n} voci", { n: c.calendario.length })}</span>{" "}
              {c.calendario.length === 1
                ? t("con un importo non ha il mese: non entrano nella cassa né nel capitale impegnato.")
                : t("con un importo non hanno il mese: non entrano nella cassa né nel capitale impegnato.")}
            </span>
            {modificabile && onCalendario && (
              <Button variant="brand" size="sm" className="h-8" onClick={onCalendario}>
                <CalendarDays className="mr-1.5 h-3.5 w-3.5" /> {t("Metti i mesi")}
              </Button>
            )}
          </li>
        )}
        {c.mancanti.length > 0 && (
          <li>
            <div className={riga}>
              <PencilLine className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="min-w-0 flex-1">
                {prefisso}
                <span className="font-medium">{c.mancanti.length === 1 ? t("1 voce") : t("{n} voci", { n: c.mancanti.length })}</span>{" "}
                {c.mancanti.length === 1
                  ? t("non ha ancora una stima: scrivi il previsto, oppure togli quelle che non servono.")
                  : t("non hanno ancora una stima: scrivi il previsto, oppure togli quelle che non servono.")}
              </span>
              <Button
                size="sm"
                variant="outline"
                className="h-8 border-orange-300 bg-transparent hover:bg-orange-100 dark:border-orange-500/40"
                aria-expanded={stimeAperte}
                aria-controls="voci-senza-stima"
                onClick={() => setStimeAperte((x) => !x)}
              >
                {stimeAperte ? t("Nascondi") : t("Vedi le voci")}
                <ChevronDown className={cn("ml-1 h-3.5 w-3.5 transition-transform", stimeAperte && "rotate-180")} aria-hidden="true" />
              </Button>
            </div>
            {stimeAperte && (
              <div id="voci-senza-stima" className="border-t border-orange-200 px-4 pb-2 pt-1 dark:border-orange-500/30">
                <p className="py-1 text-xs">{t("Il previsto si scrive nella tabella, nel gruppo della voce. Una voce che per questa operazione non serve si toglie dal piano.")}</p>
                <ul className="grid gap-x-6 sm:grid-cols-2">
                  {c.mancanti.map((v) => (
                    <li key={v.descrizione + v.id} className="flex items-center justify-between gap-2 border-t border-orange-200/70 py-1 dark:border-orange-500/20">
                      <span className="min-w-0 truncate" dir="auto" title={v.descrizione}>{v.descrizione}</span>
                      {modificabile && (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-7 shrink-0 px-2 text-xs hover:bg-orange-100"
                          disabled={elimina.isPending}
                          onClick={() =>
                            elimina.mutate(v.id, {
                              onError: (e) => toast.error(e instanceof Error ? e.message : t("Voce non tolta")),
                            })
                          }
                        >
                          {t("Non serve, togli")}
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </li>
        )}
        {c.altri.map((p) => (
          <li key={p} className={riga}>
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="min-w-0 flex-1">{prefisso}{p}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
