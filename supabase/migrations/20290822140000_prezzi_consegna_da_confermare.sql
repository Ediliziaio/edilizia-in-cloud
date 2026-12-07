-- L4b, seguito (07/12/2026): «consegna» aveva due casi dentro, e un messaggio solo.
--
-- Misura del 07/12: 58 fatture ferme su «consegna», tutte con la bolla MAI confermata (stato
-- «ricevuto», nessuna consegna in ingresso; 50 per un cantiere, 8 per il magazzino, da settembre).
-- L'avviso diceva «Controlla la consegna confermata e associa il materiale alla commessa»: chi
-- lo legge cerca una consegna che non c'è. Il gesto che manca è uno solo, confermare la bolla.
--
-- Ora: nessuna consegna in ingresso sulla bolla → «consegna_da_confermare»; consegna confermata
-- ma diversa dalla riga (quantità, unità, destinazione) → «consegna», come prima.
-- `ddt_prezzi_stato` ricalcola dal vivo anche il motivo nuovo: confermata la bolla, l'avviso sparisce
-- senza aspettare la coda.

do $$
declare
  f regprocedure := 'private.ddt_piano_prezzi_riferimento(uuid,integer)'::regprocedure;
  src text := pg_get_functiondef(f);
  a text := $a$        return private.ddt_prezzi_esito('consegna',id_ddt,voce.n);$a$;
  b text := $b$        -- 07/12/2026: bolla mai confermata ≠ consegna confermata diversa dalla riga.
        return private.ddt_prezzi_esito(
          case when not exists (select 1 from public.ddt_consegne k
                                 where k.ddt_id=id_ddt and k.company_id=f.company_id and k.tipo='ingresso')
               then 'consegna_da_confermare' else 'consegna' end,
          id_ddt,voce.n);$b$;
begin
  if position('consegna_da_confermare' in src) > 0 then return; end if;
  if position(a in src) = 0 then raise exception 'ddt_piano_prezzi_riferimento: esito consegna non trovato'; end if;
  execute replace(src, a, b);
end $$;

do $$
declare
  f regprocedure := 'private.ddt_prezzi_stato(uuid)'::regprocedure;
  src text := pg_get_functiondef(f);
  a text := $a$'riferimento_riga','consegna','articolo'$a$;
  b text := $b$'riferimento_riga','consegna','consegna_da_confermare','articolo'$b$;
begin
  if position('consegna_da_confermare' in src) > 0 then return; end if;
  if position(a in src) = 0 then raise exception 'ddt_prezzi_stato: elenco dei motivi non trovato'; end if;
  execute replace(src, a, b);
end $$;
