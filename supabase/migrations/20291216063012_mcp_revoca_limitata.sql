-- Le interfacce amministrative scrivono soltanto la data di revoca.
-- Consenso, permessi e riattivazione passano dalle RPC che verificano il chiamante.
set local lock_timeout='3s';
revoke update on public.mcp_oauth_grants from authenticated;
grant update (revoked_at) on public.mcp_oauth_grants to authenticated;
create policy mcp_solo_revoca on public.mcp_oauth_grants as restrictive
  for update to authenticated using (revoked_at is null) with check (revoked_at is not null);
revoke execute on function public.mcp_oauth_upsert_grant(text,uuid,text,boolean,text) from public, anon;
grant execute on function public.mcp_oauth_upsert_grant(text,uuid,text,boolean,text) to authenticated;
