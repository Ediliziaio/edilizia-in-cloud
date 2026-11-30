-- Nello scadenzario: il cliente l'ha almeno aperta? (30/11/2026)
--
-- `email_delivery_log.opened_at` dice se chi ha ricevuto la fattura l'ha aperta. Accanto
-- alla scadenza cambia il sollecito: una cosa è «non ha pagato», un'altra è «non l'ha
-- nemmeno aperta». Qui una funzione definer dà, per un elenco di fatture, l'ultimo invio
-- e se è stato aperto — con lo stesso permesso delle altre funzioni dello storico.
--
-- Prende le fatture da tutte e due le strade: `invoices` (importate, metadata.invoice_id)
-- e `documenti_fiscali` (create qui, metadata.documento_id).

set local lock_timeout = '3s';
set local statement_timeout = '60s';

create or replace function public.fatture_email_ultimo_invio(p_fatture uuid[])
returns table (
  fattura_id   uuid,
  inviata_il   timestamptz,
  aperta_il    timestamptz,
  destinatario text,
  stato        text
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_azienda uuid := (select public.get_my_company_id());
begin
  if p_fatture is null or array_length(p_fatture, 1) is null then
    return;
  end if;
  if not public.puo_vedere_invii_documenti(v_azienda) then
    return;
  end if;

  return query
    select distinct on (x.fattura) x.fattura, x.sent_at, x.opened_at, x.recipient, x.status
      from (
        select nullif(l.metadata->>'invoice_id', '')::uuid as fattura,
               l.sent_at, l.opened_at, l.recipient, l.status
          from public.email_delivery_log l
         where l.company_id = v_azienda
           and l.metadata ? 'invoice_id'
           and nullif(l.metadata->>'invoice_id', '')::uuid = any (p_fatture)
        union all
        select nullif(l.metadata->>'documento_id', '')::uuid as fattura,
               l.sent_at, l.opened_at, l.recipient, l.status
          from public.email_delivery_log l
         where l.company_id = v_azienda
           and l.metadata ? 'documento_id'
           and nullif(l.metadata->>'documento_id', '')::uuid = any (p_fatture)
      ) x
     where x.fattura is not null
     order by x.fattura, x.sent_at desc;
end;
$$;

comment on function public.fatture_email_ultimo_invio(uuid[]) is
  'Per un elenco di fatture: l''ultimo invio al cliente e se è stato aperto. Serve il permesso Fatturazione.';

revoke all on function public.fatture_email_ultimo_invio(uuid[]) from public, anon;
grant execute on function public.fatture_email_ultimo_invio(uuid[]) to authenticated, service_role;
