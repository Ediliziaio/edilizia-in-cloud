-- Firme private: il nome dell'oggetto contiene ticket e rapportino.
-- Le firme storiche <ticket>-<rapportino>.png restano leggibili.
drop policy if exists firme_tecnici_select on storage.objects;
drop policy if exists firme_tecnici_insert on storage.objects;

drop policy if exists firme_tecnici_select_assistenza on storage.objects;
create policy firme_tecnici_select_assistenza on storage.objects for select to authenticated
using (
  bucket_id = 'firme-tecnici'
  and not (select public.utente_bloccato())
  and (select public.has_permission(auth.uid(), 'can_view_tickets'))
  and exists (
    select 1 from public.rapportini_intervento r
    join public.tickets t on t.id = r.ticket_id and t.company_id = r.company_id
    where r.company_id = (select public.get_my_company_id())
      and (storage.objects.name = r.ticket_id::text || '-' || r.id::text || '.png'
        or storage.objects.name like r.ticket_id::text || '-' || r.id::text || '-%.png')
  )
);

drop policy if exists firme_tecnici_insert_assistenza on storage.objects;
create policy firme_tecnici_insert_assistenza on storage.objects for insert to authenticated
with check (
  bucket_id = 'firme-tecnici'
  and not (select public.utente_bloccato())
  and (select public.has_permission(auth.uid(), 'can_edit_tickets'))
  and not public.utente_sola_lettura((select public.get_my_company_id()))
  and exists (
    select 1 from public.rapportini_intervento r
    join public.tickets t on t.id = r.ticket_id and t.company_id = r.company_id
    where r.company_id = (select public.get_my_company_id())
      and (storage.objects.name = r.ticket_id::text || '-' || r.id::text || '.png'
        or storage.objects.name like r.ticket_id::text || '-' || r.id::text || '-%.png')
  )
);
