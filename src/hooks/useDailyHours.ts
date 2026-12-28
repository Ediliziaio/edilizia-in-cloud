import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { costiOreIndividuali } from "@/lib/authorization/consultazioniAccess";
import { usePermissions } from "@/hooks/usePermissions";
import { supabase } from "@/integrations/supabase/client";
import { refreshWorkQueries } from "@/lib/orders/refreshWorkQueries";
import {
  assertDailyHoursCompany, dailyHoursRegister, type DailyHoursPerson, type DailyHoursOrder,
  type DailyHoursRecord, type DailyHoursTeam, type DailyHoursType,
} from "@/lib/orders/dailyHours";
import { finestreAnnuali } from "@/lib/orders/orePersone";
import { oggiRoma } from "@/hooks/useOperai";

type RegistroResponse = { company_id?: string; records?: DailyHoursRecord[] };
type RpcResult<T> = { data: T | null; error: { message: string; code?: string } | null };
const rpc = supabase.rpc.bind(supabase) as unknown as <T>(name: string, params?: Record<string, unknown>) => Promise<RpcResult<T>>;

function dayString(value: number) { return new Date(value).toISOString().slice(0, 10); }

async function readReports(companyId: string, orderId: string | undefined, start: string, end: string): Promise<DailyHoursRecord[]> {
  const response = await rpc<RegistroResponse>("hr_registro_leggi_ore", { p_order_id: orderId ?? null, p_da: start, p_a: end });
  if (response.error?.message.startsWith("Troppi risultati") && start < end) {
    const day = 86_400_000;
    const from = Date.parse(start), to = Date.parse(end);
    const middle = from + Math.floor((to - from) / day / 2) * day;
    const pages = await Promise.all([
      readReports(companyId, orderId, start, dayString(middle)),
      readReports(companyId, orderId, dayString(middle + day), end),
    ]);
    return pages.flat();
  }
  if (response.error) throw new Error(response.error.message);
  assertDailyHoursCompany(response.data, companyId);
  return response.data?.records ?? [];
}

export interface DailyHoursSaveInput {
  requestId: string;
  orderId: string;
  employeeId: string;
  day: string;
  hours: number;
  overtime?: number;
  activity?: string;
  hourType?: DailyHoursType;
  note: string;
  teamId?: string;
}
export interface DailyHoursCorrectionInput extends Omit<DailyHoursSaveInput, "teamId"> {
  reportId: string;
  version: string;
  previousOrderId: string;
  reason: string;
}
export interface DailyHoursAssignment {
  reportId: string;
  version: string;
  orderId: string;
  groupId: string;
  employeeIds: string[];
  reason: string;
}
export type DailyHoursSaved = { id: string; stato: string; da_valorizzare: boolean };

function entryParameters(input: Omit<DailyHoursSaveInput, "requestId">) {
  return {
    p_commessa: input.orderId, p_persona: input.employeeId, p_data: input.day,
    p_ordinarie: input.hours, p_straordinario: input.overtime ?? 0, p_attivita: input.activity ?? "", p_note: input.note, p_tipologia: input.hourType ?? null,
  };
}

export function useDailyHours(orderId?: string, periodo?: { da: string; a: string }, options?: { enabled?: boolean }) {
  const { effectiveCompany, role, user, viewAsUserId, viewAsRole } = useAuth();
  const p = costiOreIndividuali(usePermissions());
  const qc = useQueryClient();
  const companyId = effectiveCompany?.id;
  const allowed = !!companyId && !p.isLoading && !p.actionPolicyInvalid && p.canViewOrders && p.canViewEmployees && p.canViewGiornaleLavori;
  const showCosts = allowed && p.canViewCosts;
  const canEdit = allowed && p.canEditOrders && ["super_admin", "company_admin", "company_staff"].includes(role ?? "");
  const [month, setMonth] = useState(oggiRoma().slice(0, 7));
  const scope = [user?.id, role, viewAsUserId, viewAsRole, p.actionPermissionsRevision];
  const query = useQuery({
    queryKey: ["daily-hours", companyId, orderId, periodo ? `${periodo.da}..${periodo.a}` : month, showCosts, ...scope],
    enabled: allowed && options?.enabled !== false,
    queryFn: async () => {
      const start = periodo?.da ?? month + "-01";
      const days = new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).getDate();
      const stop = periodo?.a ?? `${month}-${days}`;
      const windows = finestreAnnuali(start, stop);
      // The legacy read has a 1,000-row cap. Split full date windows rather than showing a clipped total.
      const reports = Promise.all((windows.length ? windows : [{ da: start, a: stop }])
        .map(w => readReports(companyId!, orderId, w.da, w.a))).then(pages => pages.flat());
      let jobsQuery = supabase.from("orders").select("id,order_code,description,work_address,indirizzo_lavori").eq("company_id", companyId!)
        .is("deleted_at", null).order("created_at", { ascending: false }).limit(1000);
      if (orderId) jobsQuery = jobsQuery.eq("id", orderId);
      const [people, jobs, rows] = await Promise.all([
        supabase.from("employees").select("id,user_id,first_name,last_name,is_active,ore_settimana").eq("company_id", companyId!).order("first_name").limit(1000),
        jobsQuery, reports,
      ]);
      if (people.error) throw people.error;
      if (jobs.error) throw jobs.error;
      if ([people.data, jobs.data].some(rows => (rows?.length ?? 0) >= 1000)) throw new Error("Troppi risultati: restringi il periodo o apri la singola commessa.");
      const employees: DailyHoursPerson[] = (people.data ?? []).map(e => ({
        id: e.id, userId: e.user_id, name: [e.first_name, e.last_name].filter(Boolean).join(" "),
        active: e.is_active, weeklyHours: e.ore_settimana,
      }));
      const orders: DailyHoursOrder[] = (jobs.data ?? []).map(o => ({
        id: o.id, code: o.order_code?.trim() || null, description: o.description?.trim(),
        address: o.work_address?.trim() || o.indirizzo_lavori?.trim() || null,
        name: [o.order_code, o.description].filter(Boolean).join(" · "),
      }));
      return { people: employees, activePeople: employees.filter(e => e.active), orders, ...dailyHoursRegister(rows, employees, showCosts) };
    },
  });
  const teams = useQuery({
    queryKey: ["hr-registro-squadre", companyId, ...scope],
    enabled: canEdit && options?.enabled !== false,
    queryFn: async () => {
      const response = await rpc<{ company_id?: string; teams: DailyHoursTeam[] }>("hr_registro_squadre");
      if (response.error) throw new Error(response.error.message);
      assertDailyHoursCompany(response.data, companyId!);
      return response.data?.teams ?? [];
    },
  });
  async function refresh(orderIds: string[]) {
    for (const id of new Set(orderIds)) refreshWorkQueries(qc, id, companyId);
    await Promise.all(["daily-hours", "hr-labor-reconciliation", "hr-giornate"].map(k => qc.invalidateQueries({ queryKey: [k] })));
  }
  return {
    allowed, canEdit, showCosts, companyId, month, setMonth,
    loading: query.isPending,
    ...({ fetching: query.isFetching, dataUpdatedAt: query.dataUpdatedAt } as { fetching?: boolean; dataUpdatedAt?: number }),
    error: query.error?.message ?? null, data: allowed ? query.data : undefined, retry: () => { if (allowed && options?.enabled !== false) void query.refetch(); },
    teams: canEdit ? teams.data : undefined, teamsError: teams.error?.message,
    refresh,
    async save(input: DailyHoursSaveInput, deferredRefresh = false) {
      if (!canEdit) throw new Error("Non hai il permesso di registrare ore.");
      const { data, error } = await rpc<DailyHoursSaved>("hr_registro_salva_ore", {
        p_richiesta: input.requestId, p_squadra: input.teamId || null, ...entryParameters(input),
      });
      if (error || !data) throw new Error(error?.message ?? "Nessuna conferma di salvataggio: riprova la stessa richiesta.");
      if (!deferredRefresh) await refresh([input.orderId]);
      return data;
    },
    async correct(input: DailyHoursCorrectionInput, deferredRefresh = false) {
      if (!canEdit) throw new Error("Non hai il permesso di rettificare ore.");
      const { data, error } = await rpc<DailyHoursSaved>("hr_registro_rettifica_ore", {
        p_id: input.reportId, p_versione: input.version, p_motivo: input.reason, p_richiesta: input.requestId, ...entryParameters(input),
      });
      if (error || !data) throw new Error(error?.message ?? "Impossibile confermare la rettifica. Aggiorna il registro prima di riprovare.");
      if (!deferredRefresh) await refresh([input.previousOrderId, input.orderId]);
      return data;
    },
    async assign(input: DailyHoursAssignment) {
      if (!canEdit) throw new Error("Non hai il permesso di attribuire ore.");
      const { error } = await rpc("hr_registro_attribuisci_ore", {
        p_id: input.reportId, p_versione: input.version, p_gruppo: input.groupId, p_persone: input.employeeIds, p_motivo: input.reason,
      });
      if (error) throw new Error(error.message);
      await refresh([input.orderId]);
    },
    async cancel(id: string, updatedAt: string, jobId: string) {
      if (!canEdit) throw new Error("Non hai il permesso di annullare ore.");
      const { error } = await rpc("hr_registro_annulla_ore", { p_id: id, p_updated_at: updatedAt });
      if (error) throw new Error(error.message);
      await refresh([jobId]);
    },
  };
}

export type DailyHoursController = ReturnType<typeof useDailyHours>;
