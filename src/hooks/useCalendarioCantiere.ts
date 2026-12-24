// src/hooks/useCalendarioCantiere.ts
import { useMemo, useState } from "react";
import { useHrFestivita } from "@/hooks/useHrFestivita";
import { italianHolidays, projectHoliday } from "@/lib/personale/calendarioLavorativo";
import { calendarioCantiere, type GiornoLavorativo } from "@/lib/orders/sottofasi";

export interface CalendarioCantiere {
  lavorativo: GiornoLavorativo;
  /** I giorni di chiusura (feste aziendali e nazionali), per chi ha un suo sabato. */
  chiusure: ReadonlySet<string>;
  sabato: boolean;
  setSabato: (sabato: boolean) => void;
  /** Le chiusure dell'azienda si stanno ancora leggendo: per ora ci sono solo le feste nazionali. */
  chiusureInLettura?: boolean;
}

const CHIAVE_SABATO = "eic.cantiere.sabato";

/**
 * I giorni di lavoro per pianificare le sottofasi (31/10/2026): dal lunedì al
 * venerdì, il sabato se chi pianifica lo sceglie (resta ricordato su questo
 * dispositivo), mai la domenica né le chiusure dell'azienda (Personale →
 * festività) e le feste nazionali.
 */
export function useCalendarioCantiere(anno = new Date().getFullYear(), abilitato = true): CalendarioCantiere {
  const { data: festivita, isLoading: chiusureInLettura } = useHrFestivita(abilitato);
  const [sabato, impostaSabato] = useState(() => {
    try { return localStorage.getItem(CHIAVE_SABATO) === "1"; } catch { return false; }
  });
  const chiusure = useMemo(() => {
    const chiusure = new Set<string>();
    for (let y = anno - 1; y <= anno + 2; y++) {
      const elenco = [...italianHolidays(y), ...(festivita ?? [])];
      for (const h of elenco) {
        const p = projectHoliday(h, y);
        if (p) chiusure.add(p.projectedDate);
      }
    }
    return chiusure as ReadonlySet<string>;
  }, [anno, festivita]);
  const lavorativo = useMemo(() => calendarioCantiere({ sabato, chiusure }), [chiusure, sabato]);
  const setSabato = (v: boolean) => {
    impostaSabato(v);
    try { localStorage.setItem(CHIAVE_SABATO, v ? "1" : "0"); } catch { /* il sabato vale solo per questa visita */ }
  };
  return { lavorativo, chiusure, sabato, setSabato, chiusureInLettura };
}
