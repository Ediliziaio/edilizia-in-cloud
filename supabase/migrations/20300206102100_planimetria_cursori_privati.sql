-- Solo messaggi effimeri di editor autorizzati sulla stessa pianta.
do $$
begin
  if to_regclass('realtime.messages') is null then return; end if;
  drop policy if exists pianta_cursori_lettura on realtime.messages;
  drop policy if exists pianta_cursori_scrittura on realtime.messages;
  create policy pianta_cursori_lettura on realtime.messages for select to authenticated using (
    extension='broadcast' and exists (
      select 1 from public.planimetrie p
      where (select realtime.topic())='eic-pianta:'||p.id::text and p.company_id=(select public.get_my_company_id())
      and p.deleted_at is null and not public.utente_sola_lettura(p.company_id)
      and public.commercial_ancestor_access(p.company_id,to_jsonb(p),'edit')
    )
  );
  create policy pianta_cursori_scrittura on realtime.messages for insert to authenticated with check (
    extension='broadcast' and exists (
      select 1 from public.planimetrie p
      where (select realtime.topic())='eic-pianta:'||p.id::text and p.company_id=(select public.get_my_company_id())
      and p.deleted_at is null and not public.utente_sola_lettura(p.company_id)
      and public.commercial_ancestor_access(p.company_id,to_jsonb(p),'edit')
    )
  );
end;
$$;
