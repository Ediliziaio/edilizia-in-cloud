-- I nomi commercial_*_rpc_<oid> dipendono dal database. Le migrazioni
-- successive devono aggiornare le implementazioni, preservando il dispatcher
-- e il confine fra il chiamante reale e il ramo storico autorizzato.
create function private.fattura_rpc_implementazioni(p_funzione regprocedure)
returns table(funzione regprocedure,ristretta boolean,guardia regprocedure)
language plpgsql security invoker set search_path='' as $$
declare
 originale record; oggetto record; implementazione text; definizione_originale text;
 definizione text; definizione_guardia text; suffissi text[];
 suffisso text; firma text; guard_oid oid; raw_oid oid; rls_oid oid;
begin
 select p.*,n.nspname,pg_get_userbyid(p.proowner) proprietario
 into originale from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where p.oid=p_funzione;
 if not found or originale.nspname<>'public' or originale.prokind<>'f'
    or originale.proname !~ '^[a-z_][a-z_0-9]*$'
    or originale.proprietario in ('anon','authenticated','service_role') then
  raise exception 'Ingresso RPC inatteso: %',p_funzione using errcode='55000';
 end if;
 -- Il percorso diretto serve anche ai cloni precedenti alla governance.
 -- Un ingresso registrato non può tornare implicitamente a SECURITY DEFINER.
 if to_regclass('private.commercial_rpc_versions') is not null then
  execute $q$select implementation,original_definition
    from private.commercial_rpc_versions
    where to_regprocedure(case when signature like 'public.%'
      then signature else 'public.'||signature end)=$1$q$
    into implementazione,definizione_originale using p_funzione;
 end if;
 if implementazione is null then
  if originale.prosecdef is not true then
   raise exception 'RPC non registrata e non diretta: %',p_funzione using errcode='55000';
  end if;
  return query select p_funzione,false,null::regprocedure;
  return;
 end if;
 if implementazione<>'conditional_invoker' or originale.prosecdef
    or position(format('FUNCTION public.%I(',originale.proname) in definizione_originale)=0 then
  raise exception 'Registro RPC incompatibile: %',p_funzione using errcode='55000';
 end if;
 definizione:=pg_get_functiondef(p_funzione);
 select array_agg(distinct m[1]) into suffissi
 from regexp_matches(definizione,'public\.commercial_guard_rpc_([0-9]+)\(','g') m;
 if cardinality(suffissi) is distinct from 1 then
  raise exception 'Delega RPC ambigua: %',p_funzione using errcode='55000';
 end if;
 suffisso:=suffissi[1];
 select array_agg(distinct m[1]) into suffissi
 from regexp_matches(definizione,'private\.commercial_rls_rpc_([0-9]+)\(','g') m;
 if cardinality(suffissi) is distinct from 1 or suffissi[1]<>suffisso
    or position('private.commercial_rpc_restricted(' in definizione)=0
    or position('current_user<>''authenticated''' in definizione)=0 then
  raise exception 'Confine RPC inatteso: %',p_funzione using errcode='55000';
 end if;
 firma:=oidvectortypes(originale.proargtypes);
 guard_oid:=to_regprocedure(format('%I.%I(%s)','public','commercial_guard_rpc_'||suffisso,firma));
 raw_oid:=to_regprocedure(format('%I.%I(%s)','private','commercial_raw_rpc_'||suffisso,firma));
 rls_oid:=to_regprocedure(format('%I.%I(%s)','private','commercial_rls_rpc_'||suffisso,firma));
 if guard_oid is null or raw_oid is null or rls_oid is null then
  raise exception 'Implementazione RPC mancante: %',p_funzione using errcode='55000';
 end if;
 definizione_guardia:=pg_get_functiondef(guard_oid);
 select array_agg(distinct m[1]) into suffissi
 from regexp_matches(definizione_guardia,'private\.commercial_raw_rpc_([0-9]+)\(','g') m;
 if cardinality(suffissi) is distinct from 1 or suffissi[1]<>suffisso
    or position('private.commercial_rpc_assert_legacy(' in definizione_guardia)=0 then
  raise exception 'Guardia RPC incompatibile: %',p_funzione using errcode='55000';
 end if;
 for oggetto in select p.* from pg_proc p where p.oid in (guard_oid,raw_oid,rls_oid) loop
  if oggetto.proowner<>originale.proowner or oggetto.proargtypes<>originale.proargtypes
     or oggetto.prorettype<>originale.prorettype or oggetto.proretset<>originale.proretset
     or oggetto.proargmodes is distinct from originale.proargmodes
     or oggetto.proallargtypes is distinct from originale.proallargtypes
     or oggetto.proargnames is distinct from originale.proargnames
     or oggetto.prosecdef<>(oggetto.oid<>rls_oid) then
   raise exception 'Firma o privilegi RPC incompatibili: %',oggetto.oid::regprocedure using errcode='55000';
  end if;
 end loop;
 if has_function_privilege('anon',raw_oid,'EXECUTE')
    or has_function_privilege('authenticated',raw_oid,'EXECUTE')
    or has_function_privilege('service_role',raw_oid,'EXECUTE') then
  raise exception 'Implementazione privata RPC esposta: %',raw_oid::regprocedure using errcode='55000';
 end if;
 return query select raw_oid::regprocedure,false,guard_oid::regprocedure
 union all select rls_oid::regprocedure,true,guard_oid::regprocedure;
end$$;
revoke all on function private.fattura_rpc_implementazioni(regprocedure) from public,anon,authenticated,service_role;

-- Anche una funzione SECURITY DEFINER già autorizzata dal modulo deve
-- rispettare lo scope economico della riga commerciale e dei suoi antenati.
create function private.fattura_riga_commerciale_visibile(p_company uuid,p_riga jsonb)
returns boolean language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null then return true;end if;
 if to_regprocedure('private.commercial_ancestor_allowed(uuid,uuid,jsonb,text,integer,text[])') is null then
  if to_regclass('private.commercial_rpc_versions') is not null then
   raise exception 'Controllo di accesso commerciale non disponibile' using errcode='42501';
  end if;
  return true;
 end if;
 return coalesce(private.commercial_ancestor_allowed(auth.uid(),p_company,p_riga,'view'),false)
    and coalesce(private.commercial_ancestor_allowed(auth.uid(),p_company,p_riga,'view_values'),false);
end$$;
revoke all on function private.fattura_riga_commerciale_visibile(uuid,jsonb) from public,anon,authenticated,service_role;

-- Le policy orders applicano sia la regola diretta sia quella degli
-- antenati: in caso di scope discordante nessuna delle due può prevalere.
create function private.fattura_commessa_commerciale_visibile(p_company uuid,p_ordine uuid)
returns boolean language plpgsql stable security definer set search_path='' as $$
declare riga jsonb;
begin
 select to_jsonb(o) into riga from public.orders o
 where o.id=p_ordine and o.company_id=p_company and o.deleted_at is null;
 if riga is null then return false;end if;
 if private.fattura_riga_commerciale_visibile(p_company,riga) is not true then return false;end if;
 if to_regprocedure('public.commercial_row_access(uuid,jsonb,text)') is null then
  if to_regclass('private.commercial_rpc_versions') is not null then
   raise exception 'Controllo di accesso commerciale non disponibile' using errcode='42501';
  end if;
  return true;
 end if;
 return public.commercial_row_access(p_company,riga,'view') is true
    and public.commercial_row_access(p_company,riga,'view_values') is true;
end$$;
revoke all on function private.fattura_commessa_commerciale_visibile(uuid,uuid) from public,anon,authenticated,service_role;
