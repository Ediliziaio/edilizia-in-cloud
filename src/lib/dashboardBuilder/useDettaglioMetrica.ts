/**
 * Le righe che compongono una metrica, lette col client dell'utente.
 *
 * - Parte solo quando il pannello è aperto (`aperto`): nessuna lettura al caricamento
 *   della dashboard.
 * - A pagine da 1.000 (il server taglia lì), con ordine stabile (data, poi id).
 * - Tetto a 5.000 righe: oltre, `troncato` è vero e il pannello lo dichiara.
 * - Colonne esplicite, regole di riga di chi guarda: nessun permesso allargato.
 */
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import {
  RIGHE_PER_PAGINA,
  TETTO_RIGHE,
  applicaFiltri,
  colonneDaLeggere,
  type DettaglioMetrica,
  type IntervalloDettaglio,
  type RigaDettaglio,
} from "./dettaglioMetrica";

export interface RigheDettaglio {
  righe: RigaDettaglio[];
  /** Ci sono altre righe oltre il tetto: il totale delle righe lette è parziale. */
  troncato: boolean;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
function richiesta(def: DettaglioMetrica, colonne: string, companyId: string, intervallo: IntervalloDettaglio) {
  const base = (supabase as any).from(def.tabella).select(colonne);
  return applicaFiltri(base, def, companyId, intervallo)
    .order(def.colonnaData, { ascending: false })
    .order("id", { ascending: true });
}
/* eslint-enable @typescript-eslint/no-explicit-any */

export async function leggiRigheDettaglio(
  def: DettaglioMetrica,
  companyId: string,
  intervallo: IntervalloDettaglio,
): Promise<RigheDettaglio> {
  const colonne = colonneDaLeggere(def);
  const righe: RigaDettaglio[] = [];
  for (let da = 0; da < TETTO_RIGHE; da += RIGHE_PER_PAGINA) {
    const { data, error } = await richiesta(def, colonne, companyId, intervallo).range(da, da + RIGHE_PER_PAGINA - 1);
    if (error) throw error;
    const pagina = (data ?? []) as RigaDettaglio[];
    righe.push(...pagina);
    if (pagina.length < RIGHE_PER_PAGINA) return { righe, troncato: false };
  }
  // Cinque pagine piene: ne esiste una sesta? Basta una riga per saperlo.
  const { data, error } = await richiesta(def, "id", companyId, intervallo).range(TETTO_RIGHE, TETTO_RIGHE);
  if (error) throw error;
  return { righe, troncato: ((data ?? []) as unknown[]).length > 0 };
}

export function useDettaglioMetrica(args: {
  def: DettaglioMetrica | null;
  companyId: string | null | undefined;
  intervallo: IntervalloDettaglio | null;
  aperto: boolean;
}) {
  const { def, companyId, intervallo, aperto } = args;
  return useQuery({
    queryKey: ["dashboard-builder", "dettaglio-metrica", def?.metrica, companyId, intervallo?.da, intervallo?.a],
    queryFn: () => leggiRigheDettaglio(def!, companyId!, intervallo!),
    enabled: aperto && !!def && !!companyId && !!intervallo,
    staleTime: 60_000,
    gcTime: 5 * 60_000,
    retry: false,
  });
}
