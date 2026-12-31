import { supabase } from "@/integrations/supabase/client";
import { righeMagazzino } from "@/lib/magazzino/righeMagazzino";
import { shiftWorkDay } from "@/lib/campo/workDay";
import { loadDashboardRows, type DashboardTask } from "./dashboardTasks";
import { giornoRoma } from "./squadra";
import { capacity, type Horizon } from "./taskControl";

/** Ore libere di ciascuno per periodo, da calendario, presenze e assenze approvate. Serve il permesso sul personale. */
export async function disponibilita(company: string, today: string, horizon: Horizon) {
  const until = shiftWorkDay(today, horizon - 1);
  const [staff, leave, records] = await Promise.all([
    loadDashboardRows((a, b) => supabase.from("hr_profili").select("id,user_id,giorni_lavorativi,ore_giornaliere")
      .eq("company_id", company).order("id").range(a, b)),
    loadDashboardRows((a, b) => supabase.from("hr_richieste").select("id,profilo_id,user_id,data_inizio,data_fine,ore_richieste")
      .eq("company_id", company).eq("stato", "approvata").lte("data_inizio", until).gte("data_fine", today).order("id").range(a, b)),
    loadDashboardRows((a, b) => supabase.from("hr_giornate").select("id,profilo_id,data,ore_previste,ore_lavorate")
      .eq("company_id", company).gte("data", today).lte("data", until).order("id").range(a, b)),
  ]);
  return new Map(staff.filter(p => p.user_id).map(p => [p.user_id!, capacity(p, today, leave, records, horizon)]));
}

const CHIUSA = /^(conclus[ao]|chius[ao]|completat[ao]|fine lavori|lavori conclusi)$/i;
const ARRIVATO = ["in_magazzino", "in_cantiere", "disponibile"];

/** Per ogni commessa: acconto incassato, materiale arrivato, cantiere concluso. Ogni dato vuole il suo permesso. */
export async function segnaliCommesse(company: string, payments: boolean, warehouse: boolean) {
  const [list, states, paid] = await Promise.all([
    loadDashboardRows((a, b) => supabase.from("orders").select("id,order_code,current_status_id")
      .eq("company_id", company).is("deleted_at", null).order("id").range(a, b)),
    loadDashboardRows((a, b) => supabase.from("order_statuses").select("id,name").eq("company_id", company).order("id").range(a, b)),
    payments ? loadDashboardRows((a, b) => supabase.from("orders").select("id")
      .eq("company_id", company).is("deleted_at", null).eq("deposit_paid", true).order("id").range(a, b)) : [],
  ]);
  const closed = new Set(states.filter(s => CHIUSA.test(s.name.trim())).map(s => s.id));
  const conAcconto = new Set(paid.map(o => o.id));
  const ready = new Set<string>();
  // Con lo stato che dicono ordini e bolle: quello scritto sulla riga non avanza quando la merce arriva.
  if (warehouse) for (const item of await loadDashboardRows((a, b) => righeMagazzino(company, "id,order_id")
    .in("status", ARRIVATO).order("id").range(a, b) as unknown as PromiseLike<{ data: { id: string; order_id: string }[] | null; error: { message: string } | null }>)) ready.add(item.order_id);
  return list.map(o => ({
    id: o.id, label: o.order_code || o.id.slice(0, 8),
    paid: conAcconto.has(o.id), closed: closed.has(o.current_status_id || ""), ready: ready.has(o.id),
  }));
}

/** Costo orario di chi l'ha chiusa, valido il giorno della chiusura. Manca dove il dato non è certo. */
export async function costiOrari(company: string, today: string, rows: DashboardTask[]) {
  const [profiles, history] = await Promise.all([
    loadDashboardRows((a, b) => supabase.from("hr_profili").select("id,user_id,employee_id").eq("company_id", company).order("id").range(a, b)),
    loadDashboardRows((a, b) => supabase.from("costi_orari_storico").select("id,risorsa_id,valido_dal,costo_orario")
      .eq("company_id", company).eq("tipo", "dipendente").lte("valido_dal", today)
      .order("valido_dal", { ascending: false }).order("id").range(a, b)),
  ]);
  const result = new Map<string, number>();
  for (const r of rows) {
    if (!r.assigned_to || !r.completed_at || r.actual_hours == null) continue;
    const date = giornoRoma(new Date(r.completed_at));
    const profile = profiles.filter(x => x.user_id === r.assigned_to);
    if (profile.length !== 1 || !profile[0].employee_id) continue;
    const rate = history.find(x => x.risorsa_id === profile[0].employee_id && (x.valido_dal === "-infinity" || x.valido_dal <= date));
    if (rate?.costo_orario != null) result.set(r.id, rate.costo_orario);
  }
  return result;
}

/** Caricata soltanto su richiesta nella regia con accesso al personale. */
export async function competenzeSquadra(company: string, today: string) {
  const [profili, skills] = await Promise.all([
    loadDashboardRows((a,b) => supabase.from("hr_profili").select("id,user_id,employee_id")
      .eq("company_id",company).order("id").range(a,b)),
    loadDashboardRows((a,b) => supabase.from("employee_skills").select("id,employee_id,skill_key,certificate_expiry,proficiency_level")
      .eq("company_id",company).order("id").range(a,b)),
  ]);
  const utenti = new Map(profili.map(p => [p.employee_id,p.user_id]));
  const indice = new Map<string,Set<string>>();
  for (const s of skills) {
    const id = utenti.get(s.employee_id);
    if (!id || s.proficiency_level <= 0 || (s.certificate_expiry && s.certificate_expiry < today)) continue;
    if (!indice.has(id)) indice.set(id,new Set());
    indice.get(id)!.add(s.skill_key);
  }
  return indice;
}
