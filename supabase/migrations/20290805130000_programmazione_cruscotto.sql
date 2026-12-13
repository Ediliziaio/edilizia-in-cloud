-- Cruscotto operativo: sola lettura, stesso tenant/scope della Programmazione.
-- Le ore HR consolidate includono già le timbrature; i rapportini non si sommano
-- una seconda volta e non si attribuiscono ore HR generiche a un cantiere.
set local lock_timeout='3s';
set local statement_timeout='60s';

create or replace function public.programmazione_cruscotto(p_company_id uuid,p_dal date,p_al date,p_filtri jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_oggi date:=(now()at time zone'Europe/Rome')::date;v_hr boolean;v_cost boolean;v_result jsonb;
 v_offset integer;v_limit integer;v_persona uuid;v_order uuid;
begin
 perform private.programmazione_incarichi_autorizza(p_company_id,false);
 if public.has_permission_for_company(auth.uid(),'can_view_operai',p_company_id)is not true then
  raise exception 'Non puoi consultare il personale della programmazione.'using errcode='42501';end if;
 if p_dal is null or p_al is null or p_al<p_dal or p_al-p_dal>61 or jsonb_typeof(p_filtri)is distinct from'object' then
  raise exception 'Scegli un intervallo valido di massimo 62 giorni.'using errcode='22023';end if;
 v_offset:=coalesce((p_filtri->>'offset')::integer,0);v_limit:=coalesce((p_filtri->>'limite')::integer,100);
 if v_offset<0 or v_limit not between 1 and 200 then raise exception 'Pagina non valida.'using errcode='22023';end if;
 v_persona:=nullif(p_filtri->>'persona_id','')::uuid;v_order:=nullif(p_filtri->>'order_id','')::uuid;
 if v_persona is not null and not exists(select 1 from public.hr_profili h where h.id=v_persona and h.company_id=p_company_id)then raise exception 'Persona non disponibile.'using errcode='42501';end if;
 if v_order is not null and not exists(select 1 from public.orders o where o.id=v_order and o.company_id=p_company_id and o.deleted_at is null and (public.can_see_order(o.id,o.assigned_to,o.destination_warehouse_id)and private.programmazione_scope_cantiere(o.company_id,o.id)))then raise exception 'Cantiere non disponibile.'using errcode='42501';end if;
 v_hr:=coalesce(public.puo_vedere_persone(p_company_id),false);
 v_cost:=coalesce((private.office_company_rights(p_company_id)->>'personal')::boolean,false)and not exists(select 1 from public.orders o where o.company_id=p_company_id and o.deleted_at is null and(v_order is null or o.id=v_order)and private.programmazione_scope_cantiere(o.company_id,o.id)and not private.programmazione_scope_cantiere(o.company_id,o.id,auth.uid(),'view_values'));
 with ordini as materialized(
  select o.*from public.orders o where o.company_id=p_company_id and o.deleted_at is null and (public.can_see_order(o.id,o.assigned_to,o.destination_warehouse_id)and private.programmazione_scope_cantiere(o.company_id,o.id))
  and(v_order is null or o.id=v_order)
 ), persone as materialized(
  select h.id,h.employee_id,h.user_id,h.nome,h.cognome,h.attivo,h.ore_giornaliere,h.giorni_lavorativi,h.data_assunzione,h.data_cessazione
  from public.hr_profili h where h.company_id=p_company_id and(v_persona is null or h.id=v_persona)
  and(coalesce(h.attivo,true)or h.data_cessazione>=p_dal)
 ), piani as materialized(
  select i.id,i.order_id,g.giorno,g.stato,g.modificata_dopo,p.hr_profilo_id,i.inizio,i.fine,
   case when i.inizio is not null and i.fine>i.inizio then extract(epoch from(i.fine-i.inizio))/3600 end ore
  from public.programmazione_giornate g join public.programmazione_interventi i on i.giornata_id=g.id
  join ordini o on o.id=i.order_id
  join public.programmazione_persone p on p.intervento_id=i.id and p.company_id=p_company_id
  join persone h on h.id=p.hr_profilo_id
  where public.commercial_ancestor_access(p_company_id,to_jsonb(i),'view')and g.company_id=p_company_id and i.company_id=p_company_id and g.giorno between p_dal and p_al
 ), rapporti as materialized(
  select r.*from public.campo_rapportini r join ordini o on o.id=r.order_id
  where public.commercial_ancestor_access(r.company_id,to_jsonb(r),'view')and r.company_id=p_company_id and r.data_lavoro between p_dal and p_al and r.annullato_at is null and r.stato in('inviato','approvato')and coalesce(r.role_type,'employee')<>'subcontractor'
 ), fotografie_incomplete as materialized(
  select r.id,r.order_id from rapporti r where r.stato='approvato'and(
   r.costo_registrato_at is null or jsonb_typeof(r.presenze_registrate)is distinct from'array'
   or jsonb_array_length(case when jsonb_typeof(r.presenze_registrate)='array'then r.presenze_registrate else '[]'::jsonb end)=0
   or exists(select 1 from jsonb_array_elements(case when jsonb_typeof(r.presenze_registrate)='array'then r.presenze_registrate else '[]'::jsonb end)x where x->>'subappaltatore_id'is null and(
    coalesce(x->>'ore','')!~'^[0-9]+([.][0-9]+)?$'or not exists(select 1 from public.employees ep where ep.company_id=p_company_id and ep.id::text=x->>'employee_id')or(v_persona is null and not exists(select 1 from persone hp where hp.employee_id::text=x->>'employee_id'))))
   or exists(select 1 from jsonb_array_elements(case when jsonb_typeof(r.presenze)='array'then r.presenze else '[]'::jsonb end)x where x->>'subappaltatore_id'is null and not exists(select 1 from jsonb_array_elements(case when jsonb_typeof(r.presenze_registrate)='array'then r.presenze_registrate else '[]'::jsonb end)y where y->>'employee_id'=x->>'employee_id')))
 ), righe as materialized(
  select r.id,r.order_id,r.data_lavoro giorno,h.id persona_id,
   case when x->>'ore'~'^[0-9]+([.][0-9]+)?$'then(x->>'ore')::numeric end ore,
   r.stato='approvato'and r.costo_registrato_at is not null approvata,
   case when r.stato='approvato'and r.costo_registrato_at is not null and coalesce(x->>'costo_mancante','false')<>'true' and x->>'costo'~'^[0-9]+([.][0-9]+)?$'then(x->>'costo')::numeric end costo
  from rapporti r cross join lateral jsonb_array_elements(case
    when r.stato='approvato'and r.costo_registrato_at is not null and jsonb_typeof(r.presenze_registrate)='array'then r.presenze_registrate
    when jsonb_typeof(r.presenze)='array'then r.presenze else'[]'::jsonb end)x
  join persone h on h.employee_id::text=x->>'employee_id'
  where x->>'subappaltatore_id'is null and exists(select 1 from public.employees ep where ep.id=h.employee_id and ep.company_id=p_company_id)
  union all
  select r.id,r.order_id,r.data_lavoro,h.id,coalesce(r.ore_lavorate,0)+coalesce(r.ore_straordinario,0),false,null::numeric
  from rapporti r join persone h on h.user_id=r.user_id
  where coalesce(jsonb_array_length(case when jsonb_typeof(r.presenze)='array'then r.presenze else'[]'::jsonb end),0)=0
   and coalesce(jsonb_array_length(case when jsonb_typeof(r.presenze_registrate)='array'then r.presenze_registrate else'[]'::jsonb end),0)=0
   and coalesce(r.ore_lavorate,0)+coalesce(r.ore_straordinario,0)>0
   and exists(select 1 from public.employees e where e.id=h.employee_id and e.company_id=p_company_id and e.user_id=r.user_id)
   and(select count(*)from public.employees e where e.company_id=p_company_id and e.user_id=r.user_id)=1
 ), hr as materialized(
  select g.profilo_id,g.data,max(g.ore_lavorate)ore,max(g.ore_previste)previste
  from public.hr_giornate g join persone h on h.id=g.profilo_id
  where v_hr and g.company_id=p_company_id and g.data between p_dal and p_al group by g.profilo_id,g.data
 ), giorni_persona as materialized(
  select h.id,d::date giorno,
   (select sum(p.ore)from piani p where p.hr_profilo_id=h.id and p.giorno=d::date)previste,
   (select count(*)from piani p where p.hr_profilo_id=h.id and p.giorno=d::date and p.ore is null)senza_orario,
   x.ore ore_hr,
   (select sum(r.ore)from righe r where r.persona_id=h.id and r.giorno=d::date)ore_rapportini,
   case when v_hr then case
    when x.previste is null and coalesce(cardinality(h.giorni_lavorativi),0)=0 then null
    when public.manodopera_giorno_di_riposo(h.id,d::date)then 0
    when exists(select 1 from public.hr_richieste q where q.company_id=p_company_id and q.profilo_id=h.id and q.stato='approvata'and q.tipo not in('straordinario','cambio_turno','rimborso')and coalesce(q.ore_richieste,0)<=0 and q.data_inizio<=d::date and coalesce(q.data_fine,q.data_inizio)>=d::date)
      or exists(select 1 from public.hr_assenze_eventi a where a.company_id=p_company_id and a.hr_profilo_id=h.id and a.data_inizio<=d::date and coalesce(a.data_fine,a.data_inizio)>=d::date)then 0
    when exists(select 1 from public.hr_richieste q where q.company_id=p_company_id and q.profilo_id=h.id and q.stato='approvata'and q.tipo not in('straordinario','cambio_turno','rimborso')and q.ore_richieste>0 and q.data_inizio<coalesce(q.data_fine,q.data_inizio) and q.data_inizio<=d::date and q.data_fine>=d::date) then null
    when coalesce(x.previste,h.ore_giornaliere)is not null then greatest(0,coalesce(x.previste,h.ore_giornaliere)-coalesce((select sum(q.ore_richieste)from public.hr_richieste q where q.company_id=p_company_id and q.profilo_id=h.id and q.stato='approvata'and q.tipo not in('straordinario','cambio_turno','rimborso')and q.ore_richieste>0 and q.data_inizio<=d::date and coalesce(q.data_fine,q.data_inizio)>=d::date),0))
   end end capacita
  from persone h cross join generate_series(p_dal::timestamp,p_al::timestamp,interval'1 day')d
  left join hr x on x.profilo_id=h.id and x.data=d::date
  where coalesce(h.data_assunzione,p_dal)<=d::date and coalesce(h.data_cessazione,p_al)>=d::date
 ), incarichi_persona as materialized(
  select distinct o.id order_id,o.order_code codice,coalesce(o.description,o.order_code,'Cantiere')titolo,
   e->>'ruolo'ruolo,coalesce(r->>'nome',e->>'ruolo')ruolo_nome,coalesce(r->>'base',e->>'ruolo')='responsabile'responsabile,
   e->>'dal'dal,e->>'al'al,e->>'origine'origine
  from ordini o cross join lateral jsonb_array_elements(case when v_persona is not null then private.programmazione_incarichi_elenco(o.id,p_company_id)else '[]'::jsonb end)e
  left join lateral(select r from jsonb_array_elements(private.programmazione_ruoli())r where r->>'id'=e->>'ruolo'limit 1)ruoli on true
  where v_persona is not null and(e->>'hr_profilo_id'=v_persona::text or exists(select 1 from public.external_teams t where t.id::text=e->>'squadra_id'and t.company_id=p_company_id and(t.responsabile_hr_profilo_id=v_persona or exists(select 1 from public.squadre_componenti sc where sc.squadra_id=t.id and sc.company_id=p_company_id and sc.hr_profilo_id=v_persona))))
 ), per_persona as materialized(
  select h.id,h.nome||' '||h.cognome nome,
   case when sum(d.senza_orario)>0 then null else coalesce(sum(d.previste),0)end ore_previste,
   sum(d.ore_hr)ore_hr,sum(d.ore_rapportini)ore_rapportini,
   sum(coalesce(d.ore_hr,d.ore_rapportini))filter(where d.giorno<=v_oggi)ore_effettive,
   case when count(*)filter(where d.capacita is null)>0 then null else sum(d.capacita)end capacita_ore,
   count(*)filter(where d.ore_hr is null and d.ore_rapportini is null and d.giorno<=v_oggi and(d.capacita>0 or d.previste>0 or d.senza_orario>0))giorni_non_rilevati,
   coalesce(sum(d.senza_orario),0)interventi_senza_orario,
   coalesce((select jsonb_agg(x.order_id)from(select distinct p.order_id from piani p where p.hr_profilo_id=h.id order by p.order_id limit 200)x),'[]'::jsonb)cantieri,
   (select count(distinct p.order_id)from piani p where p.hr_profilo_id=h.id)numero_cantieri,
   case when v_persona=h.id then(select jsonb_agg(jsonb_build_object('giorno',g.giorno,'previste',g.previste,'hr',g.ore_hr,'rapportini',g.ore_rapportini,'effettive',coalesce(g.ore_hr,g.ore_rapportini),'capacita',g.capacita)order by g.giorno)from giorni_persona g where g.id=h.id)end giorni,
   case when v_persona=h.id then coalesce((select jsonb_agg(to_jsonb(i)order by i.codice,i.ruolo)from(select*from incarichi_persona order by codice,ruolo limit 50)i),'[]'::jsonb)end incarichi,
   case when v_persona=h.id then(select count(distinct i.order_id)from incarichi_persona i)end totale_incarichi_cantieri
  from persone h left join giorni_persona d on d.id=h.id
  where v_order is null or exists(select 1 from piani p where p.hr_profilo_id=h.id)or exists(select 1 from righe r where r.persona_id=h.id)
  group by h.id,h.nome,h.cognome
 ), per_ordine as materialized(
  select o.id,o.order_code codice,coalesce(o.description,o.order_code,'Cantiere')titolo,
   case when exists(select 1 from piani p where p.order_id=o.id and p.ore is null)then null else coalesce((select sum(p.ore)from piani p where p.order_id=o.id),0)end ore_previste,
   (select sum(r.ore)from righe r where r.order_id=o.id)ore_rapportini,
   case when exists(select 1 from fotografie_incomplete r where r.order_id=o.id) or exists(select 1 from righe r where r.order_id=o.id and r.approvata and r.ore is null) then null else coalesce((select sum(r.ore)from righe r where r.order_id=o.id and r.approvata),0)end ore_approvate,
   case when v_cost and coalesce((private.office_order_rights(o.id)->>'personal')::boolean,false)
     and not exists(select 1 from fotografie_incomplete r where r.order_id=o.id)
     and not exists(select 1 from righe r where r.order_id=o.id and r.approvata and r.costo is null)
    then(select sum(r.costo)from righe r where r.order_id=o.id and r.approvata)end costo_approvato,
   (select max(r.data_lavoro)from rapporti r where r.order_id=o.id)ultimo_rapportino,
   greatest((select max(r.updated_at)from rapporti r where r.order_id=o.id),(select max(g.updated_at)from public.programmazione_giornate g join public.programmazione_interventi i on i.giornata_id=g.id where g.company_id=p_company_id and i.order_id=o.id))ultima_attivita
  from ordini o
 ), persone_filtrate as materialized(
  select p.*from per_persona p where coalesce(p_filtri->>'solo','')=''or(p_filtri->>'solo'='programmati'and p.cantieri<>'[]'::jsonb)or(p_filtri->>'solo'='rilevati'and p.ore_effettive is not null)or(p_filtri->>'solo'='capacita'and p.ore_previste>p.capacita_ore)
 ), ordini_filtrati as materialized(
  select o.*from per_ordine o where (v_persona is null or exists(select 1 from piani p where p.order_id=o.id)or exists(select 1 from righe r where r.order_id=o.id)or exists(select 1 from incarichi_persona i where i.order_id=o.id))and(coalesce(p_filtri->>'solo','')=''or(p_filtri->>'solo'='programmati'and exists(select 1 from piani p where p.order_id=o.id))or(p_filtri->>'solo'='rilevati'and o.ore_rapportini is not null)or p_filtri->>'solo'='capacita')
 ), anomalie as materialized(
  select 'rapportino:'||p.order_id||':'||p.hr_profilo_id||':'||p.giorno id,'rapportino_atteso'tipo,'attenzione'gravita,p.order_id,p.hr_profilo_id persona_id,p.giorno,
   'Rapportino atteso dalla programmazione'titolo,'Attività pubblicata in un giorno trascorso: verifica che il lavoro sia stato svolto prima di sollecitare.'evidenza,
   '/azienda/commesse/'||p.order_id||'?tab=rapportini'azione_url
  from(select distinct order_id,hr_profilo_id,giorno from piani where stato='pubblicata'and not coalesce(modificata_dopo,false)and giorno<v_oggi)p
  where not exists(select 1 from righe r where r.order_id=p.order_id and r.persona_id=p.hr_profilo_id and r.giorno=p.giorno)
  union all
  select 'fotografia:'||r.id,'dati_rapportino','attenzione',r.order_id,null::uuid,r.data_lavoro,'Rapportino approvato da verificare',
   'La fotografia approvata è incompleta o contiene persone/ore non attribuibili. Ore certificate e costo non vengono presentati come completi.','/azienda/commesse/'||r.order_id||'?tab=rapportini'
  from rapporti r join fotografie_incomplete f on f.id=r.id
  union all
  select 'ticket:'||t.id,'materiali','attenzione',t.order_id,null::uuid,coalesce(t.serve_entro,t.created_at::date),
   'Materiale richiesto in assistenza',concat_ws(' · ',t.subject,t.merce_mancante,'Stato: '||coalesce(t.merce_stato,'da verificare')),
   '/azienda/assistenza/'||t.id
  from public.tickets t join ordini o on o.id=t.order_id where public.commercial_ancestor_access(t.company_id,to_jsonb(t),'view')and public.has_permission_for_company(auth.uid(),'can_view_tickets',p_company_id) and public.check_staff_visibility(auth.uid(),t.assigned_to) and t.company_id=p_company_id and t.merce_richiesta and t.merce_arrivata_at is null and coalesce(t.status::text,'')not in('closed','resolved','chiuso','risolto')
  union all
  select 'prelievo:'||p.id,'materiali','informazione',p.order_id,null::uuid,p.data::date,'Richiesta di prelievo da confermare',
   'Richiesta registrata: non prova da sola che il cantiere sia bloccato. Stato: '||p.stato,'/azienda/magazzino'
  from public.prelievi_campo p join ordini o on o.id=p.order_id where public.commercial_ancestor_access(p.company_id,to_jsonb(p),'view')and public.has_permission_for_company(auth.uid(),'can_view_warehouse',p_company_id) and p.company_id=p_company_id and p.stato='richiesto'
  union all
  select 'overlap:'||a.id||':'||b.id||':'||a.hr_profilo_id,'sovrapposizione','errore',a.order_id,a.hr_profilo_id,a.giorno,'Orari sovrapposti',
   'La stessa persona è programmata in due interventi con intervalli sovrapposti.','/azienda/commesse?tab=programmazione&giorno='||a.giorno
  from piani a join piani b on a.hr_profilo_id=b.hr_profilo_id and a.giorno=b.giorno and a.id<b.id
  where a.inizio is not null and a.fine>a.inizio and b.inizio is not null and b.fine>b.inizio and a.inizio<b.fine and b.inizio<a.fine
  union all
  select 'capacita:'||d.id||':'||d.giorno,'capacita','attenzione',null::uuid,d.id,d.giorno,'Ore superiori alla disponibilità configurata',
   'Pianificate: '||replace(trim_scale(round(d.previste,2))::text,'.',',')||' h; disponibilità HR: '||replace(trim_scale(round(d.capacita,2))::text,'.',',')||' h.','/azienda/commesse?tab=programmazione&giorno='||d.giorno
  from giorni_persona d where d.capacita is not null and d.previste>d.capacita
  union all
  select 'piano-rilevato:'||d.id||':'||d.giorno,'piano_vs_rilevato','attenzione',null::uuid,d.id,d.giorno,'Ore pianificate e rilevate differenti',
   'Pianificate: '||replace(trim_scale(round(d.previste,2))::text,'.',',')||' h; rilevate: '||replace(trim_scale(round(coalesce(d.ore_hr,d.ore_rapportini),2))::text,'.',',')||' h. Soglia operativa: scostamento assoluto di almeno 2 h; verifica il lavoro effettivamente svolto.','/azienda/commesse?tab=programmazione&giorno='||d.giorno
  from giorni_persona d where d.giorno<v_oggi and d.senza_orario=0 and d.previste is not null and coalesce(d.ore_hr,d.ore_rapportini)is not null
   and abs(d.previste-coalesce(d.ore_hr,d.ore_rapportini))>=2
   and exists(select 1 from piani p where p.hr_profilo_id=d.id and p.giorno=d.giorno and p.stato='pubblicata'and not coalesce(p.modificata_dopo,false))
  union all
  select 'scostamento:'||d.id||':'||d.giorno,'scostamento_ore','attenzione',null::uuid,d.id,d.giorno,'Ore HR e rapportini differenti',
   'HR consolidate: '||replace(trim_scale(round(d.ore_hr,2))::text,'.',',')||' h; rapportini: '||replace(trim_scale(round(d.ore_rapportini,2))::text,'.',',')||' h. I due valori non sono sommati.','/azienda/commesse?tab=programmazione&giorno='||d.giorno
  from giorni_persona d where d.giorno<=v_oggi and d.ore_hr is not null and d.ore_rapportini is not null and abs(d.ore_hr-d.ore_rapportini)>0.01
  union all
  select 'ritardo:'||o.id,'ritardo','attenzione',o.id,null::uuid,o.work_end_date,'Fine prevista superata',
   'La data prevista è trascorsa; verifica l’avanzamento.','/azienda/commesse/'||o.id
  from ordini o where o.work_end_date<v_oggi and public.commessa_aperta(o.company_id,o.current_status_id,o.status,o.fulfillment_status)
 ), selezione_anomalie as materialized(
  select a.*from anomalie a where(v_persona is null or a.persona_id=v_persona or a.order_id in(select p.order_id from piani p where p.hr_profilo_id=v_persona))
  and(coalesce(p_filtri->>'anomalia','')=''or a.tipo=p_filtri->>'anomalia')
 )
 select jsonb_build_object('dal',p_dal,'al',p_al,'hr_visibile',v_hr,'costi_visibili',v_cost,
  'indicatori',jsonb_build_object('cantieri_aperti',(select count(*)from ordini o where public.commessa_aperta(o.company_id,o.current_status_id,o.status,o.fulfillment_status)),
   'cantieri_programmati',(select count(distinct order_id)from piani),'persone_programmate',(select count(distinct hr_profilo_id)from piani),
   'ore_previste',case when exists(select 1 from piani where ore is null)then null else coalesce((select sum(ore)from piani),0)end,
   'ore_hr',(select sum(ore_hr)from per_persona),'ore_rapportini',(select sum(ore_rapportini)from per_persona),'ore_effettive',(select sum(ore_effettive)from per_persona),
   'ore_approvate',case when exists(select 1 from per_ordine where ore_approvate is null)then null else coalesce((select sum(ore_approvate)from per_ordine),0)end,
   'capacita_ore',case when exists(select 1 from per_persona where capacita_ore is null)then null else(select sum(capacita_ore)from per_persona)end,
   'utilizzo_percentuale',case when not exists(select 1 from per_persona where capacita_ore is null or ore_previste is null)and(select sum(capacita_ore)from per_persona)>0 then round((select sum(ore_previste)from per_persona)*100/(select sum(capacita_ore)from per_persona),2)end,
   'anomalie',(select count(*)from selezione_anomalie),'giorni_non_rilevati',(select sum(giorni_non_rilevati)from per_persona)),
  'persone',coalesce((select jsonb_agg(to_jsonb(x)||jsonb_build_object('disponibilita_ore',case when x.capacita_ore is not null and x.ore_previste is not null then greatest(0,x.capacita_ore-x.ore_previste)end))from(select*from persone_filtrate order by nome,id offset v_offset limit v_limit)x),'[]'::jsonb),
  'cantieri',coalesce((select jsonb_agg(to_jsonb(x))from(select*from ordini_filtrati order by codice,id offset v_offset limit v_limit)x),'[]'::jsonb),
  'anomalie',coalesce((select jsonb_agg(to_jsonb(x))from(select*from selezione_anomalie order by giorno,id offset v_offset limit v_limit)x),'[]'::jsonb),
  'totali',jsonb_build_object('persone',(select count(*)from persone_filtrate),'cantieri',(select count(*)from ordini_filtrati),'anomalie',(select count(*)from selezione_anomalie)),'offset',v_offset,'limite',v_limit)into v_result;
 return v_result;
end $$;
revoke all on function public.programmazione_cruscotto(uuid,date,date,jsonb)from public,anon;
grant execute on function public.programmazione_cruscotto(uuid,date,date,jsonb)to authenticated;

-- Agenda personale in sola lettura. Le assegnazioni future mostrano soltanto
-- metadati propri; accessibile_oggi usa il permesso operativo vivo, senza grant.
create or replace function public.programmazione_miei_cantieri_periodo(p_dal date,p_al date,p_filtro text default 'assegnati',p_offset integer default 0,p_limite integer default 50)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_company uuid:=public.get_effective_company_id();v_oggi date:=(now()at time zone'Europe/Rome')::date;v_result jsonb;
begin
 if auth.uid()is null or v_company is null or public.utente_bloccato()or public.utente_e_cliente_esterno()or not public.account_della_azienda(auth.uid(),v_company)then raise exception 'Accesso non consentito.'using errcode='42501';end if;
 if p_dal is null or p_al is null or p_al<p_dal or p_al-p_dal>30 or p_filtro is null or p_filtro not in('oggi','domani','prossimi','assegnati','attenzione')or p_offset is null or p_offset<0 or p_limite is null or p_limite not between 1 and 200 then raise exception 'Intervallo o pagina non valida.'using errcode='22023';end if;
 with me as materialized(select h.*from public.hr_profili h where h.company_id=v_company and h.user_id=auth.uid()and coalesce(h.attivo,true)),
 mie_squadre as materialized(select t.id from public.external_teams t where t.company_id=v_company and t.is_active and t.kind='interna'and(exists(select 1 from me h where h.id=t.responsabile_hr_profilo_id)or exists(select 1 from public.squadre_componenti s join me h on h.id=s.hr_profilo_id where s.company_id=v_company and s.squadra_id=t.id))),
 incarichi as materialized(
  select i.order_id,i.dal,i.al,'incarico'::text origine from public.programmazione_incarichi_cantiere i
  where i.company_id=v_company and i.attivo and(i.dal is null or i.dal<=p_al)and(i.al is null or i.al>=p_dal)
  and(i.hr_profilo_id in(select id from me)or i.squadra_id in(select id from mie_squadre))
  union all
  select a.order_id,a.data_inizio,a.data_fine_prevista,'accesso_commessa'from public.order_campo_assignments a where a.company_id=v_company and public.commercial_ancestor_access(v_company,to_jsonb(a),'view')and a.user_id=auth.uid()and(a.data_inizio is null or a.data_inizio<=p_al)and(a.data_fine_prevista is null or a.data_fine_prevista>=p_dal)
  union all
  select e.order_id,f.start_date,f.end_date,'lavorazione_commessa'from public.order_employees e join public.employees ep on ep.id=e.employee_id and ep.company_id=v_company and ep.user_id=auth.uid()left join public.order_work_phases f on f.id=e.phase_id where public.commercial_ancestor_access(v_company,to_jsonb(e),'view')and(f.id is null or public.commercial_ancestor_access(v_company,to_jsonb(f),'view'))and(f.start_date is null or f.start_date<=p_al)and(f.end_date is null or f.end_date>=p_dal)
  union all
  select s.order_id,s.dal,s.al,'squadra_commessa'from public.squadre_commesse s where s.company_id=v_company and public.commercial_ancestor_access(v_company,to_jsonb(s),'view')and s.squadra_id in(select id from mie_squadre)and(s.dal is null or s.dal<=p_al)and(s.al is null or s.al>=p_dal)
 ), pubblicati as materialized(
  select distinct i.order_id,g.giorno,i.inizio,i.fine,i.id
  from public.programmazione_giornate g join public.programmazione_interventi i on i.giornata_id=g.id and i.company_id=v_company join public.programmazione_persone p on p.intervento_id=i.id and p.company_id=v_company join me h on h.id=p.hr_profilo_id
  where public.commercial_ancestor_access(v_company,to_jsonb(i),'view')and g.company_id=v_company and g.stato='pubblicata'and not coalesce(g.modificata_dopo,false)and g.giorno between p_dal and p_al and i.order_id is not null
 ), giorni as materialized(
  select i.order_id,d::date giorno,i.origine from incarichi i cross join lateral generate_series(greatest(p_dal,coalesce(i.dal,p_dal))::timestamp,least(p_al,coalesce(i.al,p_al))::timestamp,interval'1 day')d
  where i.origine<>'incarico'or exists(select 1 from private.programmazione_incarichi_personale(i.order_id,d::date)x where x.user_id=auth.uid())
  union select p.order_id,p.giorno,'programma'from pubblicati p
 ), base as materialized(
  select o.id,o.order_code codice,coalesce(o.description,o.order_code,'Cantiere')titolo,coalesce(o.work_address,o.indirizzo_lavori)indirizzo,
   coalesce(public.user_assigned_to_order(o.id)or(public.has_permission_for_company(auth.uid(),'can_view_orders',v_company)and (public.can_see_order(o.id,o.assigned_to,o.destination_warehouse_id)and private.programmazione_scope_cantiere(o.company_id,o.id))),false)accessibile_oggi,
   (select jsonb_agg(distinct d.giorno order by d.giorno)from giorni d where d.order_id=o.id)giorni,
   (select jsonb_agg(distinct d.origine)from giorni d where d.order_id=o.id)origini,
   exists(select 1 from giorni d where d.order_id=o.id and d.giorno=v_oggi)oggi,
   exists(select 1 from giorni d where d.order_id=o.id and d.giorno=v_oggi+1)domani,
   exists(select 1 from giorni d where d.order_id=o.id and d.giorno>v_oggi+1)prossimi,
   coalesce(o.work_end_date<v_oggi,false)in_ritardo,
   exists(select 1 from pubblicati a join pubblicati b on a.id<>b.id and a.giorno=b.giorno and a.inizio<b.fine and b.inizio<a.fine where a.order_id=o.id and a.fine>a.inizio and b.fine>b.inizio)sovrapposizione
  from public.orders o where o.company_id=v_company and o.deleted_at is null and private.programmazione_scope_cantiere(o.company_id,o.id)and public.commessa_aperta(o.company_id,o.current_status_id,o.status,o.fulfillment_status)
  and lower(coalesce(o.status,''))not in('annullato','cancelled','canceled','completato','completed','concluso','chiuso','archiviato','archived')and exists(select 1 from giorni d where d.order_id=o.id)
 ), selezione as materialized(select b.*from base b where p_filtro='assegnati'or(p_filtro='oggi'and b.oggi)or(p_filtro='domani'and b.domani)or(p_filtro='prossimi'and b.prossimi)or(p_filtro='attenzione'and(b.in_ritardo or b.sovrapposizione)))
 select jsonb_build_object('cantieri',coalesce((select jsonb_agg(to_jsonb(x))from(select*from selezione order by codice,id offset p_offset limit p_limite)x),'[]'::jsonb),
 'totale',(select count(*)from selezione),'conteggi',jsonb_build_object('oggi',(select count(*)from base where oggi),'domani',(select count(*)from base where domani),'prossimi',(select count(*)from base where prossimi),'assegnati',(select count(*)from base),'attenzione',(select count(*)from base where in_ritardo or sovrapposizione)),
 'offset',p_offset,'limite',p_limite)into v_result;
 return v_result;
end $$;
revoke all on function public.programmazione_miei_cantieri_periodo(date,date,text,integer,integer)from public,anon;
grant execute on function public.programmazione_miei_cantieri_periodo(date,date,text,integer,integer)to authenticated;
