// src/hooks/useCommessaInterna.ts
// Commessa interna: un lavoro per te (capannone, showroom). Niente cliente, prezzo o incassi; il budget
// sta in una tabella sua, che legge solo chi vede i costi. Piano: docs/piano-nuovi-tipi-di-commessa.md, tappa 4.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { leggiEconomiaCommesse } from "@/lib/economiaCommesse";
import { readAllOrderRows } from "@/lib/orders/listScope";
import { queryKeys } from "@/lib/queryKeys";
import { ORDER_ECONOMICS_COLUMNS, type CanonicalEconomicsRow } from "@/lib/orders/economics";

// La tabella e la funzione non sono ancora nei tipi generati: cast localizzato.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export const chiaveBudgetInterna = (orderId: string | undefined) => ["commessa-interna-budget", orderId] as const;

/** Il budget scritto a mano; null = non c'è. */
export function useBudgetInterna(orderId: string | undefined, attivo: boolean) {
  return useQuery({
    queryKey: chiaveBudgetInterna(orderId),
    enabled: !!orderId && attivo,
    staleTime: 60_000,
    queryFn: async (): Promise<number | null> => {
      const { data, error } = await db.from("commesse_interne").select("budget").eq("order_id", orderId!).maybeSingle();
      if (error) throw error;
      return data?.budget == null ? null : Number(data.budget);
    },
  });
}

/** Tutto quello che è già costata: lo stesso conto (e la stessa copia in memoria) delle altre commesse. */
export function useSpesoCommessa(orderId: string) {
  return useQuery({
    queryKey: ["order-economics-canonical", orderId],
    staleTime: 2 * 60 * 1000,
    queryFn: async ({ signal }) => (await leggiEconomiaCommesse<CanonicalEconomicsRow>([orderId], { signal, colonne: ORDER_ECONOMICS_COLUMNS }))[0] ?? null,
  });
}

/** Controllo di gestione: quanto sono costate le commesse interne dell'anno (e quelle di prima ancora aperte). */
export function useSpesaInterne(anno: number, attivo: boolean) {
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  return useQuery({
    queryKey: ["cg", "commesse-interne", companyId, anno],
    enabled: !!companyId && attivo,
    staleTime: 2 * 60 * 1000,
    queryFn: async (): Promise<{ quante: number; speso: number }> => {
      const righe = await readAllOrderRows<{ id: string; created_at: string; status: string | null }>((da, a) => supabase.from("orders")
        .select("id, created_at, status").eq("company_id", companyId!).eq("order_type", "interna").is("deleted_at", null)
        .lt("created_at", new Date(anno + 1, 0, 1).toISOString()).order("id").range(da, a));
      const ids = righe.filter((r) => new Date(r.created_at).getFullYear() === anno || r.status !== "completato").map((r) => r.id);
      if (!ids.length) return { quante: 0, speso: 0 };
      const conti = await leggiEconomiaCommesse<{ consuntivo: number | null }>(ids, { companyId, colonne: "id, consuntivo" });
      return { quante: ids.length, speso: conti.reduce((s, c) => s + Number(c.consuntivo ?? 0), 0) };
    },
  });
}

export interface DatiInterna { id?: string; nome: string; /** undefined = non si tocca (chi non vede i costi). */ budget?: number | null; /** undefined = non si tocca. */ indirizzo?: string }

export function useSalvaInterna() {
  const { effectiveCompany } = useAuth();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, nome, budget, indirizzo }: DatiInterna): Promise<string> => {
      if (!effectiveCompany?.id) throw new Error("Seleziona un’azienda prima di salvare.");
      const { data, error } = await db.rpc("commessa_interna_salva", {
        p_azienda: effectiveCompany.id, p_nome: nome.trim(), p_commessa: id ?? null, p_budget: budget ?? null, p_con_budget: budget !== undefined, p_indirizzo: indirizzo ?? null,
      });
      if (error) throw error;
      return data as string;
    },
    onSuccess: (id) => {
      void qc.invalidateQueries({ queryKey: chiaveBudgetInterna(id) });
      void qc.invalidateQueries({ queryKey: queryKeys.orders.all }); // elenco e scheda
    },
  });
}
