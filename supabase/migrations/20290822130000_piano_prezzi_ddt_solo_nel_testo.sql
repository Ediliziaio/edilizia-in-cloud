-- L4b, seguito (07/12/2026): fattura con XML ma senza DatiDDT, che cita i DDT solo nel testo delle
-- righe («Rif. DDT 486/25»). Il piano rispondeva «riferimento_ddt» («Controlla numero e data del
-- DDT nell'XML»): 82 fatture in coda, nessuna con un DatiDDT da controllare. Il motivo vero è che
-- la bolla citata non è in casa: «ddt_mancante», che porta a «Collega DDT» e «Crea la bolla dalla
-- fattura». Resta «riferimento_ddt» quando non c'è nemmeno un DDT citato nel testo.

do $$
declare
  f regprocedure := 'private.ddt_piano_prezzi_riferimento(uuid,integer)'::regprocedure;
  src text := pg_get_functiondef(f);
  a text := $a$  if cardinality(ddts)=0 then return private.ddt_prezzi_esito('riferimento_ddt'); end if;$a$;
  b text := $b$  if cardinality(ddts)=0 then
    -- 07/12/2026 (L4b, DDT solo nel testo): citato nelle righe e mai caricato.
    return private.ddt_prezzi_esito(
      case when exists (select 1 from public.fattura_ddt l where l.fattura_ricevuta_id=f.id and l.company_id=f.company_id
                          and l.ddt_ricezione_id is null)
           then 'ddt_mancante' else 'riferimento_ddt' end,
      null, null,
      (select l.numero_ddt from public.fattura_ddt l where l.fattura_ricevuta_id=f.id and l.company_id=f.company_id
          and l.ddt_ricezione_id is null order by l.data_ddt nulls last, l.numero_ddt limit 1));
  end if;$b$;
begin
  if position('DDT solo nel testo' in src) > 0 then return; end if;
  if position(a in src) = 0 then raise exception 'ddt_piano_prezzi_riferimento: controllo DatiDDT non riconosciuto'; end if;
  execute replace(src, a, b);
end $$;
