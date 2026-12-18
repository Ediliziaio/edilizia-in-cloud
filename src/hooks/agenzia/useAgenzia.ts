import { useMemo } from "react";
import { useQueries, useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { retryAuthorizedRead } from "@/lib/retryAuthorizedRead";
import type { CampagnaAgenzia, ClienteAgenzia } from "@/lib/agenzia/riepilogo";

export function useClientiAgenzia(dal: string, al: string) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["agenzia", "clienti", user?.id, dal, al],
    enabled: !!user?.id,
    staleTime: 60_000,
    retry: retryAuthorizedRead,
    queryFn: async (): Promise<ClienteAgenzia[]> => {
      const { data, error } = await supabase.rpc("agenzia_riepilogo_clienti" as never, { p_dal: dal, p_al: al } as never);
      if (error) throw error;
      return (data ?? []) as ClienteAgenzia[];
    },
  });
}

export function useCampagneCliente(companyId: string, dal: string, al: string, attivo: boolean) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["agenzia", "campagne", user?.id, companyId, dal, al],
    enabled: !!user?.id && attivo,
    staleTime: 60_000,
    retry: retryAuthorizedRead,
    queryFn: async (): Promise<CampagnaAgenzia[]> => {
      const { data, error } = await supabase.rpc("agenzia_campagne_cliente" as never, { p_azienda: companyId, p_dal: dal, p_al: al } as never);
      if (error) throw error;
      return (data ?? []) as CampagnaAgenzia[];
    },
  });
}

/**
 * Lo storico di un solo cliente: il riepilogo dei periodi prima, filtrato sull'azienda dal server
 * (`p_azienda`), una lettura per periodo. Null se il periodo non ha un «solito» (trimestre, anno).
 */
export function useStoricoCliente(companyId: string, intervalli: { dal: string; al: string }[] | null) {
  const { user } = useAuth();
  const letture = useQueries({
    queries: (intervalli ?? []).map((i) => ({
      queryKey: ["agenzia", "storico", user?.id, companyId, i.dal, i.al],
      enabled: !!user?.id && !!companyId,
      staleTime: 10 * 60_000,
      retry: retryAuthorizedRead,
      queryFn: async (): Promise<ClienteAgenzia | null> => {
        const { data, error } = await supabase.rpc("agenzia_riepilogo_clienti" as never, { p_dal: i.dal, p_al: i.al, p_azienda: companyId } as never);
        if (error) throw error;
        return ((data ?? []) as ClienteAgenzia[]).find((c) => c.company_id === companyId) ?? null;
      },
    })),
  });
  if (!intervalli) return { pronto: false, errore: null, periodi: [] as { dal: string; al: string; cliente: ClienteAgenzia | null }[] };
  return {
    pronto: letture.every((l) => l.isSuccess),
    errore: letture.find((l) => l.error)?.error ?? null,
    periodi: intervalli.map((i, k) => ({ ...i, cliente: letture[k]?.data ?? null })),
  };
}

/** Lo storico di tutto il portafoglio per la colonna «rispetto al solito»: una lettura per periodo, dopo i numeri principali. */
export function useStoricoPortafoglio(intervalli: { dal: string; al: string }[] | null, attivo: boolean) {
  const { user } = useAuth();
  const letture = useQueries({
    queries: (intervalli ?? []).map((i) => ({
      queryKey: ["agenzia", "clienti", user?.id, i.dal, i.al],
      enabled: !!user?.id && attivo,
      staleTime: 10 * 60_000,
      retry: retryAuthorizedRead,
      queryFn: async (): Promise<ClienteAgenzia[]> => {
        const { data, error } = await supabase.rpc("agenzia_riepilogo_clienti" as never, { p_dal: i.dal, p_al: i.al } as never);
        if (error) throw error;
        return (data ?? []) as ClienteAgenzia[];
      },
    })),
  });
  // Le letture sono un array nuovo a ogni render: i periodi cambiano solo quando cambia un dato.
  const firma = letture.map((l) => l.dataUpdatedAt).join();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `firma` riassume le letture
  const periodi = useMemo(() => (intervalli ?? []).map((i, k) => ({ ...i, clienti: letture[k]?.data ?? [] })), [intervalli, firma]);
  return { pronto: !!intervalli && letture.length > 0 && letture.every((l) => l.isSuccess), periodi };
}
