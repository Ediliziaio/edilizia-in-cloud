BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='60s';

-- L'accesso diretto alla tariffa segue le revoche già rispettate da Programmazione.
-- Conserva calcolo interno, privilegi e percorso del servizio.
DO $patch$
DECLARE
  def text := pg_get_functiondef('public.costo_orario_dipendente(uuid)'::regprocedure);
  prima text := $old$AND public.puo_vedere_costi(auth.uid(), e.company_id)$old$;
  dopo text := prima || $new$
        AND NOT private.authorization_azione_negata(auth.uid(),e.company_id,'can_view_costs',2,true)
        AND NOT private.authorization_azione_negata(auth.uid(),e.company_id,'can_view_costs',3,false)
        AND NOT private.authorization_azione_negata(auth.uid(),e.company_id,'can_view_employees',2,true)$new$;
BEGIN
  IF strpos(def,dopo)>0 THEN RETURN; END IF;
  IF cardinality(string_to_array(def,prima))<>2 THEN
    RAISE EXCEPTION 'Verificare la definizione di costo_orario_dipendente';
  END IF;
  EXECUTE replace(def,prima,dopo);
END $patch$;

-- La scheda costo e il completamento mostrano insieme importi, lordo e ore.
-- Riusa la lettura delle regole della persona, senza ricostruire lo snapshot
-- per le sole revoche HR. Non cambia la visibilità di prezzi e margini.
DO $mixed$
DECLARE
  def text := pg_get_functiondef('private.authorization_order_money_rights(uuid,jsonb)'::regprocedure);
  prima text := $old$AND EXISTS(SELECT 1 FROM jsonb_each(coalesce(s.action_permissions->'actions','{}'::jsonb)) r$old$;
  dopo text := $new$;
 IF (policy#>>'{actions,can_view_employees.1,decision}'='deny'
     OR policy#>>'{actions,can_view_employees.2,decision}'='deny'
     OR policy#>>'{actions,can_view_employees.3,decision}'='deny')
    AND NOT private.authorization_target_is_administrator(_company,actor) THEN
   _native:=_native || '{"personal":false}'::jsonb;
 END IF;
 IF policy IS NULL OR NOT EXISTS(SELECT 1 FROM jsonb_each(coalesce(policy->'actions','{}'::jsonb)) r$new$;
  fine text := $end$AND r.value->>'decision' IS DISTINCT FROM 'inherit');
 IF policy IS NULL THEN RETURN _native;END IF;$end$;
BEGIN
  IF cardinality(string_to_array(def,prima))<>2 OR cardinality(string_to_array(def,fine))<>2 THEN
    RAISE EXCEPTION 'Verificare i diritti economici del personale';
  END IF;
  EXECUTE replace(replace(def,prima,dopo),fine,
    $end$AND r.value->>'decision' IS DISTINCT FROM 'inherit') THEN RETURN _native;END IF;$end$);
END $mixed$;

-- Un solo snapshot per richiesta. Restano necessari i diritti nativi di lettura.
-- La revoca delle sole tariffe del personale non oscura i mezzi.
CREATE POLICY tariffe_storico_revoche ON public.costi_orari_storico
  AS RESTRICTIVE FOR SELECT TO authenticated
  USING (
    (company_id, tipo) IN (
      SELECT key::uuid, risorsa
      FROM jsonb_each((SELECT public.authorization_snapshot())->'companies')
      CROSS JOIN (VALUES ('dipendente'), ('mezzo')) AS tipi(risorsa)
      WHERE coalesce(value#>>'{policy,actions,can_view_costs.1,decision}','inherit') <> 'deny'
        AND coalesce(value#>>'{policy,actions,can_view_costs.2,decision}','inherit') <> 'deny'
        AND (risorsa <> 'dipendente' OR (
          coalesce(value#>>'{policy,actions,can_view_costs.3,decision}','inherit') <> 'deny'
          AND coalesce(value#>>'{policy,actions,can_view_employees.1,decision}','inherit') <> 'deny'
          AND coalesce(value#>>'{policy,actions,can_view_employees.2,decision}','inherit') <> 'deny'
        ))
    )
  );
COMMIT;
