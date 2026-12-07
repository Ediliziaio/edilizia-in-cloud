-- Articoli quasi uguali nello stesso magazzino (07/12/2026, seguito di 20290820220000).
--
-- La finestra dell'articolo proponeva l'unione solo a nome identico. In un'azienda demo restavano
-- coppie come «Cemento 32.5 - sacco 25 kg» / «Cemento 32.5 sacco 25kg» o «Stucco fughe - confezione
-- 5 kg» / «Stucco fughe 5 kg»: stesso materiale, stessa unità, caricati da due import diversi.
--
-- magazzino_chiave_nome(nome) toglie maiuscole, punteggiatura, spazi e le parole di confezione
-- (sacco, confezione, conf, pz, da, di, x): le due scritte sopra danno la stessa chiave.
-- magazzino_articoli_simili(id) restituisce gli articoli dello stesso magazzino con la stessa chiave
-- e la stessa unità, non a matricola. Gira con i permessi di chi chiama (vede solo ciò che vede già);
-- l'unione resta di magazzino_unisci_articoli, con tutti i suoi controlli. Censimento del 07/12/2026
-- su tutte le aziende: 5 gruppi, tutti nella demo, nessun falso positivo.

create or replace function public.magazzino_chiave_nome(p_nome text)
returns text
language sql
immutable
parallel safe
set search_path = pg_catalog
as $f$
  select regexp_replace(
           regexp_replace(lower(coalesce(p_nome, '')),
                          '\m(sacco|sacchi|conf|confezione|confezioni|pz|da|di|x)\M', '', 'g'),
           '[^a-z0-9]+', '', 'g')
$f$;

create or replace function public.magazzino_articoli_simili(p_id uuid)
returns table (id uuid, name text, internal_code text, quantity numeric, unita_misura text, nome_identico boolean)
language sql
stable
security invoker
set search_path = public, pg_temp
as $f$
  select s.id, s.name, s.internal_code, s.quantity::numeric, s.unita_misura,
         lower(btrim(regexp_replace(s.name, '\s+', ' ', 'g'))) = lower(btrim(regexp_replace(t.name, '\s+', ' ', 'g')))
    from warehouse_stock t
    join warehouse_stock s
      on s.company_id = t.company_id
     and s.warehouse_id = t.warehouse_id
     and s.id <> t.id
     and public.magazzino_chiave_nome(s.name) = public.magazzino_chiave_nome(t.name)
     and public.ddt_unita(s.unita_misura) is not distinct from public.ddt_unita(t.unita_misura)
     and coalesce(s.tracking_mode, '') <> 'serialized'
   where t.id = p_id
     and coalesce(t.tracking_mode, '') <> 'serialized'
     and public.magazzino_chiave_nome(t.name) <> ''
   order by s.name
   limit 20
$f$;

revoke all on function public.magazzino_chiave_nome(text) from public, anon;
grant execute on function public.magazzino_chiave_nome(text) to authenticated, service_role;
revoke all on function public.magazzino_articoli_simili(uuid) from public, anon;
grant execute on function public.magazzino_articoli_simili(uuid) to authenticated, service_role;
