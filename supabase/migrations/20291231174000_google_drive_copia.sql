-- Google Drive (22/12/2026): copia dei documenti delle commesse, in un verso solo, dal gestionale a Google.
--
-- Il gestionale vede e tocca soltanto le cartelle e i file che ha creato lui (permesso drive.file). Collega solo
-- l'amministratore: la copia contiene anche i documenti riservati. La sicurezza resta fuori finché non la si sceglie.
-- Le tabelle non si leggono dal browser: ci sono le chiavi di accesso a Google, cifrate.
set local lock_timeout = '3s';
set local statement_timeout = '60s';

create table if not exists public.google_drive_connessioni (
  company_id uuid primary key references public.companies(id) on delete cascade,
  collegato_da uuid,
  google_sub text,
  email text,
  accesso_cifrato text,
  rinnovo_cifrato text,
  accesso_scade timestamptz,
  stato text not null default 'collegato' check (stato in ('collegato','da_ricollegare','scollegato')),
  escluse text[] not null default array['sicurezza'],
  ultimo_giro timestamptz,
  ultima_copia_dati timestamptz,
  ultimo_errore text,
  occupato_fino timestamptz,
  fermo_fino timestamptz,
  creato_il timestamptz not null default now()
);
-- L'id su Google si prenota prima di creare: se il giro si interrompe, il successivo riprende lo stesso file.
create table if not exists public.google_drive_elementi (
  company_id uuid not null references public.companies(id) on delete cascade,
  chiave text not null,
  drive_id text not null,
  impronta text,
  tentativi integer not null default 0,
  errore text,
  riprova_dal timestamptz,
  copiato_il timestamptz,
  primary key (company_id, chiave)
);
alter table public.google_drive_connessioni enable row level security;
alter table public.google_drive_elementi enable row level security;
revoke all on public.google_drive_connessioni, public.google_drive_elementi from public, anon, authenticated;

-- Le stesse cartelle che si vedono in EiC Drive → Clienti, per un'azienda precisa e senza il tetto della pagina.
do $copia$
declare d text; n text;
begin
  d := pg_get_functiondef('public.drive_documenti_clienti()'::regprocedure);
  n := replace(d, 'FUNCTION public.drive_documenti_clienti()', 'FUNCTION private.drive_documenti_azienda(p_company uuid)');
  n := replace(n, 'public.get_effective_company_id()', 'p_company');
  n := regexp_replace(n, 'limit 5000;', ';');
  if strpos(n, 'drive_documenti_azienda(p_company uuid)') = 0 or strpos(n, 'o.company_id = p_company') = 0 or strpos(n, 'limit 5000') > 0
    or strpos(n, 'get_effective_company_id') > 0 then
    raise exception 'drive_documenti_clienti: forma diversa da quella attesa';
  end if;
  execute n;
end $copia$;
revoke all on function private.drive_documenti_azienda(uuid) from public, anon, authenticated;

create or replace function private.google_drive_documenti(p_company uuid)
returns table (chiave text, cliente_chiave text, cliente text, order_id uuid, commessa text, cartella text, nome text, bucket text, path text, byte bigint, mime text, impronta text)
language sql stable set search_path = '' as $$
  with d as (
    select x.*, case
      -- Un indirizzo completo dice da sé in quale archivio sta il file: i DDT vecchi non sono in quello dichiarato.
      when x.path ~ '^https?://' then coalesce(substring(x.path from '/object/(?:sign|public|authenticated)/([^/?]+)/'), x.bucket, 'order-attachments')
      when x.bucket is null and x.path like 'order-variation-documents/%' then 'order-variation-documents' else coalesce(x.bucket, 'order-attachments') end as b
    from private.drive_documenti_azienda(p_company) x where x.path is not null
  ), p as (
    select d.*, case
      when d.path ~ '^https?://' then split_part(split_part(d.path, '/' || d.b || '/', 2), '?', 1)
      when d.bucket is null and d.path like 'order-variation-documents/%' then substr(d.path, 27)
      else d.path end as percorso from d
  )
  select 'file:' || p.id, p.cliente_chiave, p.cliente, p.order_id, concat_ws(' · ', nullif(btrim(p.order_code), ''), left(p.commessa, 60)), p.cartella,
    -- Le foto e qualche documento non hanno l'estensione nel nome: senza, Windows non li apre.
    case when p.nome ~ '\.[A-Za-z0-9]{2,5}$' then p.nome else p.nome || coalesce(substring(p.percorso from '\.[A-Za-z0-9]{2,5}$'), '') end,
    p.b, p.percorso, coalesce((s.metadata->>'size')::bigint, 0), coalesce(s.metadata->>'mimetype', 'application/octet-stream'),
    md5(p.percorso || '|' || coalesce(s.updated_at, s.created_at)::text)
  from p join storage.objects s on s.bucket_id = p.b and s.name = p.percorso
  -- L'indirizzo dell'allegato è un testo che scrive il browser, e la copia legge con la chiave del server: un percorso
  -- che porta il codice di un'altra azienda, o di una sua commessa, non si copia.
  where not exists (
    select 1 from regexp_matches(p.percorso, '[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}', 'g') m
     where exists (select 1 from public.companies c where c.id = m[1]::uuid and c.id <> p_company)
        or exists (select 1 from public.orders o where o.id = m[1]::uuid and o.company_id <> p_company))
$$;
revoke all on function private.google_drive_documenti(uuid) from public, anon, authenticated;

create or replace function private.google_drive_admin(p_company uuid)
returns void language plpgsql stable set search_path = '' as $$
begin
  if p_company is null or p_company is distinct from public.get_effective_company_id() or public.mcp_e_admin_azienda(auth.uid(), p_company) is not true then
    raise insufficient_privilege using message = 'Google Drive lo può gestire solo l''amministratore dell''azienda';
  end if;
end $$;
revoke all on function private.google_drive_admin(uuid) from public, anon, authenticated;

create or replace function public.google_drive_stato(p_company uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare c public.google_drive_connessioni; v_attivo boolean; v_tot integer := 0; v_fatti integer := 0; v_errori integer := 0; v_radice text;
begin
  perform private.google_drive_admin(p_company);
  -- Spento finché l'indirizzo di ritorno non è registrato su Google: collegarsi prima darebbe solo un errore di Google.
  select coalesce(lower(btrim(s.value::text, '" ')) = 'true', false) into v_attivo from public.platform_settings s where s.key = 'google_drive_attivo';
  select * into c from public.google_drive_connessioni where company_id = p_company and stato <> 'scollegato';
  if c.company_id is null then return jsonb_build_object('disponibile', coalesce(v_attivo, false), 'collegato', false); end if;
  select count(*), count(*) filter (where e.impronta = d.impronta), count(*) filter (where e.impronta is distinct from d.impronta and e.errore is not null)
    into v_tot, v_fatti, v_errori
    from private.google_drive_documenti(p_company) d left join public.google_drive_elementi e on e.company_id = p_company and e.chiave = d.chiave
    where d.cartella <> all (c.escluse);
  select drive_id into v_radice from public.google_drive_elementi where company_id = p_company and chiave = 'cartella:radice' and impronta is not null;
  return jsonb_build_object('disponibile', coalesce(v_attivo, false), 'collegato', true, 'stato', c.stato, 'email', c.email, 'escluse', c.escluse, 'totale', v_tot, 'copiati', v_fatti,
    'con_errore', v_errori, 'ultimo_giro', c.ultimo_giro, 'ultima_copia_dati', c.ultima_copia_dati, 'errore', c.ultimo_errore, 'radice', v_radice);
end $$;

create or replace function public.google_drive_scegli(p_company uuid, p_escluse text[])
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.google_drive_admin(p_company);
  update public.google_drive_connessioni set ultimo_giro = null, escluse = coalesce(array(select distinct x from unnest(p_escluse) x
    where x in ('documenti_generali','preventivi_accettati','contratti_verbali','ddt','fatture_fornitori','subappalti','sicurezza','sal','foto_cantiere')), '{}')
  where company_id = p_company and stato <> 'scollegato';
end $$;

-- I file già copiati restano su Google: qui si butta solo la chiave di accesso.
create or replace function public.google_drive_scollega(p_company uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.google_drive_admin(p_company);
  update public.google_drive_connessioni set stato = 'scollegato', accesso_cifrato = null, rinnovo_cifrato = null, ultimo_errore = null where company_id = p_company;
end $$;

-- ── Solo per il server ─────────────────────────────────────────────────────

create or replace function public.google_drive_prendi(p_max integer)
returns setof public.google_drive_connessioni language sql security definer set search_path = '' as $$
  update public.google_drive_connessioni c set occupato_fino = now() + interval '4 minutes', ultimo_giro = now()
  where c.company_id in (select x.company_id from public.google_drive_connessioni x
    where x.stato = 'collegato' and x.rinnovo_cifrato is not null and (x.occupato_fino is null or x.occupato_fino < now()) and (x.fermo_fino is null or x.fermo_fino < now())
    order by x.ultimo_giro nulls first limit greatest(1, least(p_max, 10)) for update skip locked)
  returning c.*;
$$;

create or replace function public.google_drive_da_copiare(p_company uuid, p_max integer)
returns table (chiave text, cliente_chiave text, cliente text, order_id uuid, commessa text, cartella text, nome text, bucket text, path text, byte bigint, mime text, impronta text, drive_id text, gia_su_google boolean, tentativi integer)
language sql stable security definer set search_path = '' as $$
  select d.*, e.drive_id, e.copiato_il is not null, coalesce(e.tentativi, 0)
  from private.google_drive_documenti(p_company) d
  join public.google_drive_connessioni c on c.company_id = p_company and d.cartella <> all (c.escluse)
  left join public.google_drive_elementi e on e.company_id = p_company and e.chiave = d.chiave
  where e.impronta is distinct from d.impronta and (e.riprova_dal is null or e.riprova_dal < now())
  order by coalesce(e.tentativi, 0), d.cliente, d.order_id, d.cartella, d.chiave
  limit greatest(1, least(p_max, 200));
$$;

create or replace function private.csv_riga(variadic p text[]) returns text
language sql immutable set search_path = '' as $$
  -- Una cella che comincia con = + - @ in Excel diventa una formula: l'apice la lascia testo. I numeri negativi restano numeri.
  select string_agg('"' || replace(case when x ~ '^[=+@\t\r-]' and x !~ '^-?[0-9]+(,[0-9]+)?$' then '''' || x else coalesce(x, '') end, '"', '""') || '"', ';' order by i) from unnest(p) with ordinality u(x, i)
$$;
revoke all on function private.csv_riga(text[]) from public, anon, authenticated;

-- La copia settimanale dei dati: file che si aprono con Excel, uno per argomento.
create or replace function public.google_drive_dati(p_company uuid)
returns table (nome text, contenuto text) language sql stable security definer set search_path = '' as $$
  select 'Commesse.csv', private.csv_riga('Codice','Cliente','Descrizione','Indirizzo','Stato','Importo','Creata il') || E'\r\n' || coalesce(string_agg(private.csv_riga(
      o.order_code, coalesce(nullif(o.client_company, ''), o.client_name), coalesce(nullif(o.work_description, ''), o.description), coalesce(nullif(o.indirizzo_lavori, ''), o.work_address),
      s.name, replace(o.total_amount::text, '.', ','), to_char(o.created_at at time zone 'Europe/Rome', 'DD/MM/YYYY')), E'\r\n' order by o.created_at), '')
    from public.orders o left join public.order_statuses s on s.id = o.current_status_id where o.company_id = p_company and o.deleted_at is null
  union all
  select 'Clienti.csv', private.csv_riga('Nome','Azienda','Email','Telefono','Indirizzo','CAP','Città','Provincia','Codice fiscale','Partita IVA') || E'\r\n' || coalesce(string_agg(private.csv_riga(
      concat_ws(' ', p.first_name, p.last_name), p.business_name, p.email, p.phone, p.address, p.postal_code, p.city, p.province, p.fiscal_code, p.vat_number), E'\r\n' order by p.last_name, p.first_name), '')
    from public.profiles p where p.company_id = p_company and p.deleted_at is null and exists (select 1 from public.user_roles r where r.user_id = p.id and r.role::text = 'customer')
  union all
  select 'Preventivi.csv', private.csv_riga('Numero','Cliente','Stato','Totale','Creato il') || E'\r\n' || coalesce(string_agg(private.csv_riga(
      q.quote_number, coalesce(nullif(q.client_company, ''), q.client_name), q.status::text, replace(q.total::text, '.', ','), to_char(q.created_at at time zone 'Europe/Rome', 'DD/MM/YYYY')), E'\r\n' order by q.created_at), '')
    from public.quotes q where q.company_id = p_company and q.deleted_at is null
  union all
  select 'Fatture emesse.csv', private.csv_riga('Numero','Data','Cliente','Imponibile','IVA','Da incassare') || E'\r\n' || coalesce(string_agg(private.csv_riga(
      f.numero, to_char(f.data, 'DD/MM/YYYY'), f.controparte, replace((f.imponibile * f.segno)::text, '.', ','), replace((f.iva * f.segno)::text, '.', ','), replace(f.residuo::text, '.', ',')), E'\r\n' order by f.data, f.numero), '')
    from public.v_cg_fatture_emesse f where f.company_id = p_company
  union all
  select 'Fatture ricevute.csv', private.csv_riga('Numero','Data','Fornitore','Imponibile','IVA','Totale') || E'\r\n' || coalesce(string_agg(private.csv_riga(
      f.numero_fattura, to_char(f.data_fattura, 'DD/MM/YYYY'), f.cedente_ragione_sociale, replace(f.imponibile_totale::text, '.', ','), replace(f.iva_totale::text, '.', ','), replace(f.totale_documento::text, '.', ',')), E'\r\n' order by f.data_fattura, f.numero_fattura), '')
    from public.fatture_ricevute f where f.company_id = p_company
$$;

revoke all on function public.google_drive_stato(uuid), public.google_drive_scegli(uuid, text[]), public.google_drive_scollega(uuid),
  public.google_drive_prendi(integer), public.google_drive_da_copiare(uuid, integer), public.google_drive_dati(uuid) from public, anon, authenticated;
grant execute on function public.google_drive_stato(uuid), public.google_drive_scegli(uuid, text[]), public.google_drive_scollega(uuid) to authenticated;
grant execute on function public.google_drive_prendi(integer), public.google_drive_da_copiare(uuid, integer), public.google_drive_dati(uuid) to service_role;

do $patch$
declare d text;
begin
  d := pg_get_functiondef('public.admin_backup_esclusioni()'::regprocedure);
  if strpos(d, 'google_drive_connessioni') = 0 then
    if strpos(d, ') AS v(tabella, motivo)') = 0 then raise exception 'admin_backup_esclusioni: elenco diverso da quello atteso'; end if;
    execute replace(d, ') AS v(tabella, motivo)', E',\n    (''google_drive_connessioni'', ''credenziale: si ricollega''),\n    (''google_drive_elementi'', ''collegamento: si rifà'')\n  ) AS v(tabella, motivo)');
  end if;
end $patch$;
