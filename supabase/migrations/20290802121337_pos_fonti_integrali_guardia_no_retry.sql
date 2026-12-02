-- Forward correction of 20290802110000, already applied: do not rewrite that migration.
-- Created locally with `supabase migration new pos_fonti_integrali_guardia_no_retry`.
-- Renumbered to the reserved version after the existing POS guard migration.
-- Application conflicts use HTTP 409 without requesting serialization retries from the gateway.
-- DDL only: same function identity, permissions, SECURITY INVOKER, trigger bindings and data.
set local lock_timeout='3s';
set local statement_timeout='60s';

create or replace function public.pos_fonti_integrali_guardia()
returns trigger language plpgsql security invoker set search_path=public as $$
begin
 if tg_table_name='pos_documents' then
  if coalesce(new.document_type,'pos')<>'pos' then
   if tg_op='INSERT' then return new;end if;
   if coalesce(old.document_type,'pos')<>'pos' then return new;end if;
  end if;
 end if;
 if new.contenuto ? 'versione_fonti_integrali' and new.contenuto->'versione_fonti_integrali' is distinct from '1'::jsonb then
  raise exception 'Versione delle fonti integrali non supportata: aggiorna il gestionale' using errcode='22023';
 end if;
 if tg_op='UPDATE' then
  if (old.contenuto ? 'versione_fonti_integrali' or public.pos_ha_fonti_integrali(old.contenuto))
   and new.contenuto->'versione_fonti_integrali' is distinct from '1'::jsonb then
   raise exception 'Questo documento contiene fonti integrali o accorpamenti: ricarica l’editor aggiornato prima di salvare' using errcode='PT409';
  end if;
 end if;
 if public.pos_ha_fonti_integrali(new.contenuto) and new.contenuto->'versione_fonti_integrali' is distinct from '1'::jsonb then
  raise exception 'Le fonti integrali e gli accorpamenti richiedono l’editor aggiornato' using errcode='PT409';
 end if;
 return new;
end$$;
