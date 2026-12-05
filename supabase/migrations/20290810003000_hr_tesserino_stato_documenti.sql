-- An unknown expiry or a booked visit is not a verified fitness judgment.
create or replace function public.verifica_tesserino(p_token uuid)
returns jsonb
language sql set timezone='Europe/Rome'
stable
security definer
set search_path = ''
as $$
  with persona as (
    select hp.id, hp.nome, hp.cognome, hp.mansione, hp.data_assunzione, hp.attivo, hp.data_cessazione,
           coalesce(nullif(hp.foto_url, ''), pr.avatar_url) as foto,
           c.id as azienda_id, coalesce(nullif(c.business_name, ''), c.name) as azienda, c.vat_number, c.deleted_at
      from public.tesserini_codici t
      join public.hr_profili hp on hp.id = t.hr_profilo_id
      join public.companies c on c.id = t.company_id
      left join public.profiles pr on pr.id = hp.user_id
     where t.token = p_token
  ),
  documenti as (
    select case
             when d.categoria = 'corso_sicurezza' then 'formazione'
             when d.categoria = 'idoneita' then 'idoneita'
             when d.categoria in ('documento_identita', 'permesso_soggiorno', 'unilav') then 'personali'
           end as gruppo,
           d.data_scadenza,d.scadenza_tipo,d.note,d.leggibilita_file,
           exists(select 1 from storage.objects o where o.bucket_id='hr-documenti' and o.name=d.file_path and d.file_path like p.azienda_id::text||'/'||p.id::text||'/%') as file_presente
      from public.hr_documenti_correnti d join persona p on d.hr_profilo_id = p.id and d.company_id=p.azienda_id
  ),
  controlli as (
    select g.gruppo,
           case
             when exists (select 1 from documenti d where d.gruppo = g.gruppo and d.file_presente and coalesce(d.leggibilita_file,'leggibile')='leggibile' and (d.data_scadenza >= current_date or (d.data_scadenza is null and d.scadenza_tipo='non_prevista'and nullif(btrim(d.note),'')is not null))) then 'ok'
             when exists (select 1 from documenti d where d.gruppo = g.gruppo and (not d.file_presente or d.data_scadenza is null or coalesce(d.leggibilita_file,'leggibile')<>'leggibile')) then 'da_verificare'
             when exists (select 1 from documenti d where d.gruppo = g.gruppo) then 'scaduto'
             else 'mancante'
           end as stato,
           (select max(d.data_scadenza) from documenti d where d.gruppo = g.gruppo) as scadenza
      from (values ('formazione'), ('idoneita'), ('personali')) g(gruppo)
  )
  select jsonb_build_object(
    'esito', case
      when not coalesce(p.attivo, false) or (p.data_cessazione is not null and p.data_cessazione <= current_date) or p.deleted_at is not null
        then 'non_valido'
      when exists (select 1 from controlli c where (c.gruppo in ('formazione', 'idoneita') and c.stato <> 'ok')
                                               or (c.gruppo = 'personali' and c.stato = 'scaduto'))
        then 'da_verificare'
      else 'valido'
    end,
    'nome', p.nome,
    'cognome', p.cognome,
    'foto', case when p.foto ~ '^https://' then p.foto end,
    'azienda', p.azienda,
    'partita_iva', p.vat_number,
    'mansione', p.mansione,
    'assunto_il', p.data_assunzione,
    'controlli', (select jsonb_agg(jsonb_build_object('voce', c.gruppo, 'stato', c.stato,
                    'scadenza', case when c.gruppo = 'personali' then null else c.scadenza end) order by c.gruppo) from controlli c),
    'verificato_il', now()
  )
  from persona p;
$$;
