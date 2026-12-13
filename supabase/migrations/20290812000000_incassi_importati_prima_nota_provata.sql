begin;
set local lock_timeout='3s';set local statement_timeout='60s';set local search_path=pg_catalog,public;
-- No historical payment, invoice or PN row is read for an automatic backfill.
do $guard$declare r record;p record;o oid;expected text[];actual text[];dependency_owner oid;technical oid;platform boolean;begin
 select proowner into o from pg_proc where oid='private.incasso_importato_ricevuta(uuid,uuid,uuid,jsonb,uuid,boolean)'::regprocedure;
 if not exists(select 1 from pg_roles where oid=o and(rolsuper or rolbypassrls))or exists(select 1 from pg_roles client where rolname in('anon','authenticated','service_role')and(client.oid=o or pg_has_role(client.oid,o,'MEMBER')))then raise exception 'EIC_PN_INSERT_GUARD owner';end if;
 select oid into technical from pg_roles tech where rolname='postgres'and(rolsuper or rolbypassrls)and not exists(select 1 from pg_roles client where rolname in('anon','authenticated','service_role')and pg_has_role(client.oid,tech.oid,'MEMBER'));
 select exists(select 1 from pg_roles owner_role join pg_default_acl d on d.defaclrole=owner_role.oid and d.defaclobjtype='f'and d.defaclnamespace='public'::regnamespace cross join lateral aclexplode(d.defaclacl)a where owner_role.oid=o and owner_role.rolname='supabase_admin'and owner_role.rolsuper and owner_role.rolbypassrls and a.grantee=technical and a.grantor=dependency_owner and a.privilege_type='EXECUTE'and not a.is_grantable)into platform;
 for r in select *from(values('private.incasso_importato_ricevuta(uuid,uuid,uuid,jsonb,uuid,boolean)','0fb1211b9057987b5c57563d8aad9db6','b1271923722472eed703a73604e6f70f','search_path=""',true),('private.bank_record_imported(uuid,uuid,jsonb)','e13d527fc4d5042419da82422273d599','77945b1160868952ee0ba3538d216657','search_path=""',false),('private.prima_nota_allinea_banca(uuid,boolean)','78dcb8f578a8ebf84eedc796d72d37a0','78dcb8f578a8ebf84eedc796d72d37a0','search_path=public, private',false),('private.prima_nota_allinea_incasso(uuid,boolean)','433481c735d7d48b11b43790cde2fa9a','433481c735d7d48b11b43790cde2fa9a','search_path=public, private',false))v(signature,before_hash,after_hash,config,client)loop
 select *into p from pg_proc where oid=to_regprocedure(r.signature);
 if not found or md5(p.prosrc)not in(r.before_hash,r.after_hash)or not p.prosecdef or p.proconfig is distinct from array[r.config]::text[]then raise exception 'EIC_PN_INSERT_GUARD dependency %',r.signature;end if;
 dependency_owner:=p.proowner;
 if not exists(select 1 from pg_roles where oid=dependency_owner and(rolsuper or rolbypassrls))or exists(select 1 from pg_roles client where rolname in('anon','authenticated','service_role')and(client.oid=dependency_owner or pg_has_role(client.oid,dependency_owner,'MEMBER')))then raise exception 'EIC_PN_INSERT_GUARD dependency_owner %',r.signature;end if;
 select exists(select 1 from pg_roles owner_role join pg_default_acl d on d.defaclrole=owner_role.oid and d.defaclobjtype='f'and d.defaclnamespace='public'::regnamespace cross join lateral aclexplode(d.defaclacl)a where owner_role.oid=dependency_owner and owner_role.rolname='supabase_admin'and owner_role.rolsuper and owner_role.rolbypassrls and a.grantee=technical and a.grantor=dependency_owner and a.privilege_type='EXECUTE'and not a.is_grantable)into platform;
 expected:=array['@owner:EXECUTE:false'];if r.client then expected:=array_append(expected,'authenticated:EXECUTE:false');end if;
 if platform and exists(select 1 from aclexplode(coalesce(p.proacl,acldefault('f',dependency_owner)))a where a.grantee=technical and a.grantor=dependency_owner and a.privilege_type='EXECUTE'and not a.is_grantable)then expected:=array_append(expected,'postgres:EXECUTE:false');end if;
 select array_agg(v order by v collate "C")into expected from unnest(expected)v;
 select array_agg(case when a.grantee=dependency_owner then '@owner'else coalesce(g.rolname,'PUBLIC')end||':'||a.privilege_type||':'||a.is_grantable::text order by(case when a.grantee=dependency_owner then '@owner'else coalesce(g.rolname,'PUBLIC')end||':'||a.privilege_type||':'||a.is_grantable::text)collate "C")into actual from aclexplode(coalesce(p.proacl,acldefault('f',dependency_owner)))a left join pg_roles g on g.oid=a.grantee;
 if actual is distinct from expected or exists(select 1 from aclexplode(coalesce(p.proacl,acldefault('f',dependency_owner)))a where a.grantor<>dependency_owner)then raise exception 'EIC_PN_INSERT_GUARD acl %',r.signature;end if;
 end loop;
end $guard$;
do $table$declare o oid;t record;expected text[];actual text[];begin
 select proowner into o from pg_proc where oid='private.incasso_importato_ricevuta(uuid,uuid,uuid,jsonb,uuid,boolean)'::regprocedure;
 select *into t from pg_class where oid=to_regclass('private.incassi_prima_nota_origini');
 if found then
  if t.relowner<>o or not t.relrowsecurity or t.relforcerowsecurity or t.relkind<>'r'or exists(select 1 from pg_policy where polrelid=t.oid)
   or(select array_agg(attname::text order by attnum)from pg_attribute where attrelid=t.oid and attnum>0 and not attisdropped)is distinct from array['pagamento_id','fase','company_id','invoice_id','actor_id','payload','prior_pn_ids','prior_pn_snapshot','snapshot_affidabile','created_at']::text[]then raise exception 'EIC_PN_INSERT_GUARD origins';end if;
  if exists(select 1 from aclexplode(coalesce(t.relacl,acldefault('r',o)))a where a.grantee<>o or a.grantor<>o or a.is_grantable)then raise exception 'EIC_PN_INSERT_GUARD origins_acl';end if;
 else
  create table private.incassi_prima_nota_origini(pagamento_id uuid not null,fase text not null check(fase in('before','insert')),company_id uuid not null,invoice_id uuid not null,actor_id uuid not null,payload jsonb not null check(jsonb_typeof(payload)='object'),prior_pn_ids uuid[] not null,prior_pn_snapshot jsonb not null check(jsonb_typeof(prior_pn_snapshot)='array'),snapshot_affidabile boolean not null,created_at timestamptz not null default now(),primary key(pagamento_id,fase));
  alter table private.incassi_prima_nota_origini enable row level security;
  execute format('alter table private.incassi_prima_nota_origini owner to %I',pg_get_userbyid(o));
  for actual in select array[case when a.grantee=0 then 'PUBLIC'else pg_get_userbyid(a.grantee)end]from aclexplode(coalesce((select relacl from pg_class where oid='private.incassi_prima_nota_origini'::regclass),acldefault('r',o)))a where a.grantee<>o loop
   if actual[1]='PUBLIC'then revoke all on private.incassi_prima_nota_origini from public;else execute format('revoke all on private.incassi_prima_nota_origini from %I',actual[1]);end if;
  end loop;
 end if;
end $table$;
do $new$declare d text:=$ddl$create or replace function private.incasso_prima_nota_cattura()returns trigger language plpgsql volatile security definer set search_path=''as $body$
declare prior_ids uuid[];prior_snapshot jsonb; reliable boolean; b private.incassi_prima_nota_origini;
begin
 if auth.uid()is null or new.amount is null or new.amount<=0 or new.amount::text in('NaN','Infinity','-Infinity')or new.payment_date is null then return new;end if;
 if exists(select 1 from public.invoices f where f.id=new.invoice_id and f.company_id=new.company_id and f.external_provider is not null
  and not exists(select 1 from public.documenti_fiscali n where n.id=f.id and n.company_id=f.company_id))then
  if tg_when='BEFORE'then
   reliable:=false;
   if public.user_can_access_company(new.company_id)is true and public.puo_incassare_fatture(new.company_id)is true
    and public.utente_sola_lettura(new.company_id)is not true and public.commercial_document_access(new.company_id,'invoices',new.invoice_id,'view')is true then
    begin
     perform f.id from public.invoices f where f.id=new.invoice_id and f.company_id=new.company_id for update nowait;
     if not found or not pg_catalog.pg_try_advisory_xact_lock(pg_catalog.hashtextextended(new.company_id::text,2810))then
      -- Roll back this subtransaction to release its invoice lock too.
      raise exception using errcode='55P03',message='Snapshot busy';end if;
     reliable:=true;
    exception when lock_not_available then reliable:=false;end;
   end if;
   select coalesce(array_agg(x.id),'{}'::uuid[]),coalesce(jsonb_agg(x.snapshot),'[]'::jsonb)into prior_ids,prior_snapshot from(
    select n.id,jsonb_build_object('id',n.id,'source',n.auto_source,'bank',n.bank_transaction_id,'payment',n.invoice_payment_id,'invoice',n.invoice_id,'amount',n.amount,'direction',n.direction,'date',n.entry_date,'reversal',n.reversal_of,'payload',n.payment_payload)snapshot
    from public.prima_nota_entries n where n.company_id=new.company_id and((n.amount=new.amount and abs(n.entry_date-new.payment_date)<=31)
     or n.bank_transaction_id in(select br.transaction_id from public.bank_reconciliations br where br.company_id=new.company_id and 'recon:'||br.id::text=new.reference))order by n.id limit 101)x;
   reliable:=reliable and cardinality(prior_ids)<=100;
   insert into private.incassi_prima_nota_origini(pagamento_id,fase,company_id,invoice_id,actor_id,payload,prior_pn_ids,prior_pn_snapshot,snapshot_affidabile)
   values(new.id,'before',new.company_id,new.invoice_id,auth.uid(),jsonb_build_object('amount',new.amount,'date',new.payment_date,'method',new.payment_method,'reference',new.reference,'created_by',new.created_by),prior_ids[1:100],case when cardinality(prior_ids)>100 then '[]'::jsonb else prior_snapshot end,reliable);
  else
   select *into b from private.incassi_prima_nota_origini where pagamento_id=new.id and fase='before';
   if not found or b.company_id is distinct from new.company_id or b.invoice_id is distinct from new.invoice_id or b.actor_id is distinct from auth.uid()
    or b.payload is distinct from jsonb_build_object('amount',new.amount,'date',new.payment_date,'method',new.payment_method,'reference',new.reference,'created_by',new.created_by)then raise exception 'Provenienza INSERT non verificabile'using errcode='23514';end if;
   insert into private.incassi_prima_nota_origini(pagamento_id,fase,company_id,invoice_id,actor_id,payload,prior_pn_ids,prior_pn_snapshot,snapshot_affidabile)
   values(b.pagamento_id,'insert',b.company_id,b.invoice_id,b.actor_id,b.payload,b.prior_pn_ids,b.prior_pn_snapshot,b.snapshot_affidabile);
  end if;
 end if;
 return new;
end
$body$;$ddl$;o oid;bank_owner oid;p record;grant_row record;expected_count integer;begin
 select proowner into o from pg_proc where oid='private.incasso_importato_ricevuta(uuid,uuid,uuid,jsonb,uuid,boolean)'::regprocedure;
 select proowner into bank_owner from pg_proc where oid='private.bank_record_imported(uuid,uuid,jsonb)'::regprocedure;
 select *into p from pg_proc where oid=to_regprocedure('private.incasso_prima_nota_cattura()');if found and(md5(p.prosrc)<>'63c85a9958b7cbf2ac54f13cd0038a3c'or not p.prosecdef or p.proowner<>o or p.provolatile<>'v'or p.proconfig is distinct from array['search_path=""']::text[]or(select count(*)from aclexplode(coalesce(p.proacl,acldefault('f',o))))<>case when false and bank_owner<>o then 2 else 1 end or exists(select 1 from aclexplode(coalesce(p.proacl,acldefault('f',o)))a where(a.grantee<>o and not(false and a.grantee=bank_owner))or a.grantor<>o or a.is_grantable))then raise exception 'EIC_PN_INSERT_GUARD helper';end if;
 execute d;execute format('alter function private.incasso_prima_nota_cattura() owner to %I',pg_get_userbyid(o));
 for grant_row in select distinct grantee from aclexplode(coalesce((select proacl from pg_proc where oid='private.incasso_prima_nota_cattura()'::regprocedure),acldefault('f',o)))where grantee<>o loop if grant_row.grantee=0 then execute 'revoke all on function private.incasso_prima_nota_cattura() from public';else execute format('revoke all on function private.incasso_prima_nota_cattura() from %I',pg_get_userbyid(grant_row.grantee));end if;end loop;
end $new$;
do $new$declare d text:=$ddl$create or replace function private.incasso_prima_nota_attesta(p_payment uuid,p_key uuid,p_rec uuid)returns boolean language plpgsql volatile security definer set search_path=''as $body$declare origin private.incassi_prima_nota_origini; p public.invoice_payments; f public.invoices;
 receipt private.incassi_importati_richieste; allocation private.bank_imported_allocations;
 rec public.bank_reconciliations; tx public.bank_transactions; pn public.prima_nota_entries;
 bank_mode boolean:=p_rec is not null;
begin
 if(p_key is null)=(p_rec is null)then raise exception 'Provenienza incasso non valida'using errcode='23514';end if;
 select *into origin from private.incassi_prima_nota_origini where pagamento_id=p_payment and fase='insert';
 -- A receipt issued today for a historical payment is not a new INSERT fact.
 if not found then return false;end if;
 if not exists(select 1 from private.incassi_prima_nota_origini b where b.pagamento_id=origin.pagamento_id and b.fase='before'
  and b.company_id=origin.company_id and b.invoice_id=origin.invoice_id and b.actor_id=origin.actor_id and b.payload=origin.payload
  and b.prior_pn_ids=origin.prior_pn_ids and b.prior_pn_snapshot=origin.prior_pn_snapshot and b.snapshot_affidabile=origin.snapshot_affidabile)then raise exception 'Provenienza INSERT incompleta'using errcode='23514';end if;
 if not origin.snapshot_affidabile then raise exception 'Prima nota in aggiornamento: riprova il pagamento'using errcode='PT409';end if;
 select *into p from public.invoice_payments where id=p_payment;
 if not found or p.company_id is distinct from origin.company_id or p.invoice_id is distinct from origin.invoice_id
 or jsonb_build_object('amount',p.amount,'date',p.payment_date,'method',p.payment_method,'reference',p.reference,'created_by',p.created_by)is distinct from origin.payload then
  raise exception 'Il pagamento è cambiato: verifica la prima nota'using errcode='PT409';end if;
 if auth.uid()is null or origin.actor_id is distinct from auth.uid()
 or public.user_can_access_company(p.company_id)is not true or public.puo_incassare_fatture(p.company_id)is not true
 or public.utente_sola_lettura(p.company_id)or public.commercial_document_access(p.company_id,'invoices',p.invoice_id,'view')is not true then raise exception 'Accesso negato'using errcode='42501';end if;
 select *into f from public.invoices where id=p.invoice_id and company_id=p.company_id and deleted_at is null;
 if not found or f.external_provider is null or exists(select 1 from public.documenti_fiscali n where n.id=f.id and n.company_id=f.company_id)then raise exception 'Fonte incasso non disponibile'using errcode='23514';end if;
 if p.amount<=0 or p.amount::text in('NaN','Infinity','-Infinity')or p.payment_date is null then raise exception 'Pagamento non valido'using errcode='23514';end if;
 if f.document_type in('credit_note','TD04','TD08')then return false;end if;
 -- All callers already hold the fiscal source lock. Serialise accounting with
 -- the same company lock used by the native bridges before inspecting mirrors.
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p.company_id::text,2810));
 if not bank_mode then
  select *into receipt from private.incassi_importati_richieste where company_id=p.company_id and chiave=p_key;
  if not found or receipt.sigillata or receipt.actor_id is distinct from auth.uid()or receipt.invoice_id is distinct from p.invoice_id
   or receipt.pagamento_id is distinct from p.id or p.created_by is distinct from auth.uid()or p.reference is not null
   or receipt.payload is distinct from jsonb_build_object('importo',p.amount,'data',p.payment_date,'metodo',p.payment_method)then raise exception 'Ricevuta incasso non verificabile'using errcode='23514';end if;
 else
  select *into allocation from private.bank_imported_allocations where reconciliation_id=p_rec and reversed_at is null;
  select *into rec from public.bank_reconciliations where id=p_rec and company_id=p.company_id and invoice_id=p.invoice_id and unmatched_at is null;
  if allocation.reconciliation_id is null or rec.id is null or allocation.company_id is distinct from p.company_id
   or allocation.invoice_id is distinct from p.invoice_id or allocation.amount is distinct from p.amount
   or rec.matched_amount is distinct from p.amount or rec.matched_by is distinct from auth.uid()
   or p.reference is distinct from 'recon:'||p_rec::text
   or(select count(*)from public.invoice_payments ip where ip.reference=p.reference)<>1 then raise exception 'Quota bancaria non verificabile'using errcode='23514';end if;
  select *into tx from public.bank_transactions where id=rec.transaction_id and company_id=p.company_id;
  if not found or tx.amount<=0 or p.payment_date is distinct from coalesce(tx.booking_date,tx.value_date)then raise exception 'Data bancaria non verificabile'using errcode='23514';end if;
 end if;
 -- A concrete native PN mirror is never copied.
 select *into pn from public.prima_nota_entries where company_id=p.company_id and invoice_payment_id=p.id;
 if found then
  if pn.id=any(origin.prior_pn_ids)then raise exception 'Possibile pagamento già presente: verifica la prima nota'using errcode='PT409';end if;
  if pn.invoice_id is distinct from p.invoice_id or pn.direction<>'entrata'or pn.amount is distinct from p.amount
   or pn.entry_date is distinct from p.payment_date or pn.reversal_of is not null
   or exists(select 1 from public.prima_nota_entries r where r.company_id=p.company_id and r.reversal_of=pn.id)then raise exception 'Prima nota incasso da verificare'using errcode='PT409';end if;
  return true;
 end if;
 if bank_mode and exists(select 1 from public.prima_nota_entries n where n.company_id=p.company_id and n.bank_transaction_id=tx.id
  and n.auto_source='bank_alignment'and n.direction='entrata'and n.amount=tx.amount and n.reversal_of is null
  and(n.payment_payload->'bank_reconciliation_ids')?p_rec::text
  and(not(n.id=any(origin.prior_pn_ids))or exists(select 1 from jsonb_array_elements(origin.prior_pn_snapshot)pre where pre=jsonb_build_object('id',n.id,'source',n.auto_source,'bank',n.bank_transaction_id,'payment',n.invoice_payment_id,'invoice',n.invoice_id,'amount',n.amount,'direction',n.direction,'date',n.entry_date,'reversal',n.reversal_of,'payload',n.payment_payload)))
  and not exists(select 1 from public.prima_nota_entries r where r.company_id=n.company_id and r.reversal_of=n.id)
  and(select count(*)from public.prima_nota_entries allpn where allpn.company_id=p.company_id and allpn.bank_transaction_id=tx.id)=1)then return true;end if;
 if exists(select 1 from public.prima_nota_entries n where n.company_id=p.company_id and n.invoice_id=p.invoice_id
  and n.auto_source='invoice'and n.invoice_payment_id is null and n.reversal_of is null
  and not exists(select 1 from public.prima_nota_entries reversal where reversal.company_id=n.company_id and reversal.reversal_of=n.id))then
  raise exception 'Incasso riepilogativo da verificare prima di aggiungere prima nota'using errcode='PT409';end if;
 -- A manual or unknown mirror remains ambiguous. Only *other* payments with
 -- an exact private request/allocation certificate are excluded as candidates.
 if exists(select 1 from public.prima_nota_entries n where n.company_id=p.company_id and n.reversal_of is null
  and not exists(select 1 from public.prima_nota_entries reversal where reversal.company_id=n.company_id and reversal.reversal_of=n.id)
  and((bank_mode and n.bank_transaction_id=tx.id)or(n.direction='entrata'and n.amount=p.amount and abs(n.entry_date-p.payment_date)<=3
   and(n.invoice_id=p.invoice_id or(n.invoice_id is null and n.cost_id is null and n.documento_fiscale_id is null))))
  and not exists(select 1 from public.invoice_payments other where other.id=n.invoice_payment_id and other.id<>p.id and other.company_id=p.company_id
   and other.invoice_id=n.invoice_id and other.amount=n.amount and other.payment_date=n.entry_date and n.auto_source='invoice_payment'
   and(exists(select 1 from private.incassi_importati_richieste request where request.company_id=other.company_id and request.invoice_id=other.invoice_id
     and request.pagamento_id=other.id and not request.sigillata and request.actor_id=other.created_by
     and request.payload=jsonb_build_object('importo',other.amount,'data',other.payment_date,'metodo',other.payment_method))
    or exists(select 1 from private.bank_imported_allocations a join public.bank_reconciliations br on br.id=a.reconciliation_id and br.company_id=a.company_id
     where a.company_id=other.company_id and a.invoice_id=other.invoice_id and a.reversed_at is null and a.amount=other.amount
      and br.invoice_id=other.invoice_id and br.matched_amount=other.amount and br.unmatched_at is null and other.reference='recon:'||br.id::text))))then
  raise exception 'Possibile pagamento già presente: verifica la prima nota'using errcode='PT409';end if;
 insert into public.prima_nota_entries(company_id,direction,category,description,amount,entry_date,payment_method,
  invoice_id,invoice_payment_id,account_label,is_auto,auto_source,created_by,reference_number,bank_transaction_id)
 values(p.company_id,'entrata','incasso',left('Incasso fattura '||coalesce(f.invoice_number,''),255),p.amount,p.payment_date,p.payment_method,
  p.invoice_id,p.id,case when bank_mode then 'banca'when p.payment_method in('cash','contanti','MP01')then 'cassa'else 'banca'end,
  true,'invoice_payment',auth.uid(),p.reference,case when bank_mode then tx.id end);
 return true;
end
$body$;$ddl$;o oid;bank_owner oid;p record;grant_row record;expected_count integer;begin
 select proowner into o from pg_proc where oid='private.incasso_importato_ricevuta(uuid,uuid,uuid,jsonb,uuid,boolean)'::regprocedure;
 select proowner into bank_owner from pg_proc where oid='private.bank_record_imported(uuid,uuid,jsonb)'::regprocedure;
 select *into p from pg_proc where oid=to_regprocedure('private.incasso_prima_nota_attesta(uuid,uuid,uuid)');if found and(md5(p.prosrc)<>'bf0d74c3a33be5f106ba5dbd27d52992'or not p.prosecdef or p.proowner<>o or p.provolatile<>'v'or p.proconfig is distinct from array['search_path=""']::text[]or(select count(*)from aclexplode(coalesce(p.proacl,acldefault('f',o))))<>case when true and bank_owner<>o then 2 else 1 end or exists(select 1 from aclexplode(coalesce(p.proacl,acldefault('f',o)))a where(a.grantee<>o and not(true and a.grantee=bank_owner))or a.grantor<>o or a.is_grantable))then raise exception 'EIC_PN_INSERT_GUARD helper';end if;
 execute d;execute format('alter function private.incasso_prima_nota_attesta(uuid,uuid,uuid) owner to %I',pg_get_userbyid(o));
 for grant_row in select distinct grantee from aclexplode(coalesce((select proacl from pg_proc where oid='private.incasso_prima_nota_attesta(uuid,uuid,uuid)'::regprocedure),acldefault('f',o)))where grantee<>o loop if grant_row.grantee=0 then execute 'revoke all on function private.incasso_prima_nota_attesta(uuid,uuid,uuid) from public';else execute format('revoke all on function private.incasso_prima_nota_attesta(uuid,uuid,uuid) from %I',pg_get_userbyid(grant_row.grantee));end if;end loop;
end $new$;
do $technical$declare o oid;b oid;begin select proowner into o from pg_proc where oid='private.incasso_importato_ricevuta(uuid,uuid,uuid,jsonb,uuid,boolean)'::regprocedure;select proowner into b from pg_proc where oid='private.bank_record_imported(uuid,uuid,jsonb)'::regprocedure;if b<>o then execute format('grant execute on function private.incasso_prima_nota_attesta(uuid,uuid,uuid)to %I',pg_get_userbyid(b));end if;end $technical$;
do $trigger$declare t record;r record;begin
 for r in select *from(values('zz_incasso_prima_nota_origine',7),('zz_incasso_prima_nota_insert',5))v(name,type)loop
  select *into t from pg_trigger where tgrelid='public.invoice_payments'::regclass and tgname=r.name;
  if found then if t.tgfoid<>'private.incasso_prima_nota_cattura()'::regprocedure or t.tgtype<>r.type or t.tgenabled<>'O'or t.tgqual is not null then raise exception 'EIC_PN_INSERT_GUARD trigger';end if;
  else execute format('create trigger %I %s insert on public.invoice_payments for each row execute function private.incasso_prima_nota_cattura()',r.name,case when r.type=7 then 'before'else 'after'end);end if;
 end loop;
end $trigger$;
do $patch$declare d text;b text;begin select prosrc into b from pg_proc where oid='private.incasso_importato_ricevuta(uuid,uuid,uuid,jsonb,uuid,boolean)'::regprocedure;if md5(b)='b1271923722472eed703a73604e6f70f'then return;end if;d:=pg_get_functiondef('private.incasso_importato_ricevuta(uuid,uuid,uuid,jsonb,uuid,boolean)'::regprocedure);d:=replace(d,'AS $function$'||b||'$function$','AS $function$'||$replacement$
declare precedente private.incassi_importati_richieste; pagamento public.invoice_payments;
 fattura_budget public.invoices; pagamenti_locali numeric; note_credito numeric; budget numeric; banca_certificata numeric;
begin
 if auth.uid() is null or p_key is null or p_company is null or p_invoice is null
  or public.user_can_access_company(p_company) is not true
  or public.puo_incassare_fatture(p_company) is not true
  or public.utente_sola_lettura(p_company)
  or public.commercial_document_access(p_company,'invoices',p_invoice,'view') is not true then
  raise exception 'Accesso negato' using errcode='42501';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('incasso-importato:'||p_company::text||':'||p_key::text,0));
 -- Ricontrollo dopo l'attesa; nessuna autorizzazione viene memorizzata nella ricevuta.
 if public.user_can_access_company(p_company) is not true
  or public.puo_incassare_fatture(p_company) is not true or public.utente_sola_lettura(p_company)
  or public.commercial_document_access(p_company,'invoices',p_invoice,'view') is not true then
  raise exception 'Accesso negato' using errcode='42501';end if;
 select * into precedente from private.incassi_importati_richieste where company_id=p_company and chiave=p_key;
 if found then
  if precedente.actor_id is distinct from auth.uid() or precedente.invoice_id is distinct from p_invoice then
   raise exception 'Richiesta non disponibile' using errcode='42501';end if;
  if precedente.sigillata then
   if p_payload is not null then raise exception 'Richiesta precedente chiusa. Aggiorna i dati prima di proseguire.' using errcode='PT409';end if;
   return jsonb_build_object('esito','non_registrato');
  end if;
  if p_payload is not null and precedente.payload is distinct from p_payload then
   raise exception 'Richiesta già usata con dati diversi' using errcode='PT409';end if;
  select * into pagamento from public.invoice_payments p where p.id=precedente.pagamento_id
   and p.invoice_id=p_invoice and p.company_id=p_company and p.created_by=auth.uid()
   and p.amount=(precedente.payload->>'importo')::numeric
   and p.payment_date=(precedente.payload->>'data')::date
   and p.payment_method is not distinct from precedente.payload->>'metodo';
  if not found then raise exception 'Incasso precedente modificato o annullato: verifica i pagamenti prima di proseguire.' using errcode='PT409';end if;
  return jsonb_build_object('esito','registrato','pagamento_id',pagamento.id,'replayed',true);
 end if;
 if p_sigilla then
  if p_payload is not null or p_pagamento is not null then raise exception 'Ricevuta non valida' using errcode='22023';end if;
  insert into private.incassi_importati_richieste(company_id,chiave,invoice_id,actor_id,sigillata)
   values(p_company,p_key,p_invoice,auth.uid(),true);
  return jsonb_build_object('esito','non_registrato');
 end if;
 if p_pagamento is null then return jsonb_build_object('esito','non_registrato');end if;
 select * into pagamento from public.invoice_payments p where p.id=p_pagamento and p.company_id=p_company
  and p.invoice_id=p_invoice and p.created_by=auth.uid()
  and p.amount=(p_payload->>'importo')::numeric and p.payment_date=(p_payload->>'data')::date
  and p.payment_method is not distinct from p_payload->>'metodo';
 if not found or p_payload is null then raise exception 'Pagamento non verificabile' using errcode='23514';end if;
 -- Il trigger nativo applica il delta soltanto a XML. FIC/altre importate
 -- conservano paid_amount del provider, anche quando il push è disattivato.
 -- Il sigillo finale vede tutte le righe autorizzate della fattura (non una
 -- somma parziale sotto RLS). Un errore qui annulla INSERT, prima nota e trigger
 -- nella medesima transazione: non conferma un pagamento oltre il budget.
 select * into fattura_budget from public.invoices i where i.id=p_invoice and i.company_id=p_company and i.deleted_at is null for update;
 if not found or fattura_budget.total is null or fattura_budget.total<=0
  or fattura_budget.total::text in ('NaN','Infinity','-Infinity')
  or coalesce(fattura_budget.paid_amount,0)::text in ('NaN','Infinity','-Infinity')
  or exists(select 1 from public.invoice_payments p where p.invoice_id=p_invoice and (p.company_id is distinct from p_company or p.amount is null or p.amount::text in ('NaN','Infinity','-Infinity')))
 then raise exception 'Dati incasso da verificare prima di proseguire.' using errcode='23514';end if;
 select coalesce(sum(p.amount),0) into pagamenti_locali from public.invoice_payments p where p.invoice_id=p_invoice and p.company_id=p_company;
 select coalesce(sum(abs(n.total)),0) into note_credito from public.invoices n where n.company_id=p_company and n.credited_invoice_id=p_invoice
  and n.deleted_at is null and n.status not in ('draft','cancelled','canceled','void','deleted');
 -- Senza una provenienza certificata non sappiamo se il saldo FIC comprende
 -- gli incassi locali: né la somma né il massimo possono attestare la realtà.
 -- Nessuna riattivazione del push e nessun dato esterno viene riscritto.
 if fattura_budget.external_provider is distinct from 'xml_import' and coalesce(fattura_budget.paid_amount,0)>0 then
  -- Eccezione stretta: soltanto la baseline bancaria privata, ancora collegata
  -- alla riconciliazione e al suo pagamento locale, ha provenienza dimostrata.
  select coalesce(sum(a.amount),0) into banca_certificata from private.bank_imported_allocations a
   join public.bank_reconciliations r on r.id=a.reconciliation_id and r.company_id=a.company_id
    and r.invoice_id=a.invoice_id and r.unmatched_at is null and r.matched_amount=a.amount
   where a.company_id=p_company and a.invoice_id=p_invoice and a.reversed_at is null
    and exists(select 1 from public.invoice_payments p where p.company_id=a.company_id and p.invoice_id=a.invoice_id
      and p.reference='recon:'||a.reconciliation_id::text and p.amount=a.amount);
  if abs(coalesce(fattura_budget.paid_amount,0)-banca_certificata)>0.004 then
   raise exception 'Saldo esterno e incassi locali senza provenienza certa: verifica la riconciliazione prima di aggiungere un incasso.' using errcode='PT409';end if;
 end if;
 if note_credito::text in ('NaN','Infinity','-Infinity') then raise exception 'Note di credito da verificare.' using errcode='23514';end if;
 budget:=greatest(0,round(fattura_budget.total-note_credito,2));
 if greatest(coalesce(fattura_budget.paid_amount,0),pagamenti_locali,0)>budget then
  raise exception 'Importo superiore al residuo: aggiorna la fattura.' using errcode='23514';end if;

 insert into private.incassi_importati_richieste(company_id,chiave,invoice_id,actor_id,payload,pagamento_id)
  values(p_company,p_key,p_invoice,auth.uid(),p_payload,p_pagamento);
 perform private.incasso_prima_nota_attesta(p_pagamento,p_key,null);
 return jsonb_build_object('esito','registrato','pagamento_id',p_pagamento,'replayed',false);
end $replacement$||'$function$');execute d;end $patch$;
do $patch$declare d text;b text;begin select prosrc into b from pg_proc where oid='private.bank_record_imported(uuid,uuid,jsonb)'::regprocedure;if md5(b)='77945b1160868952ee0ba3538d216657'then return;end if;d:=pg_get_functiondef('private.bank_record_imported(uuid,uuid,jsonb)'::regprocedure);d:=replace(d,'AS $function$'||b||'$function$','AS $function$'||$replacement$
DECLARE e jsonb; rc uuid; paid numeric; v_total numeric; v_provider text; outrows jsonb:='[]';
BEGIN
 FOR e IN SELECT value FROM jsonb_array_elements(coalesce(p_result->'esterne','[]')) LOOP
  SELECT r.id INTO rc FROM public.bank_reconciliations r WHERE r.company_id=p_company AND r.transaction_id=p_tx AND r.invoice_id=(e->>'invoice_id')::uuid AND r.unmatched_at IS NULL;
  IF rc IS NULL THEN RAISE EXCEPTION 'Riscontro della fattura importata non disponibile';END IF;
  INSERT INTO private.bank_imported_allocations(reconciliation_id,company_id,invoice_id,amount) VALUES(rc,p_company,(e->>'invoice_id')::uuid,(e->>'importo')::numeric);
  SELECT i.external_provider INTO v_provider FROM public.invoices i WHERE i.id=(e->>'invoice_id')::uuid AND i.company_id=p_company FOR UPDATE;
  IF v_provider = 'xml_import' THEN
   -- Il pagamento l'ha già applicato fn_update_invoice_on_payment quando la riga è entrata in
   -- invoice_payments: un secondo += lo conterebbe due volte. Qui si legge e si controlla.
   SELECT coalesce(i.paid_amount,0), i.total INTO paid, v_total FROM public.invoices i WHERE i.id=(e->>'invoice_id')::uuid AND i.company_id=p_company;
  ELSE
   -- Gestionale esterno: il trigger non conta, questo è l'unico conteggio locale.
   UPDATE public.invoices SET paid_amount=coalesce(paid_amount,0)+(e->>'importo')::numeric WHERE id=(e->>'invoice_id')::uuid AND company_id=p_company RETURNING paid_amount,invoices.total INTO paid,v_total;
  END IF;
  IF paid>v_total+0.004 THEN RAISE EXCEPTION 'Le quote superano il residuo della fattura importata';END IF;
  UPDATE public.invoices SET status=CASE WHEN paid>=v_total-0.004 THEN 'paid' ELSE 'issued' END
   WHERE id=(e->>'invoice_id')::uuid AND company_id=p_company AND status NOT IN ('cancelled','credited','draft');
  PERFORM private.incasso_prima_nota_attesta((SELECT p.id FROM public.invoice_payments p WHERE p.company_id=p_company AND p.invoice_id=(e->>'invoice_id')::uuid AND p.reference='recon:'||rc::text),null,rc);
  outrows:=outrows||jsonb_build_array(e||jsonb_build_object('allinea',v_provider IS DISTINCT FROM 'xml_import','saldata',paid>=v_total-0.004));
 END LOOP;
 RETURN p_result||jsonb_build_object('esterne',outrows);
END $replacement$||'$function$');execute d;end $patch$;
notify pgrst,'reload schema';commit;
