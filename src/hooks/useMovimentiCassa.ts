import { usePaymentCommandRpc } from "@/hooks/usePaymentCommandRpc";
import { preparaChiaveIncasso, recuperaRichiestaPrecedente } from "@/lib/fatturazione/richiestaIncasso";
import { refreshFinancialQueries } from "@/lib/orders/financialRefresh";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { queryKeys } from "@/lib/queryKeys";
import { toast } from "sonner";
import { invalidaStatisticheFatturazione } from "@/lib/fatturazione/invalidaStatistiche";
import {
  descriviEsitoIncassi,
  registraIncassi,
  residuoDaIncassare,
  type EsitoIncassi,
} from "@/lib/fatturazione/incassi";
import type { DocumentoFiscale } from "@/types/fatturazione";
import { tutteLePagine } from "@/lib/fatturazione/registroVendite";
import { validaBonifico } from "@/lib/fatturazione/bonificiParlanti";
import type { QuotaIncasso } from "@/lib/fatturazione/quoteIncasso";

export interface MovimentoCassa {
  id: string;
  company_id: string;
  documento_id?: string;
  importo: number;
  importo_netto_banca?: number | null;
  tipo: string;
  metodo?: string;
  riferimento?: string;
  note?: string;
  data_movimento: string;
  created_at: string;
}

export interface MovimentiFilters {
  /** Legge tutte le righe a pagine, invece delle 500 più recenti. */
  tutti?: boolean;
  data_da?: string;
  data_a?: string;
  tipo?: string;
  documento_id?: string;
}

export function useMovimentiCassa(filters: MovimentiFilters = {}) {
  const companyId = useEffectiveCompanyId();

  return useQuery({
    queryKey: ["movimenti-cassa", companyId, filters],
    enabled: !!companyId,
    queryFn: async () => {
     const leggi = (da: number, a: number) => {
      let query = supabase
        .from("movimenti_cassa_native" as never)
        .select("*")
        .eq("company_id", companyId!)
        .order("data_movimento", { ascending: false })
        .order("id")
        .range(da, a);

      if (filters.data_da) query = query.gte("data_movimento", filters.data_da);
      if (filters.data_a) query = query.lte("data_movimento", filters.data_a);
      if (filters.tipo) query = query.eq("tipo", filters.tipo);
      if (filters.documento_id)
        query = query.eq("documento_id", filters.documento_id);
      return query;
     };
      if (filters.tutti) return tutteLePagine<MovimentoCassa>((da, a) => leggi(da, a) as never);
      const { data, error } = await leggi(0, 499);
      if (error) throw error;
      return (data as unknown as MovimentoCassa[]) ?? [];
    },
    staleTime: 5 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
  });
}

export function useCreateMovimento() {
  const companyId = useEffectiveCompanyId();
  const rpc = usePaymentCommandRpc(companyId);
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: {
      documento_id: string;
      importo: number;
      metodo: string;
      data_movimento: string;
      riferimento?: string;
      note?: string;
      bonifico?: {
        ritenuta: number;
        commissioni: number;
        netto: number;
        banca: string;
        confermato: boolean;
        richiesta: string;
      };
      /** Come si divide tra le commesse, quando la fattura lo chiede. */
      quote?: QuotaIncasso[];
    }) => {
      if (!companyId) throw new Error("Nessuna azienda");

      if (input.metodo === "bonifico_parlante") {
        if (!input.bonifico)
          throw new Error("Dettaglio della ritenuta obbligatorio");
        const invalid = validaBonifico({
          ...input.bonifico,
          lordo: input.importo,
          data: input.data_movimento,
          riferimento: input.riferimento ?? "",
        });
        if (invalid) throw new Error(invalid);
        const { error } = await rpc(
          (input.quote ? "registra_bonifico_parlante_quote" : "registra_bonifico_parlante") as never,
          {
            p_company: companyId,
            p_documento: input.documento_id,
            p_lordo: input.importo,
            p_ritenuta: input.bonifico.ritenuta,
            p_commissioni: input.bonifico.commissioni,
            p_netto: input.bonifico.netto,
            p_data: input.data_movimento,
            p_banca: input.bonifico.banca,
            p_riferimento: input.riferimento,
            p_richiesta: input.bonifico.richiesta,
            p_confermato: input.bonifico.confermato,
            ...(input.quote ? { p_quote: input.quote } : {}),
          } as never,
        );
        if (error) {
          if (error.code === "PGRST202" || error.code === "42883")
            throw new Error(
              "Modulo ritenute bancarie non ancora attivato sul database. Nessun incasso registrato.",
            );
          throw error;
        } // Never fall back to an ordinary/gross cash receipt.
        return;
      }

      // Single atomic RPC — insert movement + update invoice inside one DB transaction.
      // Eliminates the read-modify-write race condition of the previous two-step approach.
      const richiesta = await preparaChiaveIncasso(companyId, input.documento_id, { importo: input.importo, metodo: input.metodo, data: input.data_movimento, riferimento: input.riferimento ?? null, note: input.note ?? null, ...(input.quote ? { quote: input.quote } : {}) }, (args, fingerprint) => recuperaRichiestaPrecedente((nome, parametri) => rpc(nome as never, parametri as never) as never, args, fingerprint));
      const { error } = await rpc(
        (input.quote ? "registra_incasso_quote_commesse" : "registra_incasso_singolo_idempotente") as never,
        {
          p_company: companyId,
          p_doc: input.documento_id,
          p_key: richiesta.id,
          p_amount: input.importo,
          p_metodo: input.metodo,
          p_data: input.data_movimento,
          p_ref: input.riferimento ?? null,
          p_note: input.note ?? null,
          ...(input.quote ? { p_quote: input.quote } : {}),
        } as never,
      );

      if (error) throw error;
      richiesta.completa();
    },
    onSuccess: () => {
      refreshFinancialQueries(queryClient);
      invalidaStatisticheFatturazione(queryClient, companyId);
      queryClient.invalidateQueries({ queryKey: ["movimenti-cassa"] });
      queryClient.invalidateQueries({ queryKey: ["quote-incasso-disponibili"] });
      queryClient.invalidateQueries({
        queryKey: queryKeys.documentiFiscali.all,
      });
      // La rata della commessa legata alla fattura si muove con lei.
      queryClient.invalidateQueries({ queryKey: queryKeys.orders.all });
      queryClient.invalidateQueries({ queryKey: ["ritenute-bonifici"] });
      queryClient.invalidateQueries({ queryKey: queryKeys.primaNota.all });
      queryClient.invalidateQueries({ queryKey: queryKeys.scadenzario.all });
      queryClient.invalidateQueries({ queryKey: ["cashflow"] });
      toast.success("Incasso registrato");
    },
    onError: (err: Error) => {
      toast.error("Errore nella registrazione", { description: err.message });
    },
  });
}

export function useDeleteMovimento() {
  const companyId = useEffectiveCompanyId();
  const rpc = usePaymentCommandRpc(companyId);
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (id: string) => {
      if (!companyId) throw new Error("Nessuna azienda");

      // Atomic RPC: deletes movement + reverses importo_pagato on the invoice
      // inside one DB transaction, preventing partial state.
      const { error } = await rpc(
        "storna_incasso_atomico" as never,
        {
          p_company_id: companyId,
          p_movimento_id: id,
        } as never,
      );

      if (error) throw error;
    },
    onSuccess: () => {
      refreshFinancialQueries(queryClient);
      invalidaStatisticheFatturazione(queryClient, companyId);
      queryClient.invalidateQueries({ queryKey: ["movimenti-cassa"] });
      queryClient.invalidateQueries({ queryKey: ["quote-incasso-disponibili"] });
      queryClient.invalidateQueries({
        queryKey: queryKeys.documentiFiscali.all,
      });
      queryClient.invalidateQueries({ queryKey: queryKeys.orders.all });
      toast.success("Movimento eliminato");
    },
    onError: (err: Error) => {
      toast.error("Errore nell'eliminazione", { description: err.message });
    },
  });
}

/**
 * «Segna pagata», su una fattura o su tante (25/09/2026): un incasso per
 * fattura, per il residuo, con registra_incasso_atomico. Prima si aggiornava
 * la fattura a mano e l'incasso non arrivava né in cassa né in prima nota né
 * allo scadenzario. Un solo avviso alla fine, con quelle non riuscite.
 */
export function useSegnaPagata() {
  const companyId = useEffectiveCompanyId();
  const rpc = usePaymentCommandRpc(companyId);
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: {
      fatture: Pick<
        DocumentoFiscale,
        "id" | "numero" | "totale_da_pagare" | "importo_pagato"
      >[];
      metodo: string;
      data: string;
      /** Una fattura sola: quanto incassare, se meno del residuo (incasso parziale). */
      importo?: number;
      /** Quote scelte esplicitamente per un singolo incasso. */
      quote?: QuotaIncasso[];
      richiesta?: string;
    }): Promise<EsitoIncassi> => {
      if (!companyId) throw new Error("Nessuna azienda selezionata");
      if (input.quote) {
        if (input.fatture.length !== 1 || !input.importo) {
          throw new Error("Ripartizione dell'incasso non valida.");
        }
        const fattura = input.fatture[0];
        const richiesta = await preparaChiaveIncasso(companyId, fattura.id, { importo: input.importo, metodo: input.metodo, data: input.data, riferimento: null, note: "Segnata pagata", quote: input.quote }, (args, fingerprint) => recuperaRichiestaPrecedente((nome, parametri) => rpc(nome as never, parametri as never) as never, args, fingerprint));
        const { error } = await rpc("registra_incasso_quote_commesse" as never, {
          p_company: companyId,
          p_doc: fattura.id,
          p_key: richiesta.id,
          p_amount: input.importo,
          p_metodo: input.metodo,
          p_data: input.data,
          p_ref: null,
          p_note: "Segnata pagata",
          p_quote: input.quote,
        } as never);
        if (error) throw error;
        richiesta.completa();
        return { registrati: [fattura.numero], falliti: [] };
      }
      const parziale = input.fatture.length === 1 ? input.importo : undefined;
      return registraIncassi(
        { rpc },
        companyId,
        input.fatture.map((d) => ({
          id: d.id,
          numero: d.numero,
          residuo: parziale ?? residuoDaIncassare(d),
        })),
        { metodo: input.metodo, data: input.data },
      );
    },
    onSuccess: (esito) => {
      refreshFinancialQueries(queryClient);
      invalidaStatisticheFatturazione(queryClient, companyId);
      queryClient.invalidateQueries({ queryKey: ["movimenti-cassa"] });
      queryClient.invalidateQueries({
        queryKey: queryKeys.documentiFiscali.all,
      });
      queryClient.invalidateQueries({ queryKey: queryKeys.primaNota.all });
      queryClient.invalidateQueries({ queryKey: queryKeys.scadenzario.all });
      queryClient.invalidateQueries({ queryKey: ["cashflow"] });
      queryClient.invalidateQueries({ queryKey: queryKeys.orders.all });
      const r = descriviEsitoIncassi(esito);
      if (r.tutteRiuscite) toast.success(r.titolo);
      else if (esito.registrati.length > 0)
        toast.warning(r.titolo, { description: r.dettaglio, duration: 10000 });
      else toast.error(r.titolo, { description: r.dettaglio, duration: 10000 });
    },
    onError: (err: Error) => {
      toast.error("Incasso non registrato", { description: err.message });
    },
  });
}
