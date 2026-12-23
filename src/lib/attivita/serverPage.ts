import { supabase } from "@/integrations/supabase/client";
export const TASK_PAGE_SIZE = 50;
/** Bacheca, calendario e agenda mostrano gruppi interi: più righe per volta, chieste a blocchi. */
export const TASK_BOARD_SIZE = 300;
/** Quante righe accetta il server in una richiesta. */
const BLOCCO = 100;
export type TaskReport = {
 total: number; completed: number; avgHours: number | null; sample: number;
 statuses: Record<string,number>; priorities: Record<string,number>;
 categories: Record<string,number>; days: Record<string,number>;
};
export type TaskPageSummary = {
 report?: TaskReport | null; columns?: Record<string,number> | null;
 ids: string[]; total: number; filtered_total: number;
 stats: { active: number; inReview: number; expiring: number; overdue: number; completedThisWeek: number };
 statuses: string[]; assignees: { id: string; name: string }[];
};
export const EMPTY_TASK_STATS = { active: 0, inReview: 0, expiring: 0, overdue: 0, completedThisWeek: 0 };
export const TASK_PAGE_COLUMNS = `*, assigned_profile:profiles!tasks_assigned_to_fkey(first_name,last_name), order:orders!tasks_order_id_fkey(description,order_code,deleted_at), stock_item:warehouse_stock!tasks_stock_item_id_fkey(name), cost:company_costs!tasks_cost_id_fkey(name), contact:marketing_contacts!tasks_contact_id_fkey(first_name,last_name), opportunity:marketing_opportunities!tasks_opportunity_id_fkey(name)`;
export async function fetchTaskRows(companyId: string, ids: string[], team: boolean) {
 if (!ids.length) return [];
 const blocchi: string[][] = [];
 for (let da = 0; da < ids.length; da += BLOCCO) blocchi.push(ids.slice(da, da + BLOCCO));
 return (await Promise.all(blocchi.map(blocco => leggiRighe(companyId, blocco, team)))).flat();
}
async function leggiRighe(companyId: string, ids: string[], team: boolean) {
 const { data, error } = await supabase.from((team ? "tasks" : "tasks_personali_e_aree") as "tasks")
  .select(TASK_PAGE_COLUMNS).eq("company_id", companyId).in("id", ids);
 if (error) throw error;
 const creatorIds = [...new Set((data ?? []).map(row => row.created_by).filter(Boolean))] as string[];
 const creators = new Map<string, unknown>();
 if (creatorIds.length) {
  const {data: profiles, error: profileError} = await supabase.from("profiles").select("id,first_name,last_name")
   .eq("company_id",companyId).in("id",creatorIds);
  if (profileError) throw profileError;
  for(const profile of profiles ?? []) creators.set(profile.id,profile);
 }
 const rows = new Map((data ?? []).map(row => [row.id, {...row,creator_profile: creators.get(row.created_by ?? "") ?? null}]));
 // The second read applies current RLS again, so a revocation between requests hides the row.
 return ids.map(id => rows.get(id)).filter(row => row && !row.order?.deleted_at);
}
export async function fetchTaskPage(companyId: string, team: boolean, filters: Record<string, string>, offset: number, today: string, size = TASK_PAGE_SIZE) {
 const elenco = async (da: number, limite: number, filtri: Record<string, string>) => {
  const { data, error } = await supabase.rpc("attivita_elenco_pagina" as never, {
   p_company: companyId, p_team: team, p_filters: filtri, p_offset: da, p_limit: limite, p_today: today,
  } as never);
  if (error) throw error; // No full-scan fallback: a missing local RPC is a visible backend error.
  const summary = data as unknown as TaskPageSummary;
  if (!summary || !Array.isArray(summary.ids) || summary.ids.length > limite || !Number.isSafeInteger(summary.filtered_total) || !Number.isSafeInteger(summary.total)) throw new Error("Risposta attività non valida");
  return summary;
 };
 const summary = await elenco(offset, Math.min(size, BLOCCO), filters);
 const fine = Math.min(offset + size, summary.filtered_total);
 const altri: Promise<TaskPageSummary>[] = [];
 // I conteggi sono già nella prima risposta: dopo servono solo le righe.
 for (let da = offset + BLOCCO; da < fine; da += BLOCCO) altri.push(elenco(da, Math.min(BLOCCO, fine - da), { ...filters, columns: "false", report: "false" }));
 // Fra una richiesta e l'altra una riga può cambiare posto: non si mostra due volte.
 const ids = [...new Set([...summary.ids, ...(await Promise.all(altri)).flatMap(blocco => blocco.ids)])];
 return { ...summary, ids, tasks: await fetchTaskRows(companyId, ids, team) };
}
