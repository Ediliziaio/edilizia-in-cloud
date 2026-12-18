import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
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

type Intervallo = { dal: string; al: string };

/**
 * I periodi dello storico in una chiamata sola (`agenzia_storico`, proposta 20291221110000). Finché
 * il database non la ha, una lettura del riepilogo per periodo, come prima. Le righe dello storico
 * portano solo i numeri che servono al confronto (lead, appuntamenti, vendite, venduto, spesa).
 */
export async function leggiStorico(intervalli: Intervallo[], azienda: string | null = null): Promise<ClienteAgenzia[][]> {
  const { data, error } = await supabase.rpc("agenzia_storico" as never, { p_periodi: intervalli, p_azienda: azienda } as never);
  if (!error) {
    const righe = (data ?? []) as (ClienteAgenzia & Intervallo)[];
    return intervalli.map((i) => righe.filter((r) => r.dal === i.dal && r.al === i.al));
  }
  if ((error as { code?: string }).code !== "PGRST202") throw error;
  return Promise.all(intervalli.map(async (i) => {
    const r = await supabase.rpc("agenzia_riepilogo_clienti" as never, { p_dal: i.dal, p_al: i.al, ...(azienda ? { p_azienda: azienda } : {}) } as never);
    if (r.error) throw r.error;
    return (r.data ?? []) as ClienteAgenzia[];
  }));
}

/** Lo storico di un solo cliente, filtrato sull'azienda dal server. Null se il periodo non ha un «solito» (trimestre, anno). */
export function useStoricoCliente(companyId: string, intervalli: Intervallo[] | null) {
  const { user } = useAuth();
  const q = useQuery({
    queryKey: ["agenzia", "storico", user?.id, companyId, intervalli],
    enabled: !!user?.id && !!companyId && !!intervalli,
    staleTime: 10 * 60_000,
    retry: retryAuthorizedRead,
    queryFn: () => leggiStorico(intervalli ?? [], companyId),
  });
  if (!intervalli) return { pronto: false, errore: null, periodi: [] as { dal: string; al: string; cliente: ClienteAgenzia | null }[] };
  return {
    pronto: q.isSuccess,
    errore: q.error ?? null,
    periodi: intervalli.map((i, k) => ({ ...i, cliente: q.data?.[k]?.find((c) => c.company_id === companyId) ?? null })),
  };
}

/** Lo storico di tutto il portafoglio per la colonna «rispetto al solito»: una chiamata, dopo i numeri principali. */
export function useStoricoPortafoglio(intervalli: Intervallo[] | null, attivo: boolean) {
  const { user } = useAuth();
  const q = useQuery({
    queryKey: ["agenzia", "storico", user?.id, "tutti", intervalli],
    enabled: !!user?.id && attivo && !!intervalli,
    staleTime: 10 * 60_000,
    retry: retryAuthorizedRead,
    queryFn: () => leggiStorico(intervalli ?? []),
  });
  const periodi = useMemo(() => (intervalli ?? []).map((i, k) => ({ ...i, clienti: q.data?.[k] ?? [] })), [intervalli, q.data]);
  return { pronto: !!intervalli && intervalli.length > 0 && q.isSuccess, periodi };
}
