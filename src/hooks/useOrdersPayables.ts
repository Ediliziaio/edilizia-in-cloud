import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { normalizzaQuadro } from "@/lib/orders/quadroPagamenti";
import { registeredPayables } from "@/lib/orders/summaryIndicators";

/**
 * Stessa fonte della scheda Incassi e pagamenti, ma in blocchi.
 *
 * Fino al 02/12/2026 questo gancio chiamava `commessa_quadro_pagamenti` UNA COMMESSA PER
 * VOLTA, quattro alla volta: su Demo Azienda 2 sono 213 andate e ritorno solo per il
 * numero «Da pagare» del riquadro Costi, cioè circa otto secondi di richieste continue
 * che intanto occupavano il database e rallentavano il resto della pagina.
 * Misurato: 159 ms a chiamata via HTTP, 17 ms a commessa dentro una sola istruzione SQL.
 * Il quadro completo continuava però a calcolare anche incassi e rate cliente:
 * i lotti da 100 scadevano dopo 8 secondi. `commesse_costi_da_pagare` usa le stesse
 * uscite, senza quel lavoro estraneo, mantenendo i rami legacy e RLS e il
 * controllo esplicito dell'azienda. Qui restano immutate normalizzazione e somma.
 */
const BLOCCO = 100;

type RigaQuadro = { order_id: string; quadro: unknown };

export function useOrdersPayables(companyId: string | undefined, orderIds: readonly string[], enabled: boolean) {
  return useQuery({
    queryKey: ["orders-registered-payables", companyId, orderIds],
    enabled: !!companyId && enabled,
    staleTime: 5 * 60 * 1000,
    retry: false,
    queryFn: async ({ signal }) => {
      const unici = [...new Set(orderIds.filter(Boolean))];
      let total = 0;
      for (let i = 0; i < unici.length; i += BLOCCO) {
        signal.throwIfAborted();
        // Il tipo generato non conosce ancora questa RPC: arriva col prossimo rigenerato.
        const richiesta = supabase.rpc("commesse_costi_da_pagare" as never, { p_company: companyId, p_ids: unici.slice(i, i + BLOCCO) } as never);
        const { data, error } = await richiesta.abortSignal(signal) as unknown as { data: RigaQuadro[] | null; error: { message: string } | null };
        signal.throwIfAborted();
        if (error) throw error;
        for (const riga of data ?? []) {
          const quadro = normalizzaQuadro(riga.quadro);
          if (!quadro) throw new Error("Costi da pagare non disponibili");
          total += registeredPayables(quadro.uscite);
        }
      }
      return Math.round(total * 100) / 100;
    },
  });
}
