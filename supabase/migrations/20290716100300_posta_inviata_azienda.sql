-- «Posta inviata»: tutto quello che l'azienda ha mandato ai clienti (30/11/2026).
--
-- La domanda del titolare, all'inizio di tutto, era questa: «c'è un modo per vedere le
-- fatture inviate tramite mail?». Finora la risposta era no. Lo storico si vede sulla
-- singola fattura, in colonna nell'elenco e nella scheda del cliente, ma mancava il
-- posto dove chiedere «tutto quello che abbiamo mandato questa settimana, e com'è
-- andata». Il dato c'è già in `email_delivery_log`, che però resta chiusa all'azienda:
-- qui una funzione definer la apre per i soli invii di documenti della propria azienda,
-- a chi ha «Fatturazione».
--
-- Il documento si ritrova da due parti, perché due sono le strade d'invio: i documenti
-- creati in EiC (`documenti_fiscali`, metadata.documento_id) e le fatture importate da
-- un altro gestionale (`invoices`, metadata.invoice_id).

set local lock_timeout = '3s';
set local statement_timeout = '60s';

create or replace function public.azienda_posta_inviata(
  p_da      date default null,
  p_a       date default null,
  p_esito   text default null,   -- 'inviata' | 'consegnata' | 'aperta' | 'respinta' | 'senza_allegato'
  p_cerca   text default null,   -- destinatario, oggetto o numero del documento
  p_limite  integer default 200
)
returns table (
  inviata_il    timestamptz,
  destinatario  text,
  oggetto       text,
  stato         text,
  consegnata_il timestamptz,
  aperta_il     timestamptz,
  errore        text,
  allegati      text[],
  documento_id  uuid,
  documento     text,
  tipo_invio    text
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_azienda uuid := (select public.get_my_company_id());
  v_cerca   text := nullif(btrim(coalesce(p_cerca, '')), '');
begin
  if not public.puo_vedere_invii_documenti(v_azienda) then
    return;
  end if;

  return query
    select l.sent_at,
           l.recipient,
           l.subject,
           l.status,
           l.delivered_at,
           l.opened_at,
           l.error_message,
           coalesce(
             (select array_agg(value::text order by ordinality)
                from jsonb_array_elements_text(coalesce(l.metadata->'allegati', '[]'::jsonb)) with ordinality),
             '{}'::text[]
           ),
           coalesce(d.id, i.id),
           coalesce(
             case when d.id is not null then concat_ws(' ', initcap(replace(d.tipo, '_', ' ')), d.numero) end,
             case when i.id is not null then concat_ws(' ', 'Fattura', i.invoice_number) end
           ),
           coalesce(a.descrizione, l.template_type)
      from public.email_delivery_log l
      join public.ops_email_allegato_atteso a on a.template_type = l.template_type
      left join public.documenti_fiscali d
        on d.id = nullif(l.metadata->>'documento_id', '')::uuid
      left join public.invoices i
        on i.id = nullif(l.metadata->>'invoice_id', '')::uuid
     where l.company_id = v_azienda
       and (p_da is null or l.sent_at >= p_da::timestamptz)
       and (p_a  is null or l.sent_at < (p_a + 1)::timestamptz)
       and (
         p_esito is null
         or (p_esito = 'inviata'        and l.status in ('sent', 'delivered', 'opened', 'clicked'))
         or (p_esito = 'consegnata'     and l.delivered_at is not null)
         or (p_esito = 'aperta'         and l.opened_at is not null)
         or (p_esito = 'respinta'       and (l.status in ('bounced', 'failed') or l.bounced_at is not null))
         or (p_esito = 'senza_allegato' and a.atteso and not (l.metadata ? 'allegati'))
       )
       and (
         v_cerca is null
         or l.recipient ilike '%' || v_cerca || '%'
         or l.subject   ilike '%' || v_cerca || '%'
         or d.numero    ilike '%' || v_cerca || '%'
         or i.invoice_number ilike '%' || v_cerca || '%'
       )
     order by l.sent_at desc
     limit greatest(1, least(coalesce(p_limite, 200), 1000));
end;
$$;

comment on function public.azienda_posta_inviata(date, date, text, text, integer) is
  'I documenti che l''azienda ha mandato per email, con esito e allegati. Serve il permesso Fatturazione.';

revoke all on function public.azienda_posta_inviata(date, date, text, text, integer) from public, anon;
grant execute on function public.azienda_posta_inviata(date, date, text, text, integer) to authenticated, service_role;

create index if not exists email_delivery_log_azienda_data_idx
  on public.email_delivery_log (company_id, sent_at desc);
