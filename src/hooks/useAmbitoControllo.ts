/**
 * Cosa mostra la scheda (periodo, arretrati, riepilogo mensile) sta nell'indirizzo, coi filtri degli arretrati (29/12/2026).
 * Il periodo scelto prima (`rap_periodo`, `rap_mese`…) non si tocca: spenti gli arretrati si torna esattamente lì.
 */
import { useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import { FILTRI_ARRETRATI_VUOTI, type AmbitoControllo, type FiltriArretrati, type TipoControllo } from "@/lib/orders/centroArretrati";

const NOMI = { rapportini: { ambito: "rap_ambito", prefisso: "arr_" }, rendiconti: { ambito: "rap_r_ambito", prefisso: "arr_r_" } } as const;
const CHIAVI = Object.keys(FILTRI_ARRETRATI_VUOTI) as Array<keyof FiltriArretrati>;
/** Dove si entra adesso, non una scelta da ritrovare domani: la memoria della scheda non li ricorda. */
export const PARAMETRI_AMBITO = Object.values(NOMI).flatMap((n) => [n.ambito, ...CHIAVI.map((k) => n.prefisso + k)]);
export const linkArretrati = (tipo: TipoControllo) =>
  `/azienda/ordini?tab=rapportini${tipo === "rendiconti" ? "&rap_sezione=rendiconti" : ""}&${NOMI[tipo].ambito}=arretrati`;

export function useAmbitoControllo(tipo: TipoControllo) {
  const [params, setParams] = useSearchParams();
  const { ambito: nome, prefisso } = NOMI[tipo];
  const scelto = params.get(nome);
  const ambito: AmbitoControllo = scelto === "arretrati" || scelto === "mesi" ? scelto : "periodo";
  const filtri = useMemo(() => Object.fromEntries(CHIAVI.map((k) => [k, params.get(prefisso + k) ?? ""])) as unknown as FiltriArretrati, [params, prefisso]);
  const scrivi = (fai: (p: URLSearchParams) => void) => setParams((prev) => { const next = new URLSearchParams(prev); fai(next); return next; }, { replace: true });
  const mettiFiltri = (p: URLSearchParams, f: Partial<FiltriArretrati>) => { for (const [k, v] of Object.entries(f)) if (v) p.set(prefisso + k, v); else p.delete(prefisso + k); };
  return {
    ambito, filtri,
    imposta: (f: Partial<FiltriArretrati>) => scrivi((p) => mettiFiltri(p, f)),
    /** Cambia vista con i filtri dati e nessun altro; `altri` sono i parametri della pagina. */
    vai: (a: AmbitoControllo, f: Partial<FiltriArretrati> = {}, altri: Record<string, string | null> = {}) => scrivi((p) => {
      p.delete("rap_id");
      if (a === "periodo") p.delete(nome); else p.set(nome, a);
      mettiFiltri(p, { ...FILTRI_ARRETRATI_VUOTI, ...f });
      for (const [k, v] of Object.entries(altri)) if (v) p.set(k, v); else p.delete(k);
    }),
  };
}
