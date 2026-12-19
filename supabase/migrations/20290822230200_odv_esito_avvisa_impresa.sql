-- Esito dell'ordine di variazione dal link pubblico: l'impresa lo viene a sapere.
--
-- La pagina /firma-odv/:token promette, dopo la firma, «L'impresa ha ricevuto la
-- tua firma» e, dopo il rifiuto, «L'impresa è stata avvisata». Non era vero in
-- nessuno dei due casi: odv_reject_with_token (anonimo) e variation_sign_verified
-- (dalla edge firma-odv-webhook) cambiano solo lo stato; in notifications non
-- c'è mai stata una riga che parli di varianti (verificato l'08/12/2026).
--
-- Stesso schema del SAL (20290822230100): un trigger non può scrivere in
-- notifications da anonimo (a_commercial_scope_guard), quindi un job pg_cron di
-- puro SQL raccoglie gli esiti nuovi ogni minuto. Solo gli esiti dati dal
-- committente col link: approvato con approval_channel = 'online', oppure
-- rifiutato col token e la data di risposta. Un'approvazione registrata a mano
-- (offline) la fa l'impresa stessa e non va annunciata.
--
-- Destinatari: chi ha creato l'OdV (se non bloccato e ancora nell'azienda) più
-- campo_destinatari_ufficio della commessa. Solo campanella. avvisato_at = un
-- avviso solo; esiti più vecchi di 30 giorni non si avvisano (all'applicazione
-- l'unico esito online, del 06/11/2026, è fuori finestra).

set local lock_timeout = '3s';

alter table public.ordini_variazione
  add column if not exists avvisato_at timestamptz;

create or replace function private.odv_esiti_avvisa_impresa()
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_odv record;
  v_n int := 0;
  v_righe int;
begin
  for v_odv in
    select v.id, v.company_id, v.order_id, v.numero_odv, v.titolo, v.status,
           v.firmato_da, v.created_by,
           coalesce(o.order_code, o.client_name) as commessa
      from public.ordini_variazione v
      left join public.orders o on o.id = v.order_id
     where v.avvisato_at is null
       and v.firmato_il is not null
       and v.firmato_il > now() - interval '30 days'
       and (   (v.status = 'approvato' and v.approval_channel = 'online')
            or (v.status = 'rifiutato' and v.firma_token is not null))
     order by v.firmato_il
     limit 50
       for update of v skip locked
  loop
    insert into public.notifications
      (company_id, user_id, type, title, body, entity_type, entity_id, action_url)
    select v_odv.company_id, d.user_id,
           case when v_odv.status = 'approvato' then 'odv_approvato' else 'odv_rifiutato' end,
           'Variante n. ' || coalesce(v_odv.numero_odv::text, '')
             || case when v_odv.status = 'approvato'
                     then ' approvata dal committente'
                     else ' rifiutata dal committente' end,
           coalesce(nullif(btrim(v_odv.titolo), '') || ' — ', '')
             || case when v_odv.status = 'approvato' then 'Firmata da ' else 'Risposta di ' end
             || coalesce(v_odv.firmato_da, 'committente')
             || coalesce(' — ' || v_odv.commessa, ''),
           'ordine_variazione', v_odv.id,
           case when v_odv.order_id is not null
                then '/azienda/commesse/' || v_odv.order_id end
      from (
        select p.id as user_id
          from public.profiles p
         where p.id = v_odv.created_by
           and p.company_id = v_odv.company_id
           and not coalesce(p.is_blocked, false)
        union
        select u
          from public.campo_destinatari_ufficio(v_odv.company_id, v_odv.order_id, null) u
         where v_odv.order_id is not null
      ) d
     where d.user_id is not null;
    get diagnostics v_righe = row_count;
    v_n := v_n + v_righe;

    update public.ordini_variazione set avvisato_at = now() where id = v_odv.id;
  end loop;
  return v_n;
end $$;

revoke all on function private.odv_esiti_avvisa_impresa() from public, anon, authenticated;
grant execute on function private.odv_esiti_avvisa_impresa() to service_role;

select cron.unschedule(jobid) from cron.job where jobname = 'odv-esiti-avvisi';
select cron.schedule('odv-esiti-avvisi', '* * * * *',
  'select private.odv_esiti_avvisa_impresa()');
