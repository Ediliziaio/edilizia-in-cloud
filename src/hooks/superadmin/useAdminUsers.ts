import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";

/**
 * Gestione utenti a livello di piattaforma (F2-01 · F2-02 · F2-03).
 *
 * Prima non esisteva: 947 utenti erano raggiungibili solo passando dall'azienda
 * di appartenenza, e l'unico elenco globale — il selettore di quick login — si
 * fermava a 300 profili. Il modello dati c'era già per intero (telefono, blocco,
 * tentativi falliti su profiles; IP, dispositivo e revoca su user_sessions):
 * mancava il modo di interrogarlo.
 */

export interface AdminUserRow {
  id: string;
  email: string | null;
  nome: string | null;
  telefono: string | null;
  azienda_id: string | null;
  azienda_nome: string | null;
  ruoli: string[] | null;
  bloccato: boolean;
  motivo_blocco: string | null;
  bloccato_fino: string | null;
  tentativi_falliti: number;
  ultimo_login?: string|null;
  temporaneo?:boolean;
  blocco_manuale?: boolean;
  senza_profilo?: boolean;
  ultimo_accesso: string | null;
  sessioni_attive: number;
  creato_il: string;
  totale: number;
}

export interface AdminUserSession {
  id: string;
  azienda_nome: string | null;
  ip: string | null;
  dispositivo: string | null;
  browser: string | null;
  sistema: string | null;
  iniziata_il: string;
  ultima_attivita: string | null;
  attiva: boolean;
  revocata_da: string | null;
  motivo_revoca: string | null;
}

export interface AdminUsersFilters {
  search?: string;
  role?: string | null;
  companyId?: string | null;
  group?: string | null;
  stato?: "attivi" | "bloccati" | "mai_entrati" | null;
  page?: number;
  pageSize?: number;
  scope?: string;
  sort?: string;
  asc?: boolean;
}

export function useAdminUsers(filters: AdminUsersFilters) {
  const pageSize = filters.pageSize ?? 50;
  const page = filters.page ?? 0;

  return useQuery({
    queryKey: [
      "admin-users", filters.search ?? "", filters.role ?? null,
      filters.companyId ?? null, filters.group ?? null, filters.stato ?? null, page, pageSize, filters.scope, filters.sort, filters.asc,
    ],
    queryFn: async ({signal}) => {
      const args = {
        p_search: filters.search?.trim() || null, p_role: filters.role || null,
        p_group: filters.group || null, p_company_id: filters.companyId || null,
        p_stato: filters.stato || null, p_limit: pageSize, p_offset: page * pageSize,
      };
      const result = await supabase.rpc("admin_directory_v2" as never, {
        ...args, p_scope:filters.scope || "all", p_sort:filters.sort || "activity", p_asc:!!filters.asc,
      } as never).abortSignal(signal);
      const legacy = result.error?.code === "PGRST202";
      const {data,error} = legacy ? await supabase.rpc("admin_search_directory_users" as never,args as never).abortSignal(signal) : result;
      if (error) throw error;
      const rows = ((data ?? []) as unknown as AdminUserRow[]).map(row=>({
        ...row, temporaneo:!!row.bloccato_fino && Date.parse(row.bloccato_fino)>Date.now(), blocco_manuale:row.blocco_manuale ?? row.bloccato,
        bloccato:row.bloccato || (!!row.bloccato_fino && Date.parse(row.bloccato_fino)>Date.now()),
      }));
      return { rows, total: Number(rows[0]?.totale ?? 0), legacy };
    },
    refetchInterval:60_000,
    staleTime: 30_000,
    // Do not expose actionable accounts from the previous filter while loading.
  });
}

export function useAdminUserSessions(userId: string | null, page=0) {
  return useQuery({
    queryKey: ["admin-user-sessions", userId,page],
    enabled: !!userId,
    queryFn: async () => {
      type Detail = {sessions:AdminUserSession[];shared:{id:string;name:string}[];events:{action:string;created_at:string}[]};
      const response=await supabase.rpc("admin_directory_detail" as never,{p_user_id:userId,p_offset:page*20} as never);
      if (!response.error) return response.data as unknown as Detail;
      if (response.error.code!=="PGRST202") throw response.error;
      const { data, error } = await supabase.rpc("admin_user_sessions" as never, {
        p_user_id: userId,
        p_limit: 20,
      } as never);
      if (error) throw error;
      return {sessions:(data ?? []) as unknown as AdminUserSession[],shared:null,events:null};
    },
    staleTime: 30_000,
  });
}

/** Revoca e blocco chiudono gli accessi veri (auth.sessions), non solo le righe dell'elenco. */
function dispositiviDisconnessi(n: number | undefined): string {
  const accessi = n ?? 0;
  if (accessi === 0) return "Nessun dispositivo era collegato.";
  return accessi === 1 ? "Disconnesso da 1 dispositivo." : `Disconnesso da ${accessi} dispositivi.`;
}

export function useAdminUserActions() {
  const queryClient = useQueryClient();

  const invalida = () => {
    queryClient.invalidateQueries({ queryKey: ["admin-users"] });
    queryClient.invalidateQueries({ queryKey: ["admin-user-sessions"] });
  };

  const setBlocked = useMutation({
    mutationFn: async (v: { userId: string; blocked: boolean; reason?: string }) => {
      const { data, error } = await supabase.rpc("admin_set_user_blocked" as never, {
        p_user_id: v.userId, p_blocked: v.blocked, p_reason: v.reason ?? null,
      } as never);
      if (error) throw error;
      const res = data as unknown as { error?: string; sessioni_chiuse?: number; accessi_chiusi?: number };
      if (res?.error) throw new Error(res.error);
      return res;
    },
    onSuccess: (res, v) => {
      invalida();
      toast.success(v.blocked ? "Utente bloccato" : "Utente sbloccato", {
        description: v.blocked && res?.accessi_chiusi ? dispositiviDisconnessi(res.accessi_chiusi) : undefined,
      });
    },
    onError: (e: Error) => toast.error("Operazione non riuscita", { description: e.message }),
  });

  const revokeSessions = useMutation({
    mutationFn: async (v: { userId: string; sessionId?: string }) => {
      const { data, error } = await supabase.rpc("admin_revoke_user_sessions" as never, {
        p_user_id: v.userId, p_session_id: v.sessionId ?? null,
      } as never);
      if (error) throw error;
      return data as unknown as { sessioni_revocate?: number; accessi_chiusi?: number };
    },
    onSuccess: (res) => {
      invalida();
      toast.success(`${res?.sessioni_revocate ?? 0} sessioni revocate`, {
        description: dispositiviDisconnessi(res?.accessi_chiusi),
      });
    },
    onError: (e: Error) => toast.error("Revoca non riuscita", { description: e.message }),
  });

  const resetPassword = useMutation({
    mutationFn: async (userId: string) => {
      const { data,error } = await supabase.functions.invoke("reset-customer-password", {
        body: { userId },
      });
      if (error) throw error;
      if (!data?.success) throw new Error("Reset non confermato");
      return data;
    },
    onSuccess: () =>
      toast.success("Password reimpostata", {
        description: "Invio email richiesto. Consegna non confermata.",
      }),
    onError: (e: Error) => toast.error("Reset non riuscito", { description: e.message }),
  });

  return { setBlocked, revokeSessions, resetPassword };
}
