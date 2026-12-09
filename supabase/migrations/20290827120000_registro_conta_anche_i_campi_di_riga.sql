-- Il registro contava «0 documenti» per un campo sulla riga di materiale, anche quando era usato.
--
-- Nato dall'unione dei lotti, non da uno solo. `campi_personalizzati_uso()` (lotto 5,
-- `20290826150000`) conta i documenti leggendo `campo_rapportini.campi_extra`: era giusto quando
-- un modulo aveva due livelli. Il lotto 4 (`20290825130000`) ne ha aggiunto un terzo, i campi
-- sulla riga di materiale, i cui valori NON stanno in `campi_extra` ma dentro
-- `materiali_usati[].campi`. I due lotti non si sono mai visti, e il contatore è rimasto cieco su
-- un terzo dei campi: il registro elenca il campo (la definizione sta nel modulo, e quella la
-- vede), ma gli scrive accanto uno zero che non è vero.
--
-- Non è una fuga di dati né un errore: è un numero sbagliato detto con sicurezza, e il titolare
-- lo userebbe per decidere se un campo si può togliere. Verificato dal vivo su Demo Azienda 2 l'8
-- dicembre 2026: `col_lotto` (livello `riga_materiale`, valore `L-2026-44` scritto davvero su un
-- rapportino approvato) risultava `documenti_con_valore = 0`, mentre gli altri due campi dello
-- stesso modulo contavano 1. Dopo questa migrazione conta 1 anche lui.
--
-- La correzione aggiunge un terzo ramo a `documenti_moduli`, con la stessa forma degli altri due:
-- una riga per (documento, elenco di valori). Il `count(distinct d.id)` che segue era già scritto
-- per questo e non va toccato — un rapportino con lo stesso campo su cinque materiali conta UN
-- documento, non cinque.
--
-- Il resto della funzione è identico a `20290826150000`: si riscrive per intero perché
-- `create or replace function` non sa sostituire un pezzo di corpo.

create or replace function public.campi_personalizzati_uso()
returns table (provenienza text, company_id uuid, oggetto text, chiave text, documenti bigint)
language sql
stable
security definer
set search_path = public
as $$
  with chi as (
    select auth.uid() as uid
  ),
  az_campi as (
    select unnest(public.aziende_con_permesso('can_view_settings_customization')) as cid
    union
    select c.id from public.companies c, chi
     where chi.uid is not null and public.has_role(chi.uid, 'super_admin'::app_role)
  ),
  az_moduli as (
    select unnest(public.aziende_con_permesso('can_view_settings_orders')) as cid
    union
    select c.id from public.companies c, chi
     where chi.uid is not null and public.has_role(chi.uid, 'super_admin'::app_role)
  ),
  -- Impianto 1: un conteggio per definizione, sulle tre tabelle di valori.
  uso_campi as (
    select 'custom_field'::text as provenienza, f.company_id, f.object_type as oggetto, f.id::text as chiave,
           (select count(*) from public.marketing_contact_field_values v where v.field_id = f.id)
         + (select count(*) from public.marketing_opportunity_field_values v where v.field_id = f.id)
         + (select count(*) from public.entity_custom_field_values v where v.field_id = f.id) as documenti
      from public.marketing_custom_fields f
      join az_campi a on a.cid = f.company_id
  ),
  -- Impianto 2: i valori stanno nel documento, si contano i documenti che portano quella chiave.
  documenti_moduli as (
    -- Livelli «rapportino» e «fase»: i valori stanno in `campi_extra`.
    select r.company_id, r.id, 'modulo_rapportino'::text as oggetto, r.campi_extra as valori
      from public.campo_rapportini r
      join az_moduli a on a.cid = r.company_id
     where r.campi_extra <> '[]'::jsonb
    union all
    -- Livello «riga_materiale» (lotto 4): i valori stanno dentro ogni materiale dichiarato.
    -- Un rapportino compare una volta per materiale; il `count(distinct d.id)` più sotto lo
    -- riporta a un documento solo.
    select r.company_id, r.id, 'modulo_rapportino'::text, m->'campi'
      from public.campo_rapportini r
      join az_moduli a on a.cid = r.company_id,
           lateral jsonb_array_elements(r.materiali_usati) m
     where jsonb_typeof(r.materiali_usati) = 'array'
       and jsonb_typeof(m->'campi') = 'array'
       and m->'campi' <> '[]'::jsonb
    union all
    select o.company_id, o.id, 'modulo_verbale'::text, o.content->'valori'
      from public.order_acceptance_reports o
      join az_moduli a on a.cid = o.company_id
     where jsonb_typeof(o.content->'valori') = 'array'
  ),
  uso_moduli as (
    select 'modulo_cantiere'::text as provenienza, d.company_id, d.oggetto, v->>'chiave' as chiave,
           count(distinct d.id) as documenti
      from documenti_moduli d, jsonb_array_elements(d.valori) v
     where v->>'chiave' is not null
     group by 1, 2, 3, 4
  )
  select * from uso_campi
  union all
  select * from uso_moduli
$$;

revoke all on function public.campi_personalizzati_uso() from public, anon;
grant execute on function public.campi_personalizzati_uso() to authenticated;
comment on function public.campi_personalizzati_uso() is
  'Quanti documenti usano già ogni campo personalizzato, nei due impianti e nei tre livelli del modulo (rapportino, fase, riga di materiale). Solo conteggi, solo per le aziende dove chi chiede ha il permesso di vedere quei campi.';
