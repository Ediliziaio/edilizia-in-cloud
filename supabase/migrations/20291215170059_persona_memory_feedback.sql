-- Only the owner may rate their own assistant response, never edit its text or usage.
create or replace function public.rate_persona_memory(p_company uuid,p_message uuid,p_helpful boolean)
returns boolean language plpgsql security definer set search_path = '' as $$
declare actor uuid := auth.uid();
begin
  if actor is null or p_helpful is null or p_company is null then return false; end if;
  if not coalesce(public.silvio_context_actor_roles(p_company,actor) && array['company_admin','super_admin']::text[],false)
    then return false; end if;
  update public.ai_persona_messages as m
    set metadata=jsonb_set(m.metadata,'{memory_helpful}',to_jsonb(p_helpful))
    from public.ai_persona_sessions as s
    where m.id=p_message and m.session_id=s.id and s.company_id=p_company and s.user_id=actor
      and m.role='assistant' and m.metadata->>'persona_memory_count' in ('1','2','3','4','5')
      and coalesce(m.metadata->>'error','false')='false';
  return found;
end;
$$;
revoke all on function public.rate_persona_memory(uuid,uuid,boolean) from public,anon;
grant execute on function public.rate_persona_memory(uuid,uuid,boolean) to authenticated;
