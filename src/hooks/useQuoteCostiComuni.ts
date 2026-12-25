// src/hooks/useQuoteCostiComuni.ts
// La quota dei costi comuni di ogni commessa dentro una generale: i costi registrati sulla
// generale (terreno, oneri, costi generali di cantiere) divisi con la stessa regola del piano
// economico e del modulo Unità, col criterio scelto per la generale. Calcolata in lettura.
import { eImmobiliare } from "@/lib/orders/commesseGenerali";
import { useMemo } from "react";
import { useCostiSullaGenerale, useCriterioRipartizione } from "@/hooks/useCommesseGenerali";
import { useUnitaGenerale } from "@/hooks/useGeneralePiano";
import type { RiepilogoGenerale } from "@/lib/orders/commesseGenerali";
import { nomeCriterio, ripartisciCostiComuni, type CriterioRipartizione } from "@/lib/orders/generali/pianoConti";

export interface QuoteCostiComuni {
  /** I costi registrati sulla generale. */
  totale: number;
  criterio: CriterioRipartizione;
  /** «Ripartiti per millesimi.» e simili, da mostrare a chi legge. */
  motivo: string;
  /** Per commessa: la quota in euro e la parte (0-1). */
  perFiglia: Map<string, { importo: number; parte: number; base: number }>;
}

export function useQuoteCostiComuni(r: RiepilogoGenerale | null | undefined) {
  const attivo = !!r && r.permessi.costi;
  const generaleId = r?.generale.id;
  const costi = useCostiSullaGenerale(generaleId, attivo);
  const criterio = useCriterioRipartizione(generaleId);
  const figlieIds = useMemo(() => (r?.figlie ?? []).filter((f) => !f.divisa).map((f) => f.id), [r]);
  const unita = useUnitaGenerale(generaleId, figlieIds, attivo, !!r?.permessi.importi && eImmobiliare(r.generale.modello));

  const errore = costi.isError || (costi.data !== 0 && (unita.isError || criterio.isError));
  const quote = useMemo((): QuoteCostiComuni | null => {
    if (!r || !attivo || errore || costi.data === undefined) return null;
    if (costi.data !== 0 && (unita.isLoading || criterio.isLoading)) return null;
    const vive = r.figlie.filter((f) => !f.divisa);
    const rip = ripartisciCostiComuni(
      vive.map((f) => ({ id: f.id, nome: f.codice ?? f.nome, importo: f.importo })),
      unita.data ?? null,
      costi.data,
      criterio.data?.criterio ?? "auto",
      eImmobiliare(r.generale.modello),
    );
    return {
      totale: costi.data,
      criterio: rip.criterio,
      motivo: rip.motivo,
      perFiglia: new Map(rip.quote.map((q) => [q.figliaId, { importo: q.importo, parte: q.quota, base: q.base }])),
    };
  }, [r, attivo, costi.data, errore, unita.data, unita.isLoading, criterio.data, criterio.isLoading]);

  return {
    quote,
    inAttesa: attivo && !quote && !errore,
    errore: attivo && errore,
    riprova: unita.isError ? unita.refetch : criterio.isError ? criterio.refetch : costi.refetch,
    ricarica: costi.isFetching || unita.isFetching || criterio.isFetching,
  };
}

export { nomeCriterio };
