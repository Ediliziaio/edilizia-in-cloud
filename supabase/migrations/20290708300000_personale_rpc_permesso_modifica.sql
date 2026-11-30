-- Personale & HR: anche le RPC seguono il permesso
--
-- Le regole di riga (20290708200000) non bastano: cinque RPC del modulo
-- chiedevano `e_amministratore_di` nel corpo, quindi chi ha «Personale & HR →
-- Modifica» le vedeva fallire con «Permessi insufficienti».
--
-- Restano agli amministratori, di proposito: `hr_transizione_mese` (chiude e
-- riapre il mese HR) e `hr_paghe_registra` (buste paga), insieme a hr_cedolini
-- e hr_paghe_*. La chiusura del mese e le retribuzioni non sono gestione
-- quotidiana del personale.

-- Collega un candidato creando la sua scheda HR.
create or replace function public.hr_collega_candidato(p_company uuid, p_candidato uuid)
 returns uuid
 language plpgsql
 set search_path to 'public', 'pg_temp'
as $function$
declare v_c public.hr_candidati%rowtype; v_id uuid;
begin
  if auth.uid() is null or p_company is null or public.puo_modificare_persone(p_company) is distinct from true then
    raise exception 'Permessi insufficienti';
  end if;
  select * into v_c from public.hr_candidati where id=p_candidato and company_id=p_company for update;
  if not found then raise exception 'Candidato non accessibile'; end if;
  if v_c.hr_profilo_id is not null then
    if not exists(select 1 from public.hr_profili where id=v_c.hr_profilo_id and company_id=p_company) then raise exception 'Collegamento HR non valido'; end if;
    return v_c.hr_profilo_id;
  end if;
  -- Contact data only. A selection outcome is NOT a signed employment contract.
  -- Do not invent nationality, contract, leave entitlements or working schedule.
  insert into public.hr_profili(company_id,nome,cognome,email,telefono,mansione,attivo,
    tipo_contratto,ccnl,nazionalita,ore_settimanali,ore_giornaliere,orario_tipo,giorni_lavorativi,
    ferie_anno_giorni,ferie_residue,permessi_anno_ore,permessi_residui_ore,rol_anno_ore,rol_residuo_ore,note_interne)
  values(p_company,v_c.nome,v_c.cognome,v_c.email,v_c.telefono,v_c.ruolo,true,
    null,null,null,null,null,null,'{}',null,null,null,null,null,null,
    concat_ws(E'\n',v_c.note,'Creato dalla selezione. Contratto, orario e saldi da verificare con HR.')) returning id into v_id;
  update public.hr_candidati set hr_profilo_id=v_id,stato='assunto',updated_at=now() where id=v_c.id and company_id=p_company;
  if not found then raise exception 'Collegamento non salvato'; end if;
  return v_id;
end $function$;

-- Uffici e membri.
create or replace function public.hr_salva_ufficio(p_company uuid, p_id uuid, p_dati jsonb, p_membri uuid[])
 returns uuid
 language plpgsql
 set search_path to 'public', 'pg_temp'
as $function$
declare v_id uuid; v_manager uuid; v_members uuid[];
begin
  if auth.uid() is null or p_company is null or public.puo_modificare_persone(p_company) is distinct from true then
    raise exception 'Permessi insufficienti';
  end if;
  if nullif(btrim(p_dati->>'nome'), '') is null then raise exception 'Nome ufficio obbligatorio'; end if;
  perform pg_advisory_xact_lock(hashtextextended('hr-office:' || p_company::text, 0));
  v_manager := nullif(p_dati->>'responsabile_id', '')::uuid;
  select coalesce(array_agg(distinct m), '{}'::uuid[]) into v_members
    from unnest(coalesce(p_membri, '{}'::uuid[]) || case when v_manager is null then '{}'::uuid[] else array[v_manager] end) m;
  if exists (select 1 from unnest(v_members) m where m is null or not exists (select 1 from public.profiles p where p.id=m and p.company_id=p_company)) then
    raise exception 'Un membro non appartiene alla stessa azienda';
  end if;
  if p_id is not null then
    select id into v_id from public.company_uffici where id=p_id and company_id=p_company for update;
    if not found then raise exception 'Ufficio non accessibile'; end if;
    update public.company_uffici set nome=btrim(p_dati->>'nome'), descrizione=nullif(btrim(p_dati->>'descrizione'), ''),
      responsabile_id=v_manager, colore=nullif(p_dati->>'colore', ''), attivo=coalesce((p_dati->>'attivo')::boolean,true), updated_at=now()
      where id=v_id and company_id=p_company;
    if not found then raise exception 'Ufficio non modificabile'; end if;
  else
    insert into public.company_uffici(company_id,nome,descrizione,responsabile_id,colore,attivo)
      values(p_company,btrim(p_dati->>'nome'),nullif(btrim(p_dati->>'descrizione'),''),v_manager,nullif(p_dati->>'colore',''),coalesce((p_dati->>'attivo')::boolean,true)) returning id into v_id;
  end if;
  delete from public.ufficio_membri where ufficio_id=v_id and company_id=p_company;
  insert into public.ufficio_membri(ufficio_id,profile_id,company_id) select v_id,m,p_company from unnest(v_members) m;
  return v_id;
end $function$;

-- Tesserino QR del dipendente.
create or replace function public.tesserino_rigenera(p_profilo uuid)
 returns uuid
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_azienda uuid;
  v_token uuid;
begin
  select hp.company_id into v_azienda from public.hr_profili hp where hp.id = p_profilo;
  if v_azienda is null or auth.uid() is null or public.puo_modificare_persone(v_azienda) is distinct from true then
    raise exception using errcode = '42501', message = 'Operazione non consentita';
  end if;
  insert into public.tesserini_codici (hr_profilo_id, company_id, token) values (p_profilo, v_azienda, gen_random_uuid())
  on conflict (hr_profilo_id) do update set token = gen_random_uuid(), creato_il = now()
  returning token into v_token;
  return v_token;
end;
$function$;

-- Buoni pasto maturati nel mese.
create or replace function public.hr_pasti_riconcilia(p_company uuid, p_mese date)
 returns jsonb
 language plpgsql
 set search_path to 'public', 'pg_temp'
as $function$
declare v_cfg record; v_end date; v_count integer; v_cancel integer;
begin
 if auth.uid() is null or public.puo_modificare_persone(p_company) is distinct from true then raise exception 'Operazione non consentita'; end if;
 if p_mese is null or extract(day from p_mese)<>1 or p_mese<date '1900-01-01' or p_mese>date '2199-12-01' then raise exception 'Mese non valido'; end if;
 perform pg_advisory_xact_lock(hashtextextended('hr-month:'||p_company::text||':'||to_char(p_mese,'YYYY-MM'),0));
 if exists(select 1 from public.hr_chiusure_mensili where company_id=p_company and mese=p_mese and stato='chiuso') then raise exception 'Mese HR chiuso: serve riapertura autorizzata'; end if;
 select * into v_cfg from public.hr_impostazioni_benefit where company_id=p_company;
 if not found or v_cfg.buono_pasto_valore<=0 or v_cfg.buono_pasto_soglia_ore<=0 or v_cfg.buono_pasto_soglia_ore>24 then raise exception 'Configura prima le regole aziendali dei buoni pasto'; end if;
 v_end:=(p_mese+interval '1 month'-interval '1 day')::date;
 insert into public.hr_buoni_pasto(company_id,profilo_id,giorno,tipo,importo,stato)
 select p_company,p.id,g.data,'fisso',v_cfg.buono_pasto_valore,'maturato' from public.hr_profili p join public.hr_giornate g on g.profilo_id=p.id and g.company_id=p.company_id
 where p.company_id=p_company and p.buono_pasto_abilitato and v_cfg.buono_pasto_attivo and v_cfg.buono_pasto_modalita<>'ricevuta'
 and g.data between p_mese and v_end and g.ore_lavorate>=v_cfg.buono_pasto_soglia_ore
 and not exists(select 1 from public.hr_buoni_pasto r where r.company_id=p_company and r.profilo_id=p.id and r.giorno=g.data and r.tipo='ricevuta' and r.stato<>'annullato')
 on conflict(profilo_id,giorno) where tipo='fisso' do update set importo=excluded.importo,stato='maturato'
 where hr_buoni_pasto.stato in ('maturato','annullato');
 get diagnostics v_count=row_count;
 update public.hr_buoni_pasto b set stato='annullato'
 where b.company_id=p_company and b.giorno between p_mese and v_end and b.tipo='fisso' and b.stato='maturato'
 and not exists(select 1 from public.hr_profili p join public.hr_giornate g on g.profilo_id=p.id and g.company_id=p.company_id
   where p.id=b.profilo_id and p.company_id=p_company and g.data=b.giorno and p.buono_pasto_abilitato and v_cfg.buono_pasto_attivo and v_cfg.buono_pasto_modalita<>'ricevuta' and g.ore_lavorate>=v_cfg.buono_pasto_soglia_ore
   and not exists(select 1 from public.hr_buoni_pasto r where r.company_id=p_company and r.profilo_id=p.id and r.giorno=g.data and r.tipo='ricevuta' and r.stato<>'annullato'));
 get diagnostics v_cancel=row_count;
 return jsonb_build_object('verificati',v_count,'annullati',v_cancel,'erogazioni',0);
end $function$;

-- Approvazione di ferie, permessi e ROL: la funzione è lunga e tocca saldi e
-- giornate, quindi qui si cambia SOLO il cancello d'ingresso, ancorato al
-- testo esatto. Se quel testo non c'è più, la migrazione si ferma invece di
-- lasciare il controllo vecchio senza dirlo.
do $$
declare
  v_def text;
  v_vecchio text := '  IF NOT (
    public.e_amministratore_di(v_req.company_id)
    OR public.has_role(v_actor, ''super_admin''::public.app_role)
  ) THEN
    RAISE EXCEPTION ''Permessi insufficienti per approvare richieste HR'';
  END IF;

  if public.utente_sola_lettura(v_req.company_id) then raise exception ''Accesso in sola lettura''; end if;';
  v_nuovo text := '  IF public.puo_modificare_persone(v_req.company_id) IS DISTINCT FROM true THEN
    RAISE EXCEPTION ''Permessi insufficienti per approvare richieste HR'';
  END IF;';
begin
  select pg_get_functiondef(p.oid) into v_def
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'hr_update_richiesta_stato';
  if v_def is null then
    raise exception 'hr_update_richiesta_stato non trovata';
  end if;
  if position(v_vecchio in v_def) = 0 then
    raise exception 'hr_update_richiesta_stato: il controllo dei permessi non è quello atteso, riscrivere a mano';
  end if;
  execute replace(v_def, v_vecchio, v_nuovo);
end $$;
