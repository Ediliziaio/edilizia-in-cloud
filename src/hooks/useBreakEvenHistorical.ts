import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { queryKeys } from "@/lib/queryKeys";
import { readAllOrderRows } from "@/lib/orders/listScope";
import { loadArchivedOrderIds } from "@/lib/orders/archivedOrderScope";
import { COLONNE_MARGINI_COMMESSE, leggiEconomiaCommesse } from "@/lib/economiaCommesse";
import { percentuale, rapporto } from "@/lib/kpi/definizioniComuni";

export interface BreakEvenYear {
  year: number;
  /** Venduto dell'anno: valore delle commesse create nell'anno, IVA esclusa. */
  totalRevenue: number;
  /** Margine sui totali delle commesse con ricavo e costi registrati; `null` se non ce ne sono. */
  marginPercent: number | null;
  /** Vecchio nome: 0 quando il margine non è calcolabile. Usare `marginPercent`. */
  avgMarginPercent: number;
  fixedCostsAnnual: number;
  /** Pareggio dell'anno; `null` se il margine non è positivo o mancano i dati. */
  breakEven: number | null;
  /** Vecchio nome: 0 quando il pareggio non è calcolabile. Usare `breakEven`. */
  breakEvenAnnual: number;
  /** Mese (1–12) in cui il venduto medio copre i costi fissi; 13 = non raggiunto o non calcolabile. */
  breakEvenMonthOfYear: number;
  reachedBreakEven: boolean;
}

export interface RigaStorico {
  anno: number;
  venduto: number;
  costi: number;
  margine: number;
}

/**
 * Storico annuale del pareggio, con la STESSA formula del riquadro (18/12/2026):
 * margine sui totali delle sole commesse con ricavo e costi registrati, dai numeri
 * di `economia_commesse`. Prima era una quarta formula (articoli + squadre esterne
 * rilette a mano), contava le commesse nel cestino, si fermava alle prime 1.000
 * e dava «pareggio raggiunto» anche senza un pareggio calcolabile.
 */
export function storicoPareggio(righe: ReadonlyArray<RigaStorico>, costiFissiAnnui: number): BreakEvenYear[] {
  const anni = new Map<number, { venduto: number; ricaviValutabili: number; margineValutabili: number }>();
  for (const r of righe) {
    const a = anni.get(r.anno) ?? { venduto: 0, ricaviValutabili: 0, margineValutabili: 0 };
    a.venduto += r.venduto;
    if (r.venduto > 0 && r.costi > 0) {
      a.ricaviValutabili += r.venduto;
      a.margineValutabili += r.margine;
    }
    anni.set(r.anno, a);
  }
  return [...anni.entries()].sort(([a], [b]) => a - b).map(([year, a]) => {
    const marginPercent = percentuale(a.margineValutabili, a.ricaviValutabili);
    const breakEven = marginPercent !== null && marginPercent > 0 && costiFissiAnnui > 0
      ? rapporto(costiFissiAnnui, marginPercent / 100)
      : null;
    const contributoMensile = marginPercent !== null ? (a.venduto / 12) * (marginPercent / 100) : 0;
    const breakEvenMonthOfYear = breakEven !== null && contributoMensile > 0
      ? Math.min(13, Math.ceil(costiFissiAnnui / contributoMensile))
      : 13;
    return {
      year,
      totalRevenue: a.venduto,
      marginPercent,
      avgMarginPercent: marginPercent ?? 0,
      fixedCostsAnnual: costiFissiAnnui,
      breakEven,
      breakEvenAnnual: breakEven ?? 0,
      breakEvenMonthOfYear,
      reachedBreakEven: breakEven !== null && a.venduto >= breakEven,
    };
  });
}

/**
 * @param costiFissiMensili i costi fissi del riquadro (`useMarginData().totalFixedCostsMonthly`):
 *   una sola fonte, così lo storico e il riquadro non danno due pareggi diversi.
 * @param attivo lo storico sta in un riquadro richiudibile: si legge solo quando lo si apre.
 */
export function useBreakEvenHistorical({ costiFissiMensili, attivo = true }: { costiFissiMensili: number; attivo?: boolean }) {
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id || null;

  const { data, isLoading, isError } = useQuery({
    queryKey: queryKeys.breakEven.orders(companyId),
    queryFn: async (): Promise<RigaStorico[]> => {
      const [ordini, archiviate] = await Promise.all([
        readAllOrderRows<{ id: string; created_at: string | null }>((from, to) => supabase.from("orders")
          .select("id, created_at")
          .eq("company_id", companyId!)
          .neq("order_type", "interna")
          .is("deleted_at", null)
          .order("id")
          .range(from, to)),
        loadArchivedOrderIds(companyId!),
      ]);
      const fuori = new Set(archiviate);
      const anno = new Map<string, number>();
      for (const o of ordini) {
        if (fuori.has(o.id) || !o.created_at) continue;
        anno.set(o.id, new Date(o.created_at).getFullYear());
      }
      type Riga = { id: string; preventivo_totale: number | null; consuntivo: number | null; margine: number | null };
      const economia = await leggiEconomiaCommesse<Riga>([...anno.keys()], { colonne: COLONNE_MARGINI_COMMESSE });
      return economia.flatMap((e) => {
        const a = anno.get(e.id);
        return a === undefined ? [] : [{
          anno: a,
          venduto: Number(e.preventivo_totale) || 0,
          costi: Number(e.consuntivo) || 0,
          margine: Number(e.margine) || 0,
        }];
      });
    },
    enabled: !!companyId && attivo,
    staleTime: 5 * 60 * 1000,
  });

  const fixedCostsAnnual = (costiFissiMensili || 0) * 12;
  const historicalData = storicoPareggio(data ?? [], fixedCostsAnnual);
  return { historicalData, isLoading: attivo && isLoading, isError, fixedCostsAnnual };
}
