-- Buste paga: mensilità aggiuntive e correzioni dopo il pagamento o la consegna.
--
-- 1. Tredicesima e dicembre nello stesso mese: il cedolino era uno per persona e mese, la seconda busta
--    sostituiva la prima. La chiave ora comprende la mensilità; ognuna ha la sua scadenza.
-- 2. Una busta ricaricata su un mese già pagato (o con un acconto) sostituiva l'originale ma non il
--    cedolino, che restava senza PDF valido e non si poteva più toccare. Se il netto è uguale il cedolino
--    prende il nuovo documento; se cambia, la nuova busta resta in archivio finché non si storna il pagamento.
-- 3. Una correzione salvata senza pubblicare toglieva al dipendente la busta già consegnata. Ora il
--    cedolino passa alla correzione quando la correzione viene consegnata.

set local lock_timeout='3s';

alter table public.hr_cedolini add column if not exists mensilita text not null default 'ordinaria';
alter table public.hr_paghe_documenti add column if not exists mensilita text not null default 'ordinaria';
do $$ begin
 if not exists(select from pg_catalog.pg_constraint where conname='hr_cedolini_mensilita_check') then
  alter table public.hr_cedolini add constraint hr_cedolini_mensilita_check check (mensilita in ('ordinaria','tredicesima','quattordicesima','aggiuntiva'));end if;
 if not exists(select from pg_catalog.pg_constraint where conname='hr_paghe_documenti_mensilita_check') then
  alter table public.hr_paghe_documenti add constraint hr_paghe_documenti_mensilita_check check (mensilita in ('ordinaria','tredicesima','quattordicesima','aggiuntiva'));end if;
 if not exists(select from pg_catalog.pg_constraint where conname='hr_cedolini_persona_mensilita_key') then
  alter table public.hr_cedolini add constraint hr_cedolini_persona_mensilita_key unique (employee_id,anno,mese,mensilita);end if;
end $$;
alter table public.hr_cedolini drop constraint if exists hr_cedolini_employee_id_anno_mese_key;

-- La mensilità arriva dalla lettura del PDF, dentro i dati della busta.
create or replace function private.hr_paghe_documento_mensilita() returns trigger
language plpgsql set search_path='' as $$
begin
 if new.tipo='cedolino' and new.dati->>'mensilita' in ('ordinaria','tredicesima','quattordicesima','aggiuntiva') then
  new.mensilita := new.dati->>'mensilita';
 end if;
 return new;
end $$;
revoke all on function private.hr_paghe_documento_mensilita() from public, anon, authenticated;
drop trigger if exists hr_paghe_documento_mensilita on public.hr_paghe_documenti;
create trigger hr_paghe_documento_mensilita before insert on public.hr_paghe_documenti
 for each row execute function private.hr_paghe_documento_mensilita();

create or replace view public.cedolini with (security_invoker=true, security_barrier=true) as
 select c.id, c.company_id, c.employee_id,
  btrim((coalesce(e.first_name,''::text)||' '::text)||coalesce(e.last_name,''::text)) as employee_name,
  c.mese, c.anno, c.lordo, c.contributi_dipendente, c.contributi_datore, c.ritenute_irpef, c.netto, c.stato,
  c.note, c.created_at, c.pdf_url, c.data_emissione, c.data_pagamento, c.documento_id, c.mensilita
 from public.hr_cedolini c left join public.employees_visibili e on e.id=c.employee_id;

-- ── Correzioni ─────────────────────────────────────────────────────────────────────────────────

-- La busta cambia il netto di un cedolino già pagato, tutto o in parte?
create or replace function private.paghe_correzione_su_pagato(p_doc uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select from public.hr_paghe_documenti d
  join public.hr_cedolini c on c.company_id=d.company_id and c.employee_id=d.employee_id and c.anno=d.anno and c.mese=d.mese and c.mensilita=d.mensilita
  left join public.scadenze s on s.id=c.scadenza_id and s.company_id=c.company_id
  where d.id=p_doc and d.tipo='cedolino' and d.per_dipendente
   and (c.stato='pagato' or s.status in ('pagata','parziale') or coalesce(s.paid_amount,0)>0)
   and (d.dati->>'netto')::numeric is distinct from c.netto)
$$;
revoke all on function private.paghe_correzione_su_pagato(uuid) from public, anon, authenticated;

create or replace function public.paghe_scrivi_cedolino(p_doc uuid, p_pubblica boolean)
returns uuid language plpgsql security definer set search_path='public' as $function$
declare
  v public.hr_paghe_documenti; e public.hr_cedolini; v_ced uuid;
  v_oggi date := (now() at time zone 'Europe/Rome')::date;
begin
  select * into v from public.hr_paghe_documenti where id = p_doc;
  if v.id is null or v.tipo <> 'cedolino' or not v.per_dipendente or v.employee_id is null or v.anno is null or v.mese is null then
    return null;
  end if;
  select * into e from public.hr_cedolini
   where employee_id = v.employee_id and anno = v.anno and mese = v.mese and mensilita = v.mensilita for update;
  if e.id is not null then
    -- La busta consegnata resta quella del dipendente finché la correzione non viene consegnata.
    if v.pubblicato_at is null and exists (select 1 from public.hr_paghe_documenti o
        where o.id = e.documento_id and o.id <> v.id and o.pubblicato_at is not null and o.sostituito_da is null) then
      return null;
    end if;
    -- Netto diverso da quello già pagato: prima si storna il pagamento, poi si ricarica.
    if private.paghe_correzione_su_pagato(p_doc) then return null; end if;
  end if;

  if e.stato = 'pagato' then
    update public.hr_cedolini set
      lordo = coalesce((v.dati->>'lordo')::numeric, lordo),
      contributi_dipendente = coalesce((v.dati->>'contributi_dipendente')::numeric, contributi_dipendente),
      ritenute_irpef = coalesce((v.dati->>'ritenute_irpef')::numeric, ritenute_irpef),
      documento_id = p_doc
     where id = e.id;
    v_ced := e.id;
  else
    insert into public.hr_cedolini (
      company_id, employee_id, anno, mese, mensilita, lordo, netto, contributi_dipendente, ritenute_irpef,
      stato, generation_method, documento_id, data_emissione)
    values (
      v.company_id, v.employee_id, v.anno, v.mese, v.mensilita,
      (v.dati->>'lordo')::numeric, (v.dati->>'netto')::numeric,
      (v.dati->>'contributi_dipendente')::numeric, (v.dati->>'ritenute_irpef')::numeric,
      'emesso', 'imported', p_doc, v_oggi)
    on conflict (employee_id, anno, mese, mensilita) do update set
      lordo = (v.dati->>'lordo')::numeric,
      netto = (v.dati->>'netto')::numeric,
      contributi_dipendente = (v.dati->>'contributi_dipendente')::numeric,
      ritenute_irpef = (v.dati->>'ritenute_irpef')::numeric,
      stato = 'emesso',
      generation_method = 'imported',
      documento_id = p_doc,
      data_emissione = coalesce(hr_cedolini.data_emissione, v_oggi)
    returning id into v_ced;
  end if;

  update public.hr_paghe_documenti set cedolino_id = v_ced where id = p_doc;
  perform private.stipendio_contributi_datore_ripartisci(v.company_id, v.anno, v.mese);
  return v_ced;
end;
$function$;

create or replace function public.paghe_sostituisci_precedente(p_doc uuid)
returns void language plpgsql security definer set search_path='public' as $function$
declare
  v public.hr_paghe_documenti;
begin
  select * into v from public.hr_paghe_documenti where id = p_doc;
  if v.id is null or v.tipo not in ('cedolino', 'presenze', 'riepilogo', 'cu') or v.anno is null
     or (v.tipo <> 'cu' and v.mese is null)
     or (v.hr_profilo_id is null and v.tipo <> 'riepilogo') then
    return;
  end if;
  -- Il netto è già stato pagato ed è diverso: l'originale del pagamento resta quello valido.
  if private.paghe_correzione_su_pagato(p_doc) then return; end if;
  update public.hr_paghe_documenti o set sostituito_da = p_doc
   where o.company_id = v.company_id and o.id <> p_doc
     and o.hr_profilo_id is not distinct from v.hr_profilo_id and o.tipo = v.tipo
     and o.anno = v.anno and o.mese is not distinct from v.mese and o.mensilita = v.mensilita
     and o.sostituito_da is null
     and o.caricamento_id is distinct from v.caricamento_id
     -- Una busta consegnata la sostituisce solo una busta consegnata.
     and (o.pubblicato_at is null or v.pubblicato_at is not null or not v.per_dipendente);
end;
$function$;

-- Con p_facoltativa, se il testo di partenza non c'è in nessuna funzione si prosegue con un avviso: sono le modifiche
-- di 20290901190000, 20290901220000 e 20291214173501, che su un database nuovo non si applicano (vedi lì).
create or replace function pg_temp.paghe_applica(p_marca text, p_da text, p_a text, p_attese int, p_facoltativa boolean default false) returns void
language plpgsql as $$
declare f record; def text; n int := 0;
begin
 for f in select p.oid, p.oid::regprocedure::text nome from pg_catalog.pg_proc p join pg_catalog.pg_namespace s on s.oid=p.pronamespace
  where s.nspname in ('private','public') and p.prokind='f' and position(p_marca in p.prosrc)>0 loop
  n := n+1; def := pg_catalog.pg_get_functiondef(f.oid);
  if position(p_a in def)>0 then continue; end if;
  if (length(def)-length(replace(def,p_da,'')))/length(p_da)<>1 then raise exception 'Testo atteso non trovato in %', f.nome; end if;
  execute replace(def,p_da,p_a);
 end loop;
 if n=0 and p_facoltativa then raise notice 'Niente da correggere per «%»', left(p_marca,60); return; end if;
 if n<p_attese then raise exception 'Trovate % funzioni su % per «%»', n, p_attese, left(p_marca,60); end if;
end $$;

-- Il prospetto calcolato dalle timbrature è sempre quello ordinario.
select pg_temp.paghe_applica('Un cedolino già emesso o pagato non si riscrive di nascosto',
 'WHERE employee_id = p_employee_id AND anno = p_anno AND mese = p_mese;',
 'WHERE employee_id = p_employee_id AND anno = p_anno AND mese = p_mese AND mensilita = ''ordinaria'';', 2);
select pg_temp.paghe_applica('Un cedolino già emesso o pagato non si riscrive di nascosto',
 'ON CONFLICT (employee_id, anno, mese) DO UPDATE', 'ON CONFLICT (employee_id, anno, mese, mensilita) DO UPDATE', 2);

select pg_temp.paghe_applica('Il prospetto non può diventare emesso o pagato senza il PDF originale',
 'd.mese=c.mese and d.tipo=''cedolino''', 'd.mese=c.mese and d.mensilita=c.mensilita and d.tipo=''cedolino''', 1);

-- Due buste nello stesso mese: il pagamento va su quella ancora aperta, meglio se del suo importo.
select pg_temp.paghe_applica('Stipendio già saldato, importo eccedente o scadenza non disponibile',
 'AND c.stato <> ''bozza'' LIMIT 1;',
 'AND c.stato <> ''bozza'' ORDER BY (c.stato = ''emesso'') DESC, (c.netto = v_imp) DESC NULLS LAST, (c.mensilita = ''ordinaria'') DESC LIMIT 1;', 1);

select pg_temp.paghe_applica('AND x.anno = p_anno AND x.mese = p_mese AND x.stato <> ''bozza''',
 'x.stato <> ''bozza'' LIMIT 1) c ON true',
 'x.stato <> ''bozza'' ORDER BY (x.stato = ''emesso'') DESC, (x.mensilita = ''ordinaria'') DESC LIMIT 1) c ON true', 2, true);

select pg_temp.paghe_applica('Esiste già una busta per questa persona nel mese.',
 'h.anno=d.anno and h.mese=d.mese)', 'h.anno=d.anno and h.mese=d.mese and h.mensilita=d.mensilita)', 1);
select pg_temp.paghe_applica('Esiste già una busta per questa persona nel mese.',
 'a.mese=d.mese and a.tipo=''cedolino''', 'a.mese=d.mese and a.mensilita=d.mensilita and a.tipo=''cedolino''', 1);

select pg_temp.paghe_applica('Netto del cedolino. La data è quella solita di paga',
 'format(''Stipendio %s %s — %s'', v_mesi[new.mese]',
 'format(case new.mensilita when ''tredicesima'' then ''Tredicesima %s %s — %s'' when ''quattordicesima'' then ''Quattordicesima %s %s — %s'' when ''aggiuntiva'' then ''Mensilità aggiuntiva %s %s — %s'' else ''Stipendio %s %s — %s'' end, v_mesi[new.mese]', 1);
-- La tredicesima si paga prima di Natale, non col giorno di paga di gennaio.
select pg_temp.paghe_applica('Netto del cedolino. La data è quella solita di paga',
 'new.netto, private.stipendio_giorno_paga(new.company_id, new.anno, new.mese),',
 'new.netto, case when new.mensilita=''tredicesima'' then make_date(new.anno,new.mese,20) else private.stipendio_giorno_paga(new.company_id, new.anno, new.mese) end,', 1);

-- TFR: con più buste nel mese, ogni quota del consulente copre una busta e le altre restano stimate.
create or replace function private.contabilita_tfr_da_accantonare(p_company uuid, p_anno int)
returns numeric language sql stable security definer set search_path='' as $$
 with quote as (
  select p.employee_id, extract(month from m.data)::int mese, sum(m.importo) importo, count(*) n,
   -- Una quota di dicembre scritta a mano, non presa dal cedolino, vale per tutto l'anno della persona.
   bool_or(extract(month from m.data)=12 and m.riferimento !~ '^Cedolino ') annuale
  from public.hr_paghe_movimenti m left join public.hr_profili p on p.id=m.profilo_id and p.company_id=m.company_id
  where m.company_id=p_company and m.tipo='tfr_quota' and m.storno_di is null and extract(year from m.data)=p_anno
   and not exists(select from public.hr_paghe_movimenti s where s.storno_di=m.id)
  group by 1,2), buste as (
  select c.employee_id, c.mese, c.lordo,
   row_number() over(partition by c.employee_id,c.mese order by c.mensilita<>'ordinaria', c.id) posto
  from public.hr_cedolini c where c.company_id=p_company and c.anno=p_anno and c.stato in ('emesso','pagato'))
 select greatest(
  coalesce((select sum(importo) from quote),0)
  + round(coalesce((select sum(b.lordo) from buste b
     where not exists(select from quote q where q.employee_id=b.employee_id and ((q.mese=b.mese and b.posto<=q.n) or q.annuale))),0)/13.5,2)
  - private.contabilita_tfr_mensile(p_company,p_anno), 0)
$$;
revoke all on function private.contabilita_tfr_da_accantonare(uuid,int) from public, anon, authenticated;
grant execute on function private.contabilita_tfr_da_accantonare(uuid,int) to authenticated, service_role;
