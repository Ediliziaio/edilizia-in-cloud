-- Firma del SAL dal link pubblico: l'impresa lo viene a sapere.
--
-- La pagina /firma-sal/:token, dopo la firma, dice al committente «L'impresa
-- riceverà conferma». Non era vero: sal_sign_with_token segna il token e porta
-- il SAL a «firmato», ma nessuno veniva avvisato.
--
-- Perché non un trigger sulla firma: la firma gira da visitatore anonimo, e la
-- guardia a_commercial_scope_guard su notifications rifiuta ogni riga scritta
-- senza un utente («Commercial scope denied», visto in transazione annullata
-- l'08/12/2026). Da dentro una funzione definer il ruolo non si cambia, e
-- allentare la guardia sarebbe una scelta più larga di questa. Quindi la firma
-- segna solo il token; l'avviso lo scrive un job pg_cron di puro SQL (gira come
-- sistema: commercial_system_writer() lo riconosce), ogni minuto. Niente pg_net:
-- non entra nella coda delle edge function.
--
-- Destinatari, una riga per persona, solo campanella (nessuna email):
--   - chi ha creato il SAL, se non è bloccato e sta ancora nell'azienda;
--   - il responsabile della commessa o, in mancanza, gli amministratori
--     (campo_destinatari_ufficio, la stessa regola degli avvisi di cantiere).
-- avvisato_at garantisce un avviso solo; i due giri sovrapposti non si pestano
-- (FOR UPDATE SKIP LOCKED). Le firme più vecchie di 30 giorni non si avvisano:
-- all'applicazione non ce n'è nessuna.

set local lock_timeout = '3s';

alter table public.sal_signature_tokens
  add column if not exists avvisato_at timestamptz;

create or replace function private.sal_firme_avvisa_impresa()
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tok record;
  v_n int := 0;
  v_righe int;
begin
  for v_tok in
    select t.id, t.signed_by_name,
           s.id as sal_id, s.company_id, s.order_id, s.numero_sal, s.created_by,
           coalesce(o.order_code, o.client_name) as commessa
      from public.sal_signature_tokens t
      join public.sal_records s on s.id = t.sal_id
      left join public.orders o on o.id = s.order_id
     where t.signed_at is not null
       and t.avvisato_at is null
       and t.signed_at > now() - interval '30 days'
     order by t.signed_at
     limit 50
       for update of t skip locked
  loop
    insert into public.notifications
      (company_id, user_id, type, title, body, entity_type, entity_id, action_url)
    select v_tok.company_id, d.user_id, 'sal_firmato',
           'SAL n. ' || coalesce(v_tok.numero_sal::text, '') || ' firmato dal committente',
           'Firmato da ' || coalesce(v_tok.signed_by_name, 'committente')
             || coalesce(' — ' || v_tok.commessa, ''),
           'sal', v_tok.sal_id,
           case when v_tok.order_id is not null
                then '/azienda/commesse/' || v_tok.order_id end
      from (
        select p.id as user_id
          from public.profiles p
         where p.id = v_tok.created_by
           and p.company_id = v_tok.company_id
           and not coalesce(p.is_blocked, false)
        union
        select u
          from public.campo_destinatari_ufficio(v_tok.company_id, v_tok.order_id, null) u
         where v_tok.order_id is not null
      ) d
     where d.user_id is not null;
    get diagnostics v_righe = row_count;
    v_n := v_n + v_righe;

    update public.sal_signature_tokens set avvisato_at = now() where id = v_tok.id;
  end loop;
  return v_n;
end $$;

revoke all on function private.sal_firme_avvisa_impresa() from public, anon, authenticated;
grant execute on function private.sal_firme_avvisa_impresa() to service_role;

-- La versione di prova a trigger, se mai creata, non deve restare.
drop trigger if exists trg_sal_firma_avvisa_impresa on public.sal_signature_tokens;
drop function if exists private.sal_firma_avvisa_impresa();

select cron.unschedule(jobid) from cron.job where jobname = 'sal-firme-avvisi';
select cron.schedule('sal-firme-avvisi', '* * * * *',
  'select private.sal_firme_avvisa_impresa()');
