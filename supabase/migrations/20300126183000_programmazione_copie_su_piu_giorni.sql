-- Programmazione: copie su più giorni (24/12/2026).
--
-- 1. Un'assistenza sta in un giorno solo. Ogni pubblicazione riscriveva data e tecnico sul ticket anche se
--    la riga dell'assistenza non era cambiata: con la stessa assistenza in due giornate, o spostata dalla
--    sua scheda, bastava ripubblicare la prima giornata per riportarla indietro. Ora la giornata scrive sul
--    ticket solo se quella riga è nuova o cambiata (orario, tecnico) rispetto alla sua ultima pubblicazione,
--    e una giornata passata non si riprende un'assistenza già fissata da oggi in poi.
-- 2. Copiando su un giorno già preparato, un problema che c'era già lì (una persona assente, una commessa
--    chiusa) fermava tutta la copia. Ora l'anteprima lo segna «giaPresente» e il salvataggio di più giornate
--    rifiuta solo i problemi portati dalla copia. Resta «bloccante»: la verifica prima di pubblicare
--    (programmazione_verifica_pubblicazione) legge la giornata salvata e per lei non cambia niente.
-- 3. Assistenze, sopralluoghi e commissioni si fanno anche su commesse finite: lo stato della commessa conta
--    solo per i lavori di cantiere.
--
-- Nessun dato cambia: si sostituiscono tre funzioni e un trigger. Si può rilanciare.
-- Serve la 20291231194500 (la copia del programma pubblicato).

set local lock_timeout = '3s';
set local statement_timeout = '60s';

-- Le funzioni vive devono essere quelle lette: se qualcuno le ha cambiate, ci si ferma qui.
do $controllo$
declare v text;
begin
 v := pg_get_functiondef('public.programmazione_verifica_giorni(uuid,jsonb)'::regprocedure);
 if strpos(v,'commercial_ancestor_access') = 0 or strpos(v,'programmazione_leggi_nativa') = 0 or strpos(v,'assenza_oraria') = 0 then
  raise exception 'programmazione_verifica_giorni: la funzione viva non è quella letta';
 end if;
 v := pg_get_functiondef('public.programmazione_salva_giorni(uuid,jsonb,jsonb,uuid)'::regprocedure);
 if strpos(v,'programmazione_salva_nativa') = 0 or strpos(v,'ultima_richiesta_firma') = 0 then
  raise exception 'programmazione_salva_giorni: la funzione viva non è quella letta';
 end if;
 if not exists(select 1 from pg_attribute where attrelid='private.programmazione_ultima_pubblicazione'::regclass and attname='programma' and not attisdropped) then
  raise exception 'Manca la copia del programma pubblicato (20291231194500)';
 end if;
end $controllo$;

-- ── 1. L'assistenza sul ticket ──────────────────────────────────────────────
create or replace function public.programmazione_scrive_sul_ticket()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  -- Il programma dell'ultima pubblicazione di questa giornata: il trigger scatta prima di quello che lo sostituisce.
  v_prima jsonb;
  v_oggi constant date := (now() at time zone 'Europe/Rome')::date;
begin
  select u.programma into v_prima from private.programmazione_ultima_pubblicazione u where u.giornata_id = new.id;
  -- Chi va su quell'intervento: prima il capo, se ha un account; altrimenti la prima persona della squadra.
  -- Un ticket messo due volte nella stessa giornata si prende la riga che ha qualcuno.
  with scelte as (
    select distinct on (i.fonte_id)
           i.fonte_id as ticket_id,
           coalesce(hc.user_id, hp.user_id) as user_id,
           i.inizio
      from public.programmazione_interventi i
      left join public.hr_profili hc
             on hc.id = i.capo_hr_profilo_id and hc.user_id is not null
      left join lateral (
             select h.user_id
               from public.programmazione_persone p
               join public.hr_profili h on h.id = p.hr_profilo_id and h.user_id is not null
              where p.intervento_id = i.id
              order by p.posizione, h.id
              limit 1
           ) hp on true
     where i.giornata_id = new.id
       and i.tipo = 'manutenzione'
       and i.fonte_id is not null
     order by i.fonte_id, (coalesce(hc.user_id, hp.user_id) is null), i.posizione
  ), pubblicate as (
    -- La stessa scelta, sul programma pubblicato l'ultima volta. Vuoto (giornata mai pubblicata, o pubblicata
    -- prima che si conservasse) = nessun confronto: la giornata scrive, come ha sempre fatto.
    select distinct on (s.fonte_id)
           s.fonte_id as ticket_id,
           coalesce(hc.user_id, hp.user_id) as user_id,
           nullif(s.inizio, '')::time as inizio
      from jsonb_to_recordset(coalesce(v_prima, '[]'::jsonb)) as s(tipo text, fonte_id uuid, inizio text, capo uuid, posizione integer, persone jsonb)
      left join public.hr_profili hc
             on hc.id = s.capo and hc.user_id is not null
      left join lateral (
             select h.user_id
               from jsonb_array_elements_text(s.persone) with ordinality p(id, n)
               join public.hr_profili h on h.id = p.id::uuid and h.user_id is not null
              order by p.n
              limit 1
           ) hp on true
     where s.tipo = 'manutenzione'
       and s.fonte_id is not null
     order by s.fonte_id, (coalesce(hc.user_id, hp.user_id) is null), s.posizione
  )
  update public.tickets t
     set assigned_to = coalesce(s.user_id, t.assigned_to),
         data_intervento_prevista = coalesce(
           -- l'ora decisa in Programmazione
           case when s.inizio is not null
                then (new.giorno + s.inizio) at time zone 'Europe/Rome' end,
           -- nessun orario: si sposta il giorno e si tiene l'ora che c'era
           case when t.data_intervento_prevista is not null
                then (new.giorno + (t.data_intervento_prevista at time zone 'Europe/Rome')::time) at time zone 'Europe/Rome' end,
           (new.giorno::timestamp) at time zone 'Europe/Rome'
         ),
         updated_at = now()
    from scelte s
    left join pubblicate p on p.ticket_id = s.ticket_id
   where t.id = s.ticket_id
     and t.company_id = new.company_id
     and coalesce(t.status::text, '') not in ('risolto', 'chiuso', 'annullato', 'preventivo_rifiutato')
     -- Vince l'ultima decisione: la stessa riga di prima non riporta indietro un ticket spostato altrove.
     and (p.ticket_id is null or s.user_id is distinct from p.user_id or s.inizio is distinct from p.inizio)
     and not (new.giorno < v_oggi and t.data_intervento_prevista is not null
              and (t.data_intervento_prevista at time zone 'Europe/Rome')::date >= v_oggi);

  return null;
end;
$$;
revoke all on function public.programmazione_scrive_sul_ticket() from public, anon, authenticated, service_role;

comment on function public.programmazione_scrive_sul_ticket() is
  'Pubblicata la giornata, porta tecnico e data prevista sul ticket collegato (programmazione_interventi.fonte_id), se quella riga è nuova o cambiata dall''ultima pubblicazione: così l''intervento compare nell''app di chi ci va, e una giornata ripubblicata non riporta indietro un ticket spostato altrove.';

-- Il nome conta: i trigger dello stesso momento scattano in ordine alfabetico, e questo deve leggere il
-- programma di prima, che programmazione_memorizza_pubblicazione subito dopo sostituisce.
drop trigger if exists trg_programmazione_scrive_sul_ticket on public.programmazione_giornate;
drop trigger if exists programmazione_assistenze_sul_ticket on public.programmazione_giornate;
create trigger programmazione_assistenze_sul_ticket
  after update of stato, pubblicata_at on public.programmazione_giornate
  for each row
  when (new.stato = 'pubblicata' and new.pubblicata_at is distinct from old.pubblicata_at)
  execute function public.programmazione_scrive_sul_ticket();

-- ── 2 e 3. L'anteprima di più giornate ──────────────────────────────────────
create or replace function public.programmazione_verifica_giorni(p_company_id uuid, p_giornate jsonb)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_g jsonb; v_i jsonb; v_p text; v_giorno date; v_persona uuid;
  v_h public.hr_profili; v_o public.orders;
  v_versioni jsonb := '{}'; v_problemi jsonb := '[]'; v_assenti jsonb; v_parziali jsonb; v_precedenti jsonb := '{}'; v_prima jsonb;
  -- Le schede già salvate in quel giorno, per id, e quella che corrisponde alla scheda in esame.
  v_salvate jsonb; v_era jsonb; v_accavallate boolean; v_accavallate_gia boolean;
  c_gia constant jsonb := '{"giaPresente":true}'; c_no constant jsonb := '{}';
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
    select coalesce(jsonb_object_agg(x->>'id',x) filter(where x->>'id' is not null),'{}') into v_salvate
      from jsonb_array_elements(case when jsonb_typeof(v_prima->'interventi')='array' then v_prima->'interventi' else '[]'::jsonb end) x;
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
      v_era := v_salvate->(v_i->>'id');
      if not public.commercial_ancestor_access(p_company_id,v_i||jsonb_build_object('company_id',p_company_id,'order_id',nullif(v_i->>'orderId','')::uuid),'create')or not public.commercial_ancestor_access(p_company_id,v_i||jsonb_build_object('company_id',p_company_id,'order_id',nullif(v_i->>'orderId','')::uuid),'view')then raise exception 'Fonte intervento non autorizzata.'using errcode='42501';end if;
      if nullif(v_i->>'orderId','') is not null then
        select * into v_o from public.orders where id=(v_i->>'orderId')::uuid and company_id=p_company_id;
        if v_o.id is not null and (public.can_see_order(v_o.id,v_o.assigned_to,v_o.destination_warehouse_id)and private.programmazione_scope_cantiere(v_o.company_id,v_o.id)and private.programmazione_scope_cantiere(v_o.company_id,v_o.id,auth.uid(),'edit'))is not true then
          raise exception using errcode='42501',message='Non puoi programmare questo cantiere.';
        end if;
        -- Un'assistenza o un sopralluogo si fanno anche a lavori finiti: lo stato conta per i cantieri.
        if v_o.id is null or v_o.deleted_at is not null or (v_i->>'tipo' = 'commessa' and (public.commessa_aperta(v_o.company_id,v_o.current_status_id,v_o.status,v_o.fulfillment_status) is not true or lower(coalesce(v_o.status,'')) in
          ('completato','completata','chiuso','chiusa','annullato','annullata','cancellato','cancellata','archiviato','archiviata','completed','cancelled','sospeso','sospesa','suspended','bozza'))) then
          v_problemi := v_problemi || jsonb_build_array(jsonb_build_object('giorno',v_giorno,'tipo','cantiere_non_operativo','interventoId',v_i->>'id','bloccante',true)
            || case when v_era->>'orderId' = v_i->>'orderId' and v_era->>'tipo' = v_i->>'tipo' then c_gia else c_no end);
        end if;
      elsif v_i->>'tipo'='commessa' then
        v_problemi := v_problemi || jsonb_build_array(jsonb_build_object('giorno',v_giorno,'tipo','cantiere_mancante','interventoId',v_i->>'id','bloccante',true)
          || case when v_era->>'tipo' = 'commessa' and nullif(v_era->>'orderId','') is null then c_gia else c_no end);
      end if;
      if nullif(v_i->>'fine','') is not null and (nullif(v_i->>'inizio','') is null or (v_i->>'fine')::time <= (v_i->>'inizio')::time) then
        v_problemi := v_problemi || jsonb_build_array(jsonb_build_object('giorno',v_giorno,'tipo','orario_non_valido','interventoId',v_i->>'id','bloccante',true)
          || case when v_era->>'fine' = v_i->>'fine' and nullif(v_era->>'inizio','') is not distinct from nullif(v_i->>'inizio','') then c_gia else c_no end);
      end if;
      for v_p in select distinct value from jsonb_array_elements_text(v_i->'persone') loop
        v_persona := v_p::uuid;
        select * into v_h from public.hr_profili where id=v_persona and company_id=p_company_id and coalesce(attivo,true);
        if v_h.id is null or v_assenti ? v_p then
          v_problemi := v_problemi || jsonb_build_array(jsonb_build_object('giorno',v_giorno,'tipo',case when v_h.id is null then 'persona_non_disponibile' else 'assenza' end,'personaId',v_p,'bloccante',true)
            || case when v_era->'persone' ? v_p then c_gia else c_no end);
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
    -- Già presenti: le due schede erano già salvate con questi orari e con quella persona.
    select count(*) > 0, coalesce(bool_and(coalesce(
        v_salvate->(x->>'id')->'persone' ? p.value and v_salvate->(y->>'id')->'persone' ? p.value
        and v_salvate->(x->>'id')->>'inizio' = x->>'inizio' and nullif(v_salvate->(x->>'id')->>'fine','') is not distinct from nullif(x->>'fine','')
        and v_salvate->(y->>'id')->>'inizio' = y->>'inizio' and nullif(v_salvate->(y->>'id')->>'fine','') is not distinct from nullif(y->>'fine',''),false)),false)
      into v_accavallate, v_accavallate_gia
      from jsonb_array_elements(v_g->'interventi') with ordinality a(x,n)
      join jsonb_array_elements(v_g->'interventi') with ordinality b(y,m) on n<m
      cross join lateral jsonb_array_elements_text(x->'persone') p
      where nullif(x->>'inizio','') is not null and nullif(y->>'inizio','') is not null
      and (x->>'inizio')::time < coalesce(nullif(y->>'fine','')::time,(y->>'inizio')::time+interval '1 hour')
      and (y->>'inizio')::time < coalesce(nullif(x->>'fine','')::time,(x->>'inizio')::time+interval '1 hour')
      and y->'persone' ? p.value;
    if v_accavallate then
      v_problemi := v_problemi || jsonb_build_array(jsonb_build_object('giorno',v_giorno,'tipo','sovrapposizione','bloccante',true)
        || case when v_accavallate_gia then c_gia else c_no end);
    end if;
  end loop;
  return jsonb_build_object('versioni',v_versioni,'problemi',v_problemi,'precedenti',v_precedenti);
end $$;
revoke all on function public.programmazione_verifica_giorni(uuid,jsonb) from public,anon;
grant execute on function public.programmazione_verifica_giorni(uuid,jsonb) to authenticated;

create or replace function public.programmazione_salva_giorni(p_company_id uuid,p_giornate jsonb,p_versioni jsonb,p_richiesta uuid)
returns jsonb language plpgsql volatile security definer set search_path = public,pg_temp as $$
declare v_controllo jsonb; v_bloccanti jsonb; v_g jsonb; v_data date; v_row public.programmazione_giornate;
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
  -- Rifiuta solo quello che porta questa richiesta: ciò che nella giornata c'era già non dipende da lei.
  select jsonb_agg(p) into v_bloccanti from jsonb_array_elements(v_controllo->'problemi') p
   where (p->>'bloccante')::boolean and (p->>'giaPresente')::boolean is not true;
  if v_bloccanti is not null then
    raise exception using errcode='22023',message='Programmazione non applicata: controlla assenze, cantieri e orari nell’anteprima.',detail=v_bloccanti::text;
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
