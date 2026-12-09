-- Una generazione che fallisce per intero (es. «Documenti potenzialmente sovrapposti») scrive `errore` in
-- contabilita_esercizi.generato_esito e continua ad aggiornare generato_il ogni 15 minuti: il controllo
-- «ferma da giorni» la vedeva sana. Ora un esito con `errore` o con `errori[]` non vuoti è un problema a sé.
CREATE OR REPLACE FUNCTION public.ops_contabilita_salute()
 RETURNS TABLE(company_id uuid, azienda text, problema text, dettaglio text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select c.id, c.name,
         'partita doppia accesa senza piano dei conti',
         'la generazione automatica salta questa azienda: '
           || (select count(*) from public.prima_nota_entries p where p.company_id = c.id)
           || ' movimenti di prima nota e nessuna scrittura'
    from public.companies c
   where c.contabilita_generale_attiva and c.deleted_at is null
     and not exists (select 1 from public.contabilita_conti k where k.company_id = c.id)

  union all

  select c.id, c.name,
         'generazione delle scritture ferma',
         coalesce('ultimo giro il ' || to_char(max(e.generato_il), 'DD/MM/YYYY HH24:MI'),
                  'mai generata')
    from public.companies c
    join public.contabilita_esercizi e on e.company_id = c.id
   where c.contabilita_generale_attiva and c.deleted_at is null
     and exists (select 1 from public.contabilita_conti k where k.company_id = c.id)
   group by c.id, c.name
  having max(e.generato_il) is null or max(e.generato_il) < now() - interval '2 days'

  union all

  select c.id, c.name,
         'generazione delle scritture in errore',
         'esercizio ' || e.anno || ': '
           || left(coalesce(e.generato_esito->>'errore', (e.generato_esito->'errori'->>0), ''), 200)
    from public.companies c
    join public.contabilita_esercizi e on e.company_id = c.id
   where c.contabilita_generale_attiva and c.deleted_at is null
     and e.chiuso_il is null
     and (e.generato_esito ? 'errore'
          or (jsonb_typeof(e.generato_esito->'errori') = 'array' and jsonb_array_length(e.generato_esito->'errori') > 0))

  union all

  select c.id, c.name,
         'scritture congelate con la partita doppia spenta',
         (select count(*) from public.contabilita_scritture s where s.company_id = c.id)
           || ' scritture, ultima generazione '
           || coalesce(to_char((select max(e.generato_il) from public.contabilita_esercizi e where e.company_id = c.id),
                               'DD/MM/YYYY'), 'sconosciuta')
    from public.companies c
   where not coalesce(c.contabilita_generale_attiva, false) and c.deleted_at is null
     and exists (select 1 from public.contabilita_scritture s where s.company_id = c.id)

  order by 2;
$function$;
