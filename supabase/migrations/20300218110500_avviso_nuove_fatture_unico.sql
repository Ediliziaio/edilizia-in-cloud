-- «Nuova fattura ricevuta»: un avviso solo, che si aggiorna (01/01/2027).
--
-- Ogni fattura arrivata dallo SDI creava un avviso per ogni amministratore: nei giorni pieni una trentina a testa.
-- Adesso ognuno ha al massimo un avviso non letto, col numero di fatture arrivate da quando ha letto l'ultimo.
-- Con una fattura sola resta il testo di prima, e il collegamento apre proprio quella.
-- È lo stesso criterio di 20300217093000 (fatture da controllare). Gli avvisi già mandati non si toccano.
--
-- Sta nel database e non nelle due funzioni che ricevono le fatture perché ne possono arrivare due nello stesso
-- istante: il blocco per persona evita due avvisi e un numero sbagliato.

set local lock_timeout = '3s';

create or replace function public.avviso_fatture_ricevute(p_company uuid, p_fattura uuid, p_testo text, p_quante integer default 1)
returns void language plpgsql security definer set search_path to '' as $$
declare u uuid; v_id uuid; v_titolo text; v_quante integer;
begin
  for u in
    select p.id from public.profiles p
     where p.company_id = p_company and p.deleted_at is null
       and exists (select 1 from public.user_roles r where r.user_id = p.id and r.role = 'company_admin')
     order by p.id
  loop
    -- Chi ha spento «Fatture ricevute» non riceve niente.
    continue when not private.avviso_scelto(u, 'fatture', 'app');
    perform pg_advisory_xact_lock(hashtextextended('avviso_fatture_ricevute:' || u::text, 0));
    v_id := null; v_titolo := null;
    select n.id, n.title into v_id, v_titolo from public.notifications n
     where n.user_id = u and n.company_id = p_company and n.type = 'fattura_ricevuta' and n.entity_type = 'fatture_ricevute'
       and not n.is_read and not n.is_dismissed
     order by n.created_at desc limit 1;
    v_quante := greatest(coalesce(p_quante, 1), 1)
      + case when v_id is null then 0 else coalesce(substring(v_titolo from '^(\d+) nuove fatture')::integer, 1) end;

    if v_quante = 1 then
      insert into public.notifications(company_id, user_id, type, title, body, entity_type, entity_id, action_url)
      values (p_company, u, 'fattura_ricevuta', 'Nuova fattura ricevuta', p_testo, 'fatture_ricevute', p_fattura,
        '/azienda/documenti/fatture-ricevute?fattura=' || p_fattura);
    elsif v_id is null then
      insert into public.notifications(company_id, user_id, type, title, body, entity_type, entity_id, action_url)
      values (p_company, u, 'fattura_ricevuta', v_quante || ' nuove fatture ricevute', 'Ultima: ' || p_testo, 'fatture_ricevute', p_fattura,
        '/azienda/documenti/fatture-ricevute');
    else
      update public.notifications
         set title = v_quante || ' nuove fatture ricevute', body = 'Ultima: ' || p_testo, entity_id = p_fattura,
             action_url = '/azienda/documenti/fatture-ricevute', created_at = now()
       where id = v_id;
    end if;
  end loop;
end $$;
revoke all on function public.avviso_fatture_ricevute(uuid, uuid, text, integer) from public, anon, authenticated;
grant execute on function public.avviso_fatture_ricevute(uuid, uuid, text, integer) to service_role;
