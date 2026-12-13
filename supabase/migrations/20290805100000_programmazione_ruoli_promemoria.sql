-- SOLO LOCALE. Estende governance, preferenze e notifications esistenti.
-- Non installa cron, non chiama pg_net e non invia messaggi ai provider.
set local lock_timeout='3s';set local statement_timeout='60s';
alter table public.company_governance_settings add column if not exists programmazione jsonb,add column if not exists programmazione_ultimo_tick timestamptz;
-- Il mittente OAuth è personale: il consenso viene catturato dal server.
alter table public.company_governance_settings add column if not exists programmazione_email_owner uuid references public.profiles(id);
create or replace function private.programmazione_email_owner_valido(p_company uuid,p_owner uuid)
returns boolean language sql stable security definer set search_path=''as $$
 select p_owner is not null and exists(select 1 from public.profiles p where p.id=p_owner and not coalesce(p.is_blocked,false)and(
 (p.company_id=p_company and exists(select 1 from public.user_roles r where r.user_id=p.id and r.role::text='company_admin'))
 or exists(select 1 from public.multi_company_access m where m.user_id=p.id and m.company_id=p_company and m.access_role='company_admin'and m.status='active'and(m.expires_at is null or m.expires_at>now()))));
$$;
revoke all on function private.programmazione_email_owner_valido(uuid,uuid)from public,anon,authenticated;
alter table public.notifiche_preferenze add column if not exists programmazione_canali text[];
alter table public.notifications add column if not exists programmazione_dedup text,
 add column if not exists programmazione_meta jsonb,
 add column if not exists programmazione_consegne jsonb,
 add column if not exists programmazione_email_outbox_id uuid references public.email_outbox(id)on delete set null;
create unique index if not exists programmazione_promemoria_unico on public.notifications(company_id,user_id,programmazione_dedup)where programmazione_dedup is not null;
create index if not exists programmazione_promemoria_pendenti on public.notifications(company_id,created_at)where programmazione_dedup is not null;

-- Conserva il dizionario originario una volta sola; nessuna modifica alle migrazioni pregresse.
do $$declare f text;begin
 if to_regprocedure('private.programmazione_ruoli_base()')is null then
  f:=pg_get_functiondef('private.programmazione_ruoli()'::regprocedure);
  f:=replace(f,'FUNCTION private.programmazione_ruoli()','FUNCTION private.programmazione_ruoli_base()');execute f;
 end if;
end $$;
revoke all on function private.programmazione_ruoli_base()from public,anon,authenticated;

create or replace function private.programmazione_ruoli(p_company uuid)
returns jsonb language sql stable security definer set search_path=''as $$
 select coalesce((select jsonb_agg(r||jsonb_build_object('base',r->>'id','attivo',true))from jsonb_array_elements(private.programmazione_ruoli_base())r),'[]'::jsonb)
 ||coalesce((select s.programmazione->'ruoli'from public.company_governance_settings s where s.company_id=p_company),'[]'::jsonb);
$$;
create or replace function private.programmazione_ruoli()
returns jsonb language sql stable security definer set search_path=''as $$select private.programmazione_ruoli(public.get_effective_company_id());$$;
create or replace function private.programmazione_ruolo_base(p_company uuid,p_ruolo text)
returns text language sql stable security definer set search_path=''as $$
 select r->>'base'from jsonb_array_elements(private.programmazione_ruoli(p_company))r where r->>'id'=p_ruolo limit 1;
$$;
revoke all on function private.programmazione_ruoli(uuid),private.programmazione_ruoli(),private.programmazione_ruolo_base(uuid,text)from public,anon,authenticated;

alter table public.programmazione_incarichi_cantiere drop constraint if exists programmazione_incarichi_cantiere_ruolo_check;
alter table public.programmazione_incarichi_cantiere add constraint programmazione_incarichi_cantiere_ruolo_check check(
 ruolo in('responsabile','caposquadra','operaio','tecnico','geometra','project_manager','acquisti','commerciale','collaboratore','supervisore')or ruolo~'^azienda:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$');

create or replace function private.programmazione_connettori(p_company uuid,p_user uuid default null)
returns jsonb language sql stable security definer set search_path=''as $$
 select jsonb_build_array(
 jsonb_build_object('id','in_app','disponibile',true,'motivo',null,'opzioni','[]'::jsonb),
 jsonb_build_object('id','push','disponibile',exists(select 1 from public.profiles p where p.company_id=p_company and(p_user is null or p.id=p_user)and public.utente_ha_dispositivi(p.id)),
 'motivo','Serve un dispositivo con notifiche attive.','opzioni','[]'::jsonb),
 jsonb_build_object('id','email','disponibile',exists(select 1 from public.email_oauth_connections c where c.company_id=p_company and c.status='active'and c.user_id=auth.uid()),
 'ricezione_disponibile',exists(select 1 from public.profiles p where p.id=auth.uid()and nullif(trim(p.email),'')is not null),'motivo','Serve una propria casella personale collegata.','opzioni',coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'nome',c.email_address)order by c.email_address)from public.email_oauth_connections c where c.company_id=p_company and c.status='active'and c.user_id=auth.uid()),'[]'::jsonb)),
 jsonb_build_object('id','whatsapp','disponibile',exists(select 1 from public.ai_whatsapp_numbers n where n.company_id=p_company and n.purpose='bot_operativo'and n.deleted_at is null and n.stato in('connected','attivo','connesso','active')),
 'motivo','Serve un numero WhatsApp operativo collegato.','opzioni',coalesce((select jsonb_agg(jsonb_build_object('id',n.id,'nome',coalesce(n.display_name,n.numero))order by n.id)from public.ai_whatsapp_numbers n where n.company_id=p_company and n.purpose='bot_operativo'and n.deleted_at is null and n.stato in('connected','attivo','connesso','active')),'[]'::jsonb)));
$$;
revoke all on function private.programmazione_connettori(uuid,uuid)from public,anon,authenticated;

create or replace function private.programmazione_valida_config(p_company uuid,p_nuova jsonb,p_vecchia jsonb)
returns void language plpgsql stable security definer set search_path=''as $$
declare r jsonb;oldr jsonb;p jsonb;c text;
begin
 if jsonb_typeof(p_nuova)is distinct from'object'or(p_nuova-array['versione','ruoli','promemoria'])<>'{}'::jsonb
 or jsonb_typeof(p_nuova->'ruoli')is distinct from'array'or jsonb_array_length(p_nuova->'ruoli')>50
 or jsonb_typeof(p_nuova->'promemoria')is distinct from'object'
 then raise exception 'Configurazione programmazione non valida.'using errcode='22023';end if;
 if exists(select 1 from jsonb_array_elements(p_nuova->'ruoli')x group by x->>'id'having count(*)>1)then raise exception 'Codici ruolo duplicati.'using errcode='22023';end if;
 for r in select*from jsonb_array_elements(p_nuova->'ruoli')loop
  if(r-array['id','nome','base','attivo'])<>'{}'::jsonb or coalesce(r->>'id','')!~'^azienda:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
   or jsonb_typeof(r->'nome')is distinct from'string'or length(trim(r->>'nome'))not between 1 and 80
   or jsonb_typeof(r->'attivo')is distinct from'boolean'
   or not exists(select 1 from jsonb_array_elements(private.programmazione_ruoli_base())b where b->>'id'=r->>'base')
  then raise exception 'Nome, base o codice del ruolo non validi.'using errcode='22023';end if;
 end loop;
 for oldr in select*from jsonb_array_elements(coalesce(p_vecchia->'ruoli','[]'::jsonb))loop
  if exists(select 1 from public.programmazione_incarichi_cantiere i where i.company_id=p_company and i.ruolo=oldr->>'id')and not exists(
   select 1 from jsonb_array_elements(p_nuova->'ruoli')cand where cand->>'id'=oldr->>'id'and cand->>'base'=oldr->>'base')
  then raise exception 'Un ruolo già usato conserva la propria base: puoi rinominarlo o disattivarlo.'using errcode='PT409';end if;
 end loop;
 p:=p_nuova->'promemoria';
 if(p-array['attivo','ora','giorni','canali','tipo','email_connessione','whatsapp_numero','modalita'])<>'{}'::jsonb
 or jsonb_typeof(p->'attivo')is distinct from'boolean'or coalesce(p->>'ora','')!~'^([01][0-9]|2[0-3]):[0-5][0-9]$'
 or jsonb_typeof(p->'giorni')is distinct from'array'or jsonb_array_length(p->'giorni')not between 1 and 7
 or exists(select 1 from jsonb_array_elements(p->'giorni')g where jsonb_typeof(g)<>'number'or g::text!~'^[1-7]$')
 or jsonb_typeof(p->'canali')is distinct from'array'or jsonb_array_length(p->'canali')>4 or((p->>'attivo')::boolean and jsonb_array_length(p->'canali')=0)
 or coalesce(p->>'tipo','')not in('domani','rapportino_mancante')or coalesce(p->>'modalita','simulazione')not in('simulazione','automatico')
 then raise exception 'Controlla orario, giorni e tipo del promemoria.'using errcode='22023';end if;
 for c in select jsonb_array_elements_text(p->'canali')loop
  if c not in('in_app','push','email','whatsapp')or((p->>'attivo')::boolean and not exists(select 1 from jsonb_array_elements(private.programmazione_connettori(p_company))a where a->>'id'=c and(a->>'disponibile')::boolean))
   then raise exception 'Il canale % non ha un connettore disponibile.',c using errcode='22023';end if;
  if(p->>'attivo')::boolean and c='email'and not exists(select 1 from public.email_oauth_connections e where e.company_id=p_company and e.id::text=p->>'email_connessione'and e.status='active'and e.user_id=auth.uid())then raise exception 'Scegli una tua casella personale collegata.'using errcode='22023';end if;
  if(p->>'attivo')::boolean and c='whatsapp'and not exists(select 1 from public.ai_whatsapp_numbers n where n.company_id=p_company and n.id::text=p->>'whatsapp_numero'and n.purpose='bot_operativo'and n.deleted_at is null and n.stato in('connected','attivo','connesso','active'))then raise exception 'Scegli un numero operativo di questa azienda.'using errcode='22023';end if;
 end loop;
end $$;
revoke all on function private.programmazione_valida_config(uuid,jsonb,jsonb)from public,anon,authenticated;

create or replace function private.programmazione_config_guardia()
returns trigger language plpgsql security definer set search_path=''as $$
begin
 if tg_op='DELETE'then if old.programmazione is not null then raise exception 'La configurazione va disattivata, non cancellata.'using errcode='PT409';end if;return old;end if;
 if tg_op='UPDATE'and old.programmazione is not null and new.company_id is distinct from old.company_id then raise exception 'Azienda della configurazione non modificabile.'using errcode='42501';end if;
 if tg_op='UPDATE'and new.programmazione_email_owner is distinct from old.programmazione_email_owner and auth.uid()is not null then raise exception 'Consenso mittente gestito dal server.'using errcode='42501';end if;
 if tg_op='UPDATE'and new.programmazione is not distinct from old.programmazione then return new;end if;
 if auth.uid()is not null then
  perform private.programmazione_incarichi_autorizza(new.company_id,true);
  if not coalesce(public.e_amministratore_di(new.company_id),false)then raise exception 'Solo un amministratore configura la programmazione.'using errcode='42501';end if;
 end if;
 if new.programmazione is null then
  if tg_op='UPDATE'and old.programmazione is not null then raise exception 'Disattiva i promemoria senza cancellare la configurazione.'using errcode='PT409';end if;
  return new;
 end if;
 perform private.programmazione_valida_config(new.company_id,new.programmazione,case when tg_op='UPDATE'then old.programmazione else null end);
 if coalesce((new.programmazione->'promemoria'->>'attivo')::boolean,false)and new.programmazione->'promemoria'->'canali'?'email'then new.programmazione_email_owner:=auth.uid();end if;
 if coalesce(new.programmazione->>'versione','')!~'^[1-9][0-9]{0,8}$'or(new.programmazione->>'versione')::int<>(case when tg_op='INSERT'then 1 else coalesce((old.programmazione->>'versione')::int,0)+1 end)
 then raise exception 'Versione impostazioni non valida.'using errcode='PT409';end if;
 return new;
end $$;
revoke all on function private.programmazione_config_guardia()from public,anon,authenticated;
drop trigger if exists programmazione_config_guardia on public.company_governance_settings;
create trigger programmazione_config_guardia before insert or update or delete on public.company_governance_settings for each row execute function private.programmazione_config_guardia();

create or replace function public.programmazione_impostazioni(p_company_id uuid)
returns jsonb language plpgsql stable security definer set search_path=''as $$
declare cfg jsonb;pref text[];
begin
 perform private.programmazione_incarichi_autorizza(p_company_id,false);
 select programmazione into cfg from public.company_governance_settings where company_id=p_company_id;
 select programmazione_canali into pref from public.notifiche_preferenze where company_id=p_company_id and utente_id=auth.uid();
 return jsonb_build_object('versione',coalesce((cfg->>'versione')::int,0),'ruoli',private.programmazione_ruoli(p_company_id),
 'promemoria',(coalesce(cfg->'promemoria','{"attivo":false,"ora":"17:30","giorni":[1,2,3,4,5],"canali":["in_app"],"tipo":"domani","email_connessione":null,"whatsapp_numero":null}'::jsonb)||jsonb_build_object('modalita',coalesce(cfg->'promemoria'->>'modalita','simulazione'))),
 'preferenze',jsonb_build_object('canali',coalesce(pref,array['in_app'])),'connettori',private.programmazione_connettori(p_company_id),
 'modificabile',public.e_amministratore_di(p_company_id)and not public.utente_sola_lettura(p_company_id));
end $$;
revoke all on function public.programmazione_impostazioni(uuid)from public,anon;
grant execute on function public.programmazione_impostazioni(uuid)to authenticated;

create or replace function public.programmazione_impostazioni_salva(p_company_id uuid,p_impostazioni jsonb,p_versione integer)
returns jsonb language plpgsql security definer set search_path=''as $$
declare cfg jsonb;vecchia jsonb;
begin
 perform private.programmazione_incarichi_autorizza(p_company_id,true);
 if not coalesce(public.e_amministratore_di(p_company_id),false)then raise exception 'Solo un amministratore configura la programmazione.'using errcode='42501';end if;
 if jsonb_typeof(p_impostazioni)is distinct from'object'or p_versione is null then raise exception 'Configurazione mancante.'using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended('programmazione-config:'||p_company_id,0));
 insert into public.company_governance_settings(company_id)values(p_company_id)on conflict(company_id)do nothing;
 select programmazione into vecchia from public.company_governance_settings where company_id=p_company_id for update;
 if p_versione is distinct from coalesce((vecchia->>'versione')::int,0)then raise exception 'Le impostazioni sono cambiate: ricaricale.'using errcode='PT409';end if;
 cfg:=(p_impostazioni-'versione')||jsonb_build_object('versione',p_versione+1);
 update public.company_governance_settings set programmazione=cfg where company_id=p_company_id;
 insert into public.central_audit_log(actor_user_id,company_id,table_name,operation,before_data,after_data,notes)values(auth.uid(),p_company_id,'company_governance_settings','RPC',vecchia,cfg,'Configurazione della programmazione');
 return public.programmazione_impostazioni(p_company_id);
end $$;
revoke all on function public.programmazione_impostazioni_salva(uuid,jsonb,integer)from public,anon;
grant execute on function public.programmazione_impostazioni_salva(uuid,jsonb,integer)to authenticated;

create or replace function public.programmazione_preferenze_salva(p_company_id uuid,p_canali text[])
returns jsonb language plpgsql security definer set search_path=''as $$
declare c text;
begin
 if auth.uid()is null or public.utente_bloccato()or public.utente_e_cliente_esterno()or p_company_id is distinct from public.get_effective_company_id()or not public.account_della_azienda(auth.uid(),p_company_id)then raise exception 'Accesso non consentito.'using errcode='42501';end if;
 if p_canali is null or cardinality(p_canali)>4 then raise exception 'Preferenze non valide.'using errcode='22023';end if;
 foreach c in array p_canali loop
  if c is null or(c='email'and not exists(select 1 from public.profiles p where p.id=auth.uid()and nullif(trim(p.email),'')is not null))or(c<>'email'and not exists(select 1 from jsonb_array_elements(private.programmazione_connettori(p_company_id,auth.uid()))a where a->>'id'=c and(a->>'disponibile')::boolean))then raise exception 'Canale non disponibile.'using errcode='22023';end if;
 end loop;
 insert into public.notifiche_preferenze(company_id,utente_id,programmazione_canali)values(p_company_id,auth.uid(),p_canali)on conflict(company_id,utente_id)do update set programmazione_canali=excluded.programmazione_canali;
 return jsonb_build_object('canali',p_canali);
end $$;
revoke all on function public.programmazione_preferenze_salva(uuid,text[])from public,anon;
grant execute on function public.programmazione_preferenze_salva(uuid,text[])to authenticated;

-- I ruoli personalizzati non possono scavalcare la base operativa. Il token
-- anteprima cambia anche dopo una modifica alla configurazione dell'azienda.
do $$declare f text;firma text;begin
 foreach firma in array array['private.programmazione_incarichi_utenti(uuid,date)','private.programmazione_incarichi_personale(uuid,date)']loop
  f:=pg_get_functiondef(firma::regprocedure);
  if position('private.programmazione_ruolo_base'in f)=0 then
   f:=replace(f,'else i.ruolo end','else private.programmazione_ruolo_base(i.company_id,i.ruolo) end');
   if position('private.programmazione_ruolo_base'in f)=0 then raise exception 'Ruolo base non integrato in %',firma;end if;execute f;
  end if;
 end loop;
 firma:='public.programmazione_cantieri_elenco(uuid,jsonb,integer,integer)';f:=pg_get_functiondef(firma::regprocedure);
 if position('private.programmazione_ruolo_base'in f)=0 then f:=replace(f,$a$i->>'ruolo' in$a$,$a$private.programmazione_ruolo_base(p_company_id,i->>'ruolo') in$a$);execute f;end if;
 firma:='public.programmazione_incarichi_operazione(uuid,text,uuid[],uuid[],uuid[],text,date,date,boolean,boolean,text,text,uuid,boolean)';f:=pg_get_functiondef(firma::regprocedure);
 if position('versione_impostazioni'in f)=0 then
  f:=replace(f,$a$where r->>'id'=p_ruolo)$a$,$a$where r->>'id'=p_ruolo and(coalesce((r->>'attivo')::boolean,true)or p_operazione in('rimuovi','sostituisci')))$a$);
  f:=replace(f,$a$p_ruolo='caposquadra'$a$,$a$private.programmazione_ruolo_base(p_company_id,p_ruolo)='caposquadra'$a$);
  f:=replace(f,$a$'notifica',p_notifica)$a$,$a$'notifica',p_notifica,'versione_impostazioni',(select s.programmazione->'versione'from public.company_governance_settings s where s.company_id=p_company_id))$a$);
  if position('versione_impostazioni'in f)=0 then raise exception 'Versione impostazioni non integrata';end if;execute f;
 end if;
end $$;

alter table public.notifications add column if not exists programmazione_visibile boolean;
drop policy if exists notifications_programmazione_canale on public.notifications;
create policy notifications_programmazione_canale on public.notifications as restrictive for select to authenticated using(programmazione_dedup is null or coalesce(programmazione_visibile,true));

create or replace function private.programmazione_canali_effettivi(p_company uuid,p_user uuid)
returns text[]language sql stable security definer set search_path=''as $$
 select coalesce(array_agg(distinct c),'{}'::text[])from public.company_governance_settings g
 cross join lateral jsonb_array_elements_text(g.programmazione->'promemoria'->'canali')c
 where g.company_id=p_company and c=any(coalesce((select p.programmazione_canali from public.notifiche_preferenze p where p.company_id=p_company and p.utente_id=p_user),array['in_app']));
$$;
revoke all on function private.programmazione_canali_effettivi(uuid,uuid)from public,anon,authenticated;

create or replace function private.programmazione_intervento_operativo(p_order uuid,p_company uuid)
returns boolean language sql stable security definer set search_path=''as $$
 select p_order is null or exists(select 1 from public.orders o left join public.order_statuses s on s.id=o.current_status_id
 where o.id=p_order and o.company_id=p_company and o.deleted_at is null and public.commessa_aperta(o.company_id,o.current_status_id,o.status,o.fulfillment_status)
 and lower(coalesce(o.status,''))not in('annullato','cancelled','canceled','completato','completed','concluso','chiuso','archiviato','archived','sospeso','sospesa','suspended')
 and lower(coalesce(s.name,''))not in('annullato','completato','concluso','chiuso','archiviato','sospeso','sospesa','suspended'));
$$;
revoke all on function private.programmazione_intervento_operativo(uuid,uuid)from public,anon,authenticated;

create or replace function private.programmazione_rapportino_coperto(p_company uuid,p_user uuid,p_hr uuid,p_employee uuid,p_order uuid,p_giorno date)
returns boolean language sql stable security definer set search_path=''as $$
 select exists(select 1 from public.campo_rapportini cr where cr.company_id=p_company and cr.order_id=p_order and cr.data_lavoro=p_giorno
 and cr.annullato_at is null and cr.stato in('inviato','approvato')and coalesce(cr.role_type,'employee')<>'subcontractor'
 and((coalesce(jsonb_array_length(case when cr.stato='approvato'and jsonb_typeof(cr.presenze_registrate)='array'then cr.presenze_registrate when jsonb_typeof(cr.presenze)='array'then cr.presenze else'[]'::jsonb end),0)=0 and cr.user_id=p_user)
 or exists(select 1 from jsonb_array_elements(case when cr.stato='approvato'and jsonb_typeof(cr.presenze_registrate)='array'then cr.presenze_registrate when jsonb_typeof(cr.presenze)='array'then cr.presenze else'[]'::jsonb end)x
 where(p_employee is not null and x->>'employee_id'=p_employee::text)or x->>'hr_profilo_id'=p_hr::text)));
$$;
revoke all on function private.programmazione_rapportino_coperto(uuid,uuid,uuid,uuid,uuid,date)from public,anon,authenticated;
create or replace function private.programmazione_promemoria_firma(p_company uuid,p_user uuid,p_giorno date,p_tipo text)
returns text language sql stable security definer set search_path=''as $$
 select md5(coalesce(jsonb_agg(jsonb_build_array(g.id,g.versione,g.giorno,i.id,i.order_id,i.titolo,h.id)order by i.id,h.id)::text,'[]'))
 from public.programmazione_giornate g join public.programmazione_interventi i on i.giornata_id=g.id and i.company_id=p_company
 join public.programmazione_persone pp on pp.intervento_id=i.id and pp.company_id=p_company
 join public.hr_profili h on h.id=pp.hr_profilo_id and h.company_id=p_company and h.user_id=p_user and coalesce(h.attivo,true)
 where g.company_id=p_company and g.giorno=p_giorno and g.stato='pubblicata'and not coalesce(g.modificata_dopo,false)and private.programmazione_scope_fonte(p_company,to_jsonb(i),h.user_id)and(i.order_id is null or private.programmazione_scope_cantiere(p_company,i.order_id,h.user_id))and private.programmazione_intervento_operativo(i.order_id,p_company)
 and(p_tipo<>'rapportino_mancante'or(i.order_id is not null and not private.programmazione_rapportino_coperto(p_company,p_user,h.id,h.employee_id,i.order_id,p_giorno)));
$$;
revoke all on function private.programmazione_promemoria_firma(uuid,uuid,date,text)from public,anon,authenticated;

create or replace function public.programmazione_promemoria_tick(p_company_id uuid,p_adesso timestamptz default now(),p_dry_run boolean default true)
returns jsonb language plpgsql security definer set search_path=''as $$
declare cfg jsonb;p jsonb;locale timestamp;target date;dovuto boolean;msg record;canali text[];consegne jsonb;c text;chiave text;nuovo uuid;lista jsonb:='[]';n integer:=0;gia integer:=0;
begin
 if p_company_id is null or p_adesso is null or p_dry_run is null then raise exception 'Parametri mancanti.'using errcode='22023';end if;
 select programmazione into cfg from public.company_governance_settings where company_id=p_company_id;
 p:=cfg->'promemoria';locale:=p_adesso at time zone'Europe/Rome';
 if not p_dry_run then update public.company_governance_settings set programmazione_ultimo_tick=now()where company_id=p_company_id;end if;
 dovuto:=coalesce((p->>'attivo')::boolean,false)and extract(isodow from locale)::int in(select x::int from jsonb_array_elements_text(p->'giorni')x)and locale::time>=(p->>'ora')::time;
 if not coalesce(dovuto,false)then return jsonb_build_object('dry_run',p_dry_run,'dovuto',false,'accodati',0,'gia_presenti',0,'messaggi','[]'::jsonb);end if;
 target:=locale::date+case when p->>'tipo'='domani'then 1 else 0 end;
 -- Una riga per account e giorno, SOLO programmazioni effettivamente pubblicate.
 -- Le assegnazioni continuative non diventano automaticamente turni.
 for msg in
  select h.user_id,count(distinct i.id)::int interventi,string_agg(distinct left(i.titolo,120),' · ')titoli,md5(jsonb_agg(jsonb_build_array(g.id,g.versione,g.giorno,i.id,i.order_id,i.titolo,h.id)order by i.id,h.id)::text)firma
  from public.programmazione_giornate g join public.programmazione_interventi i on i.giornata_id=g.id and i.company_id=p_company_id
  join public.programmazione_persone pp on pp.intervento_id=i.id and pp.company_id=p_company_id
  join public.hr_profili h on h.id=pp.hr_profilo_id and h.company_id=p_company_id and coalesce(h.attivo,true)and h.user_id is not null
  join public.profiles prof on prof.id=h.user_id and not coalesce(prof.is_blocked,false)
  where g.company_id=p_company_id and g.giorno=target and g.stato='pubblicata'and not coalesce(g.modificata_dopo,false)and private.programmazione_scope_fonte(p_company_id,to_jsonb(i),h.user_id)and(i.order_id is null or private.programmazione_scope_cantiere(p_company_id,i.order_id,h.user_id))and private.programmazione_intervento_operativo(i.order_id,p_company_id)
  and public.account_della_azienda(h.user_id,p_company_id)
  and(p->>'tipo'<>'rapportino_mancante'or(i.order_id is not null and not private.programmazione_rapportino_coperto(p_company_id,h.user_id,h.id,h.employee_id,i.order_id,target)))
  group by h.user_id
 loop
  canali:=private.programmazione_canali_effettivi(p_company_id,msg.user_id);if cardinality(canali)=0 then continue;end if;
  chiave:=(p->>'tipo')||':'||target::text;
  if exists(select 1 from public.notifications x where x.company_id=p_company_id and x.user_id=msg.user_id and x.programmazione_dedup=chiave)then gia:=gia+1;continue;end if;
  consegne:='{}';foreach c in array canali loop consegne:=consegne||jsonb_build_object(c,jsonb_build_object('stato',case when c='in_app'then'sent'else'pending'end,'tentativi',0));end loop;
  lista:=lista||jsonb_build_array(jsonb_build_object('user_id',msg.user_id,'giorno',target,'tipo',p->>'tipo','interventi',msg.interventi,'canali',canali));
  if p_dry_run then continue;end if;
  nuovo:=null;
  insert into public.notifications(company_id,user_id,type,title,body,entity_type,entity_id,action_url,programmazione_dedup,programmazione_meta,programmazione_consegne,programmazione_visibile)
  values(p_company_id,msg.user_id,'programmazione',case when p->>'tipo'='domani'then'Domani: programma di lavoro'else'Ricorda il rapportino di oggi'end,
   left(format('%s interventi programmati: %s. Apri il gestionale per i dettagli.',msg.interventi,msg.titoli),600),'programmazione',gen_random_uuid(),'/campo?programma='||target::text,
   chiave,jsonb_build_object('versione',cfg->'versione','giorno',target,'tipo',p->>'tipo','canali',canali,'fonti_firma',msg.firma),consegne,'in_app'=any(canali))
  on conflict(company_id,user_id,programmazione_dedup)where programmazione_dedup is not null do nothing returning id into nuovo;
  if nuovo is not null then n:=n+1;else gia:=gia+1;end if;
 end loop;
 if not p_dry_run and n>0 then insert into public.central_audit_log(company_id,table_name,operation,after_data,notes)values(p_company_id,'notifications','RPC',jsonb_build_object('accodati',n,'giorno',target),'Promemoria programmazione accodati, nessun invio al provider nel database');end if;
 return jsonb_build_object('dry_run',p_dry_run,'dovuto',true,'accodati',n,'gia_presenti',gia,'messaggi',lista);
end $$;
revoke all on function public.programmazione_promemoria_tick(uuid,timestamptz,boolean)from public,anon,authenticated;
grant execute on function public.programmazione_promemoria_tick(uuid,timestamptz,boolean)to service_role;

create or replace function public.programmazione_promemoria_simula(p_company_id uuid,p_adesso timestamptz default now())
returns jsonb language plpgsql security definer set search_path=''as $$
begin
 perform private.programmazione_incarichi_autorizza(p_company_id,true);
 if not coalesce(public.e_amministratore_di(p_company_id),false)then raise exception 'Solo un amministratore simula i promemoria.'using errcode='42501';end if;
 return public.programmazione_promemoria_tick(p_company_id,p_adesso,true);
end $$;
revoke all on function public.programmazione_promemoria_simula(uuid,timestamptz)from public,anon;
grant execute on function public.programmazione_promemoria_simula(uuid,timestamptz)to authenticated;

-- Claim atomico per canale. Un invio rimasto in corso NON viene ritentato:
-- potrebbe essere già arrivato al provider. L'esito diventa incerto e va verificato.
drop function if exists public.programmazione_promemoria_prendi(uuid,integer,boolean);
create or replace function public.programmazione_promemoria_prendi(p_company_id uuid,p_limit integer default 20,p_dry_run boolean default true,p_adesso timestamptz default now())
returns jsonb language plpgsql security definer set search_path=''as $$
declare n public.notifications;cfg jsonb;c text;stato jsonb;token uuid;result jsonb:='[]';conn public.email_oauth_connections;wa public.ai_whatsapp_numbers;profilo public.profiles;outbox uuid;motivo text;
begin
 if p_company_id is null or p_limit is null or p_limit not between 1 and 100 or p_dry_run is null or p_adesso is null then raise exception 'Parametri claim non validi.'using errcode='22023';end if;
 select programmazione into cfg from public.company_governance_settings where company_id=p_company_id;
 for n in select x.*from public.notifications x where x.company_id=p_company_id and x.programmazione_dedup is not null
 and exists(select 1 from jsonb_each(x.programmazione_consegne)e where e.value->>'stato'in('pending','sending'))order by x.created_at,x.id limit p_limit for update skip locked loop
  select*into profilo from public.profiles where id=n.user_id;
  for c,stato in select key,value from jsonb_each(n.programmazione_consegne)loop
   if c='in_app'or stato->>'stato'not in('pending','sending')then continue;end if;
   if stato->>'stato'='sending'then
    if not p_dry_run and(stato->>'iniziato')::timestamptz<p_adesso-interval'10 minutes'then
     update public.notifications set programmazione_consegne=jsonb_set(programmazione_consegne,array[c],stato||jsonb_build_object('stato','uncertain','motivo','Invio interrotto: verifica il provider prima di riprovare.'))where id=n.id;
    end if;continue;
   end if;
   motivo:=null;conn:=null;wa:=null;outbox:=null;
   if coalesce((cfg->'promemoria'->>'attivo')::boolean,false)is not true or cfg->'versione'is distinct from n.programmazione_meta->'versione'
    or not(c=any(private.programmazione_canali_effettivi(p_company_id,n.user_id)))
    or(n.programmazione_meta->>'giorno')::date is distinct from((p_adesso at time zone'Europe/Rome')::date+case when n.programmazione_meta->>'tipo'='domani'then 1 else 0 end)
    or n.programmazione_meta->>'fonti_firma'is distinct from private.programmazione_promemoria_firma(p_company_id,n.user_id,(n.programmazione_meta->>'giorno')::date,n.programmazione_meta->>'tipo')
    or coalesce(profilo.is_blocked,true)or not public.account_della_azienda(n.user_id,p_company_id)
    or not exists(select 1 from public.hr_profili h where h.company_id=p_company_id and h.user_id=n.user_id and coalesce(h.attivo,true))
    then motivo:='Preferenze, configurazione o autorizzazioni modificate.';
   elsif c='push'and(not public.utente_ha_dispositivi(n.user_id)or public.utente_in_silenzio(n.user_id))then motivo:='Dispositivo non disponibile o ore di silenzio.';
   elsif c='email'then
    select*into conn from public.email_oauth_connections e where e.company_id=p_company_id and e.id::text=cfg->'promemoria'->>'email_connessione'and e.status='active'and e.user_id=(select g.programmazione_email_owner from public.company_governance_settings g where g.company_id=p_company_id)and private.programmazione_email_owner_valido(p_company_id,e.user_id);
    if conn.id is null or nullif(trim(profilo.email),'')is null then motivo:='Casella o destinatario email non disponibile.';end if;
   elsif c='whatsapp'then
    select*into wa from public.ai_whatsapp_numbers w where w.company_id=p_company_id and w.id::text=cfg->'promemoria'->>'whatsapp_numero'and w.purpose='bot_operativo'and w.deleted_at is null and w.stato in('connected','attivo','connesso','active');
    if wa.id is null or nullif(trim(profilo.phone),'')is null then motivo:='Numero operativo o recapito WhatsApp non disponibile.';end if;
   elsif c not in('push','email','whatsapp')then motivo:='Canale non supportato.';end if;
   if motivo is not null then
    if not p_dry_run then update public.notifications set programmazione_consegne=jsonb_set(programmazione_consegne,array[c],stato||jsonb_build_object('stato','blocked','motivo',motivo))where id=n.id;end if;
    result:=result||jsonb_build_array(jsonb_build_object('id',n.id,'canale',c,'stato','blocked','motivo',motivo));continue;
   end if;
   token:=gen_random_uuid();
   if not p_dry_run then
    if c='email'then
     outbox:=n.programmazione_email_outbox_id;
     if outbox is null then
      insert into public.email_outbox(company_id,user_id,oauth_connection_id,to_emails,subject,body_text,status,origine)
      values(p_company_id,conn.user_id,conn.id,array[profilo.email],n.title,n.body,'draft','programmazione')returning id into outbox;
     end if;
    end if;
    update public.notifications set programmazione_email_outbox_id=coalesce(outbox,programmazione_email_outbox_id),
     programmazione_consegne=jsonb_set(programmazione_consegne,array[c],stato||jsonb_build_object('stato','sending','token',token,'iniziato',now(),'tentativi',coalesce((stato->>'tentativi')::int,0)+1))where id=n.id;
   end if;
   result:=result||jsonb_build_array(jsonb_build_object('id',n.id,'company_id',p_company_id,'user_id',n.user_id,'canale',c,'stato',case when p_dry_run then'preview'else'sending'end,'token',token,'titolo',n.title,'testo',n.body,'url',n.action_url,'dedup',n.programmazione_dedup,'outbox_id',outbox,'whatsapp_numero_id',wa.id,'telefono',case when c='whatsapp'then profilo.phone else null end));
  end loop;
 end loop;
 return result;
end $$;
revoke all on function public.programmazione_promemoria_prendi(uuid,integer,boolean,timestamptz)from public,anon,authenticated;
grant execute on function public.programmazione_promemoria_prendi(uuid,integer,boolean,timestamptz)to service_role;

create or replace function public.programmazione_promemoria_esito(p_id uuid,p_canale text,p_token uuid,p_stato text,p_motivo text default null)
returns void language plpgsql security definer set search_path=''as $$
declare n public.notifications;s jsonb;
begin
 if p_id is null or p_token is null or p_canale is null or p_stato is null or p_canale not in('push','email','whatsapp')or p_stato not in('sent','blocked','uncertain')then raise exception 'Esito non valido.'using errcode='22023';end if;
 select*into n from public.notifications where id=p_id and programmazione_dedup is not null for update;
 s:=n.programmazione_consegne->p_canale;
 if s->>'stato'is distinct from'sending'or s->>'token'is distinct from p_token::text then raise exception 'Invio già gestito o lease non valido.'using errcode='PT409';end if;
 update public.notifications set programmazione_consegne=jsonb_set(programmazione_consegne,array[p_canale],s||jsonb_build_object('stato',p_stato,'motivo',left(p_motivo,300),'concluso',now()))where id=n.id;
 insert into public.central_audit_log(company_id,table_name,operation,row_pk,after_data,notes)values(n.company_id,'notifications','RPC',n.id::text,jsonb_build_object('canale',p_canale,'stato',p_stato),'Esito consegna promemoria');
end $$;
revoke all on function public.programmazione_promemoria_esito(uuid,text,uuid,text,text)from public,anon,authenticated;
grant execute on function public.programmazione_promemoria_esito(uuid,text,uuid,text,text)to service_role;

-- Le colonne della coda non sono un nuovo comando scrivibile dal client.
-- Il proprietario può leggere/dismettere la notifica, non cambiarne testo,
-- destinatario o ricevute né cancellare la chiave anti-doppione.
create or replace function private.programmazione_notifica_guardia()
returns trigger language plpgsql set search_path=''as $$
begin
 if coalesce(current_setting('role',true),'none')not in('authenticated','anon')then return case when tg_op='DELETE'then old else new end;end if;
 if tg_op='DELETE'then
  if old.programmazione_dedup is not null then raise exception 'Il promemoria conserva le ricevute: puoi archiviarlo, non cancellarlo.'using errcode='42501';end if;
  return old;
 end if;
 if new.programmazione_dedup is not null or(tg_op='UPDATE'and old.programmazione_dedup is not null)then
  if tg_op='INSERT'or new.programmazione_dedup is distinct from old.programmazione_dedup
   or new.programmazione_meta is distinct from old.programmazione_meta or new.programmazione_consegne is distinct from old.programmazione_consegne
   or new.programmazione_email_outbox_id is distinct from old.programmazione_email_outbox_id or new.programmazione_visibile is distinct from old.programmazione_visibile
   or new.user_id is distinct from old.user_id or new.company_id is distinct from old.company_id or new.title is distinct from old.title or new.body is distinct from old.body or new.action_url is distinct from old.action_url or new.type is distinct from old.type or new.entity_id is distinct from old.entity_id or new.entity_type is distinct from old.entity_type or new.created_at is distinct from old.created_at
  then raise exception 'La coda dei promemoria è gestita dal servizio.'using errcode='42501';end if;
 elsif new.programmazione_meta is not null or new.programmazione_consegne is not null or new.programmazione_email_outbox_id is not null or new.programmazione_visibile is not null then
  raise exception 'Metadati della coda non scrivibili dal client.'using errcode='42501';
 end if;
 return new;
end $$;
revoke all on function private.programmazione_notifica_guardia()from public,anon,authenticated;
drop trigger if exists programmazione_notifica_guardia on public.notifications;
create trigger programmazione_notifica_guardia before insert or update or delete on public.notifications for each row execute function private.programmazione_notifica_guardia();

-- Elenco periodico per il worker già esistente. Solo modalità AUTOMATICO,
-- esplicitamente scelta dall'amministratore; default simulazione.

create or replace function public.programmazione_promemoria_aziende(p_company_id uuid default null,p_limit integer default 20)
returns table(company_id uuid)language plpgsql security definer set search_path=''as $$
begin
 if p_limit is null or p_limit not between 1 and 100 then raise exception 'Limite non valido.'using errcode='22023';end if;
 return query select g.company_id from public.company_governance_settings g
 where(p_company_id is null or g.company_id=p_company_id)
 and coalesce((g.programmazione->'promemoria'->>'attivo')::boolean,false)
 and g.programmazione->'promemoria'->>'modalita'='automatico'
 and(now()at time zone'Europe/Rome')::time>=(g.programmazione->'promemoria'->>'ora')::time
 and extract(isodow from now()at time zone'Europe/Rome')::int in(select x::int from jsonb_array_elements_text(g.programmazione->'promemoria'->'giorni')x)
 order by g.programmazione_ultimo_tick asc nulls first,g.company_id limit p_limit;
end $$;
revoke all on function public.programmazione_promemoria_aziende(uuid,integer)from public,anon,authenticated;
grant execute on function public.programmazione_promemoria_aziende(uuid,integer)to service_role;
