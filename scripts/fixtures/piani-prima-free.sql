-- Solo sul database effimero, immediatamente prima di native_free.
-- Lo storico iniziale crea un listino Free legacy con id casuale e non
-- contiene il piano Business del catalogo commerciale in esercizio.
-- Non assegnare mai un piano diverso a un'azienda, nemmeno nella prova.
DO $$
BEGIN
 IF current_setting('eic.fixture_catalogo',true) IS DISTINCT FROM 'offline' THEN
   RAISE EXCEPTION 'Eseguire solo nella ricostruzione offline';
 END IF;
 IF NOT EXISTS (SELECT FROM public.subscription_plans WHERE slug='business' AND produttore_id IS NULL) THEN
   IF EXISTS (SELECT FROM public.companies c JOIN public.subscription_plans p ON p.id=c.subscription_plan_id
     WHERE p.slug='free' AND p.produttore_id IS NULL) THEN
     RAISE EXCEPTION 'Il piano sintetico storico ha aziende associate';
   END IF;
   UPDATE public.subscription_plans SET slug='free-storico-fixture'
     WHERE slug='free' AND produttore_id IS NULL AND id<>'b757a5a2-f1e7-4e16-86a6-915c0636ba99';
   INSERT INTO public.subscription_plans(id,slug,name,is_active,is_full_plan,price_monthly,price_yearly,trial_days,
     monthly_free_ai_eur,max_orders,max_users,max_storage_mb,included_modules)
   VALUES(md5('business-offline')::uuid,'business','Business QA',true,true,10,100,0,0,-1,-1,1024,'[]');
 END IF;
END $$;

-- Prerequisito di isolamento installato in esercizio il 27/08 ma assente
-- dalla sequenza storica locale. Il controllo della migrazione rimane intatto.
DO $$
DECLARE
  definizione text := pg_get_functiondef('public.ensure_monthly_free_ai_credits(uuid)'::regprocedure);
  lettura constant text := 'select ac.free_balance_eur';
BEGIN
 IF current_setting('eic.fixture_catalogo',true) IS DISTINCT FROM 'offline' THEN
   RAISE EXCEPTION 'Eseguire solo nella ricostruzione offline';
 END IF;
 IF strpos(definizione,'public.user_can_access_company')=0 THEN
   IF array_length(string_to_array(definizione,lettura),1)<>2 THEN
     RAISE EXCEPTION 'Sorgente storica inattesa nella prova Free';
   END IF;
   EXECUTE replace(definizione,lettura,$guard$
     IF NOT coalesce(public.user_can_access_company(p_company_id),false) THEN
       RAISE EXCEPTION 'Azienda non consentita' USING ERRCODE='42501';
     END IF;
   $guard$||lettura);
 END IF;
END $$;
