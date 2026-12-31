-- Corpi di produzione delle funzioni di inventario, letti il 31/12/2026 (sola lettura).

-- Servono alle prove PGlite della conta e della data di competenza.

CREATE OR REPLACE FUNCTION public.magazzino_valorizza_medio()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_giacenza numeric;
  v_medio numeric;
  v_nuovo numeric;
begin
  if new.movement_type <> 'carico'
     or not coalesce(new.valorizza_medio, true)
     or coalesce(new.quantity, 0) <= 0
     or coalesce(new.unit_cost, 0) <= 0
     or new.stock_item_id is null then
    return new;
  end if;

  select ws.unit_cost into v_medio
    from public.warehouse_stock ws
   where ws.id = new.stock_item_id
     for update;
  if not found then
    return new;
  end if;

  select coalesce(sum(case when m.movement_type = 'carico' then m.quantity else -m.quantity end), 0)
    into v_giacenza
    from public.warehouse_movements m
   where m.stock_item_id = new.stock_item_id;

  -- Congelato sulla riga: dopo l'aggiornamento della scheda il medio di prima
  -- non è più leggibile da nessuna parte, e l'AFTER ne ha bisogno.
  new.medio_prima := v_medio;

  v_nuovo := public.magazzino_medio_ponderato(v_giacenza, v_medio, new.quantity, new.unit_cost);

  if v_nuovo is not null and abs(v_nuovo - coalesce(v_medio, 0)) > 0.00005 then
    update public.warehouse_stock
       set unit_cost = v_nuovo, updated_at = now()
     where id = new.stock_item_id;
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.warehouse_access_v2(p_company uuid, p_permission text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF auth.uid() IS NULL OR p_company IS NULL OR NOT (
    coalesce(public.has_permission_for_company(auth.uid(), p_permission, p_company), false)
    OR coalesce(public.e_super_admin_dentro(p_company), false)
  ) THEN RAISE EXCEPTION 'Operazione non autorizzata per questa azienda.' USING ERRCODE='42501'; END IF;
  IF p_permission='can_view_warehouse' THEN
    PERFORM private.authorization_magazzino_assert(p_company,'can_view_warehouse.1');
  END IF;
END $function$;

CREATE OR REPLACE FUNCTION public.warehouse_claim_v2(p_company uuid, p_request uuid, p_operation text, p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE r public.warehouse_operation_requests;
BEGIN
  IF p_request IS NULL THEN RAISE EXCEPTION 'Manca la chiave della richiesta.' USING ERRCODE='22023'; END IF;
  INSERT INTO public.warehouse_operation_requests(company_id,request_id,actor_id,operation,payload)
    VALUES(p_company,p_request,auth.uid(),p_operation,p_payload) ON CONFLICT DO NOTHING;
  SELECT * INTO r FROM public.warehouse_operation_requests WHERE company_id=p_company AND request_id=p_request FOR UPDATE;
  IF r.actor_id IS DISTINCT FROM auth.uid() OR r.operation IS DISTINCT FROM p_operation OR r.payload IS DISTINCT FROM p_payload THEN
    RAISE EXCEPTION 'Chiave già usata per un’altra operazione o dati diversi.' USING ERRCODE='PT409';
  END IF;
  RETURN r.response;
END $function$;

CREATE OR REPLACE FUNCTION public.warehouse_location_access_v3(p_company uuid, p_warehouse uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
 IF NOT coalesce(public.warehouse_location_allowed_v3(p_company,p_warehouse),false) THEN RAISE EXCEPTION 'Non sei assegnato a questo magazzino.' USING ERRCODE='42501'; END IF;
END $function$;

CREATE OR REPLACE FUNCTION public.warehouse_inventory_state_v3(p_stock uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
 SELECT jsonb_build_object('stock_item_id',s.id,'quantity',s.quantity,'reserved',s.quantity_reserved,'updated_at',s.updated_at,'unit',s.unita_misura,'tracking',s.tracking_mode,
 'serials',coalesce((SELECT jsonb_agg(jsonb_build_object('id',u.id,'serial_number',u.serial_number,'status',u.status,'updated_at',u.updated_at) ORDER BY u.id)
   FROM public.stock_units u WHERE u.company_id=s.company_id AND u.stock_item_id=s.id AND u.warehouse_id=s.warehouse_id AND u.status IN ('available','reserved','inventory_missing')),'[]'::jsonb))
 FROM public.warehouse_stock s WHERE s.id=p_stock
$function$;

CREATE OR REPLACE FUNCTION public.warehouse_inventory_count_v3(p_stock_item_id uuid, p_counted numeric, p_snapshot jsonb, p_serial_numbers jsonb, p_notes text, p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE s public.warehouse_stock; state jsonb; replay jsonb; result jsonb; audit uuid:=gen_random_uuid();
BEGIN
 SELECT * INTO s FROM public.warehouse_stock WHERE id=p_stock_item_id;
 PERFORM public.warehouse_access_v2(s.company_id,'can_edit_warehouse');
 PERFORM public.warehouse_location_access_v3(s.company_id,s.warehouse_id);
 replay:=public.warehouse_claim_v2(s.company_id,p_request_id,'inventory-count',jsonb_build_object('stock',p_stock_item_id,'counted',p_counted,'snapshot',p_snapshot,'serials',p_serial_numbers,'notes',p_notes));
 IF replay IS NOT NULL THEN RETURN replay; END IF;
 SELECT * INTO s FROM public.warehouse_stock WHERE id=p_stock_item_id FOR UPDATE;
 PERFORM id FROM public.stock_units WHERE stock_item_id=s.id ORDER BY id FOR UPDATE;
 state:=public.warehouse_inventory_state_v3(s.id);
 IF state IS DISTINCT FROM p_snapshot THEN RAISE EXCEPTION 'La giacenza è cambiata durante il conteggio. Aggiorna e riconta prima di salvare.' USING ERRCODE='PT409'; END IF;
 IF p_counted IS NULL OR p_counted::text IN ('NaN','Infinity','-Infinity') OR p_counted<0 OR
  ((s.tracking_mode='serialized' OR public.unita_confrontabile(s.unita_misura)='pz') AND p_counted<>trunc(p_counted)) THEN
  RAISE EXCEPTION 'Quantità conteggiata non valida per questo articolo.' USING ERRCODE='22023'; END IF;
 IF s.tracking_mode='serialized' THEN
   IF s.quantity<>(SELECT count(*) FROM jsonb_array_elements(state->'serials') u WHERE u->>'status' IN ('available','reserved')) THEN RAISE EXCEPTION 'Giacenza e matricole non coerenti: verifica le matricole registrate prima dell’inventario.' USING ERRCODE='PT409'; END IF;
   IF jsonb_typeof(p_serial_numbers) IS DISTINCT FROM 'array' OR jsonb_array_length(p_serial_numbers)<>p_counted OR
    (SELECT count(DISTINCT value) FROM jsonb_array_elements_text(p_serial_numbers))<>p_counted OR
    EXISTS(SELECT 1 FROM jsonb_array_elements_text(p_serial_numbers) n WHERE NOT EXISTS(SELECT 1 FROM jsonb_array_elements(state->'serials') u WHERE u->>'serial_number'=n.value)) THEN
    RAISE EXCEPTION 'Seleziona soltanto le matricole presenti nel deposito o da ritrovare.' USING ERRCODE='22023'; END IF;
   IF EXISTS(SELECT 1 FROM jsonb_array_elements(state->'serials') u WHERE u->>'status'='reserved' AND NOT p_serial_numbers ? (u->>'serial_number')) THEN
    RAISE EXCEPTION 'Una matricola prenotata non può essere dichiarata mancante.' USING ERRCODE='PT409'; END IF;
 ELSE
   IF coalesce(p_serial_numbers,'[]'::jsonb) NOT IN ('[]'::jsonb,'null'::jsonb) THEN RAISE EXCEPTION 'Questo articolo non usa matricole.' USING ERRCODE='22023'; END IF;
 END IF;
 IF p_counted<s.quantity_reserved THEN RAISE EXCEPTION 'Il conteggio è inferiore alla quantità prenotata: verifica prima gli impegni.' USING ERRCODE='PT409'; END IF;
 INSERT INTO public.warehouse_inventory_counts_v3(id,company_id,stock_item_id,expected_quantity,counted_quantity,snapshot,serial_numbers,performed_by,notes)
 VALUES(audit,s.company_id,s.id,s.quantity,p_counted,state,p_serial_numbers,auth.uid(),p_notes);
 result:=jsonb_build_object('id',audit,'difference',p_counted-s.quantity,'adjustment_applied',false);
 UPDATE public.warehouse_operation_requests SET response=result WHERE company_id=s.company_id AND request_id=p_request_id;
 RETURN result;
END $function$;

CREATE OR REPLACE FUNCTION public.warehouse_location_allowed_v3(p_company uuid, p_warehouse uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
 SELECT EXISTS(SELECT 1 FROM public.warehouses WHERE id=p_warehouse AND company_id=p_company AND is_active) AND (
  coalesce(public.e_super_admin_dentro(p_company),false)
  OR (public.has_role(auth.uid(),'company_admin'::public.app_role) AND public.get_user_company_id(auth.uid())=p_company)
  OR EXISTS(SELECT 1 FROM public.multi_company_access m WHERE m.user_id=auth.uid() AND m.company_id=p_company AND m.status='active' AND (m.expires_at IS NULL OR m.expires_at>now()) AND m.access_role::text='company_admin')
  OR EXISTS(SELECT 1 FROM public.warehouse_assignments a WHERE a.warehouse_id=p_warehouse AND a.user_id=auth.uid() AND a.active)
  OR NOT EXISTS(SELECT 1 FROM public.warehouse_assignments a JOIN public.warehouses x ON x.id=a.warehouse_id
                 WHERE a.user_id=auth.uid() AND a.active AND x.company_id=p_company)
 )
$function$;

CREATE OR REPLACE FUNCTION public.unita_confrontabile(p text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  select case k
    when '' then 'pz' when 'pz.' then 'pz' when 'pezzi' then 'pz' when 'pezzo' then 'pz' when 'cad' then 'pz' when 'cad.' then 'pz' when 'n' then 'pz' when 'nr' then 'pz'
    when 'sacchi' then 'sacco' when 'confezioni' then 'confezione' when 'conf.' then 'confezione' when 'conf' then 'confezione' when 'rotoli' then 'rotolo' when 'secchi' then 'secchio'
    when 'bancali' then 'bancale' when 'm²' then 'mq' when 'm2' then 'mq' when 'm³' then 'mc' when 'm3' then 'mc'
    when 'litri' then 'l' when 'litro' then 'l' when 'corpo' then 'a corpo' when 'ac' then 'a corpo' when 'a.c.' then 'a corpo'
    else k end
  from (select lower(btrim(coalesce(p, ''))) k) x
$function$;

CREATE OR REPLACE FUNCTION private.commercial_raw_rpc_1242302(p_audit_id uuid, p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE a public.warehouse_inventory_counts_v3;s public.warehouse_stock;u public.stock_units;replay jsonb;result jsonb;direction text;amount numeric;
BEGIN
  PERFORM private.authorization_magazzino_comando('can_view_warehouse.5');
 SELECT * INTO a FROM public.warehouse_inventory_counts_v3 WHERE id=p_audit_id;
 PERFORM public.warehouse_access_v2(a.company_id,'can_edit_warehouse');
 PERFORM public.warehouse_location_access_v3(a.company_id,(SELECT warehouse_id FROM public.warehouse_stock WHERE id=a.stock_item_id));
 replay:=public.warehouse_claim_v2(a.company_id,p_request_id,'inventory-apply',jsonb_build_object('audit',p_audit_id));
 IF replay IS NOT NULL THEN RETURN replay; END IF;
 SELECT * INTO a FROM public.warehouse_inventory_counts_v3 WHERE id=p_audit_id FOR UPDATE;
 IF NOT a.adjustment_applied THEN
   SELECT * INTO s FROM public.warehouse_stock WHERE id=a.stock_item_id AND company_id=a.company_id FOR UPDATE;
   PERFORM id FROM public.stock_units WHERE stock_item_id=s.id ORDER BY id FOR UPDATE;
   IF public.warehouse_inventory_state_v3(s.id) IS DISTINCT FROM a.snapshot THEN
     RAISE EXCEPTION 'Sono avvenuti movimenti dopo il conteggio. Registra un nuovo conteggio: nessuna rettifica applicata.' USING ERRCODE='PT409'; END IF;
   IF a.counted_quantity<s.quantity_reserved THEN RAISE EXCEPTION 'Quantità inferiore agli impegni: rettifica non applicata.' USING ERRCODE='PT409'; END IF;
   IF s.tracking_mode='serialized' THEN
     FOR u IN SELECT * FROM public.stock_units WHERE stock_item_id=s.id AND warehouse_id=s.warehouse_id AND status IN ('available','reserved','inventory_missing') ORDER BY id LOOP
       direction:=NULL;
       IF a.serial_numbers ? u.serial_number AND u.status='inventory_missing' THEN
         direction:='carico'; UPDATE public.stock_units SET status='available',updated_at=now() WHERE id=u.id;
       ELSIF NOT a.serial_numbers ? u.serial_number AND u.status='available' THEN
         direction:='scarico'; UPDATE public.stock_units SET status='inventory_missing',updated_at=now() WHERE id=u.id;
       END IF;
       IF direction IS NOT NULL THEN
         INSERT INTO public.warehouse_movements(stock_item_id,movement_type,quantity,notes,performed_by,company_id,warehouse_id,unit_cost)
         VALUES(s.id,direction,1,'Rettifica inventario · S/N '||u.serial_number,auth.uid(),s.company_id,s.warehouse_id,s.unit_cost);
       END IF;
     END LOOP;
   ELSIF a.difference<>0 THEN
     INSERT INTO public.warehouse_movements(stock_item_id,movement_type,quantity,notes,performed_by,company_id,warehouse_id,unit_cost)
     VALUES(s.id,CASE WHEN a.difference>0 THEN 'carico' ELSE 'scarico' END,abs(a.difference),'Rettifica inventario',auth.uid(),s.company_id,s.warehouse_id,s.unit_cost);
   END IF;
   UPDATE public.warehouse_stock SET quantity=a.counted_quantity,updated_at=now() WHERE id=s.id;
   UPDATE public.warehouse_inventory_counts_v3 SET adjustment_applied=true,applied_at=now() WHERE id=a.id;
 END IF;
 result:=jsonb_build_object('id',a.id,'adjustment_applied',true,'quantity',a.counted_quantity,'difference',a.difference);
 UPDATE public.warehouse_operation_requests SET response=result WHERE company_id=a.company_id AND request_id=p_request_id;
 RETURN result;
END $function$;

CREATE OR REPLACE FUNCTION private.commercial_rls_rpc_1242302(p_audit_id uuid, p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE a public.warehouse_inventory_counts_v3;s public.warehouse_stock;u public.stock_units;replay jsonb;result jsonb;direction text;amount numeric;
BEGIN
  PERFORM private.authorization_magazzino_comando('can_view_warehouse.5');
 SELECT * INTO a FROM public.warehouse_inventory_counts_v3 WHERE id=p_audit_id;
 PERFORM private.warehouse_access_v2(a.company_id,'can_edit_warehouse');
 PERFORM private.warehouse_location_access_v3(a.company_id,(SELECT warehouse_id FROM public.warehouse_stock WHERE id=a.stock_item_id));
 replay:=private.warehouse_claim_v2(a.company_id,p_request_id,'inventory-apply',jsonb_build_object('audit',p_audit_id));
 IF replay IS NOT NULL THEN RETURN replay; END IF;
 SELECT * INTO a FROM public.warehouse_inventory_counts_v3 WHERE id=p_audit_id FOR UPDATE;
 IF NOT a.adjustment_applied THEN
   SELECT * INTO s FROM public.warehouse_stock WHERE id=a.stock_item_id AND company_id=a.company_id FOR UPDATE;
   PERFORM id FROM public.stock_units WHERE stock_item_id=s.id ORDER BY id FOR UPDATE;
   IF private.warehouse_inventory_state_v3(s.id) IS DISTINCT FROM a.snapshot THEN
     RAISE EXCEPTION 'Sono avvenuti movimenti dopo il conteggio. Registra un nuovo conteggio: nessuna rettifica applicata.' USING ERRCODE='PT409'; END IF;
   IF a.counted_quantity<s.quantity_reserved THEN RAISE EXCEPTION 'Quantità inferiore agli impegni: rettifica non applicata.' USING ERRCODE='PT409'; END IF;
   IF s.tracking_mode='serialized' THEN
     FOR u IN SELECT * FROM public.stock_units WHERE stock_item_id=s.id AND warehouse_id=s.warehouse_id AND status IN ('available','reserved','inventory_missing') ORDER BY id LOOP
       direction:=NULL;
       IF a.serial_numbers ? u.serial_number AND u.status='inventory_missing' THEN
         direction:='carico'; UPDATE public.stock_units SET status='available',updated_at=now() WHERE id=u.id;
       ELSIF NOT a.serial_numbers ? u.serial_number AND u.status='available' THEN
         direction:='scarico'; UPDATE public.stock_units SET status='inventory_missing',updated_at=now() WHERE id=u.id;
       END IF;
       IF direction IS NOT NULL THEN
         INSERT INTO public.warehouse_movements(stock_item_id,movement_type,quantity,notes,performed_by,company_id,warehouse_id,unit_cost)
         VALUES(s.id,direction,1,'Rettifica inventario · S/N '||u.serial_number,auth.uid(),s.company_id,s.warehouse_id,s.unit_cost);
       END IF;
     END LOOP;
   ELSIF a.difference<>0 THEN
     INSERT INTO public.warehouse_movements(stock_item_id,movement_type,quantity,notes,performed_by,company_id,warehouse_id,unit_cost)
     VALUES(s.id,CASE WHEN a.difference>0 THEN 'carico' ELSE 'scarico' END,abs(a.difference),'Rettifica inventario',auth.uid(),s.company_id,s.warehouse_id,s.unit_cost);
   END IF;
   UPDATE public.warehouse_stock SET quantity=a.counted_quantity,updated_at=now() WHERE id=s.id;
   UPDATE public.warehouse_inventory_counts_v3 SET adjustment_applied=true,applied_at=now() WHERE id=a.id;
 END IF;
 result:=jsonb_build_object('id',a.id,'adjustment_applied',true,'quantity',a.counted_quantity,'difference',a.difference);
 UPDATE public.warehouse_operation_requests SET response=result WHERE company_id=a.company_id AND request_id=p_request_id;
 RETURN result;
END $function$;

CREATE OR REPLACE FUNCTION public.magazzino_medio_ponderato(p_giacenza numeric, p_medio numeric, p_entrata numeric, p_prezzo numeric)
 RETURNS numeric LANGUAGE sql IMMUTABLE SET search_path TO 'public'
AS $function$
  select case
    when coalesce(p_entrata, 0) <= 0 then coalesce(p_medio, 0)
    when coalesce(p_prezzo, 0) <= 0 then coalesce(p_medio, 0)
    when coalesce(p_giacenza, 0) <= 0 then round(p_prezzo, 4)
    when coalesce(p_medio, 0) <= 0 then round(p_prezzo, 4)
    else round((p_giacenza * p_medio + p_entrata * p_prezzo) / nullif(p_giacenza + p_entrata, 0), 4)
  end
$function$;
