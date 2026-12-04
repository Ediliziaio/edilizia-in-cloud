import { readFileSync } from "node:fs";

/** Use the actual historical trigger, without executing its old backfill. */
export function authorizationLegacyTriggerFixture() {
  const source = readFileSync(
    "supabase/migrations/20290708100000_permesso_modifica_persone.sql",
    "utf8",
  );
  const match = source.match(
    /create or replace function public\.permessi_modifica_segue_visibilita\(\)[\s\S]*?\$function\$;/i,
  );
  if (!match) throw new Error("Actual legacy trigger definition missing.");
  return (
    match[0] +
    `
 REVOKE ALL ON FUNCTION public.permessi_modifica_segue_visibilita() FROM PUBLIC,anon,authenticated;
 GRANT EXECUTE ON FUNCTION public.permessi_modifica_segue_visibilita() TO service_role;
 CREATE TRIGGER trg_permessi_modifica_segue_visibilita BEFORE INSERT OR UPDATE ON public.staff_permissions
 FOR EACH ROW EXECUTE FUNCTION public.permessi_modifica_segue_visibilita();
 `
  );
}
