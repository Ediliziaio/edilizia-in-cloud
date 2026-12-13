-- Keep the existing document ID and consumers; the registry retains originals.
alter table public.hr_documenti add column if not exists archiviato boolean not null default false;
alter table public.hr_documenti add column if not exists scadenza_tipo text check(scadenza_tipo in('data','da_verificare','non_prevista'));
alter table public.hr_documenti add column if not exists leggibilita_file text check(leggibilita_file in('leggibile','protetto','da_verificare'));
alter table public.hr_personale_registro alter column created_by drop not null;
grant select,insert on public.hr_personale_registro to service_role;
create index if not exists hr_registro_documenti_persona on public.hr_personale_registro(company_id,profilo_id,entita_id,revisione)where tipo='documento';

create or replace function public.hr_documento_originale_registro()returns trigger language plpgsql security invoker set search_path=public,pg_temp as $$
declare originale jsonb;
begin
 if new.tipo<>'documento' then return new;end if;
 -- A client cannot supply an invented historical original.
 new.dati:=new.dati-'originale';
 if new.revisione=1 then
  select to_jsonb(d)into originale from public.hr_documenti d where d.id=new.entita_id and d.company_id=new.company_id and d.hr_profilo_id=new.profilo_id;
  if originale is not null then new.dati:=new.dati||jsonb_build_object('originale',originale);end if;
 end if;
 return new;
end $$;
revoke all on function public.hr_documento_originale_registro()from public,anon,authenticated;
-- Runs after validation, but before the row is persisted.
drop trigger if exists zz_hr_registro_originale on public.hr_personale_registro;
create trigger zz_hr_registro_originale before insert on public.hr_personale_registro for each row execute function public.hr_documento_originale_registro();

create or replace function public.hr_documento_applica_versione()returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if new.tipo<>'documento' or pg_trigger_depth()>1 then return new;end if;
 if auth.uid()is not null and public.puo_modificare_persone(new.company_id)is distinct from true then raise exception 'Modifica documenti non consentita';end if;
 if not exists(select 1 from public.hr_profili p where p.id=new.profilo_id and p.company_id=new.company_id)then raise exception 'Persona non accessibile';end if;
 insert into public.hr_documenti(id,company_id,hr_profilo_id,categoria,titolo,ente,data_rilascio,data_scadenza,alert_giorni_prima,file_path,file_name,note,created_by,archiviato,scadenza_tipo,leggibilita_file)
 values(new.entita_id,new.company_id,new.profilo_id,new.dati->>'categoria',new.dati->>'titolo',new.dati->>'ente',(new.dati->>'data_rilascio')::date,(new.dati->>'data_scadenza')::date,coalesce((new.dati->>'alert_giorni_prima')::integer,30),new.dati->>'file_path',new.dati->>'file_name',new.dati->>'note',new.created_by,coalesce((new.dati->>'archiviato')::boolean,false),new.dati->>'scadenza_tipo',new.dati->>'leggibilita_file')
 on conflict(id)do update set categoria=excluded.categoria,titolo=excluded.titolo,ente=excluded.ente,data_rilascio=excluded.data_rilascio,data_scadenza=excluded.data_scadenza,alert_giorni_prima=excluded.alert_giorni_prima,file_path=excluded.file_path,file_name=excluded.file_name,note=excluded.note,archiviato=excluded.archiviato,scadenza_tipo=excluded.scadenza_tipo,leggibilita_file=excluded.leggibilita_file
 where hr_documenti.company_id=new.company_id and hr_documenti.hr_profilo_id=new.profilo_id;
 if not found then raise exception 'Documento non pertinente alla persona';end if;
 return new;
end $$;
revoke all on function public.hr_documento_applica_versione()from public,anon,authenticated;
drop trigger if exists hr_registro_applica_documento on public.hr_personale_registro;
create trigger hr_registro_applica_documento after insert on public.hr_personale_registro for each row execute function public.hr_documento_applica_versione();

-- Changes from older screens are retained too; physical deletion is replaced
-- by the reversible archive flow, preserving links to safety evidence.
create or replace function public.hr_documento_storicizza()returns trigger language plpgsql security invoker set search_path=public,pg_temp as $$
declare rev integer;dati jsonb;req uuid;
begin
 if pg_trigger_depth()>1 then return new;end if;
 if tg_op='DELETE' then raise exception 'Archivia il documento: originale e versioni vanno conservati';end if;
 perform pg_advisory_xact_lock(hashtextextended('hr-registro:'||new.company_id::text,0));
 select coalesce(max(revisione),0)into rev from public.hr_personale_registro where company_id=new.company_id and entita_id=new.id;
 dati:=to_jsonb(new);req:=gen_random_uuid();
 if tg_op='UPDATE'and rev=0 then dati:=dati||jsonb_build_object('originale',to_jsonb(old));end if;
 insert into public.hr_personale_registro(company_id,profilo_id,tipo,entita_id,revisione,dati,richiesta_id,created_by,comando)
 values(new.company_id,new.hr_profilo_id,'documento',new.id,rev+1,dati,req,auth.uid(),jsonb_build_object('origine','hr_documenti','azione',tg_op,'richiesta',req));
 return new;
end $$;
revoke all on function public.hr_documento_storicizza()from public,anon,authenticated;
drop trigger if exists hr_documenti_storico on public.hr_documenti;
create trigger hr_documenti_storico before insert or update or delete on public.hr_documenti for each row execute function public.hr_documento_storicizza();

-- Interactive legacy readers see current documents; the registry remains
-- available to authorized HR staff for history and restoration.
drop policy if exists hr_documenti_correnti_only on public.hr_documenti;
create policy hr_documenti_correnti_only on public.hr_documenti as restrictive for select to authenticated using(not archiviato);
create or replace view public.hr_documenti_correnti with(security_invoker=true)as select * from public.hr_documenti where not archiviato;
grant select on public.hr_documenti_correnti to authenticated,service_role;

-- Existing SECURITY DEFINER readers must apply the same archive filter.
-- Rewrite only read clauses, not inserts/updates or the history/sync functions.
do $$declare f record;definition text;updated text;begin
 for f in select p.oid from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public'and p.prokind='f'and p.proname in('pos_requisiti_addetti_verifica','programmazione_persone_extra','sicurezza_qualifica_fonte_autore','verifica_tesserino','sicurezza_qualifica_fonte','sicurezza_qualifiche_quadro')loop
  definition:=pg_get_functiondef(f.oid);
  updated:=regexp_replace(definition,'(from|join)([[:space:]]+)public\.hr_documenti\M','\1\2public.hr_documenti_correnti','gi');
  if updated<>definition then execute updated;end if;
 end loop;
 if exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public'and p.prokind='f'and p.proname not in('hr_documento_originale_registro','hr_documento_applica_versione','hr_documento_storicizza','hr_valida_registro_personale','hr_scrivi_registro_personale')and pg_get_functiondef(p.oid)~*'(from|join)[[:space:]]+(public[.])?hr_documenti\M')then raise exception 'Un lettore documenti deve essere verificato prima della migrazione';end if;
end $$;

-- Originals used by a recorded version cannot be removed through Storage APIs.
drop policy if exists hr_documenti_originali_conservati on storage.objects;
create policy hr_documenti_originali_conservati on storage.objects as restrictive for delete to authenticated using(
 bucket_id<>'hr-documenti' or not exists(select 1 from public.hr_personale_registro r where r.tipo='documento'and(r.dati->>'file_path'=name or r.dati->'originale'->>'file_path'=name))
);
update storage.buckets set allowed_mime_types=case when allowed_mime_types is null then null else array(select distinct unnest(allowed_mime_types||array['application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/vnd.ms-excel','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']))end where id='hr-documenti';

-- Read-only staff cannot mutate private HR files. Uploads use new names;
-- existing originals cannot be overwritten in place, even via direct APIs.
drop policy if exists hr_documenti_upload_permesso on storage.objects;
create policy hr_documenti_upload_permesso on storage.objects as restrictive for insert to authenticated with check(
 bucket_id<>'hr-documenti' or case when split_part(name,'/',1)~'^[0-9a-fA-F-]{36}$' then public.puo_modificare_persone(split_part(name,'/',1)::uuid)else false end
);
drop policy if exists hr_documenti_originali_non_sovrascrivibili on storage.objects;
create policy hr_documenti_originali_non_sovrascrivibili on storage.objects as restrictive for update to authenticated using(bucket_id<>'hr-documenti')with check(bucket_id<>'hr-documenti');
drop policy if exists hr_documenti_cancellazione_permesso on storage.objects;
create policy hr_documenti_cancellazione_permesso on storage.objects as restrictive for delete to authenticated using(
 bucket_id<>'hr-documenti' or(case when split_part(name,'/',1)~'^[0-9a-fA-F-]{36}$' then public.puo_modificare_persone(split_part(name,'/',1)::uuid)else false end
 and not exists(select 1 from public.hr_documenti d where d.file_path=name))
);
