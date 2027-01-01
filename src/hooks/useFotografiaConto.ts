import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { avanzamentoFasi } from "@/lib/orders/schedaCommessa";
import { normalizzaQuadro } from "@/lib/orders/quadroPagamenti";
import { fonteConto } from "@/lib/orders/statoLetturaConto";
import type { CanonicalEconomicsRow } from "@/lib/orders/economics";
import { impegniDaFotografia, type FontiImpegni } from "./useImpegniAcquisti";

type Risposta = FontiImpegni & {
  azienda: string;
  ordine: string;
  istante: string;
  revisione: { snapshot: string; campo: string | null; finanza: string | null };
  economia: CanonicalEconomicsRow;
  quadro: unknown;
  rientri: number;
  fasi: Parameters<typeof avanzamentoFasi>[0];
  avanzamento: number | null;
  merce: { importo: number; bolle: number; righe_senza_valore: number; importo_fuori: number; bolle_fuori: number };
};

export function leggiFotografia(data: unknown, ordine: string, azienda: string) {
  const d = data as Risposta;
  const quadro = normalizzaQuadro(d?.quadro);
  const m = d?.merce;
  if (!d || d.ordine !== ordine || d.azienda !== azienda || !d.revisione?.snapshot || !Number.isFinite(Date.parse(d.istante)) ||
      !quadro || !m || d.rientri < 0 || ![d.rientri, m.importo, m.bolle, m.righe_senza_valore, m.importo_fuori, m.bolle_fuori,
        d.economia?.consuntivo, d.economia?.preventivo_totale, d.economia?.costo_acquisti].every(Number.isFinite) ||
      ![d.fasi, d.ordini, d.costi, d.quote, d.altre, d.documenti].every(Array.isArray)) {
    throw new Error("Conto incompleto");
  }
  return {
    istante: Date.parse(d.istante), revisione: d.revisione, economia: d.economia, quadro,
    avanzamento: d.avanzamento ?? avanzamentoFasi(d.fasi).avgPct,
    acquisti: { ...impegniDaFotografia(d), rientri: d.rientri },
    merce: { importo: m.importo, bolle: m.bolle, righeSenzaValore: m.righe_senza_valore,
      importoFuori: m.importo_fuori, bolleFuori: m.bolle_fuori },
  };
}

export type Fotografia = ReturnType<typeof leggiFotografia>;

export function useFotografiaConto(ordine: string | undefined, azienda: string | undefined, ambito: string, attiva: boolean) {
  const client = useQueryClient();
  const enabled = !!ordine && !!azienda && attiva;
  const q = useQuery({
    queryKey: ["order-economics-canonical", ordine, ambito, "foto-v1"],
    enabled, staleTime: 30_000, gcTime: 0, retry: 1,
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase.rpc("foto_economia_commessa" as never,
        { p_company: azienda, p_order: ordine } as never).setHeader("x-azienda-scheda", azienda!).abortSignal(signal);
      if (error) throw error;
      return leggiFotografia(data, ordine!, azienda!);
    },
  });
  // Anche un salvataggio circoscritto alle rate o agli articoli cambia il conto.
  useEffect(() => {
    if (!enabled) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = client.getQueryCache().subscribe(event => {
      if (event.type !== "updated" || event.action.type !== "invalidate" ||
          event.query.queryKey[0] === "order-economics-canonical" || !fonteConto(event.query.queryKey, ordine, azienda)) return;
      clearTimeout(timer);
      timer = setTimeout(() => {
        const queryKey = ["order-economics-canonical", ordine, ambito, "foto-v1"];
        if (!client.getQueryState(queryKey)?.isInvalidated) void client.invalidateQueries({ queryKey, exact: true });
      }, 0);
    });
    return () => { clearTimeout(timer); stop(); };
  }, [enabled, client, ordine, azienda, ambito]);
  return enabled && q.isSuccess ? q.data : undefined;
}
