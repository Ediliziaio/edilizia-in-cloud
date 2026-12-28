-- Difetto 80 — «Nuova sede» rispondeva LIMITE_PIANO anche a chi è Pro o Enterprise: il controllo guardava solo
-- company_subscriptions, vuota per quasi tutte le aziende. Il piano assegnato sta in companies.subscription_plan_id.
-- Non dà diritti nuovi: riconosce il piano già assegnato. Per gli altri piani il comportamento resta quello di prima.
-- Parte dalla definizione viva (non dal file che l'ha creata); rilanciata non fa niente.
SET LOCAL lock_timeout = '3s';
DO $do$
DECLARE
  def text := pg_get_functiondef('private.authorization_manage_sede(uuid,uuid,text,jsonb)'::regprocedure);
  prima constant text := 'IF free_plan AND active_count>=1 THEN';
  dopo constant text := $t$free_plan:=free_plan AND NOT EXISTS(SELECT 1 FROM public.companies c
    JOIN public.subscription_plans p ON p.id=c.subscription_plan_id WHERE c.id=_company AND p.slug IN ('pro','enterprise'));
  IF free_plan AND active_count>=1 THEN$t$;
BEGIN
  IF position('p.slug IN (''pro'',''enterprise'')' IN def) > 0 THEN RETURN; END IF;
  IF (length(def) - length(replace(def, prima, ''))) <> length(prima) THEN
    RAISE EXCEPTION 'authorization_manage_sede è cambiata: il controllo del piano va riscritto a mano';
  END IF;
  EXECUTE replace(def, prima, dopo);
END $do$;
