import { readFileSync } from "node:fs";

/** Extract real historical guards, rather than duplicate their rules in mocks.
 * This remains a controlled synthetic schema, not the complete live chain. */
const nativeFunction = (file: string, name: string) => {
  const source = readFileSync(file, "utf8"),
    start = source.indexOf(`create or replace function public.${name}(`);
  if (start < 0) throw Error(`Missing native guard ${name}`);
  const tail = source.slice(start),
    delimiter = tail.match(/\bas\s+(\$\w*\$)/i);
  if (!delimiter || delimiter.index === undefined)
    throw Error(`Missing guard body ${name}`);
  const end = tail.indexOf(delimiter[1], delimiter.index + delimiter[0].length);
  if (end < 0) throw Error(`Unterminated native guard ${name}`);
  return tail.slice(0, end + delimiter[1].length + 1);
};
let phase = nativeFunction(
  "supabase/migrations/20281006150000_fasi_campi_protetti.sql",
  "fase_campi_protetti",
);
const corrections = readFileSync(
  "supabase/migrations/20281019100000_secondo_controllo_materiali_cantiere.sql",
  "utf8",
);
const phasePatch = corrections.slice(
  corrections.indexOf("select pg_temp.correggi('public.fase_campi_protetti()'"),
);
const pattern = phasePatch.match(/\$re\$([\s\S]*?)\$re\$/)?.[1],
  replacement = phasePatch.match(/\$to\$([\s\S]*?)\$to\$/)?.[1];
if (!pattern || !replacement || !new RegExp(pattern).test(phase))
  throw Error("Native phase state-rule patch missing");
phase = phase.replace(new RegExp(pattern), (_match, group: string) =>
  replacement.replace("\\1", group),
);

export const authorizationFieldStateFixture = `
ALTER TABLE public.order_work_phases ADD COLUMN completata_da uuid,ADD COLUMN updated_at timestamptz DEFAULT now();
ALTER TABLE public.order_work_subphases ADD COLUMN fatta_da uuid,ADD COLUMN updated_at timestamptz DEFAULT now(),ADD COLUMN a_movimenti boolean DEFAULT false,ADD COLUMN modo_avanzamento text,ADD COLUMN quantita_contratto numeric,ADD COLUMN unita_contratto text;
CREATE TABLE public.company_fasi_settings(company_id uuid PRIMARY KEY,chi_spunta text NOT NULL DEFAULT 'tutti');
CREATE FUNCTION public.get_order_company_id(uuid) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$SELECT o.company_id FROM public.orders o WHERE o.id=$1$$;
CREATE FUNCTION public.fasi_regola_chi_spunta(p_company_id uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$SELECT coalesce((SELECT s.chi_spunta FROM public.company_fasi_settings s WHERE s.company_id=$1),'tutti')$$;
${phase}
${nativeFunction("supabase/migrations/20290630130000_avanzamento_colonne_protette.sql", "sottofase_guardia")}
${nativeFunction("supabase/migrations/20281207100000_avanzamento_della_sottofase.sql", "sottofase_avanzamento_coerente")}
REVOKE ALL ON FUNCTION public.fase_campi_protetti(),public.sottofase_guardia(),public.sottofase_avanzamento_coerente() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER trg_fase_campi_protetti BEFORE INSERT OR UPDATE ON public.order_work_phases FOR EACH ROW EXECUTE FUNCTION public.fase_campi_protetti();
CREATE TRIGGER trg_sottofasi_a_avanzamento BEFORE INSERT OR UPDATE OF fatta,percentuale ON public.order_work_subphases FOR EACH ROW EXECUTE FUNCTION public.sottofase_avanzamento_coerente();
CREATE TRIGGER trg_sottofasi_guardia BEFORE INSERT OR UPDATE ON public.order_work_subphases FOR EACH ROW EXECUTE FUNCTION public.sottofase_guardia();
GRANT UPDATE ON public.order_work_phases,public.order_work_subphases TO authenticated;
CREATE POLICY field_legacy_update ON public.order_work_phases FOR UPDATE TO authenticated USING(company_id=public.get_my_company_id() AND NOT public.utente_bloccato() AND(public.has_permission_for_company(auth.uid(),'can_edit_orders',company_id) OR public.user_assigned_to_order(order_id))) WITH CHECK(company_id=public.get_my_company_id() AND NOT public.utente_bloccato() AND(public.has_permission_for_company(auth.uid(),'can_edit_orders',company_id) OR public.user_assigned_to_order(order_id)));
CREATE POLICY field_child_legacy_update ON public.order_work_subphases FOR UPDATE TO authenticated USING(EXISTS(SELECT 1 FROM public.order_work_phases f WHERE f.id=order_work_subphases.phase_id AND(public.has_permission_for_company(auth.uid(),'can_edit_orders',f.company_id) OR public.user_assigned_to_order(f.order_id)))) WITH CHECK(EXISTS(SELECT 1 FROM public.order_work_phases f WHERE f.id=order_work_subphases.phase_id AND(public.has_permission_for_company(auth.uid(),'can_edit_orders',f.company_id) OR public.user_assigned_to_order(f.order_id))));
`;
