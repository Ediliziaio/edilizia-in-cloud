-- Created locally with `supabase migration new pos_fonti_integrali_guardia`.
-- Renumbered after 20290802100000 to preserve the repository's existing migration order.
-- No data backfill, permissions or RLS changes; old clients must not strip the new source format.
set local lock_timeout='3s';
set local statement_timeout='60s';

create or replace function public.pos_ha_fonti_integrali(_contenuto jsonb)
returns boolean language sql immutable security invoker set search_path=public as $$
 select exists (
  select 1 from jsonb_array_elements(case when jsonb_typeof(_contenuto->'lavorazioni')='array' then _contenuto->'lavorazioni' else '[]'::jsonb end) l
  where jsonb_typeof(l->'fonti_scheda')='object' and ((l->'fonti_scheda') ? 'accorpamento'
   or exists (
    select 1 from jsonb_array_elements(case when jsonb_typeof(l->'fonti_scheda'->'computo'->'voci')='array' then l->'fonti_scheda'->'computo'->'voci' else '[]'::jsonb end) v
    where jsonb_typeof(v)='object' and v ?| array['descrizione_integrale','descrizione_oltre_limite','caratteri_descrizione']
   ))
 );
$$;
revoke all on function public.pos_ha_fonti_integrali(jsonb) from public,anon;
grant execute on function public.pos_ha_fonti_integrali(jsonb) to authenticated,service_role;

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
   raise exception 'Questo documento contiene fonti integrali o accorpamenti: ricarica l’editor aggiornato prima di salvare' using errcode='40001';
  end if;
 end if;
 if public.pos_ha_fonti_integrali(new.contenuto) and new.contenuto->'versione_fonti_integrali' is distinct from '1'::jsonb then
  raise exception 'Le fonti integrali e gli accorpamenti richiedono l’editor aggiornato' using errcode='40001';
 end if;
 return new;
end$$;
revoke all on function public.pos_fonti_integrali_guardia() from public,anon,authenticated;

create trigger pos_fonti_integrali_guardia before insert or update of contenuto,document_type
on public.pos_documents for each row execute function public.pos_fonti_integrali_guardia();
create trigger pos_modelli_fonti_integrali_guardia before insert or update of contenuto
on public.pos_modelli_aziendali for each row execute function public.pos_fonti_integrali_guardia();

-- Preserve the existing strict model allowlist and every version check, adding only this optional marker.
alter table public.pos_modelli_aziendali drop constraint if exists pos_modelli_aziendali_contenuto_check;
alter table public.pos_modelli_aziendali add constraint pos_modelli_aziendali_contenuto_check check (
 jsonb_typeof(contenuto)='object' and contenuto ? 'lavorazioni'
 and (contenuto - 'lavorazioni' - 'versione_modello' - 'versione_requisiti_addetti' - 'versione_tecnica' - 'versione_fonti_tecniche' - 'versione_mezzi' - 'versione_documenti_mezzi' - 'versione_fonti_integrali')='{}'::jsonb
 and coalesce(contenuto->'versione_modello','1'::jsonb)='1'::jsonb
 and coalesce(contenuto->'versione_requisiti_addetti','1'::jsonb)='1'::jsonb
 and coalesce(contenuto->'versione_tecnica','1'::jsonb)='1'::jsonb
 and coalesce(contenuto->'versione_fonti_tecniche','1'::jsonb)='1'::jsonb
 and coalesce(contenuto->'versione_mezzi','1'::jsonb)='1'::jsonb
 and coalesce(contenuto->'versione_documenti_mezzi','1'::jsonb)='1'::jsonb
 and coalesce(contenuto->'versione_fonti_integrali','1'::jsonb)='1'::jsonb
 and jsonb_typeof(contenuto->'lavorazioni')='array'
 and jsonb_array_length(contenuto->'lavorazioni')>0
);
notify pgrst,'reload schema';
