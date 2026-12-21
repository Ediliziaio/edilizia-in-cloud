-- Mantiene l'aliquota esplicita, anche zero, durante la prima importazione.
do $$
declare
  fn regprocedure;
  corpo text;
  ramo text;
begin
  foreach ramo in array array['raw','rls'] loop
    fn := to_regprocedure(format('private.commercial_%s_rpc_%s(uuid,jsonb)', ramo,
      'public.generale_piano_nuova_versione(uuid,jsonb)'::regprocedure::oid));
    if fn is null then raise exception 'Funzione interna % assente', ramo; end if;
    corpo := pg_get_functiondef(fn);
    if strpos(corpo,'x.aliquota_iva') > 0 then continue; end if;
    corpo := replace(corpo,'mese, durata_mesi, ordine, nota)','mese, durata_mesi, ordine, nota, aliquota_iva)');
    corpo := replace(corpo,'else x.nota end','else x.nota end, x.aliquota_iva');
    corpo := replace(corpo,'ordine integer, nota text)','ordine integer, nota text, aliquota_iva numeric)');
    if strpos(corpo,'nota, aliquota_iva)') = 0 or strpos(corpo,'x.aliquota_iva') = 0
       or strpos(corpo,'nota text, aliquota_iva numeric)') = 0 then
      raise exception 'Struttura inattesa in %',fn;
    end if;
    execute corpo;
  end loop;
end $$;
