begin;
set local lock_timeout='3s';
set local statement_timeout='60s';
-- Nessun dato cambia. I segni manuali rimangono metadati da verificare:
-- non diventano denaro versato. La correzione è nella fonte dei saldi condivisa.
-- Dispatcher, RLS, ACL e quote contabili non vengono riscritti.
do $guard$
declare r record;p record;m record;target text;actual_oid text;normalized text;
 authoritative_owner oid;owner_privileged boolean;attribute text;actual_acl text[];expected_acl text[];
 platform_postgres_acl boolean:=false;platform_postgres oid;
begin
 select proowner into authoritative_owner from pg_proc where oid=to_regprocedure('public.fatture_ricevute_saldi(uuid,integer)');
 if authoritative_owner is null then raise exception 'EIC_SALDI_GUARD signature=public.fatture_ricevute_saldi(uuid,integer) attribute=missing normalized_md5=00000000000000000000000000000000' using errcode='55000';end if;
 select rolsuper or rolbypassrls into owner_privileged from pg_roles where oid=authoritative_owner;
 if owner_privileged is not true or exists(select 1 from pg_roles client where client.rolname in('anon','authenticated','service_role')
   and (client.oid=authoritative_owner or pg_has_role(client.oid,authoritative_owner,'MEMBER'))) then
  raise exception 'EIC_SALDI_GUARD signature=public.fatture_ricevute_saldi(uuid,integer) attribute=owner_privileges normalized_md5=00000000000000000000000000000000' using errcode='55000';end if;
 -- La ricostruzione ufficiale crea funzioni con owner supabase_admin e
 -- default ACL public che aggiunge postgres. Questo grant tecnico è accettato
 -- solo con la provenienza e i privilegi osservati, mai come wildcard ACL.
 select technical_role.oid into platform_postgres from pg_roles technical_role where technical_role.rolname='postgres'
  and(technical_role.rolsuper or technical_role.rolbypassrls)
  and not exists(select 1 from pg_roles client where client.rolname in('anon','authenticated','service_role')
   and(client.oid=technical_role.oid or pg_has_role(client.oid,technical_role.oid,'MEMBER')));
 select exists(select 1 from pg_roles owner_role
  join pg_default_acl d on d.defaclrole=owner_role.oid and d.defaclobjtype='f' and d.defaclnamespace='public'::regnamespace
  cross join lateral aclexplode(d.defaclacl)a
  where owner_role.oid=authoritative_owner and owner_role.rolname='supabase_admin'
   and owner_role.rolsuper and owner_role.rolbypassrls
   and a.grantee=platform_postgres and a.grantor=authoritative_owner
   and a.privilege_type='EXECUTE' and not a.is_grantable)
 into platform_postgres_acl;
 for r in select * from(values
('private.fornitore_quote_banca(uuid,uuid,uuid)','64e84c2e2dc3b75fac5fcd2d5665c081','64e84c2e2dc3b75fac5fcd2d5665c081',false,'{postgres=X/postgres}'),
('private.fatture_ricevute_calcola_saldi(uuid,integer,uuid)','26ae9f94fcf1c468fd514b11b0ee4e72','ac397fa46b7d089efc870fc3eca55c6e',true,'{postgres=X/postgres}'),
('private.fornitore_residuo_rata(public.rate_fornitori)','3e239667dfd0f93a8c2fecbf68b757d1','3e239667dfd0f93a8c2fecbf68b757d1',false,'{postgres=X/postgres}'),
('public.fatture_ricevute_saldi(uuid,integer)','dc4a5de3278df6a335b61f4b5d7d8950','dc4a5de3278df6a335b61f4b5d7d8950',false,'{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}'),
('private.commercial_raw_rpc_1436620(uuid,integer)','c22014491e5c285844783a58c1e506a4','a06b047705b42e071a045f5d8e501805',true,'{postgres=X/postgres}'),
('private.commercial_rls_rpc_1436620(uuid,integer)','c22014491e5c285844783a58c1e506a4','a06b047705b42e071a045f5d8e501805',false,'{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}'),
('public.dettaglio_pagamento_costo(uuid)','5e5fe39a3efa891c59954c87d2b4541c','5e5fe39a3efa891c59954c87d2b4541c',false,'{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}'),
('public.fornitore_quote_per_scadenze(uuid)','b16e962a993f8fb1bc0dc8577343ff0b','b16e962a993f8fb1bc0dc8577343ff0b',false,'{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}'),
('private.commercial_raw_rpc_1025040(uuid)','f5cd3840e7ac8f1e97da05c6788d4fd6','52e91001d2a63ee0979f7e744bbecee5',true,'{postgres=X/postgres}'),
('private.commercial_rls_rpc_1025040(uuid)','f5cd3840e7ac8f1e97da05c6788d4fd6','52e91001d2a63ee0979f7e744bbecee5',false,'{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}'),
('private.commercial_raw_rpc_1376976(uuid)','ff4e8e78284eb5483e804d66661947b9','f8d965648a24a40369464416b11ee6b4',true,'{postgres=X/postgres}'),
('private.commercial_rls_rpc_1376976(uuid)','ff4e8e78284eb5483e804d66661947b9','f8d965648a24a40369464416b11ee6b4',false,'{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}'))v(signature,before_hash,after_hash,definer,acl) loop
  target:=r.signature;
  for m in select * from(values('1436620','public.fatture_ricevute_saldi(uuid,integer)'),('1025040','public.dettaglio_pagamento_costo(uuid)'),('1376976','public.fornitore_quote_per_scadenze(uuid)'))v(live_oid,public_signature)loop
   actual_oid:=to_regprocedure(m.public_signature)::oid::text;
   if actual_oid is null then raise exception 'EIC_SALDI_GUARD signature=% attribute=missing normalized_md5=00000000000000000000000000000000',m.public_signature using errcode='55000';end if;
   foreach normalized in array array['guard','raw','rls'] loop
    target:=replace(target,'commercial_'||normalized||'_rpc_'||m.live_oid||'(','commercial_'||normalized||'_rpc_'||actual_oid||'(');
   end loop;
  end loop;
  select f.prosrc,f.prosecdef,f.proacl acl,f.proowner owner_oid,f.proconfig into p
   from pg_proc f join pg_roles rol on rol.oid=f.proowner where f.oid=to_regprocedure(target);
  if not found then raise exception 'EIC_SALDI_GUARD signature=% attribute=missing normalized_md5=00000000000000000000000000000000',target using errcode='55000';end if;
  normalized:=p.prosrc;
  for m in select * from(values('1436620','public.fatture_ricevute_saldi(uuid,integer)'),('1025040','public.dettaglio_pagamento_costo(uuid)'),('1376976','public.fornitore_quote_per_scadenze(uuid)'))v(live_oid,public_signature)loop
   actual_oid:=to_regprocedure(m.public_signature)::oid::text;
   normalized:=replace(normalized,'commercial_guard_rpc_'||actual_oid||'(','commercial_guard_rpc_'||m.live_oid||'(');
   normalized:=replace(normalized,'commercial_raw_rpc_'||actual_oid||'(','commercial_raw_rpc_'||m.live_oid||'(');
   normalized:=replace(normalized,'commercial_rls_rpc_'||actual_oid||'(','commercial_rls_rpc_'||m.live_oid||'(');
  end loop;
  -- Compare the reviewed logical privileges, not the environment's owner name
  -- or aclitem textual ordering. No client/grant option/grantor is added.
  expected_acl:=array['@owner:EXECUTE:false'];
  if strpos(r.acl,'authenticated=')>0 then expected_acl:=array_append(expected_acl,'authenticated:EXECUTE:false');end if;
  if strpos(r.acl,'service_role=')>0 then expected_acl:=array_append(expected_acl,'service_role:EXECUTE:false');end if;
  if platform_postgres_acl and exists(select 1 from aclexplode(coalesce(p.acl,acldefault('f',p.owner_oid)))a
    where a.grantee=platform_postgres and a.grantor=authoritative_owner and a.privilege_type='EXECUTE' and not a.is_grantable) then
   expected_acl:=array_append(expected_acl,'postgres:EXECUTE:false');
  end if;
  select array_agg(v order by v collate "C") into expected_acl from unnest(expected_acl)v;
  select array_agg(case when a.grantee=authoritative_owner then '@owner' else coalesce(g.rolname,'PUBLIC') end||':'||a.privilege_type||':'||a.is_grantable::text
    order by (case when a.grantee=authoritative_owner then '@owner' else coalesce(g.rolname,'PUBLIC') end||':'||a.privilege_type||':'||a.is_grantable::text) collate "C")
    into actual_acl from aclexplode(coalesce(p.acl,acldefault('f',p.owner_oid)))a left join pg_roles g on g.oid=a.grantee;
  attribute:=case when md5(normalized) not in(r.before_hash,r.after_hash) then 'body'
    when p.prosecdef is distinct from r.definer then 'security_mode'
    when p.owner_oid is distinct from authoritative_owner then 'owner'
    when p.proconfig is distinct from array['search_path=""']::text[] then 'search_path'
    when actual_acl is distinct from expected_acl or exists(select 1 from aclexplode(coalesce(p.acl,acldefault('f',p.owner_oid)))a where a.grantor<>authoritative_owner) then 'acl' end;
  if attribute is not null then raise exception 'EIC_SALDI_GUARD signature=% attribute=% normalized_md5=%',target,attribute,md5(normalized) using errcode='55000';end if;
 end loop;
end $guard$;
do $new_guard$
declare p record;authoritative_owner oid;attribute text;
begin
 select proowner into authoritative_owner from pg_proc where oid='public.fatture_ricevute_saldi(uuid,integer)'::regprocedure;
 select prosrc,proacl acl,prosecdef,proowner,proconfig into p from pg_proc where oid=to_regprocedure('private.fatture_ricevute_netto_originario(uuid,integer,uuid)');
 if found then
  attribute:=case when md5(p.prosrc)<>'efe45634097365f9457146cae05d7f34' then 'body'
    when p.prosecdef is not true then 'security_mode' when p.proowner is distinct from authoritative_owner then 'owner'
    when p.proconfig is distinct from array['search_path=""']::text[] then 'search_path'
    when (select count(*) from aclexplode(coalesce(p.acl,acldefault('f',p.proowner))))<>1
      or not exists(select 1 from aclexplode(coalesce(p.acl,acldefault('f',p.proowner)))a where a.grantee=authoritative_owner and a.grantor=authoritative_owner and a.privilege_type='EXECUTE' and not a.is_grantable) then 'acl' end;
  if attribute is not null then raise exception 'EIC_SALDI_GUARD signature=private.fatture_ricevute_netto_originario(uuid,integer,uuid) attribute=% normalized_md5=%',attribute,md5(p.prosrc) using errcode='55000';end if;
 end if;
end $new_guard$;
create or replace function private.fatture_ricevute_netto_originario(p_company_id uuid,p_anno integer,p_fattura uuid)returns table(id uuid,dovuto numeric)language sql stable security definer set search_path='' as $netto$
  with fatture as materialized (
    select f.id, f.company_cost_id, f.pagata_il, f.netto_a_pagare, f.totale_documento,
      f.imponibile_totale, f.iva_totale, f.ritenuta_importo, f.riepilogo_iva, f.piano_pagamento,
      (not public.e_nota_credito_ricevuta(f.tipo_documento)
        and not public.e_autofattura_ricevuta(f.tipo_documento)
        and f.stato not in ('rifiutata', 'scartata', 'annullata')) as pagabile
    from public.fatture_ricevute f
    where f.company_id = p_company_id and (p_fattura is null or f.id=p_fattura)
      and (p_anno is null or (f.data_fattura >= make_date(p_anno, 1, 1)
        and f.data_fattura < make_date(p_anno + 1, 1, 1)))
  ), costi as materialized (
    select c.id, c.is_paid, c.paid_date, c.annullato_il
    from public.company_costs c
    join (select distinct f.company_cost_id from fatture f where f.pagabile) f on f.company_cost_id = c.id
    where c.company_id = p_company_id
  ), intestazioni as (
    -- Il costo può essere condiviso con fatture di un altro anno.
    select f.company_cost_id, count(*) n
    from public.fatture_ricevute f join costi c on c.id = f.company_cost_id
    where f.company_id = p_company_id and (p_fattura is null or f.id=p_fattura) and f.stato not in ('rifiutata', 'scartata', 'annullata')
      and not public.e_nota_credito_ricevuta(f.tipo_documento) and not public.e_autofattura_ricevuta(f.tipo_documento)
    group by f.company_cost_id
  ), scadenze_costo as materialized (
    select s.id, s.cost_id, s.amount, s.paid_amount, s.status
    from public.scadenze s join costi c on c.id = s.cost_id
    where s.company_id = p_company_id and s.direction = 'uscita' and s.status <> 'annullata'
  ), scritture as (
    select p.cost_id, p.direction, p.amount
    from public.prima_nota_entries p join costi c on c.id = p.cost_id
    where p.company_id = p_company_id
    union all
    select s.cost_id, p.direction, p.amount
    from public.prima_nota_entries p join scadenze_costo s on s.id = p.scadenza_id
    where p.company_id = p_company_id and p.cost_id is null
  ), versamenti as (
    select s.cost_id, sum(case when s.direction = 'uscita' then s.amount else -s.amount end) saldo
    from scritture s group by s.cost_id
  ), anticipi as (
    select a.costo_id, sum(a.importo) saldo
    from private.anticipi_compensazioni_al(p_company_id, current_date) a join costi c on c.id = a.costo_id
    group by a.costo_id
  ), versamenti_scadenze as (
    select s.cost_id, sum(case when s.status = 'pagata' then greatest(s.amount, s.paid_amount)
      else s.paid_amount end) saldo
    from scadenze_costo s group by s.cost_id
  ), rate as (
    select r.fattura_ricevuta_id, count(*)::integer totali,
      count(*) filter (where r.stato = 'pagata')::integer pagate,
      count(*) filter (where r.stato = 'pagata' and r.importo is null) senza_importo,
      sum(greatest(0,r.importo-b.versato)) filter (where r.stato = 'pagata') pagato,
      sum(b.versato) versato_banca,
      max(r.pagata_il) filter (where r.stato = 'pagata') ultima
    from public.rate_fornitori r join fatture f on f.id = r.fattura_ricevuta_id
    cross join lateral (select private.fornitore_quote_banca(r.company_id,null,r.id) versato) b
    where r.company_id = p_company_id and r.stato <> 'stornata'
    group by r.fattura_ricevuta_id
  ), storni as (
    select s.fattura_id, sum(s.importo) importo
    from public.note_credito_storni s join fatture f on f.id = s.fattura_id
    where s.company_id = p_company_id
    group by s.fattura_id
  ), importi as (
    select f.*, coalesce(r.totali, 0) totali, coalesce(r.pagate, 0) pagate, r.ultima,
      coalesce(r.senza_importo, 0) rate_senza_importo,
      coalesce(r.pagato, case when r.totali is null then piano.pagato end, 0) rate_pagato,
      coalesce(r.versato_banca,0)+private.fornitore_quote_banca(p_company_id,f.id,null) versato_banca,
      coalesce(s.importo, 0) stornato, coalesce(iva.split, 0) split,
      c.is_paid as costo_pagato, c.paid_date as data_costo, c.annullato_il as costo_annullato,
      coalesce(i.n, 0) fatture_costo,
      -- Le rate e le scadenze possono registrare gli stessi versamenti della prima nota.
      greatest(coalesce(v.saldo, 0) + coalesce(a.saldo, 0), coalesce(sc.saldo, 0), 0) versato_costo,
      coalesce(f.totale_documento, f.imponibile_totale + f.iva_totale) lordo
    from fatture f
    left join costi c on c.id = f.company_cost_id
    left join intestazioni i on i.company_cost_id = c.id
    left join versamenti v on v.cost_id = c.id
    left join anticipi a on a.costo_id = c.id
    left join versamenti_scadenze sc on sc.cost_id = c.id
    left join rate r on r.fattura_ricevuta_id = f.id
    left join storni s on s.fattura_id = f.id
    left join lateral (
      select sum((x->>'imposta')::numeric) split
      from jsonb_array_elements(case when jsonb_typeof(f.riepilogo_iva) = 'array' then f.riepilogo_iva else '[]'::jsonb end) x
      where x->>'esigibilita' = 'S' and x->>'imposta' ~ '^[0-9]+(\.[0-9]+)?$'
    ) iva on true
    left join lateral (
      select sum((x->>'importo')::numeric) pagato
      from jsonb_array_elements(case when jsonb_typeof(f.piano_pagamento) = 'array' then f.piano_pagamento else '[]'::jsonb end) x
      where nullif(x->>'pagata_il', '') is not null and x->>'importo' ~ '^[0-9]+(\.[0-9]+)?$'
    ) piano on r.totali is null
  ), netti as (
    select t.*, case
      when not t.pagabile or t.costo_annullato is not null then null
      when t.split > 0 and t.lordo is not null then
        -- Alcuni documenti riportano già il totale al netto della sola IVA split.
        greatest(0, least(t.netto_a_pagare, t.lordo - coalesce(t.ritenuta_importo, 0) -
          case when abs(t.lordo - (t.imponibile_totale + t.iva_totale - t.split)) <= 0.01 then 0 else t.split end))
      when coalesce(t.netto_a_pagare, t.lordo) is not null then
        greatest(0, coalesce(t.netto_a_pagare, t.lordo - coalesce(t.ritenuta_importo, 0)))
    end netto
    from importi t
  ) select n.id, round(n.netto,2) from netti n;
$netto$;
revoke all on function private.fatture_ricevute_netto_originario(uuid,integer,uuid)from public,anon,authenticated,service_role;
do $projection_owner$
declare authoritative_owner name;
begin
 select r.rolname into authoritative_owner from pg_proc p join pg_roles r on r.oid=p.proowner where p.oid='public.fatture_ricevute_saldi(uuid,integer)'::regprocedure;
 execute format('alter function private.fatture_ricevute_netto_originario(uuid,integer,uuid) owner to %I',authoritative_owner);
end $projection_owner$;
do $patch$
declare d text;
begin
 if (select md5(prosrc) from pg_proc where oid='private.fatture_ricevute_calcola_saldi(uuid,integer,uuid)'::regprocedure)='ac397fa46b7d089efc870fc3eca55c6e' then return;end if;
 d:=pg_get_functiondef('private.fatture_ricevute_calcola_saldi(uuid,integer,uuid)'::regprocedure);
 d:=replace(d,$before$
begin
  -- Stessi accessi alla lista fornitori. Restituisce solo i saldi, senza movimenti, conti o IBAN.
  return query
  with fatture as materialized (
    select f.id, f.company_cost_id, f.pagata_il, f.netto_a_pagare, f.totale_documento,
      f.imponibile_totale, f.iva_totale, f.ritenuta_importo, f.riepilogo_iva, f.piano_pagamento,
      (not public.e_nota_credito_ricevuta(f.tipo_documento)
        and not public.e_autofattura_ricevuta(f.tipo_documento)
        and f.stato not in ('rifiutata', 'scartata', 'annullata')) as pagabile
    from public.fatture_ricevute f
    where f.company_id = p_company_id and (p_fattura is null or f.id=p_fattura)
      and (p_anno is null or (f.data_fattura >= make_date(p_anno, 1, 1)
        and f.data_fattura < make_date(p_anno + 1, 1, 1)))
  ), costi as materialized (
    select c.id, c.is_paid, c.paid_date, c.annullato_il
    from public.company_costs c
    join (select distinct f.company_cost_id from fatture f where f.pagabile) f on f.company_cost_id = c.id
    where c.company_id = p_company_id
  ), intestazioni as (
    -- Il costo può essere condiviso con fatture di un altro anno.
    select f.company_cost_id, count(*) n
    from public.fatture_ricevute f join costi c on c.id = f.company_cost_id
    where f.company_id = p_company_id and (p_fattura is null or f.id=p_fattura) and f.stato not in ('rifiutata', 'scartata', 'annullata')
      and not public.e_nota_credito_ricevuta(f.tipo_documento) and not public.e_autofattura_ricevuta(f.tipo_documento)
    group by f.company_cost_id
  ), scadenze_costo as materialized (
    select s.id, s.cost_id, s.amount, s.paid_amount, s.status
    from public.scadenze s join costi c on c.id = s.cost_id
    where s.company_id = p_company_id and s.direction = 'uscita' and s.status <> 'annullata'
  ), scritture as (
    select p.cost_id, p.direction, p.amount
    from public.prima_nota_entries p join costi c on c.id = p.cost_id
    where p.company_id = p_company_id
    union all
    select s.cost_id, p.direction, p.amount
    from public.prima_nota_entries p join scadenze_costo s on s.id = p.scadenza_id
    where p.company_id = p_company_id and p.cost_id is null
  ), versamenti as (
    select s.cost_id, sum(case when s.direction = 'uscita' then s.amount else -s.amount end) saldo
    from scritture s group by s.cost_id
  ), anticipi as (
    select a.costo_id, sum(a.importo) saldo
    from private.anticipi_compensazioni_al(p_company_id, current_date) a join costi c on c.id = a.costo_id
    group by a.costo_id
  ), versamenti_scadenze as (
    select s.cost_id, sum(case when s.status = 'pagata' then greatest(s.amount, s.paid_amount)
      else s.paid_amount end) saldo
    from scadenze_costo s group by s.cost_id
  ), rate as (
    select r.fattura_ricevuta_id, count(*)::integer totali,
      count(*) filter (where r.stato = 'pagata')::integer pagate,
      count(*) filter (where r.stato = 'pagata' and r.importo is null) senza_importo,
      sum(greatest(0,r.importo-b.versato)) filter (where r.stato = 'pagata') pagato,
      sum(b.versato) versato_banca,
      max(r.pagata_il) filter (where r.stato = 'pagata') ultima
    from public.rate_fornitori r join fatture f on f.id = r.fattura_ricevuta_id
    cross join lateral (select private.fornitore_quote_banca(r.company_id,null,r.id) versato) b
    where r.company_id = p_company_id and r.stato <> 'stornata'
    group by r.fattura_ricevuta_id
  ), storni as (
    select s.fattura_id, sum(s.importo) importo
    from public.note_credito_storni s join fatture f on f.id = s.fattura_id
    where s.company_id = p_company_id
    group by s.fattura_id
  ), importi as (
    select f.*, coalesce(r.totali, 0) totali, coalesce(r.pagate, 0) pagate, r.ultima,
      coalesce(r.senza_importo, 0) rate_senza_importo,
      coalesce(r.pagato, case when r.totali is null then piano.pagato end, 0) rate_pagato,
      coalesce(r.versato_banca,0)+private.fornitore_quote_banca(p_company_id,f.id,null) versato_banca,
      coalesce(s.importo, 0) stornato, coalesce(iva.split, 0) split,
      c.is_paid as costo_pagato, c.paid_date as data_costo, c.annullato_il as costo_annullato,
      coalesce(i.n, 0) fatture_costo,
      -- Le rate e le scadenze possono registrare gli stessi versamenti della prima nota.
      greatest(coalesce(v.saldo, 0) + coalesce(a.saldo, 0), coalesce(sc.saldo, 0), 0) versato_costo,
      coalesce(f.totale_documento, f.imponibile_totale + f.iva_totale) lordo
    from fatture f
    left join costi c on c.id = f.company_cost_id
    left join intestazioni i on i.company_cost_id = c.id
    left join versamenti v on v.cost_id = c.id
    left join anticipi a on a.costo_id = c.id
    left join versamenti_scadenze sc on sc.cost_id = c.id
    left join rate r on r.fattura_ricevuta_id = f.id
    left join storni s on s.fattura_id = f.id
    left join lateral (
      select sum((x->>'imposta')::numeric) split
      from jsonb_array_elements(case when jsonb_typeof(f.riepilogo_iva) = 'array' then f.riepilogo_iva else '[]'::jsonb end) x
      where x->>'esigibilita' = 'S' and x->>'imposta' ~ '^[0-9]+(\.[0-9]+)?$'
    ) iva on true
    left join lateral (
      select sum((x->>'importo')::numeric) pagato
      from jsonb_array_elements(case when jsonb_typeof(f.piano_pagamento) = 'array' then f.piano_pagamento else '[]'::jsonb end) x
      where nullif(x->>'pagata_il', '') is not null and x->>'importo' ~ '^[0-9]+(\.[0-9]+)?$'
    ) piano on r.totali is null
  ), netti as (
    select t.*, case
      when not t.pagabile or t.costo_annullato is not null then null
      when t.split > 0 and t.lordo is not null then
        -- Alcuni documenti riportano già il totale al netto della sola IVA split.
        greatest(0, least(t.netto_a_pagare, t.lordo - coalesce(t.ritenuta_importo, 0) -
          case when abs(t.lordo - (t.imponibile_totale + t.iva_totale - t.split)) <= 0.01 then 0 else t.split end))
      when coalesce(t.netto_a_pagare, t.lordo) is not null then
        greatest(0, coalesce(t.netto_a_pagare, t.lordo - coalesce(t.ritenuta_importo, 0)))
    end netto
    from importi t
  ), saldi as (
    select n.*, case when n.netto is not null then greatest(0, round(n.netto - n.stornato, 2)) end debito,
      n.versato_banca + case when n.fatture_costo = 1 then greatest(n.rate_pagato, n.versato_costo)
        else greatest(0, n.rate_pagato) end versato,
      (n.pagata_il is not null or (n.fatture_costo = 1 and coalesce(n.costo_pagato, false))) segnato
    from netti n
  ), calcolati as (
    select s.*, case
      when not s.pagabile or s.costo_annullato is not null then null
      when s.segnato and s.debito is not null then greatest(s.versato, s.debito)
      -- Una quota del costo condiviso senza addebito alla singola fattura resta da verificare.
      when s.fatture_costo > 1 and (s.versato_costo > 0 or s.costo_pagato)
        and (s.debito is null or s.versato < s.debito) then null
      when s.rate_senza_importo > 0 then null
      else s.versato
    end effettivo
    from saldi s
  )
  select c.id, round(c.netto, 2), round(c.effettivo, 2),
    case when c.debito = 0 then 0::numeric
      when c.debito is not null and c.effettivo is not null then greatest(0, round(c.debito - c.effettivo, 2)) end,
    c.split, coalesce(c.pagata_il, case when c.totali > 0 and c.pagate = c.totali and c.effettivo >= c.debito then c.ultima end),
    case when c.fatture_costo = 1 and c.costo_pagato and c.effettivo >= c.debito then c.data_costo end,
    c.pagate, c.totali, coalesce(c.netto > 0 and c.stornato >= c.netto - 0.005, false)
  from calcolati c;
end $before$,$after$
begin
  -- Stessi accessi alla lista fornitori. Restituisce solo i saldi, senza movimenti, conti o IBAN.
  return query
  with fatture as materialized (
    select f.id, f.company_cost_id, f.pagata_il, f.netto_a_pagare, f.totale_documento,
      f.imponibile_totale, f.iva_totale, f.ritenuta_importo, f.riepilogo_iva, f.piano_pagamento,
      (not public.e_nota_credito_ricevuta(f.tipo_documento)
        and not public.e_autofattura_ricevuta(f.tipo_documento)
        and f.stato not in ('rifiutata', 'scartata', 'annullata')) as pagabile
    from public.fatture_ricevute f
    where f.company_id = p_company_id and (p_fattura is null or f.id=p_fattura)
      and (p_anno is null or (f.data_fattura >= make_date(p_anno, 1, 1)
        and f.data_fattura < make_date(p_anno + 1, 1, 1)))
  ), costi as materialized (
    select c.id, c.is_paid, c.paid_date, c.annullato_il
    from public.company_costs c
    join (select distinct f.company_cost_id from fatture f where f.pagabile) f on f.company_cost_id = c.id
    where c.company_id = p_company_id
  ), intestazioni as (
    -- Il costo può essere condiviso con fatture di un altro anno.
    select f.company_cost_id, count(*) n
    from public.fatture_ricevute f join costi c on c.id = f.company_cost_id
    where f.company_id = p_company_id and f.stato not in ('rifiutata', 'scartata', 'annullata')
      and not public.e_nota_credito_ricevuta(f.tipo_documento) and not public.e_autofattura_ricevuta(f.tipo_documento)
    group by f.company_cost_id
  ), scadenze_costo as materialized (
    select s.id, s.cost_id, s.amount, s.paid_amount, s.status
    from public.scadenze s join costi c on c.id = s.cost_id
    where s.company_id = p_company_id and s.direction = 'uscita' and s.status <> 'annullata'
  ), scritture as (
    select p.cost_id, p.direction, p.amount
    from public.prima_nota_entries p join costi c on c.id = p.cost_id
    where p.company_id = p_company_id
    union all
    select s.cost_id, p.direction, p.amount
    from public.prima_nota_entries p join scadenze_costo s on s.id = p.scadenza_id
    where p.company_id = p_company_id and p.cost_id is null
  ), versamenti as (
    select s.cost_id, sum(case when s.direction = 'uscita' then s.amount else -s.amount end) saldo
    from scritture s group by s.cost_id
  ), anticipi as (
    select a.costo_id, sum(a.importo) saldo
    from private.anticipi_compensazioni_al(p_company_id, current_date) a join costi c on c.id = a.costo_id
    group by a.costo_id
  ), versamenti_scadenze as (
    select s.cost_id, sum(s.paid_amount) saldo
    from scadenze_costo s group by s.cost_id
  ), rate as (
    select r.fattura_ricevuta_id, count(*)::integer totali,
      count(*) filter (where r.stato = 'pagata')::integer pagate,
      count(*) filter (where r.stato = 'pagata' and r.importo is null) senza_importo,
      sum(greatest(0,r.importo-b.versato)) filter (where r.stato = 'pagata') pagato,
      sum(b.versato) versato_banca,
      max(r.pagata_il) filter (where r.stato = 'pagata') ultima
    from public.rate_fornitori r join fatture f on f.id = r.fattura_ricevuta_id
    cross join lateral (select private.fornitore_quote_banca(r.company_id,null,r.id) versato) b
    where r.company_id = p_company_id and r.stato <> 'stornata'
    group by r.fattura_ricevuta_id
  ), storni as (
    select s.fattura_id, sum(s.importo) importo
    from public.note_credito_storni s join fatture f on f.id = s.fattura_id
    where s.company_id = p_company_id
    group by s.fattura_id
  ), importi as (
    select f.*, coalesce(r.totali, 0) totali, coalesce(r.pagate, 0) pagate, r.ultima,
      coalesce(r.senza_importo, 0) rate_senza_importo,
      coalesce(r.pagato, case when r.totali is null then piano.pagato end, 0) rate_pagato,
      coalesce(r.versato_banca,0)+private.fornitore_quote_banca(p_company_id,f.id,null) versato_banca,
      coalesce(s.importo, 0) stornato, coalesce(iva.split, 0) split,
      c.is_paid as costo_pagato, c.paid_date as data_costo, c.annullato_il as costo_annullato,
      coalesce(i.n, 0) fatture_costo,
      -- Le rate e le scadenze possono registrare gli stessi versamenti della prima nota.
      greatest(coalesce(v.saldo, 0) + coalesce(a.saldo, 0), coalesce(sc.saldo, 0), 0) versato_costo,
      coalesce(f.totale_documento, f.imponibile_totale + f.iva_totale) lordo
    from fatture f
    left join costi c on c.id = f.company_cost_id
    left join intestazioni i on i.company_cost_id = c.id
    left join versamenti v on v.cost_id = c.id
    left join anticipi a on a.costo_id = c.id
    left join versamenti_scadenze sc on sc.cost_id = c.id
    left join rate r on r.fattura_ricevuta_id = f.id
    left join storni s on s.fattura_id = f.id
    left join lateral (
      select sum((x->>'imposta')::numeric) split
      from jsonb_array_elements(case when jsonb_typeof(f.riepilogo_iva) = 'array' then f.riepilogo_iva else '[]'::jsonb end) x
      where x->>'esigibilita' = 'S' and x->>'imposta' ~ '^[0-9]+(\.[0-9]+)?$'
    ) iva on true
    left join lateral (
      select sum((x->>'importo')::numeric) pagato
      from jsonb_array_elements(case when jsonb_typeof(f.piano_pagamento) = 'array' then f.piano_pagamento else '[]'::jsonb end) x
      where nullif(x->>'pagata_il', '') is not null and x->>'importo' ~ '^[0-9]+(\.[0-9]+)?$'
    ) piano on r.totali is null
  ), netti as (
    select t.*, case
      when not t.pagabile or t.costo_annullato is not null then null
      when t.split > 0 and t.lordo is not null then
        -- Alcuni documenti riportano già il totale al netto della sola IVA split.
        greatest(0, least(t.netto_a_pagare, t.lordo - coalesce(t.ritenuta_importo, 0) -
          case when abs(t.lordo - (t.imponibile_totale + t.iva_totale - t.split)) <= 0.01 then 0 else t.split end))
      when coalesce(t.netto_a_pagare, t.lordo) is not null then
        greatest(0, coalesce(t.netto_a_pagare, t.lordo - coalesce(t.ritenuta_importo, 0)))
    end netto
    from importi t
  ), saldi as (
    select n.*, case when n.netto is not null then greatest(0, round(n.netto - n.stornato, 2)) end debito,
      n.versato_banca + case when n.fatture_costo = 1 then greatest(0, n.versato_costo)
        else 0::numeric end versato,
      (n.pagata_il is not null or (n.fatture_costo = 1 and coalesce(n.costo_pagato, false))) segnato
    from netti n
  ), calcolati as (
    select s.*, case
      when not s.pagabile or s.costo_annullato is not null then null
      -- Una quota del costo condiviso senza addebito alla singola fattura resta da verificare.
      when s.fatture_costo > 1 and (s.versato_costo > 0 or s.costo_pagato)
        and (s.debito is null or s.versato < s.debito) then null
      when s.rate_senza_importo > 0 then null
      else s.versato
    end effettivo
    from saldi s
  )
  select c.id, round(c.debito, 2), round(c.effettivo, 2),
    case when c.debito = 0 then 0::numeric
      when c.debito is not null and c.effettivo is not null then greatest(0, round(c.debito - c.effettivo, 2)) end,
    c.split, case when c.debito is not null and c.effettivo >= c.debito
      then coalesce(c.pagata_il, case when c.totali > 0 and c.pagate = c.totali then c.ultima end) end,
    case when c.fatture_costo = 1 and c.costo_pagato and c.effettivo >= c.debito then c.data_costo end,
    c.pagate, c.totali, coalesce(c.netto > 0 and c.stornato >= c.netto - 0.005, false)
  from calcolati c;
end $after$);
 execute d;
end $patch$;
do $patch$
declare d text;
begin
 if (select md5(prosrc) from pg_proc where oid=to_regprocedure(format('private.commercial_%s_rpc_%s(%s)','raw',to_regprocedure('public.fatture_ricevute_saldi(uuid,integer)')::oid,'uuid,integer')))='a06b047705b42e071a045f5d8e501805' then return;end if;
 d:=pg_get_functiondef(to_regprocedure(format('private.commercial_%s_rpc_%s(%s)','raw',to_regprocedure('public.fatture_ricevute_saldi(uuid,integer)')::oid,'uuid,integer')));
 d:=replace(d,$before$
#variable_conflict use_column
begin
  -- Stessi accessi alla lista fornitori. Restituisce solo i saldi, senza movimenti, conti o IBAN.
  if auth.uid() is null or public.utente_bloccato() or public.utente_e_cliente_esterno()
    or not coalesce(
      (p_company_id = public.get_my_company_id() and public.puo_vedere_documenti_fornitore())
      or public.user_can_read_accountant_company(p_company_id)
      or public.e_super_admin_dentro(p_company_id), false
    ) then
    raise exception 'Non puoi consultare i pagamenti delle fatture ricevute.' using errcode = '42501';
  end if;
  if p_anno is not null and p_anno not between 1 and 9998 then
    raise exception 'Anno non valido.' using errcode = '22023';
  end if;

  return query
  with saldi as materialized (
    select * from private.fatture_ricevute_calcola_saldi(p_company_id, p_anno, null)
  ), scoperte as (
    -- Come pagamenti_segnati_da_sistemare: rata «pagata», residuo vero > 0.005.
    select r.fattura_ricevuta_id, sum(round(v.residuo, 2)) importo
    from public.rate_fornitori r
    join saldi s on s.id = r.fattura_ricevuta_id
    join public.company_costs c on c.id = r.company_cost_id and c.company_id = r.company_id
      and c.annullato_il is null
    -- offset 0: una chiamata per rata, non due (filtro e somma). È la parte che costa.
    cross join lateral (select private.fornitore_residuo_rata(r) residuo offset 0) v
    where r.company_id = p_company_id and r.stato = 'pagata' and v.residuo > 0.005
    group by r.fattura_ricevuta_id
  ), vere as (
    select s.*, x.importo scoperto,
      case when x.importo is null or s.residuo is null then s.residuo
        else round(least(coalesce(s.pagato, 0) + s.residuo, s.residuo + x.importo), 2) end residuo_vero
    from saldi s left join scoperte x on x.fattura_ricevuta_id = s.id
  )
  select v.id, v.dovuto,
    case when v.scoperto is null or v.residuo is null then v.pagato
      else greatest(0, round(coalesce(v.pagato, 0) + v.residuo - v.residuo_vero, 2)) end,
    v.residuo_vero, v.iva_split,
    case when v.scoperto is null then v.pagata_il end,
    case when v.scoperto is null then v.data_saldo end,
    v.rate_pagate, v.rate_totali, v.stornata, v.scoperto
  from vere v;
end $before$,$after$
#variable_conflict use_column
begin
  -- Stessi accessi alla lista fornitori. Restituisce solo i saldi, senza movimenti, conti o IBAN.
  if auth.uid() is null or public.utente_bloccato() or public.utente_e_cliente_esterno()
    or not coalesce(
      (p_company_id = public.get_my_company_id() and public.puo_vedere_documenti_fornitore())
      or public.user_can_read_accountant_company(p_company_id)
      or public.e_super_admin_dentro(p_company_id), false
    ) then
    raise exception 'Non puoi consultare i pagamenti delle fatture ricevute.' using errcode = '42501';
  end if;
  if p_anno is not null and p_anno not between 1 and 9998 then
    raise exception 'Anno non valido.' using errcode = '22023';
  end if;

  return query
  with saldi as materialized (
    select * from private.fatture_ricevute_calcola_saldi(p_company_id, p_anno, null)
  ), scoperte as (
    -- Come pagamenti_segnati_da_sistemare: rata «pagata», residuo vero > 0.005.
    select r.fattura_ricevuta_id, sum(round(v.residuo, 2)) importo
    from public.rate_fornitori r
    join saldi s on s.id = r.fattura_ricevuta_id
    join public.company_costs c on c.id = r.company_cost_id and c.company_id = r.company_id
      and c.annullato_il is null
    -- offset 0: una chiamata per rata, non due (filtro e somma). È la parte che costa.
    cross join lateral (select private.fornitore_residuo_rata(r) residuo offset 0) v
    where r.company_id = p_company_id and r.stato = 'pagata' and v.residuo > 0.005
    group by r.fattura_ricevuta_id
  ), vere as (
    select s.*, x.importo scoperto,
      case when x.importo is null or s.residuo is null then s.residuo
        else round(least(coalesce(s.pagato, 0) + s.residuo, s.residuo + x.importo), 2) end residuo_vero
    from saldi s left join scoperte x on x.fattura_ricevuta_id = s.id
  )
  select v.id, v.dovuto,
    v.pagato, v.residuo, v.iva_split,
    case when v.scoperto is null then v.pagata_il end,
    case when v.scoperto is null then v.data_saldo end,
    v.rate_pagate, v.rate_totali, v.stornata, v.scoperto
  from vere v;
end $after$);
 execute d;
end $patch$;
do $patch$
declare d text;
begin
 if (select md5(prosrc) from pg_proc where oid=to_regprocedure(format('private.commercial_%s_rpc_%s(%s)','rls',to_regprocedure('public.fatture_ricevute_saldi(uuid,integer)')::oid,'uuid,integer')))='a06b047705b42e071a045f5d8e501805' then return;end if;
 d:=pg_get_functiondef(to_regprocedure(format('private.commercial_%s_rpc_%s(%s)','rls',to_regprocedure('public.fatture_ricevute_saldi(uuid,integer)')::oid,'uuid,integer')));
 d:=replace(d,$before$
#variable_conflict use_column
begin
  -- Stessi accessi alla lista fornitori. Restituisce solo i saldi, senza movimenti, conti o IBAN.
  if auth.uid() is null or public.utente_bloccato() or public.utente_e_cliente_esterno()
    or not coalesce(
      (p_company_id = public.get_my_company_id() and public.puo_vedere_documenti_fornitore())
      or public.user_can_read_accountant_company(p_company_id)
      or public.e_super_admin_dentro(p_company_id), false
    ) then
    raise exception 'Non puoi consultare i pagamenti delle fatture ricevute.' using errcode = '42501';
  end if;
  if p_anno is not null and p_anno not between 1 and 9998 then
    raise exception 'Anno non valido.' using errcode = '22023';
  end if;

  return query
  with saldi as materialized (
    select * from private.fatture_ricevute_calcola_saldi(p_company_id, p_anno, null)
  ), scoperte as (
    -- Come pagamenti_segnati_da_sistemare: rata «pagata», residuo vero > 0.005.
    select r.fattura_ricevuta_id, sum(round(v.residuo, 2)) importo
    from public.rate_fornitori r
    join saldi s on s.id = r.fattura_ricevuta_id
    join public.company_costs c on c.id = r.company_cost_id and c.company_id = r.company_id
      and c.annullato_il is null
    -- offset 0: una chiamata per rata, non due (filtro e somma). È la parte che costa.
    cross join lateral (select private.fornitore_residuo_rata(r) residuo offset 0) v
    where r.company_id = p_company_id and r.stato = 'pagata' and v.residuo > 0.005
    group by r.fattura_ricevuta_id
  ), vere as (
    select s.*, x.importo scoperto,
      case when x.importo is null or s.residuo is null then s.residuo
        else round(least(coalesce(s.pagato, 0) + s.residuo, s.residuo + x.importo), 2) end residuo_vero
    from saldi s left join scoperte x on x.fattura_ricevuta_id = s.id
  )
  select v.id, v.dovuto,
    case when v.scoperto is null or v.residuo is null then v.pagato
      else greatest(0, round(coalesce(v.pagato, 0) + v.residuo - v.residuo_vero, 2)) end,
    v.residuo_vero, v.iva_split,
    case when v.scoperto is null then v.pagata_il end,
    case when v.scoperto is null then v.data_saldo end,
    v.rate_pagate, v.rate_totali, v.stornata, v.scoperto
  from vere v;
end $before$,$after$
#variable_conflict use_column
begin
  -- Stessi accessi alla lista fornitori. Restituisce solo i saldi, senza movimenti, conti o IBAN.
  if auth.uid() is null or public.utente_bloccato() or public.utente_e_cliente_esterno()
    or not coalesce(
      (p_company_id = public.get_my_company_id() and public.puo_vedere_documenti_fornitore())
      or public.user_can_read_accountant_company(p_company_id)
      or public.e_super_admin_dentro(p_company_id), false
    ) then
    raise exception 'Non puoi consultare i pagamenti delle fatture ricevute.' using errcode = '42501';
  end if;
  if p_anno is not null and p_anno not between 1 and 9998 then
    raise exception 'Anno non valido.' using errcode = '22023';
  end if;

  return query
  with saldi as materialized (
    select * from private.fatture_ricevute_calcola_saldi(p_company_id, p_anno, null)
  ), scoperte as (
    -- Come pagamenti_segnati_da_sistemare: rata «pagata», residuo vero > 0.005.
    select r.fattura_ricevuta_id, sum(round(v.residuo, 2)) importo
    from public.rate_fornitori r
    join saldi s on s.id = r.fattura_ricevuta_id
    join public.company_costs c on c.id = r.company_cost_id and c.company_id = r.company_id
      and c.annullato_il is null
    -- offset 0: una chiamata per rata, non due (filtro e somma). È la parte che costa.
    cross join lateral (select private.fornitore_residuo_rata(r) residuo offset 0) v
    where r.company_id = p_company_id and r.stato = 'pagata' and v.residuo > 0.005
    group by r.fattura_ricevuta_id
  ), vere as (
    select s.*, x.importo scoperto,
      case when x.importo is null or s.residuo is null then s.residuo
        else round(least(coalesce(s.pagato, 0) + s.residuo, s.residuo + x.importo), 2) end residuo_vero
    from saldi s left join scoperte x on x.fattura_ricevuta_id = s.id
  )
  select v.id, v.dovuto,
    v.pagato, v.residuo, v.iva_split,
    case when v.scoperto is null then v.pagata_il end,
    case when v.scoperto is null then v.data_saldo end,
    v.rate_pagate, v.rate_totali, v.stornata, v.scoperto
  from vere v;
end $after$);
 execute d;
end $patch$;
do $patch$
declare d text;
begin
 if (select md5(prosrc) from pg_proc where oid=to_regprocedure(format('private.commercial_%s_rpc_%s(%s)','raw',to_regprocedure('public.dettaglio_pagamento_costo(uuid)')::oid,'uuid')))='52e91001d2a63ee0979f7e744bbecee5' then return;end if;
 d:=pg_get_functiondef(to_regprocedure(format('private.commercial_%s_rpc_%s(%s)','raw',to_regprocedure('public.dettaglio_pagamento_costo(uuid)')::oid,'uuid')));
 d:=replace(d,$before$
declare
  c public.company_costs;
  totale numeric; pagato numeric; residuo numeric; compensato numeric; righe jsonb;
  versato_mov numeric; banca jsonb; versato_banca numeric;
  n_fatture integer; n_incerte integer; s_dovuto numeric; s_pagato numeric; s_residuo numeric;
  s_scoperto numeric; rate_scoperte jsonb := '[]'::jsonb;
  senza_prova numeric := 0; da_verificare boolean; movimenti jsonb;
begin
 select * into c from public.company_costs where id=p_costo;
 if c.id is null or auth.uid() is null or public.utente_bloccato() or not public.user_can_access_company(c.company_id)
 or not (coalesce(public.puo_vedere_costi(auth.uid(), c.company_id),false) or public.user_can_read_accountant_company(c.company_id))
 then raise exception 'Costo non disponibile' using errcode='42501'; end if;

 -- Il totale come prima (serve ai costi senza fatture ricevute).
 select round(coalesce((select sum(case when tipo_documento in ('TD04','TD08','passive_credit_note') then -abs(totale_documento) else totale_documento end) from public.fatture_ricevute where company_cost_id=c.id and company_id=c.company_id and coalesce(stato,'') not in ('annullata','scartata','rifiutata')),c.amount*(1+coalesce(c.vat_rate,0)/100))-public.costo_stornato_da_note(c.id),2) into totale;

 -- I pagamenti scritti in prima nota. `versione` e `non_annullabile` (26/11/2026) servono al
 -- comando «Togli il pagamento»: la prima è il controllo di concorrenza, il secondo il motivo
 -- per cui il comando non si può offrire.
 select coalesce(sum(case when p.direction='uscita' then p.amount else -p.amount end),0),coalesce(jsonb_agg(jsonb_build_object('id',p.id,'data',p.entry_date,'importo',p.amount,'direzione',p.direction,'banca',p.bank_transaction_id,'riferimento',p.reference_number,'storno_di',p.reversal_of,'conto',p.account_label,'metodo',p.payment_method,'bank_account_id',p.bank_account_id,'fonte','prima_nota','versione',p.updated_at,'non_annullabile',public.pagamento_costo_annullabile(p)) order by p.entry_date,p.created_at),'[]'::jsonb)
 into versato_mov,righe from public.prima_nota_entries p where p.company_id=c.company_id and (p.cost_id=c.id or exists(select 1 from public.scadenze d where d.id=p.scadenza_id and d.cost_id=c.id and d.company_id=c.company_id));
 compensato:=public.anticipi_compensati_costo(c.company_id,c.id,current_date);

 -- I collegamenti di banca della fattura e delle sue rate che non sono già una riga di prima nota.
 select coalesce(sum(r.matched_amount),0), coalesce(jsonb_agg(jsonb_build_object(
          'id',r.id,'data',t.booking_date,'importo',r.matched_amount,'direzione','uscita','banca',r.transaction_id,
          'riferimento',nullif(left(btrim(coalesce(t.description,'')),90),''),'storno_di',null,
          'conto',coalesce(nullif(btrim(a.display_name),''),private.tes_nome_conto(c.company_id,t.account_id),'Banca'),
          'metodo',null,'bank_account_id',t.account_id,
          'fonte',case when r.payment_source->>'tipo'='prova' then 'prova' else 'banca' end,
          'versione',null,'non_annullabile','Viene dalla tesoreria: scollegalo dal movimento di banca.')
        order by t.booking_date,r.created_at),'[]'::jsonb)
   into versato_banca, banca
   from public.bank_reconciliations r
   join public.bank_transactions t on t.id=r.transaction_id and t.company_id=c.company_id
   left join public.bank_accounts a on a.id=t.account_id and a.company_id=c.company_id
  where r.company_id=c.company_id and r.unmatched_at is null
    and (r.fattura_ricevuta_id in (select f.id from public.fatture_ricevute f where f.company_cost_id=c.id and f.company_id=c.company_id)
      or r.rata_fornitore_id in (select rf.id from public.rate_fornitori rf where rf.company_cost_id=c.id and rf.company_id=c.company_id))
    and not exists (select 1 from public.prima_nota_entries p
                     where p.company_id=c.company_id and p.bank_transaction_id=r.transaction_id
                       and (p.cost_id=c.id or exists(select 1 from public.scadenze d where d.id=p.scadenza_id and d.cost_id=c.id and d.company_id=c.company_id)));

 -- Lo stesso saldo dell'elenco, fattura per fattura: stessa regola di `fatture_ricevute_saldi`
 -- per le rate «pagata» con il residuo vero ancora scoperto.
 select count(*), count(*) filter (where v.residuo is null or v.pagato is null or v.dovuto is null),
        sum(v.dovuto), sum(v.pagato), sum(v.residuo), sum(v.scoperto)
   into n_fatture, n_incerte, s_dovuto, s_pagato, s_residuo, s_scoperto
   from public.fatture_ricevute f
   cross join lateral private.fatture_ricevute_calcola_saldi(c.company_id, null, f.id) s
   left join lateral (
     select sum(round(x.residuo, 2)) importo
       from public.rate_fornitori r
       join public.company_costs cc on cc.id = r.company_cost_id and cc.company_id = r.company_id
         and cc.annullato_il is null
       cross join lateral (select private.fornitore_residuo_rata(r) residuo offset 0) x
      where r.company_id = c.company_id and r.fattura_ricevuta_id = f.id
        and r.stato = 'pagata' and x.residuo > 0.005
   ) sc on true
   cross join lateral (
     select case when sc.importo is null or s.residuo is null then s.residuo
                 else round(least(coalesce(s.pagato, 0) + s.residuo, s.residuo + sc.importo), 2) end residuo_vero
   ) rv
   cross join lateral (
     select s.dovuto,
            case when sc.importo is null or s.residuo is null then s.pagato
                 else greatest(0, round(coalesce(s.pagato, 0) + s.residuo - rv.residuo_vero, 2)) end pagato,
            rv.residuo_vero residuo,
            sc.importo scoperto
   ) v
  where f.company_cost_id=c.id and f.company_id=c.company_id
    and coalesce(f.stato,'') not in ('annullata','scartata','rifiutata');

 -- Quali rate, perché il riepilogo le etichetti una per una e non tutte quelle del costo.
 if coalesce(s_scoperto, 0) > 0 then
   select coalesce(jsonb_agg(r.id order by r.numero, r.id), '[]'::jsonb) into rate_scoperte
     from public.rate_fornitori r
     join public.company_costs cc on cc.id = r.company_cost_id and cc.company_id = r.company_id
       and cc.annullato_il is null
    where r.company_id = c.company_id and r.company_cost_id = c.id and r.stato = 'pagata'
      and private.fornitore_residuo_rata(r) > 0.005;
 end if;

 if n_fatture > 0 and n_incerte = 0 then
   totale := s_dovuto;
   pagato := s_pagato;
   residuo := s_residuo;
   senza_prova := greatest(0, round(s_pagato - (versato_mov + compensato + versato_banca), 2));
   da_verificare := round(versato_mov + compensato + versato_banca, 2) > round(s_dovuto, 2) + 0.01;
   movimenti := righe || banca;
 else
   pagato := versato_mov + compensato;
   residuo := greatest(0, totale - pagato);
   da_verificare := (c.is_paid and pagato=0 and totale<>0 and not exists(select 1 from public.rate_fornitori r where r.company_cost_id=c.id and r.stato='stornata'))
     or pagato>totale or n_incerte > 0
     or exists(select 1 from public.scadenze where company_id=c.company_id and cost_id=c.id and paid_amount>pagato);
   movimenti := righe;
 end if;

 select coalesce(jsonb_agg(x order by x->>'data', x->>'id'), '[]'::jsonb) into movimenti from jsonb_array_elements(movimenti) x;

 return jsonb_build_object(
      'puo_registrare_pagamento', not public.utente_sola_lettura(c.company_id)
        and (coalesce(public.puo_vedere_costi(auth.uid(),c.company_id),false) or public.user_can_write_accountant_company(c.company_id))
        and private.puo_gestire_pagamenti_costi(c.company_id,true),
      'puo_togliere_pagamento', not public.utente_sola_lettura(c.company_id)
        and (coalesce(public.puo_vedere_costi(auth.uid(),c.company_id),false) or public.user_can_write_accountant_company(c.company_id))
        and private.puo_gestire_pagamenti_costi(c.company_id,false),
      'id',c.id,'company_id',c.company_id,'nome',c.name,'totale',totale,'pagato',pagato,'residuo',residuo,
   'da_verificare',da_verificare,'senza_prova',senza_prova,'movimenti',movimenti,'compensato',compensato,
   'segnata_non_registrata', case when n_fatture > 0 and n_incerte = 0 then coalesce(s_scoperto, 0) else 0 end,
   'rate_segnate_non_registrate', case when n_fatture > 0 and n_incerte = 0 then rate_scoperte else '[]'::jsonb end,
   'puo_compensare',
   c.supplier_id IS NOT NULL AND c.annullato_il IS NULL AND public.contabilita_puo_scrivere(c.company_id)
     AND EXISTS(SELECT 1 FROM public.companies co WHERE co.id=c.company_id AND co.contabilita_generale_attiva));
end $before$,$after$
declare
  c public.company_costs;
  totale numeric; pagato numeric; residuo numeric; compensato numeric; righe jsonb;
  versato_mov numeric; banca jsonb; versato_banca numeric;
  n_fatture integer; n_incerte integer; s_dovuto numeric; s_pagato numeric; s_residuo numeric;
  s_scoperto numeric; rate_scoperte jsonb := '[]'::jsonb;
  senza_prova numeric := 0; da_verificare boolean; movimenti jsonb;
begin
 select * into c from public.company_costs where id=p_costo;
 if c.id is null or auth.uid() is null or public.utente_bloccato() or not public.user_can_access_company(c.company_id)
 or not (coalesce(public.puo_vedere_costi(auth.uid(), c.company_id),false) or public.user_can_read_accountant_company(c.company_id))
 then raise exception 'Costo non disponibile' using errcode='42501'; end if;

 -- Il totale come prima (serve ai costi senza fatture ricevute).
 select round(coalesce((select sum(case when tipo_documento in ('TD04','TD08','passive_credit_note') then -abs(totale_documento) else totale_documento end) from public.fatture_ricevute where company_cost_id=c.id and company_id=c.company_id and coalesce(stato,'') not in ('annullata','scartata','rifiutata')),c.amount*(1+coalesce(c.vat_rate,0)/100))-public.costo_stornato_da_note(c.id),2) into totale;

 -- I pagamenti scritti in prima nota. `versione` e `non_annullabile` (26/11/2026) servono al
 -- comando «Togli il pagamento»: la prima è il controllo di concorrenza, il secondo il motivo
 -- per cui il comando non si può offrire.
 select coalesce(sum(case when p.direction='uscita' then p.amount else -p.amount end),0),coalesce(jsonb_agg(jsonb_build_object('id',p.id,'data',p.entry_date,'importo',p.amount,'direzione',p.direction,'banca',p.bank_transaction_id,'riferimento',p.reference_number,'storno_di',p.reversal_of,'conto',p.account_label,'metodo',p.payment_method,'bank_account_id',p.bank_account_id,'fonte','prima_nota','versione',p.updated_at,'non_annullabile',public.pagamento_costo_annullabile(p)) order by p.entry_date,p.created_at),'[]'::jsonb)
 into versato_mov,righe from public.prima_nota_entries p where p.company_id=c.company_id and (p.cost_id=c.id or exists(select 1 from public.scadenze d where d.id=p.scadenza_id and d.cost_id=c.id and d.company_id=c.company_id));
 compensato:=public.anticipi_compensati_costo(c.company_id,c.id,current_date);

 -- I collegamenti di banca della fattura e delle sue rate che non sono già una riga di prima nota.
 select coalesce(sum(r.matched_amount),0), coalesce(jsonb_agg(jsonb_build_object(
          'id',r.id,'data',t.booking_date,'importo',r.matched_amount,'direzione','uscita','banca',r.transaction_id,
          'riferimento',nullif(left(btrim(coalesce(t.description,'')),90),''),'storno_di',null,
          'conto',coalesce(nullif(btrim(a.display_name),''),private.tes_nome_conto(c.company_id,t.account_id),'Banca'),
          'metodo',null,'bank_account_id',t.account_id,
          'fonte',case when r.payment_source->>'tipo'='prova' then 'prova' else 'banca' end,
          'versione',null,'non_annullabile','Viene dalla tesoreria: scollegalo dal movimento di banca.')
        order by t.booking_date,r.created_at),'[]'::jsonb)
   into versato_banca, banca
   from public.bank_reconciliations r
   join public.bank_transactions t on t.id=r.transaction_id and t.company_id=c.company_id
   left join public.bank_accounts a on a.id=t.account_id and a.company_id=c.company_id
  where r.company_id=c.company_id and r.unmatched_at is null
    and (r.fattura_ricevuta_id in (select f.id from public.fatture_ricevute f where f.company_cost_id=c.id and f.company_id=c.company_id)
      or r.rata_fornitore_id in (select rf.id from public.rate_fornitori rf where rf.company_cost_id=c.id and rf.company_id=c.company_id))
    and not exists (select 1 from public.prima_nota_entries p
                     where p.company_id=c.company_id and p.bank_transaction_id=r.transaction_id
                       and (p.cost_id=c.id or exists(select 1 from public.scadenze d where d.id=p.scadenza_id and d.cost_id=c.id and d.company_id=c.company_id)));

 -- Lo stesso saldo dell'elenco, fattura per fattura: stessa regola di `fatture_ricevute_saldi`
 -- per le rate «pagata» con il residuo vero ancora scoperto.
 select count(*), count(*) filter (where v.residuo is null or v.pagato is null or v.dovuto is null),
        sum(v.dovuto), sum(v.pagato), sum(v.residuo), sum(v.scoperto)
   into n_fatture, n_incerte, s_dovuto, s_pagato, s_residuo, s_scoperto
   from public.fatture_ricevute f
   cross join lateral private.fatture_ricevute_calcola_saldi(c.company_id, null, f.id) s
   left join lateral (
     select sum(round(x.residuo, 2)) importo
       from public.rate_fornitori r
       join public.company_costs cc on cc.id = r.company_cost_id and cc.company_id = r.company_id
         and cc.annullato_il is null
       cross join lateral (select private.fornitore_residuo_rata(r) residuo offset 0) x
      where r.company_id = c.company_id and r.fattura_ricevuta_id = f.id
        and r.stato = 'pagata' and x.residuo > 0.005
   ) sc on true
   cross join lateral (
     select case when sc.importo is null or s.residuo is null then s.residuo
                 else round(least(coalesce(s.pagato, 0) + s.residuo, s.residuo + sc.importo), 2) end residuo_vero
   ) rv
   cross join lateral (
     select s.dovuto, s.pagato, s.residuo,
            sc.importo scoperto
   ) v
  where f.company_cost_id=c.id and f.company_id=c.company_id
    and coalesce(f.stato,'') not in ('annullata','scartata','rifiutata');

 -- Quali rate, perché il riepilogo le etichetti una per una e non tutte quelle del costo.
 if coalesce(s_scoperto, 0) > 0 then
   select coalesce(jsonb_agg(r.id order by r.numero, r.id), '[]'::jsonb) into rate_scoperte
     from public.rate_fornitori r
     join public.company_costs cc on cc.id = r.company_cost_id and cc.company_id = r.company_id
       and cc.annullato_il is null
    where r.company_id = c.company_id and r.company_cost_id = c.id and r.stato = 'pagata'
      and private.fornitore_residuo_rata(r) > 0.005;
 end if;

 if n_fatture > 0 and n_incerte = 0 then
   totale := s_dovuto;
   pagato := s_pagato;
   residuo := s_residuo;
   senza_prova := greatest(0, round(s_pagato - (versato_mov + compensato + versato_banca), 2));
   da_verificare := round(versato_mov + compensato + versato_banca, 2) > round(s_dovuto, 2) + 0.01;
   movimenti := righe || banca;
 else
   pagato := versato_mov + compensato;
   residuo := greatest(0, totale - pagato);
   da_verificare := (c.is_paid and pagato=0 and totale<>0 and not exists(select 1 from public.rate_fornitori r where r.company_cost_id=c.id and r.stato='stornata'))
     or pagato>totale or n_incerte > 0
     or exists(select 1 from public.scadenze where company_id=c.company_id and cost_id=c.id and paid_amount>pagato);
   movimenti := righe;
 end if;

 select coalesce(jsonb_agg(x order by x->>'data', x->>'id'), '[]'::jsonb) into movimenti from jsonb_array_elements(movimenti) x;

 return jsonb_build_object(
      'puo_registrare_pagamento', not public.utente_sola_lettura(c.company_id)
        and (coalesce(public.puo_vedere_costi(auth.uid(),c.company_id),false) or public.user_can_write_accountant_company(c.company_id))
        and private.puo_gestire_pagamenti_costi(c.company_id,true),
      'puo_togliere_pagamento', not public.utente_sola_lettura(c.company_id)
        and (coalesce(public.puo_vedere_costi(auth.uid(),c.company_id),false) or public.user_can_write_accountant_company(c.company_id))
        and private.puo_gestire_pagamenti_costi(c.company_id,false),
      'id',c.id,'company_id',c.company_id,'nome',c.name,'totale',totale,'pagato',pagato,'residuo',residuo,
   'da_verificare',da_verificare,'senza_prova',senza_prova,'movimenti',movimenti,'compensato',compensato,
   'segnata_non_registrata', case when n_fatture > 0 and n_incerte = 0 then coalesce(s_scoperto, 0) else 0 end,
   'rate_segnate_non_registrate', case when n_fatture > 0 and n_incerte = 0 then rate_scoperte else '[]'::jsonb end,
   'puo_compensare',
   c.supplier_id IS NOT NULL AND c.annullato_il IS NULL AND public.contabilita_puo_scrivere(c.company_id)
     AND EXISTS(SELECT 1 FROM public.companies co WHERE co.id=c.company_id AND co.contabilita_generale_attiva));
end $after$);
 execute d;
end $patch$;
do $patch$
declare d text;
begin
 if (select md5(prosrc) from pg_proc where oid=to_regprocedure(format('private.commercial_%s_rpc_%s(%s)','rls',to_regprocedure('public.dettaglio_pagamento_costo(uuid)')::oid,'uuid')))='52e91001d2a63ee0979f7e744bbecee5' then return;end if;
 d:=pg_get_functiondef(to_regprocedure(format('private.commercial_%s_rpc_%s(%s)','rls',to_regprocedure('public.dettaglio_pagamento_costo(uuid)')::oid,'uuid')));
 d:=replace(d,$before$
declare
  c public.company_costs;
  totale numeric; pagato numeric; residuo numeric; compensato numeric; righe jsonb;
  versato_mov numeric; banca jsonb; versato_banca numeric;
  n_fatture integer; n_incerte integer; s_dovuto numeric; s_pagato numeric; s_residuo numeric;
  s_scoperto numeric; rate_scoperte jsonb := '[]'::jsonb;
  senza_prova numeric := 0; da_verificare boolean; movimenti jsonb;
begin
 select * into c from public.company_costs where id=p_costo;
 if c.id is null or auth.uid() is null or public.utente_bloccato() or not public.user_can_access_company(c.company_id)
 or not (coalesce(public.puo_vedere_costi(auth.uid(), c.company_id),false) or public.user_can_read_accountant_company(c.company_id))
 then raise exception 'Costo non disponibile' using errcode='42501'; end if;

 -- Il totale come prima (serve ai costi senza fatture ricevute).
 select round(coalesce((select sum(case when tipo_documento in ('TD04','TD08','passive_credit_note') then -abs(totale_documento) else totale_documento end) from public.fatture_ricevute where company_cost_id=c.id and company_id=c.company_id and coalesce(stato,'') not in ('annullata','scartata','rifiutata')),c.amount*(1+coalesce(c.vat_rate,0)/100))-public.costo_stornato_da_note(c.id),2) into totale;

 -- I pagamenti scritti in prima nota. `versione` e `non_annullabile` (26/11/2026) servono al
 -- comando «Togli il pagamento»: la prima è il controllo di concorrenza, il secondo il motivo
 -- per cui il comando non si può offrire.
 select coalesce(sum(case when p.direction='uscita' then p.amount else -p.amount end),0),coalesce(jsonb_agg(jsonb_build_object('id',p.id,'data',p.entry_date,'importo',p.amount,'direzione',p.direction,'banca',p.bank_transaction_id,'riferimento',p.reference_number,'storno_di',p.reversal_of,'conto',p.account_label,'metodo',p.payment_method,'bank_account_id',p.bank_account_id,'fonte','prima_nota','versione',p.updated_at,'non_annullabile',public.pagamento_costo_annullabile(p)) order by p.entry_date,p.created_at),'[]'::jsonb)
 into versato_mov,righe from public.prima_nota_entries p where p.company_id=c.company_id and (p.cost_id=c.id or exists(select 1 from public.scadenze d where d.id=p.scadenza_id and d.cost_id=c.id and d.company_id=c.company_id));
 compensato:=public.anticipi_compensati_costo(c.company_id,c.id,current_date);

 -- I collegamenti di banca della fattura e delle sue rate che non sono già una riga di prima nota.
 select coalesce(sum(r.matched_amount),0), coalesce(jsonb_agg(jsonb_build_object(
          'id',r.id,'data',t.booking_date,'importo',r.matched_amount,'direzione','uscita','banca',r.transaction_id,
          'riferimento',nullif(left(btrim(coalesce(t.description,'')),90),''),'storno_di',null,
          'conto',coalesce(nullif(btrim(a.display_name),''),private.tes_nome_conto(c.company_id,t.account_id),'Banca'),
          'metodo',null,'bank_account_id',t.account_id,
          'fonte',case when r.payment_source->>'tipo'='prova' then 'prova' else 'banca' end,
          'versione',null,'non_annullabile','Viene dalla tesoreria: scollegalo dal movimento di banca.')
        order by t.booking_date,r.created_at),'[]'::jsonb)
   into versato_banca, banca
   from public.bank_reconciliations r
   join public.bank_transactions t on t.id=r.transaction_id and t.company_id=c.company_id
   left join public.bank_accounts a on a.id=t.account_id and a.company_id=c.company_id
  where r.company_id=c.company_id and r.unmatched_at is null
    and (r.fattura_ricevuta_id in (select f.id from public.fatture_ricevute f where f.company_cost_id=c.id and f.company_id=c.company_id)
      or r.rata_fornitore_id in (select rf.id from public.rate_fornitori rf where rf.company_cost_id=c.id and rf.company_id=c.company_id))
    and not exists (select 1 from public.prima_nota_entries p
                     where p.company_id=c.company_id and p.bank_transaction_id=r.transaction_id
                       and (p.cost_id=c.id or exists(select 1 from public.scadenze d where d.id=p.scadenza_id and d.cost_id=c.id and d.company_id=c.company_id)));

 -- Lo stesso saldo dell'elenco, fattura per fattura: stessa regola di `fatture_ricevute_saldi`
 -- per le rate «pagata» con il residuo vero ancora scoperto.
 select count(*), count(*) filter (where v.residuo is null or v.pagato is null or v.dovuto is null),
        sum(v.dovuto), sum(v.pagato), sum(v.residuo), sum(v.scoperto)
   into n_fatture, n_incerte, s_dovuto, s_pagato, s_residuo, s_scoperto
   from public.fatture_ricevute f
   cross join lateral private.fatture_ricevute_calcola_saldi(c.company_id, null, f.id) s
   left join lateral (
     select sum(round(x.residuo, 2)) importo
       from public.rate_fornitori r
       join public.company_costs cc on cc.id = r.company_cost_id and cc.company_id = r.company_id
         and cc.annullato_il is null
       cross join lateral (select private.fornitore_residuo_rata(r) residuo offset 0) x
      where r.company_id = c.company_id and r.fattura_ricevuta_id = f.id
        and r.stato = 'pagata' and x.residuo > 0.005
   ) sc on true
   cross join lateral (
     select case when sc.importo is null or s.residuo is null then s.residuo
                 else round(least(coalesce(s.pagato, 0) + s.residuo, s.residuo + sc.importo), 2) end residuo_vero
   ) rv
   cross join lateral (
     select s.dovuto,
            case when sc.importo is null or s.residuo is null then s.pagato
                 else greatest(0, round(coalesce(s.pagato, 0) + s.residuo - rv.residuo_vero, 2)) end pagato,
            rv.residuo_vero residuo,
            sc.importo scoperto
   ) v
  where f.company_cost_id=c.id and f.company_id=c.company_id
    and coalesce(f.stato,'') not in ('annullata','scartata','rifiutata');

 -- Quali rate, perché il riepilogo le etichetti una per una e non tutte quelle del costo.
 if coalesce(s_scoperto, 0) > 0 then
   select coalesce(jsonb_agg(r.id order by r.numero, r.id), '[]'::jsonb) into rate_scoperte
     from public.rate_fornitori r
     join public.company_costs cc on cc.id = r.company_cost_id and cc.company_id = r.company_id
       and cc.annullato_il is null
    where r.company_id = c.company_id and r.company_cost_id = c.id and r.stato = 'pagata'
      and private.fornitore_residuo_rata(r) > 0.005;
 end if;

 if n_fatture > 0 and n_incerte = 0 then
   totale := s_dovuto;
   pagato := s_pagato;
   residuo := s_residuo;
   senza_prova := greatest(0, round(s_pagato - (versato_mov + compensato + versato_banca), 2));
   da_verificare := round(versato_mov + compensato + versato_banca, 2) > round(s_dovuto, 2) + 0.01;
   movimenti := righe || banca;
 else
   pagato := versato_mov + compensato;
   residuo := greatest(0, totale - pagato);
   da_verificare := (c.is_paid and pagato=0 and totale<>0 and not exists(select 1 from public.rate_fornitori r where r.company_cost_id=c.id and r.stato='stornata'))
     or pagato>totale or n_incerte > 0
     or exists(select 1 from public.scadenze where company_id=c.company_id and cost_id=c.id and paid_amount>pagato);
   movimenti := righe;
 end if;

 select coalesce(jsonb_agg(x order by x->>'data', x->>'id'), '[]'::jsonb) into movimenti from jsonb_array_elements(movimenti) x;

 return jsonb_build_object(
      'puo_registrare_pagamento', not public.utente_sola_lettura(c.company_id)
        and (coalesce(public.puo_vedere_costi(auth.uid(),c.company_id),false) or public.user_can_write_accountant_company(c.company_id))
        and private.puo_gestire_pagamenti_costi(c.company_id,true),
      'puo_togliere_pagamento', not public.utente_sola_lettura(c.company_id)
        and (coalesce(public.puo_vedere_costi(auth.uid(),c.company_id),false) or public.user_can_write_accountant_company(c.company_id))
        and private.puo_gestire_pagamenti_costi(c.company_id,false),
      'id',c.id,'company_id',c.company_id,'nome',c.name,'totale',totale,'pagato',pagato,'residuo',residuo,
   'da_verificare',da_verificare,'senza_prova',senza_prova,'movimenti',movimenti,'compensato',compensato,
   'segnata_non_registrata', case when n_fatture > 0 and n_incerte = 0 then coalesce(s_scoperto, 0) else 0 end,
   'rate_segnate_non_registrate', case when n_fatture > 0 and n_incerte = 0 then rate_scoperte else '[]'::jsonb end,
   'puo_compensare',
   c.supplier_id IS NOT NULL AND c.annullato_il IS NULL AND public.contabilita_puo_scrivere(c.company_id)
     AND EXISTS(SELECT 1 FROM public.companies co WHERE co.id=c.company_id AND co.contabilita_generale_attiva));
end $before$,$after$
declare
  c public.company_costs;
  totale numeric; pagato numeric; residuo numeric; compensato numeric; righe jsonb;
  versato_mov numeric; banca jsonb; versato_banca numeric;
  n_fatture integer; n_incerte integer; s_dovuto numeric; s_pagato numeric; s_residuo numeric;
  s_scoperto numeric; rate_scoperte jsonb := '[]'::jsonb;
  senza_prova numeric := 0; da_verificare boolean; movimenti jsonb;
begin
 select * into c from public.company_costs where id=p_costo;
 if c.id is null or auth.uid() is null or public.utente_bloccato() or not public.user_can_access_company(c.company_id)
 or not (coalesce(public.puo_vedere_costi(auth.uid(), c.company_id),false) or public.user_can_read_accountant_company(c.company_id))
 then raise exception 'Costo non disponibile' using errcode='42501'; end if;

 -- Il totale come prima (serve ai costi senza fatture ricevute).
 select round(coalesce((select sum(case when tipo_documento in ('TD04','TD08','passive_credit_note') then -abs(totale_documento) else totale_documento end) from public.fatture_ricevute where company_cost_id=c.id and company_id=c.company_id and coalesce(stato,'') not in ('annullata','scartata','rifiutata')),c.amount*(1+coalesce(c.vat_rate,0)/100))-public.costo_stornato_da_note(c.id),2) into totale;

 -- I pagamenti scritti in prima nota. `versione` e `non_annullabile` (26/11/2026) servono al
 -- comando «Togli il pagamento»: la prima è il controllo di concorrenza, il secondo il motivo
 -- per cui il comando non si può offrire.
 select coalesce(sum(case when p.direction='uscita' then p.amount else -p.amount end),0),coalesce(jsonb_agg(jsonb_build_object('id',p.id,'data',p.entry_date,'importo',p.amount,'direzione',p.direction,'banca',p.bank_transaction_id,'riferimento',p.reference_number,'storno_di',p.reversal_of,'conto',p.account_label,'metodo',p.payment_method,'bank_account_id',p.bank_account_id,'fonte','prima_nota','versione',p.updated_at,'non_annullabile',public.pagamento_costo_annullabile(p)) order by p.entry_date,p.created_at),'[]'::jsonb)
 into versato_mov,righe from public.prima_nota_entries p where p.company_id=c.company_id and (p.cost_id=c.id or exists(select 1 from public.scadenze d where d.id=p.scadenza_id and d.cost_id=c.id and d.company_id=c.company_id));
 compensato:=public.anticipi_compensati_costo(c.company_id,c.id,current_date);

 -- I collegamenti di banca della fattura e delle sue rate che non sono già una riga di prima nota.
 select coalesce(sum(r.matched_amount),0), coalesce(jsonb_agg(jsonb_build_object(
          'id',r.id,'data',t.booking_date,'importo',r.matched_amount,'direzione','uscita','banca',r.transaction_id,
          'riferimento',nullif(left(btrim(coalesce(t.description,'')),90),''),'storno_di',null,
          'conto',coalesce(nullif(btrim(a.display_name),''),private.tes_nome_conto(c.company_id,t.account_id),'Banca'),
          'metodo',null,'bank_account_id',t.account_id,
          'fonte',case when r.payment_source->>'tipo'='prova' then 'prova' else 'banca' end,
          'versione',null,'non_annullabile','Viene dalla tesoreria: scollegalo dal movimento di banca.')
        order by t.booking_date,r.created_at),'[]'::jsonb)
   into versato_banca, banca
   from public.bank_reconciliations r
   join public.bank_transactions t on t.id=r.transaction_id and t.company_id=c.company_id
   left join public.bank_accounts a on a.id=t.account_id and a.company_id=c.company_id
  where r.company_id=c.company_id and r.unmatched_at is null
    and (r.fattura_ricevuta_id in (select f.id from public.fatture_ricevute f where f.company_cost_id=c.id and f.company_id=c.company_id)
      or r.rata_fornitore_id in (select rf.id from public.rate_fornitori rf where rf.company_cost_id=c.id and rf.company_id=c.company_id))
    and not exists (select 1 from public.prima_nota_entries p
                     where p.company_id=c.company_id and p.bank_transaction_id=r.transaction_id
                       and (p.cost_id=c.id or exists(select 1 from public.scadenze d where d.id=p.scadenza_id and d.cost_id=c.id and d.company_id=c.company_id)));

 -- Lo stesso saldo dell'elenco, fattura per fattura: stessa regola di `fatture_ricevute_saldi`
 -- per le rate «pagata» con il residuo vero ancora scoperto.
 select count(*), count(*) filter (where v.residuo is null or v.pagato is null or v.dovuto is null),
        sum(v.dovuto), sum(v.pagato), sum(v.residuo), sum(v.scoperto)
   into n_fatture, n_incerte, s_dovuto, s_pagato, s_residuo, s_scoperto
   from public.fatture_ricevute f
   cross join lateral private.fatture_ricevute_calcola_saldi(c.company_id, null, f.id) s
   left join lateral (
     select sum(round(x.residuo, 2)) importo
       from public.rate_fornitori r
       join public.company_costs cc on cc.id = r.company_cost_id and cc.company_id = r.company_id
         and cc.annullato_il is null
       cross join lateral (select private.fornitore_residuo_rata(r) residuo offset 0) x
      where r.company_id = c.company_id and r.fattura_ricevuta_id = f.id
        and r.stato = 'pagata' and x.residuo > 0.005
   ) sc on true
   cross join lateral (
     select case when sc.importo is null or s.residuo is null then s.residuo
                 else round(least(coalesce(s.pagato, 0) + s.residuo, s.residuo + sc.importo), 2) end residuo_vero
   ) rv
   cross join lateral (
     select s.dovuto, s.pagato, s.residuo,
            sc.importo scoperto
   ) v
  where f.company_cost_id=c.id and f.company_id=c.company_id
    and coalesce(f.stato,'') not in ('annullata','scartata','rifiutata');

 -- Quali rate, perché il riepilogo le etichetti una per una e non tutte quelle del costo.
 if coalesce(s_scoperto, 0) > 0 then
   select coalesce(jsonb_agg(r.id order by r.numero, r.id), '[]'::jsonb) into rate_scoperte
     from public.rate_fornitori r
     join public.company_costs cc on cc.id = r.company_cost_id and cc.company_id = r.company_id
       and cc.annullato_il is null
    where r.company_id = c.company_id and r.company_cost_id = c.id and r.stato = 'pagata'
      and private.fornitore_residuo_rata(r) > 0.005;
 end if;

 if n_fatture > 0 and n_incerte = 0 then
   totale := s_dovuto;
   pagato := s_pagato;
   residuo := s_residuo;
   senza_prova := greatest(0, round(s_pagato - (versato_mov + compensato + versato_banca), 2));
   da_verificare := round(versato_mov + compensato + versato_banca, 2) > round(s_dovuto, 2) + 0.01;
   movimenti := righe || banca;
 else
   pagato := versato_mov + compensato;
   residuo := greatest(0, totale - pagato);
   da_verificare := (c.is_paid and pagato=0 and totale<>0 and not exists(select 1 from public.rate_fornitori r where r.company_cost_id=c.id and r.stato='stornata'))
     or pagato>totale or n_incerte > 0
     or exists(select 1 from public.scadenze where company_id=c.company_id and cost_id=c.id and paid_amount>pagato);
   movimenti := righe;
 end if;

 select coalesce(jsonb_agg(x order by x->>'data', x->>'id'), '[]'::jsonb) into movimenti from jsonb_array_elements(movimenti) x;

 return jsonb_build_object(
      'puo_registrare_pagamento', not public.utente_sola_lettura(c.company_id)
        and (coalesce(public.puo_vedere_costi(auth.uid(),c.company_id),false) or public.user_can_write_accountant_company(c.company_id))
        and private.puo_gestire_pagamenti_costi(c.company_id,true),
      'puo_togliere_pagamento', not public.utente_sola_lettura(c.company_id)
        and (coalesce(public.puo_vedere_costi(auth.uid(),c.company_id),false) or public.user_can_write_accountant_company(c.company_id))
        and private.puo_gestire_pagamenti_costi(c.company_id,false),
      'id',c.id,'company_id',c.company_id,'nome',c.name,'totale',totale,'pagato',pagato,'residuo',residuo,
   'da_verificare',da_verificare,'senza_prova',senza_prova,'movimenti',movimenti,'compensato',compensato,
   'segnata_non_registrata', case when n_fatture > 0 and n_incerte = 0 then coalesce(s_scoperto, 0) else 0 end,
   'rate_segnate_non_registrate', case when n_fatture > 0 and n_incerte = 0 then rate_scoperte else '[]'::jsonb end,
   'puo_compensare',
   c.supplier_id IS NOT NULL AND c.annullato_il IS NULL AND public.contabilita_puo_scrivere(c.company_id)
     AND EXISTS(SELECT 1 FROM public.companies co WHERE co.id=c.company_id AND co.contabilita_generale_attiva));
end $after$);
 execute d;
end $patch$;
do $patch$
declare d text;
begin
 if (select md5(prosrc) from pg_proc where oid=to_regprocedure(format('private.commercial_%s_rpc_%s(%s)','raw',to_regprocedure('public.fornitore_quote_per_scadenze(uuid)')::oid,'uuid')))='f8d965648a24a40369464416b11ee6b4' then return;end if;
 d:=pg_get_functiondef(to_regprocedure(format('private.commercial_%s_rpc_%s(%s)','raw',to_regprocedure('public.fornitore_quote_per_scadenze(uuid)')::oid,'uuid')));
 d:=replace(d,$before$
  with quote as materialized (
    select coalesce(r.company_cost_id,f.company_cost_id) costo,b.rata_fornitore_id rata,
      f.id fattura,f.totale_documento lordo,sum(b.matched_amount) versato
  from public.bank_reconciliations b
  left join public.rate_fornitori r on r.id=b.rata_fornitore_id and r.company_id=p_company
  left join public.fatture_ricevute f on f.id=b.fattura_ricevuta_id and f.company_id=p_company
  where b.company_id=p_company and b.unmatched_at is null and b.payment_source->>'tipo'='quota_fornitore'
    and coalesce(r.company_cost_id,f.company_cost_id) is not null
    and (public.ai_is_service_role() or (
      public.puo_vedere_scadenze(p_company)
      and (
        public.user_can_read_accountant_company(p_company)
        or public.has_role(auth.uid(),'super_admin'::public.app_role)
        or p_company=any(public.aziende_con_permesso('can_view_costs')||public.aziende_con_permesso('can_manage_purchasing'))
        or (p_company=public.get_user_company_id(auth.uid()) and (
          public.has_role(auth.uid(),'company_admin'::public.app_role)
          or public.has_permission(auth.uid(),'can_view_forecast')
        ))
      )
    ))
    group by 1,2,3,4
  )
  select q.costo,q.rata,sum(q.versato),coalesce(sum(s.dovuto-q.lordo),0)
  from quote q left join lateral (
    select v.dovuto from private.fatture_ricevute_calcola_saldi(p_company,null,q.fattura) v
    where q.rata is null and q.fattura is not null
  ) s on true
  group by 1,2
$before$,$after$
  with quote as materialized (
    select coalesce(r.company_cost_id,f.company_cost_id) costo,b.rata_fornitore_id rata,
      f.id fattura,f.totale_documento lordo,sum(b.matched_amount) versato
  from public.bank_reconciliations b
  left join public.rate_fornitori r on r.id=b.rata_fornitore_id and r.company_id=p_company
  left join public.fatture_ricevute f on f.id=b.fattura_ricevuta_id and f.company_id=p_company
  where b.company_id=p_company and b.unmatched_at is null and b.payment_source->>'tipo'='quota_fornitore'
    and coalesce(r.company_cost_id,f.company_cost_id) is not null
    and (public.ai_is_service_role() or (
      public.puo_vedere_scadenze(p_company)
      and (
        public.user_can_read_accountant_company(p_company)
        or public.has_role(auth.uid(),'super_admin'::public.app_role)
        or p_company=any(public.aziende_con_permesso('can_view_costs')||public.aziende_con_permesso('can_manage_purchasing'))
        or (p_company=public.get_user_company_id(auth.uid()) and (
          public.has_role(auth.uid(),'company_admin'::public.app_role)
          or public.has_permission(auth.uid(),'can_view_forecast')
        ))
      )
    ))
    group by 1,2,3,4
  )
  select q.costo,q.rata,sum(q.versato),coalesce(sum(s.dovuto-q.lordo),0)
  from quote q left join lateral (
    select v.dovuto from private.fatture_ricevute_netto_originario(p_company,null,q.fattura) v
    where q.rata is null and q.fattura is not null
  ) s on true
  group by 1,2
$after$);
 execute d;
end $patch$;
do $patch$
declare d text;
begin
 if (select md5(prosrc) from pg_proc where oid=to_regprocedure(format('private.commercial_%s_rpc_%s(%s)','rls',to_regprocedure('public.fornitore_quote_per_scadenze(uuid)')::oid,'uuid')))='f8d965648a24a40369464416b11ee6b4' then return;end if;
 d:=pg_get_functiondef(to_regprocedure(format('private.commercial_%s_rpc_%s(%s)','rls',to_regprocedure('public.fornitore_quote_per_scadenze(uuid)')::oid,'uuid')));
 d:=replace(d,$before$
  with quote as materialized (
    select coalesce(r.company_cost_id,f.company_cost_id) costo,b.rata_fornitore_id rata,
      f.id fattura,f.totale_documento lordo,sum(b.matched_amount) versato
  from public.bank_reconciliations b
  left join public.rate_fornitori r on r.id=b.rata_fornitore_id and r.company_id=p_company
  left join public.fatture_ricevute f on f.id=b.fattura_ricevuta_id and f.company_id=p_company
  where b.company_id=p_company and b.unmatched_at is null and b.payment_source->>'tipo'='quota_fornitore'
    and coalesce(r.company_cost_id,f.company_cost_id) is not null
    and (public.ai_is_service_role() or (
      public.puo_vedere_scadenze(p_company)
      and (
        public.user_can_read_accountant_company(p_company)
        or public.has_role(auth.uid(),'super_admin'::public.app_role)
        or p_company=any(public.aziende_con_permesso('can_view_costs')||public.aziende_con_permesso('can_manage_purchasing'))
        or (p_company=public.get_user_company_id(auth.uid()) and (
          public.has_role(auth.uid(),'company_admin'::public.app_role)
          or public.has_permission(auth.uid(),'can_view_forecast')
        ))
      )
    ))
    group by 1,2,3,4
  )
  select q.costo,q.rata,sum(q.versato),coalesce(sum(s.dovuto-q.lordo),0)
  from quote q left join lateral (
    select v.dovuto from private.fatture_ricevute_calcola_saldi(p_company,null,q.fattura) v
    where q.rata is null and q.fattura is not null
  ) s on true
  group by 1,2
$before$,$after$
  with quote as materialized (
    select coalesce(r.company_cost_id,f.company_cost_id) costo,b.rata_fornitore_id rata,
      f.id fattura,f.totale_documento lordo,sum(b.matched_amount) versato
  from public.bank_reconciliations b
  left join public.rate_fornitori r on r.id=b.rata_fornitore_id and r.company_id=p_company
  left join public.fatture_ricevute f on f.id=b.fattura_ricevuta_id and f.company_id=p_company
  where b.company_id=p_company and b.unmatched_at is null and b.payment_source->>'tipo'='quota_fornitore'
    and coalesce(r.company_cost_id,f.company_cost_id) is not null
    and (public.ai_is_service_role() or (
      public.puo_vedere_scadenze(p_company)
      and (
        public.user_can_read_accountant_company(p_company)
        or public.has_role(auth.uid(),'super_admin'::public.app_role)
        or p_company=any(public.aziende_con_permesso('can_view_costs')||public.aziende_con_permesso('can_manage_purchasing'))
        or (p_company=public.get_user_company_id(auth.uid()) and (
          public.has_role(auth.uid(),'company_admin'::public.app_role)
          or public.has_permission(auth.uid(),'can_view_forecast')
        ))
      )
    ))
    group by 1,2,3,4
  )
  select q.costo,q.rata,sum(q.versato),coalesce(sum(s.dovuto-q.lordo),0)
  from quote q left join lateral (
    select v.dovuto from private.fatture_ricevute_netto_originario(p_company,null,q.fattura) v
    where q.rata is null and q.fattura is not null
  ) s on true
  group by 1,2
$after$);
 execute d;
end $patch$;
notify pgrst,'reload schema';
commit;
