-- ============================================================================
-- Le aziende la cui contabilità generale non sta in piedi (30/11/2026)
--
-- Impresa Vulcano aveva l'interruttore «Contabilità generale in casa» acceso,
-- 1.977 movimenti di prima nota e ZERO scritture: il giro automatico ogni 15
-- minuti filtra le aziende con `exists (contabilita_conti)`, e senza piano dei
-- conti la saltava — in silenzio, da quando l'interruttore è stato acceso.
-- Nessun errore, nessun avviso: solo una pagina vuota che nessuno apriva.
--
-- È la stessa famiglia di guasto del typecheck che risponde «exit 0» senza aver
-- compilato: un controllo che sembra verde perché non ha guardato. Qui si rende
-- visibile, nelle tre forme in cui si presenta:
--
--  1. interruttore acceso e piano dei conti mancante → la generazione salta;
--  2. interruttore acceso, piano presente, ultimo giro più vecchio di due
--     giorni (o mai) → la generazione si è fermata;
--  3. interruttore spento con le scritture già dentro → numeri congelati che si
--     presentano come attuali a chi apre il mastrino (Innovasol: 4.406
--     scritture ferme al 16/11).
--
-- Il rapporto del mattino la legge insieme ai backup mancanti e alla quadratura
-- dello scadenzario. Chiusa a tutti tranne il service role: dice i nomi delle
-- aziende e quanto hanno in contabilità.
-- ============================================================================

create or replace function public.ops_contabilita_salute()
returns table (company_id uuid, azienda text, problema text, dettaglio text)
language sql
stable
security definer
set search_path to 'public'
as $function$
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

revoke all on function public.ops_contabilita_salute() from public, anon, authenticated;
grant execute on function public.ops_contabilita_salute() to service_role;

comment on function public.ops_contabilita_salute() is
  'Le aziende la cui contabilità generale non sta in piedi: interruttore acceso senza piano dei conti (la generazione le salta in silenzio), generazione ferma da più di due giorni, oppure scritture congelate con l''interruttore spento. Una riga per problema, per il rapporto del mattino.';
