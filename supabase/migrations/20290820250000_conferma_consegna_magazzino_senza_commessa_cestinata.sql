begin;
-- Consegna a magazzino: niente commessa nel cestino (07/12/2026).
--
-- ddt_conferma_consegna prende la commessa della riga o, in mancanza, quella della bolla:
-- v_order := coalesce(order_id della riga, d.order_id). Per il cantiere la vuole attiva e
-- altrimenti rifiuta; per il magazzino no, e una consegna a magazzino di una bolla la cui commessa
-- è nel cestino nasceva attaccata a quella commessa (provato in una demo: 200 mattoni caricati in
-- magazzino, consegna «della» commessa cestinata, e la schermata mostrava un link «Commessa»).
-- Il movimento di magazzino era giusto (order_id vuoto): sbagliato solo il legame della consegna.
--
-- Da qui un ingresso a magazzino con una commessa non attiva resta senza commessa. Il reso no:
-- deve combaciare con la consegna originale, qualunque commessa abbia.
-- Si aggiunge una riga dopo il controllo del cantiere, nelle due copie della funzione, conservando
-- contratto e permessi.
do $cestino$
declare
 f regprocedure; prima record; dopo record; definizione text;
 ancora text := $a$if v_dest='cantiere' and not exists(select 1 from orders where id=v_order and company_id=d.company_id and deleted_at is null) then raise exception 'Scegli una commessa attiva di questa azienda'; end if;$a$;
 aggiunta text := $b$
  if v_dest='magazzino' and v_tipo='ingresso' and v_order is not null and not exists(select 1 from orders where id=v_order and company_id=d.company_id and deleted_at is null) then v_order:=null; end if;$b$;
begin
 -- Le copie si cercano nel catalogo, non per nome (07/12/2026). Il numero in
 -- `commercial_raw_rpc_1162442` è l'OID di QUESTO database: in una ricostruzione
 -- da zero non esiste, `to_regprocedure` torna NULL e l'eccezione fermava la
 -- replica — il CI «Complete offline database reconstruction» si è fermato qui, e
 -- con esso ogni PR aperto. Stesso difetto di 20290818100000/110000 (corretto da
 -- 20290818120000) e di 20290820200000/210000/230000.
 -- Si prendono le copie che hanno ancora il testo vecchio e non portano già la
 -- correzione. Se non ce n'è nessuna — già corrette, o non ancora create in questo
 -- punto della replica — non si fa niente e non si alza un'eccezione: fermare la
 -- ricostruzione è peggio del difetto che si sta correggendo.
 for f in
   select p.oid::regprocedure
     from pg_proc p
     join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'private'
      and p.proname ~ '^commercial_(raw|rls)_rpc_[0-9]+$'
      and position(ancora in p.prosrc) > 0
      and position(btrim(aggiunta, E'\n ') in p.prosrc) = 0
    order by p.proname
 loop
  select * into strict prima from pg_proc where oid = f;
  definizione := pg_get_functiondef(f);
  if position(btrim(aggiunta, E'\n ') in definizione) > 0 then continue; end if;  -- già fatta
  if cardinality(string_to_array(definizione, ancora)) <> 2 then
    raise exception 'Controllo della commessa non riconosciuto in %', f using errcode = '55000';
  end if;
  execute replace(definizione, ancora, ancora || aggiunta);
  select * into strict dopo from pg_proc where oid = f;
  if row(prima.proowner, prima.proacl, prima.proconfig, prima.prosecdef, prima.proargtypes, prima.prorettype, prima.prolang, prima.provolatile)
     is distinct from row(dopo.proowner, dopo.proacl, dopo.proconfig, dopo.prosecdef, dopo.proargtypes, dopo.prorettype, dopo.prolang, dopo.provolatile)
  then raise exception 'Contratto di % alterato', f using errcode = '55000'; end if;
 end loop;
end $cestino$;

-- Le consegne a magazzino già legate a una commessa nel cestino (2 il 07/12/2026, in una demo).
-- 07/12/2026: `begin;`/`commit;` espliciti. `apply_migration` avvolge da sé il file, il deploy delle
-- migrazioni dei rami di anteprima no, e là i due `set local` qui sotto non varrebbero niente.
set local lock_timeout = '3s';
set local statement_timeout = '60s';
update public.ddt_consegne c
   set order_id = null
  from public.orders o
 where o.id = c.order_id and o.deleted_at is not null
   and c.destinazione = 'magazzino' and c.tipo = 'ingresso'
   and not exists (select 1 from public.ddt_consegne figlio where figlio.consegna_origine_id = c.id);
commit;
