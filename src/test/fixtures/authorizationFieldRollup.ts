import { readFileSync } from "node:fs";

/** Native bodies extracted from immutable history; only source visibility is a
 * controlled predicate here. The full-history fixture uses the real predicates. */
const native = (file: string, name: string) => {
  const sql = readFileSync("supabase/migrations/" + file, "utf8");
  const m = new RegExp(
    "create(?:\\s+or\\s+replace)?\\s+function\\s+" +
      name.replaceAll(".", "\\.") +
      "\\(",
    "i",
  ).exec(sql);
  if (!m) throw Error("Missing native function " + name);
  const tail = sql.slice(m.index),
    d = /\bas\s+(\$\w*\$)/i.exec(tail);
  if (!d) throw Error("Missing native body " + name);
  const end = tail.indexOf(d[1], d.index + d[0].length);
  if (end < 0) throw Error("Unterminated native body " + name);
  return tail.slice(0, end + d[1].length + 1);
};
const commercial = "20290801123100_commercial_resource_access.sql";
export const authorizationFieldRollupFenceFixture = `
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS commessa_generale_id uuid,ADD COLUMN IF NOT EXISTS percentuale_avanzamento integer,ADD COLUMN IF NOT EXISTS updated_at timestamptz DEFAULT now(),ADD COLUMN IF NOT EXISTS description text,ADD COLUMN IF NOT EXISTS commercial_pipeline_id uuid,ADD COLUMN IF NOT EXISTS commercial_calendar_id uuid,ADD COLUMN IF NOT EXISTS commercial_opportunity_id uuid;
${native(commercial, "private.commercial_system_writer")}
${native(commercial, "private.commercial_uuid")}
CREATE FUNCTION private.commercial_resource_exists(uuid,text,uuid) RETURNS boolean LANGUAGE sql STABLE AS $$SELECT EXISTS(SELECT 1 FROM public.companies c WHERE c.id=$1)$$;
CREATE FUNCTION private.commercial_actor_scope_allowed(uuid,uuid,uuid,uuid,uuid,text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$SELECT $1 IS NOT NULL AND EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=$1 AND p.company_id=$2 AND NOT p.is_blocked) AND($3 IS NULL OR EXISTS(SELECT 1 FROM public.user_roles r WHERE r.user_id=$1 AND r.role IN('company_admin','super_admin')))$$;
${native(commercial, "private.commercial_scope_guard")}
REVOKE ALL ON FUNCTION private.commercial_scope_guard() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.commercial_scope_guard() TO service_role;
CREATE TRIGGER a_commercial_scope_guard BEFORE INSERT OR UPDATE ON public.orders FOR EACH ROW EXECUTE FUNCTION private.commercial_scope_guard();
`;

let progress = native(
  "20281007150000_peso_media_avanzamento.sql",
  "public.recompute_order_progress",
);
const patch = readFileSync(
  "supabase/migrations/20290322133000_avanzamenti_e_mezzi_senza_costo.sql",
  "utf8",
);
for (const name of ["fasi", "vuoto", "fine"]) {
  const literal = (suffix: string) => {
    const found = new RegExp(
      name + "_" + suffix + " constant text := '((?:''|[^'])*)';",
    ).exec(patch);
    if (!found) throw Error("Missing native rollup patch " + name);
    return found[1].replaceAll("''", "'");
  };
  const old = literal("vecchio");
  if (!progress.includes(old))
    throw Error("Native rollup boundary missing " + name);
  progress = progress.replace(old, literal("nuovo"));
}
export const authorizationFieldNativeRollupFixture = `
ALTER TABLE public.company_fasi_settings ADD COLUMN peso_media text DEFAULT 'uguale';
${native("20290502081700_anteprima_annullo_rapportino.sql", "private.fase_percentuale_da_voci")}
${native("20290502081700_anteprima_annullo_rapportino.sql", "public.fase_avanzamento_derivato")}
${native("20281007130000_sottofasi_commessa.sql", "public.fase_deriva_da_sottofasi")}
${native("20281007130000_sottofasi_commessa.sql", "public.ricalcola_fase_da_sottofasi")}
${native("20281007130000_sottofasi_commessa.sql", "public.trg_sottofasi_ricalcola")}
${native("20271214000003_order_progress_rollup.sql", "public.trg_owp_recompute_order_progress")}
${progress}
REVOKE ALL ON FUNCTION private.fase_percentuale_da_voci(uuid,jsonb),public.fase_avanzamento_derivato(uuid,text,text),public.fase_deriva_da_sottofasi(),public.ricalcola_fase_da_sottofasi(uuid),public.trg_sottofasi_ricalcola(),public.trg_owp_recompute_order_progress(),public.recompute_order_progress(uuid) FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER trg_fase_deriva_da_sottofasi BEFORE UPDATE ON public.order_work_phases FOR EACH ROW EXECUTE FUNCTION public.fase_deriva_da_sottofasi();
CREATE TRIGGER trg_sottofasi_ricalcola AFTER INSERT OR DELETE OR UPDATE OF fatta,peso,percentuale ON public.order_work_subphases FOR EACH ROW EXECUTE FUNCTION public.trg_sottofasi_ricalcola();
CREATE TRIGGER trg_order_work_phases_progress AFTER INSERT OR DELETE OR UPDATE OF percentuale,status,start_date,end_date,importo_venduto ON public.order_work_phases FOR EACH ROW EXECUTE FUNCTION public.trg_owp_recompute_order_progress();
`;
