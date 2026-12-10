-- Preparazione di più giornate: unica transazione, versioni osservate e retry sicuro.
-- Riusa la programmazione nativa e il registro azioni, non
-- pubblica, non assegna accessi e non genera notifiche o registrazioni ore.
set local lock_timeout = '3s';
set local statement_timeout = '60s';

alter table public.programmazione_giornate
  add column if not exists ultima_richiesta uuid,
  add column if not exists ultima_richiesta_firma text;

-- Un definer non può rientrare nel dispatcher invoker come current_user=postgres.
-- Gli adattatori privati riusano il corpo nativo soltanto DOPO i controlli
-- completi sulle sorgenti vecchie/nuove fatti dal batch sottostante.
do $nativi$declare firma text;src regprocedure;d text;nome text;begin
 foreach firma in array array['public.programmazione_leggi(uuid,date)','public.programmazione_salva(uuid,date,jsonb,integer,boolean)']loop
  src:=private.programmazione_sorgente_nativa(firma);d:=pg_get_functiondef(src);
  nome:=case when firma like 'public.programmazione_leggi%'then'programmazione_leggi_nativa'else'programmazione_salva_nativa'end;
  execute regexp_replace(d,'^CREATE OR REPLACE FUNCTION [^(]+','CREATE OR REPLACE FUNCTION private.'||nome);
  execute format('REVOKE ALL ON FUNCTION private.%I(%s)FROM PUBLIC,anon,authenticated',nome,(select oidvectortypes(p.proargtypes)from pg_proc p where p.oid=src));
 end loop;
end $nativi$;

-- Le tabelle della programmazione sono intenzionalmente RPC-only. Si mantiene
-- lo stesso confine delle RPC native: identificazione e permessi aziendali
-- obbligatori, EXECUTE solo autenticati e search_path fisso. Nessuna policy
-- della contabilità, del personale o degli accessi alle commesse viene estesa.
create or replace function public.programmazione_verifica_giorni(p_company_id uuid, p_giornate jsonb)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_g jsonb; v_i jsonb; v_p text; v_giorno date; v_persona uuid;
  v_h public.hr_profili; v_o public.orders;
  v_versioni jsonb := '{}'; v_problemi jsonb := '[]'; v_assenti jsonb; v_parziali jsonb; v_precedenti jsonb := '{}'; v_prima jsonb;
begin
  perform private.programmazione_incarichi_autorizza(p_company_id,true);
  if public.utente_sola_lettura(p_company_id) or public.has_permission_for_company(auth.uid(), 'can_view_operai', p_company_id) is not true then
    raise exception using errcode='42501', message='Non hai il permesso di controllare e modificare queste giornate.';
  end if;
  if jsonb_typeof(p_giornate) is distinct from 'array' or jsonb_array_length(p_giornate) not between 1 and 62 then
    raise exception using errcode='22023', message='Seleziona da 1 a 62 giornate.';
  end if;
  if exists(select 1 from jsonb_array_elements(p_giornate) x
    where jsonb_typeof(x) is distinct from 'object' or coalesce(x->>'giorno','') !~ '^\d{4}-\d{2}-\d{2}$'
    or jsonb_typeof(x->'interventi') is distinct from 'array') then
    raise exception using errcode='22023', message='Date o interventi non validi.';
  end if;
  if exists(select 1 from jsonb_array_elements(p_giornate) x group by x->>'giorno' having count(*)>1)
    or exists(select 1 from jsonb_array_elements(p_giornate) x where jsonb_array_length(x->'interventi')>300)
    or (select sum(jsonb_array_length(x->'interventi')) from jsonb_array_elements(p_giornate) x)>1500 then
    raise exception using errcode='22023', message='Giornate duplicate o troppi interventi.';
  end if;
  for v_g in select value from jsonb_array_elements(p_giornate) order by value->>'giorno' loop
    v_giorno := (v_g->>'giorno')::date;
    -- Sostituire il giorno rimuove anche i suoi interventi precedenti: non
    -- basta poter vedere solo i cantieri nuovi contenuti nel payload.
    if exists(select 1 from public.programmazione_interventi i join public.programmazione_giornate g on g.id=i.giornata_id
      left join public.orders o on o.id=i.order_id and o.company_id=p_company_id
      where g.company_id=p_company_id and g.giorno=v_giorno and(not public.commercial_ancestor_access(p_company_id,to_jsonb(i),'view')or not public.commercial_ancestor_access(p_company_id,to_jsonb(i),'edit')or(i.order_id is not null and(o.id is null or(public.can_see_order(o.id,o.assigned_to,o.destination_warehouse_id)and private.programmazione_scope_cantiere(o.company_id,o.id)and private.programmazione_scope_cantiere(o.company_id,o.id,auth.uid(),'edit'))is not true)))) then
      raise exception using errcode='42501',message='Non puoi sostituire tutti gli interventi di questa giornata.';
    end if;
    v_versioni := v_versioni || jsonb_build_object(v_giorno::text,coalesce((select versione from public.programmazione_giornate where company_id=p_company_id and giorno=v_giorno),0));
    v_prima := private.programmazione_leggi_nativa(p_company_id,v_giorno);
    v_precedenti := v_precedenti || jsonb_build_object(v_giorno::text,jsonb_build_object('giorno',v_giorno,'interventi',v_prima->'interventi','parziale',not coalesce((v_prima->>'esiste')::boolean,false) or not coalesce((v_prima->>'completa')::boolean,false)));
    -- Solo indisponibilità, non motivazioni sanitarie. Le stesse fonti HR già
    -- usate da manodopera_oggi, anche per tecnici non marcati come operai.
    select coalesce(jsonb_agg(distinct p.id::text),'[]') into v_parziali from public.hr_profili p where p.company_id=p_company_id and (
      exists(select 1 from public.hr_richieste r where r.company_id=p_company_id and r.profilo_id=p.id and r.stato='approvata'
        and r.tipo not in ('straordinario','cambio_turno','rimborso') and r.ore_richieste>0
        and r.data_inizio<=v_giorno and coalesce(r.data_fine,r.data_inizio)>=v_giorno)
      or exists(select 1 from public.hr_giornate h where h.company_id=p_company_id and h.profilo_id=p.id and h.data=v_giorno
        and h.ore_lavorate>0 and h.stato is not null and h.stato not in ('presente','smart_working','trasferta')));
    select coalesce(jsonb_agg(distinct p.id::text),'[]') into v_assenti
      from public.hr_profili p where p.company_id=p_company_id and (
        public.manodopera_giorno_di_riposo(p.id,v_giorno)
        or exists(select 1 from public.hr_richieste r where r.company_id=p_company_id and r.profilo_id=p.id and r.stato='approvata'
          and r.tipo not in ('straordinario','cambio_turno','rimborso') and coalesce(r.ore_richieste,0)<=0
          and r.data_inizio<=v_giorno and coalesce(r.data_fine,r.data_inizio)>=v_giorno)
        or exists(select 1 from public.hr_assenze_eventi a where a.company_id=p_company_id and a.hr_profilo_id=p.id
          and a.data_inizio<=v_giorno and coalesce(a.data_fine,a.data_inizio)>=v_giorno)
        or exists(select 1 from public.hr_giornate h where h.company_id=p_company_id and h.profilo_id=p.id and h.data=v_giorno
          and h.stato is not null and h.stato not in ('presente','smart_working','trasferta') and not (v_parziali ? p.id::text)));
    for v_i in select value from jsonb_array_elements(v_g->'interventi') loop
      if jsonb_typeof(v_i) is distinct from 'object' or jsonb_typeof(v_i->'persone') is distinct from 'array' then
        raise exception using errcode='22023', message='Intervento o elenco persone non valido.';
      end if;
      if not public.commercial_ancestor_access(p_company_id,v_i||jsonb_build_object('company_id',p_company_id,'order_id',nullif(v_i->>'orderId','')::uuid),'create')or not public.commercial_ancestor_access(p_company_id,v_i||jsonb_build_object('company_id',p_company_id,'order_id',nullif(v_i->>'orderId','')::uuid),'view')then raise exception 'Fonte intervento non autorizzata.'using errcode='42501';end if;
      if nullif(v_i->>'orderId','') is not null then
        select * into v_o from public.orders where id=(v_i->>'orderId')::uuid and company_id=p_company_id;
        if v_o.id is not null and (public.can_see_order(v_o.id,v_o.assigned_to,v_o.destination_warehouse_id)and private.programmazione_scope_cantiere(v_o.company_id,v_o.id)and private.programmazione_scope_cantiere(v_o.company_id,v_o.id,auth.uid(),'edit'))is not true then
          raise exception using errcode='42501',message='Non puoi programmare questo cantiere.';
        end if;
        if v_o.id is null or v_o.deleted_at is not null or public.commessa_aperta(v_o.company_id,v_o.current_status_id,v_o.status,v_o.fulfillment_status) is not true or lower(coalesce(v_o.status,'')) in
          ('completato','completata','chiuso','chiusa','annullato','annullata','cancellato','cancellata','archiviato','archiviata','completed','cancelled','sospeso','sospesa','suspended','bozza') then
          v_problemi := v_problemi || jsonb_build_array(jsonb_build_object('giorno',v_giorno,'tipo','cantiere_non_operativo','interventoId',v_i->>'id','bloccante',true));
        end if;
      elsif v_i->>'tipo'='commessa' then
        v_problemi := v_problemi || jsonb_build_array(jsonb_build_object('giorno',v_giorno,'tipo','cantiere_mancante','interventoId',v_i->>'id','bloccante',true));
      end if;
      if nullif(v_i->>'fine','') is not null and (nullif(v_i->>'inizio','') is null or (v_i->>'fine')::time <= (v_i->>'inizio')::time) then
        v_problemi := v_problemi || jsonb_build_array(jsonb_build_object('giorno',v_giorno,'tipo','orario_non_valido','interventoId',v_i->>'id','bloccante',true));
      end if;
      for v_p in select distinct value from jsonb_array_elements_text(v_i->'persone') loop
        v_persona := v_p::uuid;
        select * into v_h from public.hr_profili where id=v_persona and company_id=p_company_id and coalesce(attivo,true);
        if v_h.id is null or v_assenti ? v_p then
          v_problemi := v_problemi || jsonb_build_array(jsonb_build_object('giorno',v_giorno,'tipo',case when v_h.id is null then 'persona_non_disponibile' else 'assenza' end,'personaId',v_p,'bloccante',true));
        elsif v_parziali ? v_p then
          -- Le richieste espresse in ore non specificano una fascia: avviso,
          -- non assenza per l'intera giornata e nessun orario inventato.
          v_problemi := v_problemi || jsonb_build_array(jsonb_build_object('giorno',v_giorno,'tipo','assenza_oraria','personaId',v_p,'bloccante',false));
        end if;
      end loop;
      if nullif(v_i->>'capoId','') is not null and not (v_i->'persone' ? (v_i->>'capoId')) then
        raise exception using errcode='22023', message='Il caposquadra deve essere presente nell’intervento.';
      end if;
    end loop;
    -- Conflitti solo fra attività con un orario effettivo, non fra incarichi
    -- continuativi. Gli estremi adiacenti (12:00/12:00) non si sovrappongono.
    if exists(select 1 from jsonb_array_elements(v_g->'interventi') with ordinality a(x,n)
      join jsonb_array_elements(v_g->'interventi') with ordinality b(y,m) on n<m
      where nullif(x->>'inizio','') is not null and nullif(y->>'inizio','') is not null
      and (x->>'inizio')::time < coalesce(nullif(y->>'fine','')::time,(y->>'inizio')::time+interval '1 hour')
      and (y->>'inizio')::time < coalesce(nullif(x->>'fine','')::time,(x->>'inizio')::time+interval '1 hour')
      and exists(select 1 from jsonb_array_elements_text(x->'persone') p where y->'persone' ? p.value)) then
      v_problemi := v_problemi || jsonb_build_array(jsonb_build_object('giorno',v_giorno,'tipo','sovrapposizione','bloccante',true));
    end if;
  end loop;
  return jsonb_build_object('versioni',v_versioni,'problemi',v_problemi,'precedenti',v_precedenti);
end $$;
revoke all on function public.programmazione_verifica_giorni(uuid,jsonb) from public,anon;
grant execute on function public.programmazione_verifica_giorni(uuid,jsonb) to authenticated;

create or replace function public.programmazione_salva_giorni(p_company_id uuid,p_giornate jsonb,p_versioni jsonb,p_richiesta uuid)
returns jsonb language plpgsql volatile security definer set search_path = public,pg_temp as $$
declare v_controllo jsonb; v_g jsonb; v_data date; v_row public.programmazione_giornate;
  v_firma text; v_versione integer; v_out jsonb := '{}'; v_ritento boolean := true;
begin
  perform private.programmazione_incarichi_autorizza(p_company_id,true);
  if public.utente_sola_lettura(p_company_id) or public.has_permission_for_company(auth.uid(),'can_view_operai',p_company_id) is not true then
    raise exception using errcode='42501',message='Non hai il permesso di modificare queste giornate.';
  end if;
  if p_richiesta is null or jsonb_typeof(p_versioni) is distinct from 'object' then
    raise exception using errcode='22023',message='Richiesta o versioni mancanti.';
  end if;
  v_controllo := public.programmazione_verifica_giorni(p_company_id,p_giornate);
  -- Verifica forma e autorizzazioni prima di leggere o creare righe. In caso
  -- di retry già applicato le condizioni HR possono essere cambiate: si
  -- restituisce l’esito originale solo per lo stesso UUID e identico payload.
  if jsonb_typeof(p_giornate) is distinct from 'array' or jsonb_array_length(p_giornate) not between 1 and 62 then
    raise exception using errcode='22023',message='Seleziona da 1 a 62 giornate.';
  end if;
  for v_g in select value from jsonb_array_elements(p_giornate) order by value->>'giorno' loop
    v_data := (v_g->>'giorno')::date;
    if v_data is null or coalesce(p_versioni->>v_data::text,'') !~ '^[0-9]{1,9}$' then
      raise exception using errcode='22023',message='Manca la versione osservata di una giornata.';
    end if;
    insert into public.programmazione_giornate(company_id,giorno,updated_by) values(p_company_id,v_data,auth.uid()) on conflict(company_id,giorno) do nothing;
    select * into v_row from public.programmazione_giornate where company_id=p_company_id and giorno=v_data for update;
    v_firma := md5(v_g::text || ':' || (p_versioni->>v_data::text));
    if v_row.ultima_richiesta=p_richiesta and v_row.ultima_richiesta_firma is distinct from v_firma then
      raise exception using errcode='22023',message='La stessa richiesta non può contenere modifiche diverse.';
    end if;
    if v_row.ultima_richiesta is distinct from p_richiesta then
      v_ritento := false;
      if v_row.versione<>(p_versioni->>v_data::text)::integer then
        raise exception using errcode='PT409',message='Un collega ha cambiato una giornata. Ricarica l’anteprima prima di confermare.';
      end if;
    elsif v_row.versione<>(p_versioni->>v_data::text)::integer+1 then
      raise exception using errcode='PT409',message='La giornata è cambiata dopo questa richiesta. Ricarica l’anteprima.';
    end if;
    v_out := v_out || jsonb_build_object(v_data::text,v_row.versione);
  end loop;
  if v_ritento then return jsonb_build_object('versioni',v_out,'giaApplicata',true); end if;
  -- Tutti i lock sono acquisiti in ordine prima della prima sostituzione.
  v_controllo := public.programmazione_verifica_giorni(p_company_id,p_giornate);
  if exists(select 1 from jsonb_array_elements(v_controllo->'problemi') p where (p->>'bloccante')::boolean) then
    raise exception using errcode='22023',message='Programmazione non applicata: controlla assenze, cantieri e orari nell’anteprima.',detail=(v_controllo->'problemi')::text;
  end if;
  for v_g in select value from jsonb_array_elements(p_giornate) order by value->>'giorno' loop
    v_data := (v_g->>'giorno')::date;
    v_versione := private.programmazione_salva_nativa(p_company_id,v_data,v_g->'interventi',(p_versioni->>v_data::text)::integer,not coalesce((v_g->>'parziale')::boolean,false));
    update public.programmazione_giornate set ultima_richiesta=p_richiesta,ultima_richiesta_firma=md5(v_g::text || ':' || (p_versioni->>v_data::text)) where company_id=p_company_id and giorno=v_data;
    insert into public.user_action_log(company_id,user_id,azione,tabella,record_id,etichetta,campi_modificati)
      values(p_company_id,auth.uid(),'update','programmazione_giornate',v_data::text,'Programmazione multipla',array['interventi','versione']);
    v_out := v_out || jsonb_build_object(v_data::text,v_versione);
  end loop;
  return jsonb_build_object('versioni',v_out,'giaApplicata',false);
end $$;
revoke all on function public.programmazione_salva_giorni(uuid,jsonb,jsonb,uuid) from public,anon;
grant execute on function public.programmazione_salva_giorni(uuid,jsonb,jsonb,uuid) to authenticated;
