-- Il vincolo e la coda accettano Proponi. Anche le due RPC di consenso devono accettarlo.
create or replace function public.mcp_oauth_upsert_grant(p_client_id text, p_company_id uuid, p_livello text default 'consulente', p_invii boolean default false, p_client_name text default null)
 returns uuid
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare v_actor uuid := auth.uid(); v_id uuid; v_invii boolean;
begin
  if v_actor is null then raise exception 'Non autenticato' using errcode = '42501'; end if;
  if p_client_id is null or btrim(p_client_id) = '' or p_company_id is null
    or p_livello not in ('consulente','proponi','operativo') or p_livello is null then
    raise exception 'Dati del consenso non validi';
  end if;
  v_invii := coalesce(p_invii, false) and p_livello in ('proponi','operativo') and public.mcp_e_admin_azienda(v_actor, p_company_id);
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('mcp-consent:' || v_actor::text || ':' || btrim(p_client_id), 0));
  insert into public.mcp_oauth_grants (client_id, client_name, user_id, company_id, livello, invii, revoked_at)
    values (btrim(p_client_id), nullif(btrim(p_client_name), ''), v_actor, p_company_id, p_livello, v_invii, null)
    on conflict (client_id, user_id, company_id) do update
      set livello = excluded.livello, invii = excluded.invii,
          client_name = coalesce(excluded.client_name, public.mcp_oauth_grants.client_name), revoked_at = null
    returning id into v_id;
  if not public.mcp_authorize_principal('oauth', v_id) then
    raise exception 'Non puoi collegare un assistente AI a questa azienda: chiedi all''amministratore di permetterlo ai dipendenti' using errcode = '42501';
  end if;
  update public.mcp_oauth_grants set revoked_at = now()
    where user_id = v_actor and client_id = btrim(p_client_id) and id <> v_id and revoked_at is null;
  return v_id;
end $function$;
create or replace function public.mcp_oauth_upsert_grant_piattaforma(
  p_client_id text,
  p_livello text default 'consulente',
  p_invii boolean default false,
  p_client_name text default null
) returns uuid
language plpgsql security definer set search_path to '' as $$
declare v_actor uuid := auth.uid(); v_id uuid;
begin
  if v_actor is null then raise exception 'Non autenticato' using errcode = '42501'; end if;
  if p_client_id is null or btrim(p_client_id) = '' or p_livello is null
    or p_livello not in ('consulente', 'proponi', 'operativo') then
    raise exception 'Dati del consenso non validi';
  end if;
  if not public.has_role(v_actor, 'super_admin'::public.app_role) then
    raise exception 'Solo il super admin può collegare un assistente all''area superadmin' using errcode = '42501';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('mcp-consent:' || v_actor::text || ':' || btrim(p_client_id), 0));

  update public.mcp_oauth_grants
     set livello = p_livello,
         invii = coalesce(p_invii, false) and p_livello in ('proponi','operativo'),
         client_name = coalesce(nullif(btrim(p_client_name), ''), client_name),
         revoked_at = null
   where client_id = btrim(p_client_id) and user_id = v_actor and ambito = 'piattaforma'
   returning id into v_id;
  if v_id is null then
    insert into public.mcp_oauth_grants (client_id, client_name, user_id, company_id, ambito, livello, invii,
                                         rate_limit_per_minute, rate_limit_per_day, sensitive_actions_per_day)
    values (btrim(p_client_id), nullif(btrim(p_client_name), ''), v_actor, null, 'piattaforma', p_livello,
            coalesce(p_invii, false) and p_livello in ('proponi','operativo'), 60, 3000, 30)
    returning id into v_id;
  end if;

  if not public.mcp_authorize_principal('oauth', v_id) then
    raise exception 'Account non autorizzato a collegare l''area superadmin' using errcode = '42501';
  end if;
  -- Un client, un consenso: quello nuovo sostituisce i precedenti (anche d'azienda).
  update public.mcp_oauth_grants set revoked_at = now()
   where user_id = v_actor and client_id = btrim(p_client_id) and id <> v_id and revoked_at is null;

  insert into public.admin_audit_log (user_id, action, target_type, target_id, details)
  values (v_actor, 'mcp_collegamento_piattaforma', 'mcp_oauth_grant', v_id::text,
          jsonb_build_object('client', coalesce(nullif(btrim(p_client_name), ''), btrim(p_client_id)),
                             'livello', p_livello, 'invii', coalesce(p_invii, false) and p_livello in ('proponi','operativo')));
  return v_id;
end $$;

revoke all on function public.mcp_oauth_upsert_grant_piattaforma(text, text, boolean, text) from public, anon;
grant execute on function public.mcp_oauth_upsert_grant_piattaforma(text, text, boolean, text) to authenticated;
