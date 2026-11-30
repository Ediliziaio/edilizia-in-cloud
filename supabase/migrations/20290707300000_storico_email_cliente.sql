-- Lo storico delle email mandate a un cliente, nella sua scheda (30/11/2026).
--
-- Il titolare: «se vado nella pagina del cliente o committente devo vedere anche lo
-- storico delle mail inviate». La scheda Email del cliente mostra le conversazioni della
-- casella (v_my_email_inbox), ma le fatture e i documenti partono dal canale
-- transazionale e finiscono in email_delivery_log, che l'azienda non può leggere.
--
-- Qui una funzione definer li restituisce per indirizzo, con il documento a cui si
-- riferiscono, per chi ha «Fatturazione» sulla propria azienda.

set local lock_timeout = '3s';
set local statement_timeout = '60s';

create or replace function public.cliente_email_storico(p_email text, p_limite integer default 50)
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
  documento     text
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_azienda uuid := (select public.get_my_company_id());
  v_email   text := lower(btrim(coalesce(p_email, '')));
begin
  if v_email = '' or not public.puo_vedere_invii_documenti(v_azienda) then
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
           d.id,
           case when d.id is not null then concat_ws(' ', initcap(replace(d.tipo, '_', ' ')), d.numero) else null end
      from public.email_delivery_log l
      left join public.documenti_fiscali d
        on d.id = nullif(l.metadata->>'documento_id', '')::uuid
     where l.company_id = v_azienda
       and lower(l.recipient) = v_email
     order by l.sent_at desc
     limit greatest(1, least(coalesce(p_limite, 50), 200));
end;
$$;

comment on function public.cliente_email_storico(text, integer) is
  'Le email partite dall''azienda verso un indirizzo (documenti compresi), per la scheda del cliente.';

revoke all on function public.cliente_email_storico(text, integer) from public, anon;
grant execute on function public.cliente_email_storico(text, integer) to authenticated, service_role;

-- Si cerca per destinatario dentro l'azienda: senza indice ogni scheda cliente
-- scorrerebbe tutto il registro delle email.
create index if not exists email_delivery_log_azienda_destinatario_idx
  on public.email_delivery_log (company_id, lower(recipient), sent_at desc);
