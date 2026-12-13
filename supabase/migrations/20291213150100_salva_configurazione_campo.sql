-- Un singolo commit per regole, rapportino e verbale. Le RPC esistenti verificano i permessi.
create or replace function public.campo_configurazione_salva(p_company_id uuid, p_regole jsonb, p_modelli jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare m jsonb; regole jsonb; ids jsonb:='{}'; modello uuid;
begin
  if auth.uid() is null or p_company_id is null
     or public.user_can_access_company(p_company_id) is not true
     or public.has_permission_for_company(auth.uid(),'can_edit_settings_orders',p_company_id) is not true then
    raise exception 'Azienda non accessibile' using errcode='42501';
  end if;
  if jsonb_typeof(p_modelli) is distinct from 'array' or jsonb_array_length(p_modelli) not between 1 and 2 then
    raise exception 'Selezione dei modelli non valida' using errcode='22023';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('campo-config:'||p_company_id::text,0));
  if p_regole is not null then
    regole:=public.campo_regole_azienda_salva(p_company_id,p_regole->>'chiCompila',p_regole->>'oreDalle',
      (p_regole->>'avvisoScostamentoMinuti')::integer,(p_regole->>'giorniIndietro')::integer,
      coalesce(p_regole->>'cantieriNonAssegnati','solo_ufficio'),coalesce(p_regole->>'autoassegnazioneChi','capi'));
    if (regole->>'scelte_fatte')::boolean is not true then raise exception 'Regole non confermate'; end if;
  end if;
  for m in select value from jsonb_array_elements(p_modelli) order by value->>'tipo' loop
    if coalesce(m->>'tipo','') not in ('rapportino','verbale') or ids ? (m->>'tipo')
       or jsonb_typeof(m->'attivo') is distinct from 'boolean' then
      raise exception 'Modello mancante o ripetuto' using errcode='22023';
    end if;
    -- Non creare una seconda copia dopo una perdita della risposta di rete.
    if m->>'id' is null and exists(select from public.moduli_cantiere a where a.company_id=p_company_id
      and a.tipo=m->>'tipo' and a.deleted_at is null and a.nome=btrim(m->>'nome') and a.schema=m->'schema') then
      raise exception 'Questo modello è già presente. Ricarica i modelli prima di proseguire.' using errcode='22023';
    end if;
    modello:=public.moduli_cantiere_salva(p_company_id,(m->>'id')::uuid,m->>'tipo',m->>'nome',m->'schema',(m->>'attivo')::boolean,null);
    if modello is null then raise exception 'Modello non confermato'; end if;
    ids:=ids||jsonb_build_object(m->>'tipo',modello);
  end loop;
  return jsonb_build_object('modelli',ids,'regole',regole);
end $$;
revoke all on function public.campo_configurazione_salva(uuid,jsonb,jsonb) from public,anon;
grant execute on function public.campo_configurazione_salva(uuid,jsonb,jsonb) to authenticated;
