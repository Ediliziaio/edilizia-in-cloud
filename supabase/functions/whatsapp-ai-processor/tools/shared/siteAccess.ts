import type { ToolCtx } from "./types.ts";

/**
 * Null means company-wide office access; workers see only actual assignments.
 * Stesse fonti dell'app Campo (src/lib/campo/assignments.ts): l'assegnazione
 * diretta al cantiere e il dipendente nella squadra della commessa
 * (order_employees, dove stanno quasi tutte le assegnazioni), più le fasi.
 */
export async function assignedSiteIds(ctx: ToolCtx, day = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome" }).format(new Date())): Promise<Set<string> | null> {
  if (ctx.kind === "unknown") return new Set();
  if (ctx.kind === "admin") return null;
  if (ctx.kind === "ufficio") {
    if (!ctx.soloMieiMagazzini) return null;
    if (!ctx.user_id) return new Set();
    const { data, error } = await ctx.supabase.rpc("silvio_commesse_visibili", { p_company_id: ctx.company_id, p_user_id: ctx.user_id });
    if (error || !Array.isArray(data)) throw new Error("site_assignments_unavailable");
    return new Set(data.map((r: { id: string }) => r.id));
  }
  const ids = new Set<string>();
  if (ctx.user_id) {
    const { data, error } = await ctx.supabase.from("order_campo_assignments")
      .select("order_id,data_inizio,data_fine_prevista").eq("company_id", ctx.company_id).eq("user_id", ctx.user_id);
    if (error) throw new Error("site_assignments_unavailable");
    for (const row of data ?? []) if ((!row.data_inizio || row.data_inizio <= day) && (!row.data_fine_prevista || row.data_fine_prevista >= day)) ids.add(row.order_id);
  }
  const dipendenti = new Set<string>(ctx.employee_id ? [ctx.employee_id] : []);
  if (ctx.user_id && !ctx.employee_id) {
    const { data, error } = await ctx.supabase.from("employees").select("id")
      .eq("company_id", ctx.company_id).eq("user_id", ctx.user_id);
    if (error) throw new Error("site_assignments_unavailable");
    for (const row of data ?? []) dipendenti.add(row.id);
  }
  if (dipendenti.size > 0) {
    const { data, error } = await ctx.supabase.from("order_employees")
      .select("order_id").in("employee_id", [...dipendenti]);
    if (error) throw new Error("site_assignments_unavailable");
    for (const row of data ?? []) ids.add(row.order_id);
  }
  if (ctx.employee_id) {
    const { data, error } = await ctx.supabase.from("order_phase_assignments")
      .select("order_id").eq("company_id", ctx.company_id).eq("employee_id", ctx.employee_id);
    if (error) throw new Error("site_assignments_unavailable");
    for (const row of data ?? []) ids.add(row.order_id);
  }
  if (ctx.user_id || ctx.employee_id) {
    // Il processor è service_role: la RPC dell'app basata su auth.uid() non
    // rappresenterebbe il mittente WhatsApp. Questa lettura privata al worker
    // usa esclusivamente l'identità già verificata, mai argomenti del modello.
    const { data, error } = await ctx.supabase.rpc("programmazione_cantieri_operatore", {
      p_company_id: ctx.company_id, p_user_id: ctx.user_id,
      p_employee_id: ctx.employee_id, p_giorno: day,
    });
    if (error) {
      // Compatibilità con il rollout locale non ancora applicato: le fonti
      // native restano valide, senza inventare nuovi accessi. Gli altri errori
      // fermano la scelta; una fonte non letta non prova che sia vuota.
      const endpointMancante = error.code === "PGRST202" || (error.code === "42883" && /function\s+(?:public\.)?programmazione_cantieri_operatore\s*\([^\n)]*\)\s+does not exist/i.test(error.message ?? ""));
      if (!endpointMancante) throw new Error("site_assignments_unavailable");
    } else {
      if (!Array.isArray(data)) throw new Error("site_assignments_unavailable");
      for (const row of data as Array<{ order_id?: unknown }>) {
        if (typeof row.order_id !== "string") throw new Error("site_assignments_unavailable");
        ids.add(row.order_id);
      }
    }
  }
  return ids;
}

export async function requireSiteAccess(ctx: ToolCtx, id: string): Promise<void> {
  const assigned = await assignedSiteIds(ctx);
  if (assigned && !assigned.has(id)) throw new Error("Cantiere non assegnato a questa persona.");
  const { data, error } = await ctx.supabase.from("orders").select("id").eq("company_id", ctx.company_id).eq("id", id)
    .is("deleted_at", null).maybeSingle();
  if (error || !data) throw new Error("Cantiere non disponibile in questa azienda.");
}
