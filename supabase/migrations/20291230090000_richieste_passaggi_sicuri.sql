-- Passaggi di stato delle richieste del personale.
-- 1) Si approva o rifiuta solo una richiesta in attesa; si annulla solo un'approvazione. Prima, con la pagina non
--    aggiornata, l'ufficio poteva approvare una richiesta che il dipendente aveva già ritirato.
-- 2) Il dipendente può inserire solo richieste in attesa e solo a nome suo.
-- 3) Il dipendente è avvisato anche quando un'approvazione viene annullata, con il nome giusto del tipo.
-- Se il testo di una funzione non è quello atteso la migrazione si ferma senza cambiare nulla.
set local lock_timeout = '3s';
DO $migrazione$
declare
  m record; v_def text; v_trovati integer;
begin
  for m in select * from (values
    ('public.hr_update_richiesta_stato(uuid,text,text)', '  IF v_req.profilo_id IS NULL THEN',
     '  if (p_stato in (''approvata'',''rifiutata'') and v_req.stato<>''in_attesa'') or (p_stato=''revocata'' and v_req.stato<>''approvata'') then
    raise exception ''La richiesta nel frattempo è cambiata (ora è %): controlla l''''elenco aggiornato'', case v_req.stato when ''in_attesa'' then ''in attesa'' else v_req.stato end;
  end if;

  IF v_req.profilo_id IS NULL THEN'),
    ('public.notify_hr_richiesta_esito()', 'new.stato not in (''approvata'', ''rifiutata'')', 'new.stato not in (''approvata'', ''rifiutata'', ''revocata'')'),
    ('public.notify_hr_richiesta_esito()', 'when ''rol'' then ''Richiesta di ROL'' else ''Richiesta'' end;',
     'when ''rol'' then ''Richiesta di ROL'' when ''malattia'' then ''Malattia'' when ''infortunio'' then ''Infortunio''
                          when ''legge_104'' then ''Legge 104'' when ''maternita'' then ''Maternità'' when ''paternita'' then ''Paternità''
                          when ''congedo_studio'' then ''Richiesta di congedo studio'' when ''sciopero'' then ''Comunicazione di sciopero''
                          when ''straordinario'' then ''Richiesta di straordinario'' when ''trasferta'' then ''Richiesta di trasferta''
                          when ''rettifica_timbratura'' then ''Rettifica timbratura'' when ''rimborso'' then ''Richiesta di rimborso''
                          else ''Richiesta'' end;'),
    ('public.notify_hr_richiesta_esito()', 'case when new.stato = ''approvata'' then '' approvata'' else '' non approvata'' end',
     'case new.stato when ''approvata'' then '': approvata'' when ''revocata'' then '': approvazione annullata'' else '': non approvata'' end'),
    ('public.notify_hr_richiesta_esito()', 'case when new.stato = ''approvata'' then ''L''''ufficio ha approvato la tua richiesta.''',
     'case when new.stato = ''revocata'' then ''L''''ufficio ha annullato l''''approvazione: la richiesta non è più valida.'' when new.stato = ''approvata'' then ''L''''ufficio ha approvato la tua richiesta.''')
  ) as x(funzione, vecchio, nuovo) loop
    v_def := pg_get_functiondef(m.funzione::regprocedure);
    v_trovati := (length(v_def) - length(replace(v_def, m.vecchio, ''))) / length(m.vecchio);
    if v_trovati <> 1 then
      raise exception 'Funzione % diversa da quella attesa (% trovati): %', m.funzione, v_trovati, m.vecchio;
    end if;
    execute replace(v_def, m.vecchio, m.nuovo);
  end loop;
end $migrazione$;

DROP POLICY IF EXISTS hr_richieste_self_insert ON public.hr_richieste;
CREATE POLICY hr_richieste_self_insert ON public.hr_richieste FOR INSERT TO authenticated
  WITH CHECK (stato = 'in_attesa' AND EXISTS (SELECT 1 FROM public.hr_profili p
    WHERE p.id = hr_richieste.profilo_id AND p.company_id = hr_richieste.company_id AND p.user_id = (SELECT auth.uid())));

DROP POLICY IF EXISTS richieste_campo_insert ON public.hr_richieste;
CREATE POLICY richieste_campo_insert ON public.hr_richieste FOR INSERT TO authenticated
  WITH CHECK (stato = 'in_attesa' AND (SELECT auth.uid()) = user_id AND (profilo_id IS NULL OR EXISTS (SELECT 1 FROM public.hr_profili p
    WHERE p.id = hr_richieste.profilo_id AND p.company_id = hr_richieste.company_id AND p.user_id = (SELECT auth.uid()))));
