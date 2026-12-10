-- Lo storico delle email mandate ai clienti (30/11/2026).
--
-- Il titolare: «c'è un modo per vedere le fatture inviate tramite mail?». Finora no:
-- l'invio veniva registrato in email_delivery_log, che però l'azienda non può leggere
-- (la tabella è aperta solo al service role e al super admin), e sul documento non
-- restava alcun segno. Chi spediva una fattura non sapeva più se l'aveva spedita, a
-- chi, e se era arrivata.
--
-- Qui lo storico diventa leggibile a chi ha «Fatturazione», per i documenti della
-- propria azienda, senza aprire la tabella: tre funzioni definer che filtrano a monte.
--   - documento_email_storico(documento)        → gli invii di una fattura di EiC
--   - fattura_importata_email_storico(fattura)  → gli invii di una fattura importata
--   - documenti_email_ultimo_invio(documenti[]) → l'ultimo invio di un elenco, per la colonna
--
-- Le righe arrivano da email_delivery_log: lì ci sono destinatario, oggetto, stato,
-- consegna, apertura, errore e — da oggi — i nomi degli allegati (metadata.allegati).

set local lock_timeout = '3s';
set local statement_timeout = '60s';

-- Chi può vedere lo storico degli invii della propria azienda: chi vede la fatturazione.
create or replace function public.puo_vedere_invii_documenti(_company_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select _company_id is not null
     and _company_id = (select public.get_my_company_id())
     and not (select public.utente_e_cliente_esterno())
     and (
       (select public.has_role(auth.uid(), 'super_admin'::app_role))
       or _company_id in (select unnest(public.aziende_con_uno_dei_permessi(array['can_view_billing'])))
     );
$$;

comment on function public.puo_vedere_invii_documenti(uuid) is
  'Vero se chi chiama può leggere lo storico delle email di documenti della propria azienda (permesso Fatturazione).';

create or replace function public.documento_email_storico(p_documento uuid)
returns table (
  inviata_il     timestamptz,
  destinatario   text,
  oggetto        text,
  stato          text,
  consegnata_il  timestamptz,
  aperta_il      timestamptz,
  errore         text,
  allegati       text[]
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_azienda uuid;
begin
  select d.company_id into v_azienda from public.documenti_fiscali d where d.id = p_documento;
  if v_azienda is null or not public.puo_vedere_invii_documenti(v_azienda) then
    raise exception 'Documento non trovato' using errcode = '42501';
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
           )
      from public.email_delivery_log l
     where l.company_id = v_azienda
       and l.template_type = 'documento_send'
       and l.metadata->>'documento_id' = p_documento::text
     order by l.sent_at desc;
end;
$$;

create or replace function public.fattura_importata_email_storico(p_fattura uuid)
returns table (
  inviata_il     timestamptz,
  destinatario   text,
  oggetto        text,
  stato          text,
  consegnata_il  timestamptz,
  aperta_il      timestamptz,
  errore         text,
  allegati       text[]
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_azienda uuid;
begin
  select i.company_id into v_azienda from public.invoices i where i.id = p_fattura;
  if v_azienda is null or not public.puo_vedere_invii_documenti(v_azienda) then
    raise exception 'Fattura non trovata' using errcode = '42501';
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
           )
      from public.email_delivery_log l
     where l.company_id = v_azienda
       and l.template_type = 'invoice_send'
       and l.metadata->>'invoice_id' = p_fattura::text
     order by l.sent_at desc;
end;
$$;

-- Per la colonna «Inviata» negli elenchi: una sola andata per tutta la pagina.
create or replace function public.documenti_email_ultimo_invio(p_documenti uuid[])
returns table (
  documento_id uuid,
  inviata_il   timestamptz,
  destinatario text,
  stato        text,
  invii        integer
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_azienda uuid := (select public.get_my_company_id());
begin
  if p_documenti is null or array_length(p_documenti, 1) is null then
    return;
  end if;
  if not public.puo_vedere_invii_documenti(v_azienda) then
    return;
  end if;

  return query
    select distinct on (l.metadata->>'documento_id')
           (l.metadata->>'documento_id')::uuid,
           l.sent_at,
           l.recipient,
           l.status,
           (count(*) over (partition by l.metadata->>'documento_id'))::int
      from public.email_delivery_log l
     where l.company_id = v_azienda
       and l.template_type = 'documento_send'
       and l.metadata->>'documento_id' = any (select unnest(p_documenti)::text)
     order by l.metadata->>'documento_id', l.sent_at desc;
end;
$$;

revoke all on function public.puo_vedere_invii_documenti(uuid) from public, anon;
revoke all on function public.documento_email_storico(uuid) from public, anon;
revoke all on function public.fattura_importata_email_storico(uuid) from public, anon;
revoke all on function public.documenti_email_ultimo_invio(uuid[]) from public, anon;

grant execute on function public.puo_vedere_invii_documenti(uuid) to authenticated, service_role;
grant execute on function public.documento_email_storico(uuid) to authenticated, service_role;
grant execute on function public.fattura_importata_email_storico(uuid) to authenticated, service_role;
grant execute on function public.documenti_email_ultimo_invio(uuid[]) to authenticated, service_role;

-- Gli invii si cercano per documento: senza indice, ogni apertura di fattura
-- scorrerebbe tutto il registro delle email dell'azienda.
create index if not exists email_delivery_log_documento_idx
  on public.email_delivery_log ((metadata->>'documento_id'))
  where template_type = 'documento_send';

create index if not exists email_delivery_log_fattura_importata_idx
  on public.email_delivery_log ((metadata->>'invoice_id'))
  where template_type = 'invoice_send';
