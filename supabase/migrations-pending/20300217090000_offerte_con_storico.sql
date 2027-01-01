-- 20300217090000_offerte_con_storico.sql
--
-- IN ATTESA: non è applicata. Compatibile con l'app attuale, che ignora il campo nuovo.
--
-- 1. L'offerta di una ditta si sovrascriveva: dopo una trattativa restavano solo l'ultimo prezzo e la prima
--    risposta online. Ora, quando un'offerta cambia, la versione precedente si aggiunge a `revisioni` della
--    richiesta, con quando e chi l'ha sostituita. Lo fa un trigger sull'archivio, l'unico punto da cui passano
--    ufficio, portale e link. Nessuna tabella nuova; le offerte già registrate restano come sono.
--    `revisioni` lo scrive solo il database: quello che arriva dall'app si scarta. Alla ditta non arriva:
--    private.richiesta_per_ditta elenca i campi uno per uno.
-- 2. Un pagamento di SAL si poteva collegare a mano alla fattura d'acconto: la fattura dell'acconto risultava
--    pagata con i soldi del SAL. Completa 20300214091000, che ha chiuso il verso opposto.
--
-- Ripristino: in fondo al file.

begin;
set local lock_timeout = '3s';
set local statement_timeout = '60s';

create or replace function private.offerte_con_storico() returns trigger
language plpgsql set search_path = '' as $$
declare
  nuove jsonb := '[]';
  r jsonb; prima jsonb; storico jsonb; chi text;
begin
  if tg_op = 'UPDATE' and new.richieste is not distinct from old.richieste then return new; end if;
  for r in select x.v from jsonb_array_elements(new.richieste) with ordinality x(v, n) order by x.n loop
    prima := null;
    if tg_op = 'UPDATE' then
      select v into prima from jsonb_array_elements(old.richieste) v where v->>'id' = r->>'id' limit 1;
    end if;
    storico := coalesce(prima->'revisioni', '[]');
    -- Il contratto collegato non è un'offerta nuova.
    if jsonb_typeof(prima->'offerta') = 'object'
       and (prima->'offerta') - 'contrattoId' is distinct from (r->'offerta') - 'contrattoId' then
      if chi is null then
        select nullif(trim(concat_ws(' ', p.first_name, p.last_name)), '') into chi from public.profiles p where p.id = auth.uid();
      end if;
      storico := storico || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
        'offerta', (prima->'offerta') - 'contrattoId', 'il', pg_catalog.clock_timestamp(), 'chi', chi)));
    end if;
    r := r - 'revisioni';
    if storico <> '[]'::jsonb then r := r || jsonb_build_object('revisioni', storico); end if;
    nuove := nuove || jsonb_build_array(r);
  end loop;
  new.richieste := nuove;
  return new;
end $$;
revoke all on function private.offerte_con_storico() from public, anon, authenticated;
drop trigger if exists offerte_con_storico on private.registro_subappalto_commessa;
create trigger offerte_con_storico before insert or update of richieste on private.registro_subappalto_commessa
  for each row execute function private.offerte_con_storico();

-- Si correggono i corpi presenti (pubblico e copie private), senza cambiare firma, permessi o security.
do $patch$
declare
  f record; n integer := 0;
  vecchio constant text := 'f.contratto_subappalto_id=s.contratto_id';
  nuovo constant text := 'f.contratto_subappalto_id=s.contratto_id and not coalesce(f.subappalto_acconto,false)';
begin
  for f in select p.oid, p.prosrc from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
            where ns.nspname in ('public', 'private') and position(vecchio in p.prosrc) > 0
              and (position('Pagamento SAL non attribuibile a questa fattura' in p.prosrc) > 0
                   or position('''numero_sal'',s.numero_sal)' in p.prosrc) > 0)
  loop
    n := n + 1;
    continue when position('subappalto_acconto' in f.prosrc) > 0;
    execute replace(pg_get_functiondef(f.oid), vecchio, nuovo);
  end loop;
  if n < 2 then raise exception 'Trovate % funzioni su almeno 2: verificare i corpi attuali prima di applicare', n; end if;
end $patch$;

-- 3. affida_righe segnalava «le assegnazioni sono cambiate» con un codice che il gateway ritenta da solo.
--    20300214090000 nel repository è già corretta: qui si allinea la funzione applicata prima. Altrove non cambia niente.
do $codice$
declare f regprocedure := to_regprocedure('public.affida_righe(uuid,jsonb)');
begin
  if f is not null and position('''40001''' in pg_get_functiondef(f)) > 0 then
    execute replace(pg_get_functiondef(f), '''40001''', '''PT409''');
  end if;
end $codice$;
commit;

-- Ripristino:
--   drop trigger if exists offerte_con_storico on private.registro_subappalto_commessa;
--   drop function if exists private.offerte_con_storico();
--   per il punto 2, lo stesso blocco con «vecchio» e «nuovo» scambiati.
-- Le revisioni già scritte si lasciano: l'app vecchia le ignora.
