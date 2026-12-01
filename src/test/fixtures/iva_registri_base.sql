-- Base minima per provare `iva_riepilogo_registri` in PGlite.
--
-- Le fonti del riepilogo in produzione sono viste (`fatture_vendite_iva`,
-- `fatture_ricevute_periodo_iva`): qui sono tabelle con le stesse colonne, e
-- `data_detrazione` si scrive a mano invece di essere calcolata dalla regola
-- del 15 del mese successivo (è l'incarico L6, e tenerla fuori rende il
-- riepilogo provabile da solo). Tutto il resto — le funzioni di appoggio del
-- motore e la deduzione del codice — è il codice vero, copiato dal database.
create schema if not exists auth;
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role; end if;
end $$;

create function auth.uid() returns uuid language sql stable as
$$ select nullif(current_setting('test.user', true), '')::uuid $$;
create function public.contabilita_puo_leggere(p_company uuid) returns boolean language sql stable as
$$ select coalesce(current_setting('test.leggere', true), 'true') = 'true'
          and p_company::text = coalesce(current_setting('test.company', true), '') $$;
create function public.contabilita_puo_scrivere(p_company uuid) returns boolean language sql stable as
$$ select p_company::text = coalesce(current_setting('test.company', true), '') $$;
create function public.utente_bloccato() returns boolean language sql stable as $$ select false $$;

-- Copiate dal database, invariate.
CREATE FUNCTION public.iva_ha_riepilogo(p jsonb) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS
$$ select coalesce(jsonb_typeof(p) = 'array' and jsonb_array_length(p) > 0, false); $$;
CREATE FUNCTION public.iva_ricevuta_e_integrazione(p_tipo text) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS
$$ select upper(coalesce(p_tipo, '')) in ('TD16', 'TD17', 'TD18', 'TD19', 'SELF_INVOICE'); $$;
CREATE FUNCTION public.num_da_json(p_valore text) RETURNS numeric LANGUAGE sql IMMUTABLE AS
$$ SELECT CASE
     WHEN p_valore IS NULL THEN 0
     WHEN btrim(p_valore) ~ '^-?[0-9]+(\.[0-9]+)?$' THEN btrim(p_valore)::numeric
     ELSE 0
   END; $$;

create table public.companies (id uuid primary key);

create table public.fiscalita_impostazioni_iva (
  company_id uuid not null,
  anno integer not null,
  periodicita text,
  primary key (company_id, anno)
);

create table public.documenti_fiscali (
  id uuid primary key,
  company_id uuid not null,
  tipo text not null,
  stato text not null default 'emessa',
  numero text,
  data_emissione date,
  imponibile_totale numeric,
  iva_totale numeric,
  totale_documento numeric,
  riepilogo_iva jsonb,
  esigibilita_iva text,
  sdi_stato text,
  origine text default 'nativa',
  fattura_ricevuta_id uuid,
  deleted_at timestamptz
);
-- In produzione è una vista sui documenti di vendita.
create view public.fatture_vendite_iva as select * from public.documenti_fiscali;

create table public.fatture_ricevute (
  id uuid primary key,
  company_id uuid not null,
  stato text not null default 'contabilizzata',
  numero_fattura text,
  data_fattura date,
  tipo_documento text,
  cedente_piva text,
  imponibile_totale numeric,
  iva_totale numeric,
  totale_documento numeric,
  riepilogo_iva jsonb,
  integrazione boolean not null default false,
  aliquota_reverse_charge numeric,
  detraibilita_percentuale numeric,
  data_ricezione_sdi timestamptz,
  -- In produzione la calcola la vista: qui la si scrive, L6 non c'entra.
  data_detrazione date
);
create view public.fatture_ricevute_periodo_iva as select * from public.fatture_ricevute;
