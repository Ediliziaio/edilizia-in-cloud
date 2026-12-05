begin;
set local lock_timeout='3s';
set local statement_timeout='60s';
-- Nessun dato aziendale migrato. Dispatcher commerciale preservato: solo ramo
-- finito per le importate visibili, prima del tail originale byte-identico.
do $guard$
declare p record;o oid;platform_postgres_acl boolean:=false;platform_postgres oid;a text[];e text[];restricted_e text[];r record;target text;src text;m record;n text;
begin
 select proowner into o from pg_proc where oid='public.mark_scadenza_paid_con_richiesta(uuid,numeric,text,date,text,text,uuid)'::regprocedure;
 if not exists(select 1 from pg_roles where oid=o and(rolsuper or rolbypassrls)) or exists(select 1 from pg_roles c where rolname in('anon','authenticated','service_role')and(c.oid=o or pg_has_role(c.oid,o,'MEMBER')))then raise exception 'EIC_SCADENZA_WRITE_GUARD attribute=owner_privileges';end if;
 select technical_role.oid into platform_postgres from pg_roles technical_role where technical_role.rolname='postgres'
  and(technical_role.rolsuper or technical_role.rolbypassrls)
  and not exists(select 1 from pg_roles client where client.rolname in('anon','authenticated','service_role')
   and(client.oid=technical_role.oid or pg_has_role(client.oid,technical_role.oid,'MEMBER')));
 select exists(select 1 from pg_roles owner_role
  join pg_default_acl d on d.defaclrole=owner_role.oid and d.defaclobjtype='f' and d.defaclnamespace='public'::regnamespace
  cross join lateral aclexplode(d.defaclacl)a
  where owner_role.oid=o and owner_role.rolname='supabase_admin'
   and owner_role.rolsuper and owner_role.rolbypassrls
   and a.grantee=platform_postgres and a.grantor=o
   and a.privilege_type='EXECUTE' and not a.is_grantable)
 into platform_postgres_acl;
 for r in select * from(values
 ('public.mark_scadenza_paid(uuid,numeric,text,date,text,text)','d6bdfd93185798ddfcc1f14a2e8f5916',false,true,true),
 ('public.mark_scadenza_paid_con_richiesta(uuid,numeric,text,date,text,text,uuid)','63bbd84af03d1d35a29a3bfa102751bc',false,true,true),
 ('private.commercial_raw_rpc_1025008(uuid,numeric,text,date,text,text,uuid)','774ec1c225e567e5ead499d4d2611d64',true,false,false),
 ('private.commercial_rls_rpc_1025008(uuid,numeric,text,date,text,text,uuid)','774ec1c225e567e5ead499d4d2611d64',false,true,false),
 ('public.commercial_guard_rpc_1025008(uuid,numeric,text,date,text,text,uuid)','29bc52c9cdc3e5b66e7555bd6f86cf1c',true,true,true),
 ('public.annulla_incasso_scadenza(uuid)','dae636fc2647d0f15e08d17fd8bfac2d',false,true,true),
 ('public.annulla_incasso_scadenza_esegui(uuid)','e5029f8ff28fd03a605aacdde4854b81',true,false,false))v(sig,hash,definer,client,empty_path)loop
 target:=r.sig;
 for m in select * from(values('1025008','public.mark_scadenza_paid_con_richiesta(uuid,numeric,text,date,text,text,uuid)'),('1097648','public.annulla_incasso_scadenza(uuid)'))v(live_id,sig)loop
 n:=to_regprocedure(m.sig)::oid::text;target:=replace(target,'rpc_'||m.live_id||'(','rpc_'||n||'(');
 end loop;
 select * into p from pg_proc where oid=to_regprocedure(target);src:=p.prosrc;
 for m in select * from(values('1025008','public.mark_scadenza_paid_con_richiesta(uuid,numeric,text,date,text,text,uuid)'),('1097648','public.annulla_incasso_scadenza(uuid)'))v(live_id,sig)loop
 n:=to_regprocedure(m.sig)::oid::text;src:=replace(src,'rpc_'||n||'(','rpc_'||m.live_id||'(');
 end loop;
 e:=array['@owner:EXECUTE:false'];if r.client then e:=e||array['authenticated:EXECUTE:false','service_role:EXECUTE:false'];end if;
 if platform_postgres_acl and exists(select 1 from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner)))x where x.grantee=platform_postgres and x.grantor=o and x.privilege_type='EXECUTE'and not x.is_grantable)then e:=array_append(e,'postgres:EXECUTE:false');end if;
 select array_agg(v order by v collate "C")into e from unnest(e)v;
 select array_agg(case when x.grantee=o then '@owner'else coalesce(g.rolname,'PUBLIC')end||':'||x.privilege_type||':'||x.is_grantable::text order by(case when x.grantee=o then '@owner'else coalesce(g.rolname,'PUBLIC')end||':'||x.privilege_type||':'||x.is_grantable::text)collate "C")into a from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner)))x left join pg_roles g on g.oid=x.grantee;
 -- Preserve the exact historical server-only six-argument forwarding alias.
 -- The idempotent seven-argument command keeps its existing client boundary.
 restricted_e:=case when r.sig='public.mark_scadenza_paid(uuid,numeric,text,date,text,text)'then array_remove(e,'authenticated:EXECUTE:false')else e end;
 if p.oid is null or md5(src)<>r.hash or p.prosecdef is distinct from r.definer or p.proowner<>o or p.proconfig is distinct from (case when r.empty_path then array['search_path=""']else array['search_path=public']end)::text[] or(a is distinct from e and a is distinct from restricted_e)or exists(select 1 from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner)))x where x.grantor<>o)then raise exception 'EIC_SCADENZA_WRITE_GUARD signature=% normalized_md5=%',target,md5(src);end if;
 end loop;
end $guard$;
create table private.scadenza_incassi_richieste(
 company_id uuid not null,chiave uuid not null,scadenza_id uuid not null,invoice_id uuid not null,actor_id uuid not null,
 payload jsonb not null,pagamento_id uuid not null,created_at timestamptz not null default now(),primary key(company_id,chiave),unique(company_id,pagamento_id));
revoke all on private.scadenza_incassi_richieste from public,anon,authenticated,service_role;
-- Questa ricevuta non crea movimenti: verifica il pagamento già accettato da100.
create function private.scadenza_incasso_ricevuta(p_scadenza uuid,p_key uuid,p_payload jsonb,p_payment uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $f$
declare s public.scadenze;r private.scadenza_incassi_richieste;ip public.invoice_payments;pn uuid;n integer;c uuid;i uuid;
begin
 select * into s from public.scadenze where id=p_scadenza;
 if not found or auth.uid()is null or p_key is null or public.user_can_access_company(s.company_id)is not true
 or public.puo_gestire_scadenze(s.company_id)is not true or public.puo_incassare_fatture(s.company_id)is not true or public.utente_sola_lettura(s.company_id)
 or public.commercial_document_access(s.company_id,'invoices',s.invoice_id,'view')is not true then raise exception 'Accesso negato'using errcode='42501';end if;
 perform pg_advisory_xact_lock(hashtextextended('incasso-importato:'||s.company_id::text||':'||p_key::text,0));
 if public.user_can_access_company(s.company_id)is not true or public.puo_gestire_scadenze(s.company_id)is not true or public.puo_incassare_fatture(s.company_id)is not true or public.utente_sola_lettura(s.company_id)or public.commercial_document_access(s.company_id,'invoices',s.invoice_id,'view')is not true then raise exception 'Accesso negato'using errcode='42501';end if;
 select * into r from private.scadenza_incassi_richieste where company_id=s.company_id and chiave=p_key;
 if found then
 if r.actor_id is distinct from auth.uid()or r.scadenza_id<>s.id or r.invoice_id is distinct from s.invoice_id or r.payload is distinct from p_payload then raise exception 'Richiesta già usata con dati diversi'using errcode='PT409';end if;
 p_payment:=r.pagamento_id;
 elsif p_payment is null then
 if exists(select 1 from private.incassi_importati_richieste q where q.company_id=s.company_id and q.chiave=p_key)then raise exception 'Richiesta già usata da un’altra operazione'using errcode='PT409';end if;
 return null;
 end if;
 select * into ip from public.invoice_payments where id=p_payment and company_id=s.company_id and invoice_id=s.invoice_id and created_by=auth.uid();
 if not found or jsonb_typeof(p_payload)is distinct from 'object'or (p_payload->>'scadenza')is distinct from s.id::text
 or (p_payload->>'importo')::numeric is distinct from ip.amount or (p_payload->>'data')::date is distinct from ip.payment_date
 or (case p_payload->>'metodo' when 'bonifico'then 'bank_transfer'when 'contanti'then 'cash'when 'carta'then 'card'when 'assegno'then 'check'when 'altro'then 'other'else p_payload->>'metodo'end)is distinct from ip.payment_method
 or not exists(select 1 from private.incassi_importati_richieste q where q.company_id=s.company_id and q.chiave=p_key and q.invoice_id=s.invoice_id and q.actor_id=auth.uid()and q.pagamento_id=ip.id and not q.sigillata)
 then raise exception 'Incasso modificato o annullato: aggiorna lo storico prima di riprovare'using errcode='PT409';end if;
 select count(*),min(id::text)::uuid into n,pn from public.prima_nota_entries where company_id=s.company_id and invoice_payment_id=ip.id and auto_source='invoice_payment'and direction='entrata'and amount=ip.amount;
 if n<>1 then raise exception 'Prima nota del pagamento da verificare'using errcode='23514';end if;
 if r.chiave is null then
 update public.prima_nota_entries set notes=p_payload->>'notes',account_label=coalesce(p_payload->>'conto','banca')where id=pn and company_id=s.company_id and invoice_payment_id=ip.id;
 insert into private.scadenza_incassi_richieste(company_id,chiave,scadenza_id,invoice_id,actor_id,payload,pagamento_id)values(s.company_id,p_key,s.id,s.invoice_id,auth.uid(),p_payload,ip.id);end if;
 return jsonb_build_object('success',true,'gia_registrato',r.chiave is not null,'prima_nota_entry_id',pn,'pagamento_id',ip.id,'new_status',(select status from public.scadenze_incassi_canonici where id=s.id),'paid_amount',(select paid_amount from public.scadenze_incassi_canonici where id=s.id));
end $f$;
revoke all on function private.scadenza_incasso_ricevuta(uuid,uuid,jsonb,uuid)from public,anon,authenticated,service_role;
grant execute on function private.scadenza_incasso_ricevuta(uuid,uuid,jsonb,uuid)to authenticated;
create function private.scadenza_incasso_comando(p_scadenza_id uuid,p_amount numeric,p_payment_method text default 'bonifico',p_payment_date date default current_date,p_notes text default null,p_account_label text default 'banca',p_request uuid default null)
returns json language plpgsql security invoker set search_path='' as $f$
declare s public.scadenze;i public.invoices;d jsonb;r jsonb;first_id uuid;remaining numeric;method text;
begin
 if p_request is null then raise exception 'Richiesta di pagamento senza identificativo: aggiorna la pagina e riprova'using errcode='22023';end if;
 select * into s from public.scadenze where id=p_scadenza_id;
 select * into i from public.invoices where id=s.invoice_id and company_id=s.company_id;
 if i.external_provider is null then raise exception 'Fattura importata non disponibile'using errcode='42501';end if;
 if s.direction<>'entrata'or s.cost_id is not null or s.status='annullata'or coalesce(s.notes,'')like '%[DOC:%'then raise exception 'Questa scadenza si gestisce dalla sua fattura'using errcode='23514';end if;
 d:=jsonb_build_object('scadenza',p_scadenza_id,'importo',p_amount,'data',p_payment_date,'metodo',p_payment_method,'notes',p_notes,'conto',p_account_label);
 r:=private.scadenza_incasso_ricevuta(s.id,p_request,d);if r is not null then return r::json;end if;
 -- Stesso ordine di lock del comando fattura e della riconciliazione bancaria.
 perform 1 from public.invoices where id=i.id and company_id=s.company_id for update;
 if not found then raise exception 'Fattura non disponibile'using errcode='42501';end if;
 perform 1 from public.scadenze where id=s.id and company_id=s.company_id for update;
 select id into first_id from public.scadenze_incassi_canonici where invoice_id=i.id and company_id=s.company_id and direction='entrata'and status<>'annullata'and amount-paid_amount>0.004 order by due_date nulls last,rata_numero nulls last,id limit 1;
 if first_id is distinct from s.id then raise exception 'Registra l’incasso dalla prima scadenza ancora aperta della fattura: le rate vengono coperte in ordine di scadenza.'using errcode='PT409';end if;
 select amount-paid_amount into remaining from public.scadenze_incassi_canonici where id=s.id;
 if p_amount is null or p_amount<=0 or p_amount>remaining then raise exception 'Importo superiore al residuo della scadenza: aggiorna la fattura'using errcode='23514';end if;
 method:=case p_payment_method when 'bonifico'then 'bank_transfer'when 'contanti'then 'cash'when 'carta'then 'card'when 'assegno'then 'check'when 'altro'then 'other'else p_payment_method end;
 r:=public.registra_incasso_importato_idempotente(s.company_id,i.id,p_request,p_amount,p_payment_date,method);
 return private.scadenza_incasso_ricevuta(s.id,p_request,d,(r->>'pagamento_id')::uuid)::json;
end $f$;
-- La firma e le ACL pubbliche rimangono quelle originali; nessun grant nuovo.
-- DTO finito: solo gli incassi creati da questa nuova operazione, mai ledger raw.
create function private.scadenza_incassi_registrati(p_scadenza uuid)returns jsonb
language plpgsql stable security definer set search_path='' as $f$
declare s public.scadenze;out jsonb;
begin
 select * into s from public.scadenze where id=p_scadenza;
 if not found or auth.uid()is null or public.user_can_access_company(s.company_id)is not true
 or public.puo_incassare_fatture(s.company_id)is not true or public.utente_sola_lettura(s.company_id)
 or public.commercial_document_access(s.company_id,'invoices',s.invoice_id,'view')is not true then raise exception 'Accesso negato'using errcode='42501';end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'data',p.payment_date,'importo',p.amount)order by p.payment_date,p.id),'[]'::jsonb)into out
 from private.scadenza_incassi_richieste q join public.invoice_payments p on p.id=q.pagamento_id and p.company_id=q.company_id and p.invoice_id=q.invoice_id
 where q.scadenza_id=s.id and q.company_id=s.company_id and q.invoice_id=s.invoice_id;
 return out;
end $f$;
revoke all on function private.scadenza_incassi_registrati(uuid)from public,anon,authenticated,service_role;
grant execute on function private.scadenza_incassi_registrati(uuid)to authenticated;
create function public.scadenza_incassi_registrati(p_scadenza_id uuid)returns jsonb
language plpgsql stable security invoker set search_path='' as $f$
begin
 if not exists(select 1 from public.scadenze s join public.invoices i on i.id=s.invoice_id and i.company_id=s.company_id where s.id=p_scadenza_id)then raise exception 'Scadenza non disponibile'using errcode='42501';end if;
 return private.scadenza_incassi_registrati(p_scadenza_id);
end $f$;
revoke all on function public.scadenza_incassi_registrati(uuid)from public,anon,authenticated,service_role;
grant execute on function public.scadenza_incassi_registrati(uuid)to authenticated;

create function private.scadenza_annulla_incasso_comando(p_scadenza_id uuid)returns jsonb
language plpgsql security invoker set search_path='' as $f$
declare s public.scadenze;r jsonb;v numeric:=0;n integer:=0;
begin
 select * into s from public.scadenze where id=p_scadenza_id;
 if not found or not exists(select 1 from public.invoices where id=s.invoice_id and company_id=s.company_id)then raise exception 'Scadenza non disponibile'using errcode='42501';end if;
 perform 1 from public.invoices where id=s.invoice_id and company_id=s.company_id for update;
 for r in select * from jsonb_array_elements(public.scadenza_incassi_registrati(s.id))loop
 if exists(select 1 from public.invoice_payments where id=(r->>'id')::uuid and reference is not null)then raise exception 'Pagamento collegato a un’altra fonte: annullalo dal suo storico'using errcode='PT409';end if;
 perform public.annulla_pagamento_importata((r->>'id')::uuid);v:=v+(r->>'importo')::numeric;n:=n+1;
 end loop;
 if n=0 then raise exception 'Incasso già annullato: aggiorna lo scadenzario'using errcode='PT409';end if;
 return jsonb_build_object('scadenza_id',s.id,'importo',v,'movimenti_tolti',n);
end $f$;
revoke all on function private.scadenza_incasso_comando(uuid,numeric,text,date,text,text,uuid),private.scadenza_annulla_incasso_comando(uuid)from public,anon,authenticated,service_role;
grant execute on function private.scadenza_incasso_comando(uuid,numeric,text,date,text,text,uuid),private.scadenza_annulla_incasso_comando(uuid)to authenticated;
do $patch$
declare d text;target text;oidmark text;prefix text;
begin
 oidmark:='public.mark_scadenza_paid_con_richiesta(uuid,numeric,text,date,text,text,uuid)'::regprocedure::oid::text;
 prefix:='IF EXISTS(SELECT 1 FROM public.scadenze s JOIN public.invoices i ON i.id=s.invoice_id AND i.company_id=s.company_id WHERE s.id=$1 AND i.external_provider IS NOT NULL) THEN RETURN private.scadenza_incasso_comando($1,$2,$3,$4,$5,$6,$7);END IF; ';
 d:=pg_get_functiondef('public.mark_scadenza_paid_con_richiesta(uuid,numeric,text,date,text,text,uuid)'::regprocedure);execute replace(d,' BEGIN ',' BEGIN '||prefix);
 target:='private.commercial_raw_rpc_'||oidmark||'(uuid,numeric,text,date,text,text,uuid)';
 d:=pg_get_functiondef(target::regprocedure);execute replace(d,E'BEGIN\n',E'BEGIN\n IF EXISTS(SELECT 1 FROM public.scadenze s JOIN public.invoices i ON i.id=s.invoice_id WHERE s.id=$1 AND i.external_provider IS NOT NULL)THEN RAISE EXCEPTION ''Usa il comando canonico della fattura importata''USING ERRCODE=''42501'';END IF;\n');
 target:='private.commercial_rls_rpc_'||oidmark||'(uuid,numeric,text,date,text,text,uuid)';
 d:=pg_get_functiondef(target::regprocedure);execute replace(d,E'BEGIN\n',E'BEGIN\n '||prefix||E'\n');
 prefix:='IF EXISTS(SELECT 1 FROM public.scadenze s JOIN public.invoices i ON i.id=s.invoice_id AND i.company_id=s.company_id WHERE s.id=$1 AND i.external_provider IS NOT NULL) AND jsonb_array_length(public.scadenza_incassi_registrati($1))>0 THEN RETURN private.scadenza_annulla_incasso_comando($1);END IF; ';
 d:=pg_get_functiondef('public.annulla_incasso_scadenza(uuid)'::regprocedure);execute replace(d,' BEGIN ',' BEGIN '||prefix);
end $patch$;
-- Owner autorevole e ACL finite: nessun grant sulle tabelle private.
do $owner$declare o text;begin select pg_get_userbyid(proowner)into o from pg_proc where oid='public.mark_scadenza_paid_con_richiesta(uuid,numeric,text,date,text,text,uuid)'::regprocedure;
 execute format('alter table private.scadenza_incassi_richieste owner to %I',o);
 execute format('alter function private.scadenza_incasso_ricevuta(uuid,uuid,jsonb,uuid)owner to %I',o);
 execute format('alter function private.scadenza_incasso_comando(uuid,numeric,text,date,text,text,uuid)owner to %I',o);
 execute format('alter function private.scadenza_annulla_incasso_comando(uuid)owner to %I',o);
 execute format('alter function private.scadenza_incassi_registrati(uuid)owner to %I',o);
 execute format('alter function public.scadenza_incassi_registrati(uuid)owner to %I',o);
end $owner$;
do $guard$
declare p record;o oid;platform_postgres_acl boolean:=false;platform_postgres oid;a text[];e text[];restricted_e text[];r record;target text;src text;m record;n text;
begin
 select proowner into o from pg_proc where oid='public.mark_scadenza_paid_con_richiesta(uuid,numeric,text,date,text,text,uuid)'::regprocedure;
 if not exists(select 1 from pg_roles where oid=o and(rolsuper or rolbypassrls)) or exists(select 1 from pg_roles c where rolname in('anon','authenticated','service_role')and(c.oid=o or pg_has_role(c.oid,o,'MEMBER')))then raise exception 'EIC_SCADENZA_WRITE_GUARD attribute=owner_privileges';end if;
 select technical_role.oid into platform_postgres from pg_roles technical_role where technical_role.rolname='postgres'
  and(technical_role.rolsuper or technical_role.rolbypassrls)
  and not exists(select 1 from pg_roles client where client.rolname in('anon','authenticated','service_role')
   and(client.oid=technical_role.oid or pg_has_role(client.oid,technical_role.oid,'MEMBER')));
 select exists(select 1 from pg_roles owner_role
  join pg_default_acl d on d.defaclrole=owner_role.oid and d.defaclobjtype='f' and d.defaclnamespace='public'::regnamespace
  cross join lateral aclexplode(d.defaclacl)a
  where owner_role.oid=o and owner_role.rolname='supabase_admin'
   and owner_role.rolsuper and owner_role.rolbypassrls
   and a.grantee=platform_postgres and a.grantor=o
   and a.privilege_type='EXECUTE' and not a.is_grantable)
 into platform_postgres_acl;
 for r in select * from(values
 ('public.mark_scadenza_paid(uuid,numeric,text,date,text,text)','d6bdfd93185798ddfcc1f14a2e8f5916',false,true,true),
 ('public.mark_scadenza_paid_con_richiesta(uuid,numeric,text,date,text,text,uuid)','3e33dd0332cd4eb62a842a4af2189929',false,true,true),
 ('private.commercial_raw_rpc_1025008(uuid,numeric,text,date,text,text,uuid)','f92581e87011db46edf7c822daa2c4ca',true,false,false),
 ('private.commercial_rls_rpc_1025008(uuid,numeric,text,date,text,text,uuid)','5f83e38180295d96260ff435e7511430',false,true,false),
 ('public.commercial_guard_rpc_1025008(uuid,numeric,text,date,text,text,uuid)','29bc52c9cdc3e5b66e7555bd6f86cf1c',true,true,true),
 ('public.annulla_incasso_scadenza(uuid)','93490bd52a8a138d89f766b87f3dfc4b',false,true,true),
 ('public.annulla_incasso_scadenza_esegui(uuid)','e5029f8ff28fd03a605aacdde4854b81',true,false,false))v(sig,hash,definer,client,empty_path)loop
 target:=r.sig;
 for m in select * from(values('1025008','public.mark_scadenza_paid_con_richiesta(uuid,numeric,text,date,text,text,uuid)'),('1097648','public.annulla_incasso_scadenza(uuid)'))v(live_id,sig)loop
 n:=to_regprocedure(m.sig)::oid::text;target:=replace(target,'rpc_'||m.live_id||'(','rpc_'||n||'(');
 end loop;
 select * into p from pg_proc where oid=to_regprocedure(target);src:=p.prosrc;
 for m in select * from(values('1025008','public.mark_scadenza_paid_con_richiesta(uuid,numeric,text,date,text,text,uuid)'),('1097648','public.annulla_incasso_scadenza(uuid)'))v(live_id,sig)loop
 n:=to_regprocedure(m.sig)::oid::text;src:=replace(src,'rpc_'||n||'(','rpc_'||m.live_id||'(');
 end loop;
 e:=array['@owner:EXECUTE:false'];if r.client then e:=e||array['authenticated:EXECUTE:false','service_role:EXECUTE:false'];end if;
 if platform_postgres_acl and exists(select 1 from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner)))x where x.grantee=platform_postgres and x.grantor=o and x.privilege_type='EXECUTE'and not x.is_grantable)then e:=array_append(e,'postgres:EXECUTE:false');end if;
 select array_agg(v order by v collate "C")into e from unnest(e)v;
 select array_agg(case when x.grantee=o then '@owner'else coalesce(g.rolname,'PUBLIC')end||':'||x.privilege_type||':'||x.is_grantable::text order by(case when x.grantee=o then '@owner'else coalesce(g.rolname,'PUBLIC')end||':'||x.privilege_type||':'||x.is_grantable::text)collate "C")into a from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner)))x left join pg_roles g on g.oid=x.grantee;
 -- Preserve the exact historical server-only six-argument forwarding alias.
 -- The idempotent seven-argument command keeps its existing client boundary.
 restricted_e:=case when r.sig='public.mark_scadenza_paid(uuid,numeric,text,date,text,text)'then array_remove(e,'authenticated:EXECUTE:false')else e end;
 if p.oid is null or md5(src)<>r.hash or p.prosecdef is distinct from r.definer or p.proowner<>o or p.proconfig is distinct from (case when r.empty_path then array['search_path=""']else array['search_path=public']end)::text[] or(a is distinct from e and a is distinct from restricted_e)or exists(select 1 from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner)))x where x.grantor<>o)then raise exception 'EIC_SCADENZA_WRITE_GUARD signature=% normalized_md5=%',target,md5(src);end if;
 end loop;
end $guard$;
notify pgrst,'reload schema';
commit;
