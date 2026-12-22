-- Verifica: struttura congelata alla chiusura del mese e storico delle retribuzioni
-- (migrazioni 20291230090500 e 20291230090600). Solo per un database di prova con la commessa CE33 e gli
-- utenti ce22-admin (amministratore dell'azienda) e ce22-other (amministratore di un'altra azienda).
-- Non lascia niente: finisce con rollback. Ogni «ok» è un controllo passato, un errore ferma tutto.
begin;
create function pg_temp.come(p_email text) returns void language plpgsql security definer as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', (select id from auth.users where email = p_email), 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', (select id::text from auth.users where email = p_email), true);
end $$;
create function pg_temp.vero(p_nome text, p_ok boolean) returns text language plpgsql as $$
begin if p_ok is not true then raise exception 'NON PASSA: %', p_nome; end if; return 'ok  ' || p_nome; end $$;
create function pg_temp.rifiuta(p_nome text, p_sql text, p_atteso text) returns text language plpgsql as $$
begin
  begin execute p_sql; exception when others then
    if sqlerrm ilike '%' || p_atteso || '%' then return 'ok  ' || p_nome; end if;
    raise exception 'NON PASSA: % · errore inatteso: %', p_nome, sqlerrm; end;
  raise exception 'NON PASSA: % · accettato', p_nome;
end $$;
-- Come la costruisce il browser per CE33: un cantiere solo, cinque spese, tutto il mese.
create function pg_temp.foto(p_mese date) returns jsonb language sql security definer as $$
  select jsonb_build_object('mese', to_char(p_mese, 'YYYY-MM'), 'origine', sum(amount) * 100, 'attribuito', sum(amount) * 100, 'azienda', 0, 'giorni_scoperti', 0,
    'commesse', jsonb_build_array(jsonb_build_object('order_id', 'd2330000-0000-4000-a000-000000000033',
      'giorni', extract(day from p_mese + interval '1 month' - interval '1 day'), 'min', 1, 'max', 1, 'quota', sum(amount) * 100,
      'spese', jsonb_agg(jsonb_build_object('categoria', category, 'id', id, 'nome', name, 'quota', amount * 100)))))
  from public.company_costs where name like '% · CE33' and cost_type = 'fixed' and order_id is null $$;

select pg_temp.come('ce22-admin@example.invalid');
insert into public.f24_entries (company_id, anno, mese, tributo_code, tributo_descrizione, importo, note)
select 'd2000000-0000-4000-a000-000000000002', 2026, m, '1001', 'Prova', 10, 'prova di laboratorio' from generate_series(4, 6) m;
-- Una persona che vede i costi ma non il personale.
insert into auth.users (id, email, aud, role) values ('f0000000-0000-4000-a000-0000000000a1', 'ce22-costi@example.invalid', 'authenticated', 'authenticated');
insert into public.profiles (id, first_name, last_name, email, company_id) values ('f0000000-0000-4000-a000-0000000000a1', 'Prova', 'Costi', 'ce22-costi@example.invalid', 'd2000000-0000-4000-a000-000000000002')
  on conflict (id) do update set company_id = excluded.company_id;
insert into public.user_roles (user_id, role) values ('f0000000-0000-4000-a000-0000000000a1', 'company_staff') on conflict do nothing;
insert into public.staff_permissions (user_id, company_id) values ('f0000000-0000-4000-a000-0000000000a1', 'd2000000-0000-4000-a000-000000000002') on conflict do nothing;
update public.staff_permissions set can_view_costs = true, can_view_persone = false, can_view_employees = false where user_id = 'f0000000-0000-4000-a000-0000000000a1';

\echo == Chiusura e fotografia
set local role authenticated;
select pg_temp.vero('all''inizio nessun mese è fotografato', public.struttura_fotografie('d2000000-0000-4000-a000-000000000002') = '[]');
select pg_temp.rifiuta('una fotografia che non quadra annulla anche la chiusura', $$select public.struttura_chiudi_mese('d2000000-0000-4000-a000-000000000002','2026-04-01',0,'chiusura di prova', jsonb_set(pg_temp.foto('2026-04-01'),'{attribuito}','299999'))$$, 'quadra');
select pg_temp.rifiuta('una commessa di un''altra azienda è rifiutata', $$select public.struttura_chiudi_mese('d2000000-0000-4000-a000-000000000002','2026-04-01',0,'chiusura di prova', jsonb_set(pg_temp.foto('2026-04-01'),'{commesse,0,order_id}','"f0000000-0000-4000-a000-000000000001"'))$$, 'non è di questa azienda');
select pg_temp.rifiuta('uno stipendio con il nome è rifiutato', $$select public.struttura_chiudi_mese('d2000000-0000-4000-a000-000000000002','2026-04-01',0,'chiusura di prova', jsonb_set(jsonb_set(pg_temp.foto('2026-04-01'),'{commesse,0,spese,0,categoria}','"Personale di struttura"'),'{commesse,0,spese,0,id}','"aggregato"'))$$, 'non è valida');
select pg_temp.vero('dopo i rifiuti il mese è ancora aperto', not exists (select 1 from public.fiscalita_periodi where company_id = 'd2000000-0000-4000-a000-000000000002'));
select pg_temp.vero('chiude ' || m, (public.struttura_chiudi_mese('d2000000-0000-4000-a000-000000000002', m, 0, 'chiusura di prova', pg_temp.foto(m)) -> 'struttura' ->> 'id') is not null)
  from unnest(array['2026-04-01', '2026-05-01', '2026-06-01']::date[]) m;
select pg_temp.vero('tre mesi, 9.000 euro su CE33', (select sum((c ->> 'quota')::int) from jsonb_array_elements(public.struttura_fotografie('d2000000-0000-4000-a000-000000000002')) f, jsonb_array_elements(f -> 'commesse') c) = 900000);
select pg_temp.rifiuta('un mese già fotografato non si riscrive', $$select public.struttura_fotografa_mese('d2000000-0000-4000-a000-000000000002','2026-04-01',1,pg_temp.foto('2026-04-01'))$$, 'già congelata');
select pg_temp.rifiuta('scrittura diretta con returning vietata', $$insert into public.struttura_mesi_foto(company_id,mese,revisione,origine_cent,attribuito_cent,azienda_cent,giorni_scoperti,calcolata_da) values('d2000000-0000-4000-a000-000000000002','2026-03-01',1,0,0,0,0,auth.uid()) returning id$$, 'permission denied');
select pg_temp.rifiuta('modifica diretta vietata', $$update public.struttura_mesi_commesse set quota_cent = 0$$, 'permission denied');

\echo == La fotografia resiste a una commessa nuova e a una spesa cambiata
reset role;
create temp table prima on commit drop as select public.struttura_fotografie('d2000000-0000-4000-a000-000000000002') f;
grant select on prima to authenticated;
set local role authenticated;
insert into public.orders (company_id, customer_id, order_code, description, work_start_date, work_end_date)
select company_id, customer_id, 'PROVA-SOVR', 'Sovrapposta', '2026-04-01', '2026-06-30' from public.orders where id = 'd2330000-0000-4000-a000-000000000033' returning 'ok  commessa sovrapposta inserita';
update public.company_costs set amount = amount * 2 where name like '% · CE33' and cost_type = 'fixed' and order_id is null;
select pg_temp.vero('fotografia identica', (select f from prima) = public.struttura_fotografie('d2000000-0000-4000-a000-000000000002'));

\echo == Riapertura registrata
select pg_temp.vero('riapre maggio', (public.fiscalita_transizione_periodo('d2000000-0000-4000-a000-000000000002', '2026-05-01', 1, 'aperto', 'costo da correggere') ->> 'stato') = 'aperto');
select pg_temp.vero('maggio torna ricalcolato, aprile e giugno restano', (select string_agg(f ->> 'mese', ',') from jsonb_array_elements(public.struttura_fotografie('d2000000-0000-4000-a000-000000000002')) f) = '2026-04,2026-06');
select pg_temp.vero('la fotografia superata resta nello storico', (select count(*) from public.struttura_mesi_foto where superata_il is not null) = 1);
select pg_temp.vero('chi, quando e perché', (select count(*) from public.fiscalita_storico where tabella = 'fiscalita_periodi' and record_id = '2026-05-01' and dopo ->> 'motivo' = 'costo da correggere' and attore = auth.uid()) = 1);

\echo == Altra azienda, chi vede solo i costi, anon
select pg_temp.come('ce22-other@example.invalid');
select pg_temp.vero('altra azienda: niente dalle funzioni', public.struttura_fotografie('d2000000-0000-4000-a000-000000000002') = '[]' and not exists (select 1 from public.struttura_personale_ufficio('d2000000-0000-4000-a000-000000000002')));
select pg_temp.vero('altra azienda: niente dalle tabelle', not exists (select 1 from public.struttura_mesi_foto) and not exists (select 1 from public.struttura_mesi_commesse) and not exists (select 1 from public.retribuzioni_storico));
select pg_temp.rifiuta('altra azienda: non chiude', $$select public.struttura_chiudi_mese('d2000000-0000-4000-a000-000000000002','2026-05-01',2,'chiusura di prova',pg_temp.foto('2026-05-01'))$$, 'autorizzata');
select pg_temp.rifiuta('altra azienda: non fotografa', $$select public.struttura_fotografa_mese('d2000000-0000-4000-a000-000000000002','2026-05-01',2,pg_temp.foto('2026-05-01'))$$, 'autorizzata');
reset role; set local role anon;
select pg_temp.rifiuta('anon: tabelle chiuse', 'select 1 from public.retribuzioni_storico', 'permission denied');
select pg_temp.rifiuta('anon: funzioni chiuse', $$select public.struttura_fotografie('d2000000-0000-4000-a000-000000000002')$$, 'permission denied');
reset role;

\echo == Retribuzioni e cessazione
select pg_temp.come('ce22-admin@example.invalid');
set local role authenticated;
insert into public.employees (id, company_id, first_name, last_name, role_type, area, gross_salary, data_assunzione) values
  ('f0000000-0000-4000-a000-0000000000b1', 'd2000000-0000-4000-a000-000000000002', 'Prova', 'Uno', 'impiegato', 'amministrazione', 2000, '2026-01-10'),
  ('f0000000-0000-4000-a000-0000000000b2', 'd2000000-0000-4000-a000-000000000002', 'Prova', 'Due', 'staff_interno', 'amministrazione', 1500, '2026-03-01'),
  ('f0000000-0000-4000-a000-0000000000b3', 'd2000000-0000-4000-a000-000000000002', 'Prova', 'Tre', 'impiegato', 'amministrazione', 0, '2026-02-01')
returning 'ok  impiegato inserito';
create temp table giorni on commit drop as select g::date g from generate_series('2026-01-01'::date, current_date - 1, '1 day') g;
create function pg_temp.passato() returns text language sql as $$
  select md5(string_agg(g || ':' || coalesce((select importo from public.struttura_personale_ufficio('d2000000-0000-4000-a000-000000000002') p where (p.dal is null or p.dal <= g) and (p.al is null or p.al >= g)), 0), ',' order by g)) from giorni $$;
select pg_temp.vero('il costo del mese è quello di costoMensileVero', (select importo from public.struttura_personale_ufficio('d2000000-0000-4000-a000-000000000002') where dal = '2026-01-10') = round(round(2000 * 14 * 137.51 / 12, 6)) / 100);
create temp table p0 on commit drop as select pg_temp.passato() v;
update public.employees set gross_salary = 2600 where id = 'f0000000-0000-4000-a000-0000000000b1';
select pg_temp.vero('un aumento vale da oggi, il passato non cambia', pg_temp.passato() = (select v from p0)
  and (select importo from public.struttura_personale_ufficio('d2000000-0000-4000-a000-000000000002') order by dal desc nulls last limit 1) = round(round(2600 * 14 * 137.51 / 12, 6)) / 100 + round(round(1500 * 14 * 137.51 / 12, 6)) / 100);
update public.employees set is_active = false where id = 'f0000000-0000-4000-a000-0000000000b2';
select pg_temp.vero('una cessazione oggi non cambia il passato', pg_temp.passato() = (select v from p0));
select pg_temp.vero('da domani il costo scende', (select importo from public.struttura_personale_ufficio('d2000000-0000-4000-a000-000000000002') order by dal desc nulls last limit 1) = round(round(2600 * 14 * 137.51 / 12, 6)) / 100);
update public.employees set is_active = true where id = 'f0000000-0000-4000-a000-0000000000b2';
select pg_temp.vero('cessazione annullata lo stesso giorno: nessuna interruzione', not exists (select 1 from public.retribuzioni_storico where employee_id = 'f0000000-0000-4000-a000-0000000000b2' and valido_dal > '-infinity'));
update public.hr_profili set attivo = false, data_cessazione = (now() at time zone 'Europe/Rome')::date - 40 where employee_id = 'f0000000-0000-4000-a000-0000000000b2';
select pg_temp.vero('cessazione dalla scheda, con la sua data', (select valido_dal from public.retribuzioni_storico where employee_id = 'f0000000-0000-4000-a000-0000000000b2' and not in_forza) = (now() at time zone 'Europe/Rome')::date - 39);
update public.hr_profili set data_cessazione = (now() at time zone 'Europe/Rome')::date - 10 where employee_id = 'f0000000-0000-4000-a000-0000000000b2';
select pg_temp.vero('data corretta: si sposta la fine', (select valido_dal from public.retribuzioni_storico where employee_id = 'f0000000-0000-4000-a000-0000000000b2' and not in_forza) = (now() at time zone 'Europe/Rome')::date - 9);
update public.employees set gross_salary = 1000 where id = 'f0000000-0000-4000-a000-0000000000b3';
select pg_temp.vero('la prima retribuzione scritta vale per tutto il periodo', (select importo from public.struttura_personale_ufficio('d2000000-0000-4000-a000-000000000002') where dal = '2026-02-01') = round(round(2000 * 14 * 137.51 / 12, 6)) / 100 + round(round(1000 * 14 * 137.51 / 12, 6)) / 100);
select pg_temp.vero('chi gestisce il personale legge lo storico', exists (select 1 from public.retribuzioni_storico));
select pg_temp.rifiuta('lo storico non si scrive a mano', $$insert into public.retribuzioni_storico(company_id,employee_id,valido_dal,in_forza) values('d2000000-0000-4000-a000-000000000002','f0000000-0000-4000-a000-0000000000b1','2026-01-01',true) returning id$$, 'permission denied');

select pg_temp.come('ce22-costi@example.invalid');
select pg_temp.vero('chi vede solo i costi: nessuna retribuzione', not exists (select 1 from public.retribuzioni_storico) and not exists (select 1 from public.employees));
select pg_temp.vero('chi vede solo i costi: l''aggregato sì', exists (select 1 from public.struttura_personale_ufficio('d2000000-0000-4000-a000-000000000002')));
select pg_temp.vero('chi vede solo i costi: le fotografie sì', jsonb_array_length(public.struttura_fotografie('d2000000-0000-4000-a000-000000000002')) = 2);
select pg_temp.rifiuta('chi vede solo i costi: non chiude', $$select public.struttura_chiudi_mese('d2000000-0000-4000-a000-000000000002','2026-05-01',2,'chiusura di prova',pg_temp.foto('2026-05-01'))$$, 'autorizzata');
reset role;
update public.staff_permissions set can_view_costs = false where user_id = 'f0000000-0000-4000-a000-0000000000a1';
set local role authenticated;
select pg_temp.come('ce22-costi@example.invalid');
select pg_temp.vero('chi non vede i costi: né fotografie né aggregato', not exists (select 1 from public.struttura_mesi_foto) and not exists (select 1 from public.struttura_mesi_commesse)
  and public.struttura_fotografie('d2000000-0000-4000-a000-000000000002') = '[]' and not exists (select 1 from public.struttura_personale_ufficio('d2000000-0000-4000-a000-000000000002')));
reset role;

\echo == Guardiani
select pg_temp.vero('backup: nessuna tabella scoperta', not exists (select 1 from public.admin_backup_tabelle_scoperte()));
select pg_temp.vero('backup: le tre tabelle sono nel catalogo', (select count(*) from public.admin_catalogo_backup() where tabella in ('struttura_mesi_foto', 'struttura_mesi_commesse', 'retribuzioni_storico')) = 3);
select pg_temp.vero('nessuna funzione nuova aperta ad anon', not exists (select 1 from public.v_funzioni_aperte_ad_anon v where v::text ~ '(struttura_|retribuzion)'));
select pg_temp.vero('nessuna regola che pretende la riga', not exists (select 1 from public.v_regole_che_pretendono_la_riga v where v::text ~ '(struttura_mesi|retribuzioni_storico)'));
rollback;
