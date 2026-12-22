-- Legge 104, sciopero e congedo per studio diventano tipi di richiesta veri.
-- Prima finivano in «Altro», che una volta approvato non toccava le Presenze.
-- Non scalano ferie, permessi o ROL. In Presenze: giornata intera = «assente», poche ore = «permesso»;
-- il nome esatto resta nella richiesta e le pagine lo mostrano da lì.
-- Le funzioni si modificano dove serve; se un frammento non è quello atteso la migrazione si ferma senza cambiare nulla.
set local lock_timeout = '3s';
ALTER TABLE public.hr_richieste DROP CONSTRAINT IF EXISTS hr_richieste_tipo_check;
ALTER TABLE public.hr_richieste ADD CONSTRAINT hr_richieste_tipo_check CHECK (tipo = ANY (ARRAY[
  'ferie','permesso','malattia','straordinario','cambio_turno','rimborso','altro','rol','infortunio','maternita','paternita',
  'lutto','smart_working','trasferta','formazione','rettifica_timbratura','segnalazione','legge_104','sciopero','congedo_studio']));

DO $migrazione$
declare
  m record; v_nome text; v_def text; v_trovati integer;
  v_nuovi constant text := '''legge_104'',''sciopero'',''congedo_studio''';
begin
  for m in select * from (values
    -- Approvazione: calendario lavorativo, ore parziali, sovrapposizioni, stato della giornata, annullamento.
    ('public.hr_update_richiesta_stato(uuid,text,text)', '''lutto'',' || chr(10) || '    ''smart_working''', '''lutto'',' || v_nuovi || ',' || chr(10) || '    ''smart_working''', 1),
    ('public.hr_update_richiesta_stato(uuid,text,text)', '(''ferie'', ''permesso'', ''rol'')', '(''ferie'', ''permesso'', ''rol'', ' || v_nuovi || ')', 1),
    ('public.hr_update_richiesta_stato(uuid,text,text)', '(''ferie'',''permesso'',''rol'')', '(''ferie'',''permesso'',''rol'',' || v_nuovi || ')', 5),
    ('public.hr_update_richiesta_stato(uuid,text,text)', 'WHEN ''lutto'' THEN ''lutto''', 'WHEN ''lutto'' THEN ''lutto''' || chr(10) ||
      '      WHEN ''legge_104'' THEN case when v_hours<v_days*v_daily_hours then ''permesso'' else ''assente'' end' || chr(10) ||
      '      WHEN ''sciopero'' THEN case when v_hours<v_days*v_daily_hours then ''permesso'' else ''assente'' end' || chr(10) ||
      '      WHEN ''congedo_studio'' THEN case when v_hours<v_days*v_daily_hours then ''permesso'' else ''assente'' end', 1),
    ('public.hr_update_richiesta_stato(uuid,text,text)', 'and stato=v_req.tipo;', 'and (stato=v_req.tipo or (v_req.tipo in (' || v_nuovi || ') and stato in (''assente'',''permesso'')));', 1),
    -- Presenze compilate dall'orario.
    ('public.hr_completa_presenze_orario(uuid,date,date)', '''paternita'',''lutto'')', '''paternita'',''lutto'',' || v_nuovi || ')', 1),
    ('public.hr_completa_presenze_orario(uuid,date,date)', 'v_stato:=r.tipo;', 'v_stato:=case when r.tipo in(' || v_nuovi || ') then case when r.data_inizio=r.data_fine and r.ore_richieste<h or r.data_inizio<>r.data_fine and r.ore_richieste is not null then ''permesso'' else ''assente'' end else r.tipo end;', 1),
    ('public.hr_completa_presenze_orario(uuid,date,date)', 'if r.tipo in(''permesso'',''rol'') and', 'if (r.tipo in(''permesso'',''rol'') or (r.tipo in(' || v_nuovi || ') and r.ore_richieste is not null)) and', 1),
    -- Dettaglio e registrazione dell'assenza da Presenze.
    ('public.hr_contesto_assenza_presenze(uuid,uuid,date)', '''paternita'',''lutto'')', '''paternita'',''lutto'',' || v_nuovi || ')', 1),
    -- Chiusura del mese.
    ('private.hr_snapshot_mese(uuid,date,date)', '''paternita'',''lutto'')', '''paternita'',''lutto'',' || v_nuovi || ')', 1),
    ('private.hr_verifica_mese(uuid,date)', 'q.tipo=g.stato', '(q.tipo=g.stato or q.tipo in (' || v_nuovi || '))', 1),
    ('private.hr_verifica_mese(uuid,date)', 'q.tipo in (''permesso'',''rol'')', 'q.tipo in (''permesso'',''rol'',' || v_nuovi || ')', 1),
    ('public.hr_rettifica_giornata(uuid,uuid,date,timestamptz,text,numeric,numeric,time,time,text)', 'q.tipo in (''permesso'',''rol'')', 'q.tipo in (''permesso'',''rol'',' || v_nuovi || ')', 1),
    -- Avviso a chi approva.
    ('public.notify_hr_richiesta()', 'ELSE ''Richiesta''', 'WHEN ''legge_104'' THEN ''Permesso legge 104'' WHEN ''sciopero'' THEN ''Sciopero'' WHEN ''congedo_studio'' THEN ''Congedo per studio''' || chr(10) || '    ELSE ''Richiesta''', 1)
  ) as x(funzione, vecchio, nuovo, volte) loop
    if to_regprocedure(m.funzione) is null then
      raise notice 'Funzione assente, saltata: %', m.funzione; continue;
    end if;
    v_def := pg_get_functiondef(to_regprocedure(m.funzione));
    v_trovati := (length(v_def) - length(replace(v_def, m.vecchio, ''))) / length(m.vecchio);
    if v_trovati <> m.volte then
      raise exception 'Funzione % diversa da quella attesa (% trovati, % attesi): %', m.funzione, v_trovati, m.volte, m.vecchio;
    end if;
    execute replace(v_def, m.vecchio, m.nuovo);
  end loop;

  -- La registrazione da Presenze esiste in più versioni: si aggiornano quelle che controllano le sovrapposizioni.
  for m in select p.oid, pg_get_functiondef(p.oid) d from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname='hr_salva_assenza_presenze' loop
    if position('''lutto'',''smart_working'',''trasferta'')' in m.d) = 0 then raise exception 'hr_salva_assenza_presenze diversa da quella attesa'; end if;
    execute replace(m.d, '''lutto'',''smart_working'',''trasferta'')', '''lutto'',' || v_nuovi || ',''smart_working'',''trasferta'')');
  end loop;
end $migrazione$;
