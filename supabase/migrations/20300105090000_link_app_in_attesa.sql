-- Chi ha già un link d'accesso all'app non ancora aperto (22/12/2026), applicata lo stesso giorno: va prima del codice che la usa.
-- Preparare un link nuovo annulla quello di prima: su 158 link creati ne erano stati usati 3, perché ogni volta che
-- l'ufficio riapriva la finestra si annullavano quelli già mandati su WhatsApp. Così la finestra lo sa e non li rifà.
-- Restituisce solo chi e quando, mai il link. Solo a chi amministra l'azienda.
set local lock_timeout = '3s';

create or replace function public.link_app_in_attesa(p_company_id uuid) returns table(employee_id uuid, creato_il timestamptz)
language sql stable security definer set search_path = '' as $$
  select l.employee_id, max(l.created_at)
    from public.campo_link_accesso l
   where l.company_id = p_company_id and l.usato_il is null and l.revocato_il is null and l.scade_il > now()
     and (public.e_amministratore_di(p_company_id) or public.has_role(auth.uid(), 'super_admin'::public.app_role))
   group by l.employee_id
$$;
revoke all on function public.link_app_in_attesa(uuid) from public, anon;
grant execute on function public.link_app_in_attesa(uuid) to authenticated;
