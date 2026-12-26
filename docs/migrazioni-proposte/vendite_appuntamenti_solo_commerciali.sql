-- PROPOSTA, NON APPLICATA. Negli appuntamenti dei venditori non contano più quelli di cantiere.
--
-- Oggi `vendite_appuntamenti` prende ogni appuntamento con un calendario: anche consegne, inizi lavori e collaudi.
-- Il report Venditori ne conta così più di «CRM e vendite», che li esclude già (`isSalesAppointment`).
-- Qui la stessa regola: fuori gli appuntamenti legati a una commessa e i tipi di cantiere o di assistenza.
-- Cambiano i numeri, anche passati, di chi usa questa funzione: classifica venditori, andamento, «Appuntamenti fatti».
-- Prima di applicarla: controllare che la definizione in produzione sia ancora quella da cui è stata copiata
-- (`pg_get_functiondef`), poi `apply_migration` e riallineamento della versione come da CLAUDE.md.

create or replace function public.vendite_appuntamenti(p_company uuid, p_da date, p_a date, p_venditore uuid default null)
returns table (
  id uuid, venditore uuid, contact_id uuid, opportunity_id uuid, data date,
  effettuato boolean, no_show boolean, senza_esito boolean, con_opportunita boolean, con_vendita boolean
)
language sql
stable
as $$
  select a.id,
         a.assigned_to,
         a.contact_id,
         a.opportunity_id,
         a.appointment_date,
         coalesce(a.status, '') in ('presentato', 'da_preventivare', 'preventivo_inviato', 'venduto',
                                    'perso', 'non_qualificato', 'completato'),
         coalesce(a.status = 'no_show', false),
         coalesce(a.status, 'confermato') = 'confermato'
           and a.appointment_date < (now() at time zone 'Europe/Rome')::date,
         -- L'opportunità è quella collegata, o una del contatto.
         a.opportunity_id is not null
           or exists (select 1 from public.marketing_opportunities o
                       where o.contact_id = a.contact_id and o.company_id = a.company_id
                         and o.deleted_at is null),
         exists (select 1 from public.marketing_opportunities o
                  where o.company_id = a.company_id and o.deleted_at is null and o.status = 'won'
                    and (o.id = a.opportunity_id or (a.opportunity_id is null and o.contact_id = a.contact_id)))
    from public.appointments a
   where a.company_id = p_company
     and a.calendar_id is not null
     and not coalesce(a.is_blocked_slot, false)
     and coalesce(a.status, '') not in ('annullato', 'riprogrammato')
     and a.appointment_date between p_da and p_a
     and (p_venditore is null or a.assigned_to = p_venditore)
     -- Solo appuntamenti di vendita: stessa regola di `isSalesAppointment` nell'app.
     and a.order_id is null
     and replace(lower(btrim(coalesce(a.appointment_type::text, ''))), '_', ' ') not in (
       'blocked', 'bloccato', 'inizio lavori', 'fine lavori', 'posa prova', 'consegna', 'collaudo',
       'verifica cantiere', 'assistenza', 'manutenzione', 'ispezione')
$$;

revoke all on function public.vendite_appuntamenti(uuid, date, date, uuid) from public, anon;
grant execute on function public.vendite_appuntamenti(uuid, date, date, uuid) to authenticated, service_role;
