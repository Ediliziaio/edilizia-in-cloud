-- L4b, seguito (07/12/2026): una fattura le cui bolle hanno già tutte il prezzo che lei stessa ha
-- dato non è «da verificare».
--
-- Caso visto creando le bolle dalla fattura: un XML che elenca tre DatiDDT senza
-- RiferimentoNumeroLinea. Le bolle nascono con riga e prezzo della fattura (fattura_crea_bolle),
-- ma il piano dei prezzi rileggeva l'XML, non trovava a quale DDT va ogni riga e restava su
-- «riferimento_riga»: la fattura tornava in coda per sempre, con un motivo che non c'era più.
--
-- Regola: ogni bolla collegata alla fattura ha TUTTE le righe valorizzate da questa fattura, e
-- nessun DDT citato manca all'appello (nessun fattura_ddt senza bolla) → «confermata». Altrimenti
-- il piano prosegue come prima. Serve almeno un prezzo: una bolla senza righe non conferma niente. Vale solo per il piano intero (p_posizione null).

do $$
declare
  f regprocedure := 'private.ddt_piano_prezzi_riferimento(uuid,integer)'::regprocedure;
  src text := pg_get_functiondef(f);
  a text := $a$  if nullif(f.xml_raw,'') is null then
    -- 07/12/2026 (L4b)$a$;
  b text := $b$  -- 07/12/2026 (L4b, bolle già valorizzate): tutte le righe delle bolle collegate hanno il prezzo
  -- di questa fattura e nessun DDT citato manca: non c'è niente da verificare.
  if p_posizione is null
     and exists (select 1 from public.fattura_ddt l where l.fattura_ricevuta_id=f.id and l.company_id=f.company_id
                  and l.ddt_ricezione_id is not null)
     and not exists (select 1 from public.fattura_ddt l where l.fattura_ricevuta_id=f.id and l.company_id=f.company_id
                      and l.ddt_ricezione_id is null)
     and exists (select 1 from public.ddt_valorizzazioni v where v.fattura_id=f.id and v.company_id=f.company_id)
     and not exists (select 1 from public.fattura_ddt l
                       join public.ddt_righe r on r.ddt_ricezione_id=l.ddt_ricezione_id and r.company_id=l.company_id
                      where l.fattura_ricevuta_id=f.id and l.company_id=f.company_id
                        and not exists (select 1 from public.ddt_valorizzazioni v
                                         where v.fattura_id=f.id and v.riga_id=r.id and v.company_id=f.company_id)) then
    -- Stessa forma degli esiti di prima: «aggiornata» se qualche prezzo l'ha messo il sistema.
    return (select jsonb_build_object(
              'stato', case when count(*) filter (where v.origine='automatico')>0 then 'aggiornata' else 'confermata' end,
              'aggiornate', count(*) filter (where v.origine='automatico'),
              'confermate', count(*) filter (where v.origine is distinct from 'automatico'))
              from public.ddt_valorizzazioni v where v.fattura_id=f.id and v.company_id=f.company_id);
  end if;
  if nullif(f.xml_raw,'') is null then
    -- 07/12/2026 (L4b)$b$;
begin
  if position('bolle già valorizzate' in src) > 0 then return; end if;
  if position(a in src) = 0 then raise exception 'ddt_piano_prezzi_riferimento: blocco L4b non trovato'; end if;
  execute replace(src, a, b);
end $$;
