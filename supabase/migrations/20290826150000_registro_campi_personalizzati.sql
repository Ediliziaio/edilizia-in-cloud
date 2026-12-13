-- Registro unico dei campi personalizzati dell'azienda (lacuna M2 del piano del 08/12/2026).
--
-- UNA DEFINIZIONE IN UN POSTO, I VALORI DOVE STANNO ADESSO.
-- Questa migrazione non sposta nemmeno un valore: i campi dei rapportini e dei verbali restano dentro il
-- documento (`campo_rapportini.campi_extra`, `order_acceptance_reports.content->'valori'`) con la loro
-- etichetta e il loro tipo, e i campi di `marketing_custom_fields` restano nelle loro tabelle di valori.
-- Qui si unifica solo la VISTA: un elenco con le stesse colonne per i due impianti.
--
-- PERCHÉ LA VISTA LEGGE COI PERMESSI DI CHI CHIEDE (`security_invoker = true`).
-- Le due tabelle delle definizioni sono già protette come serve e `authenticated` ha il GRANT su tutte le
-- colonne che la vista legge (verificato il 08/12/2026):
--   · `marketing_custom_fields` — cinque regole di SELECT (personalizzazione, contatti/opportunità/commesse,
--     per oggetto) più due restrittive. Riscriverle qui vorrebbe dire duplicarle e vederle divergere.
--   · `moduli_cantiere` — `moduli_cantiere_lettura`, con GRANT di SELECT su tutte le colonne.
-- Quindi la vista NON filtra le righe da sé e NON legge niente su cui chi chiama non abbia il GRANT: la
-- regola di CLAUDE.md dice che in questo caso l'invoker è la protezione giusta (una vista da proprietario
-- qui dovrebbe reimplementare cinque regole, ed è così che il 10/11 sono usciti i costi di dieci aziende).
-- L'unica stretta in più è sui moduli: la regola della tabella li apre anche a chi ha solo «Commesse: vedi»
-- (serve all'app di cantiere), mentre il registro è una pagina di impostazioni e chiede
-- «Impostazioni commesse: vedi». Sta nella WHERE della vista, non toglie nessun GRANT.
--
-- PERCHÉ IL CONTEGGIO DEI DOCUMENTI PASSA DA UNA FUNZIONE DEFINER.
-- Le tabelle dei VALORI hanno permessi diversi da quelle delle definizioni: chi ha solo
-- «Personalizzazione: vedi» non legge `marketing_contact_field_values`, e `order_acceptance_reports` si
-- vede solo per le commesse visibili. Letto da invoker, il conteggio sarebbe parziale o zero senza dirlo.
-- Perciò `campi_personalizzati_uso()` è STABLE SECURITY DEFINER e si guarda da sé le aziende: conta solo
-- dove chi chiama ha il permesso giusto, e restituisce numeri, non dati.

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
  -- Aziende dove chi chiede può vedere i campi di ciascun impianto. Il super amministratore vede le
  -- aziende che la vista gli mostra già (ha una regola sua su entrambe le tabelle).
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
  -- Stessa lettura di `moduli_cantiere_conta_uso`, in un passaggio solo per tutti i moduli dell'azienda.
  documenti_moduli as (
    select r.company_id, r.id, 'modulo_rapportino'::text as oggetto, r.campi_extra as valori
      from public.campo_rapportini r
      join az_moduli a on a.cid = r.company_id
     where r.campi_extra <> '[]'::jsonb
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
  'Quanti documenti usano gia ogni campo personalizzato, nei due impianti. Solo conteggi, solo per le aziende dove chi chiede ha il permesso di vedere quei campi.';

-- I campi dei due impianti con le stesse colonne. `oggetto` usa `modulo_rapportino` e `modulo_verbale`:
-- `rapportino` è già un object_type di `marketing_custom_fields` e vuol dire un'altra cosa
-- (Rapportino Intervento, modulo assistenza), e due significati sulla stessa colonna sarebbero una trappola.
drop view if exists public.v_campi_personalizzati_azienda;
create view public.v_campi_personalizzati_azienda
with (security_invoker = true) as
-- Il conteggio si legge UNA volta: un `with` citato due volte viene materializzato.
with uso as (
  select * from public.campi_personalizzati_uso()
)
select
  'custom_field'::text as provenienza,
  f.company_id,
  f.object_type as oggetto,
  f.id::text as definizione_id,
  null::text as modulo_id,
  null::text as modulo_nome,
  f.id::text as chiave,
  f.name as nome,
  f.field_type as tipo,
  coalesce(f.is_required, false) as obbligatorio,
  coalesce(f.options, '{}'::text[]) as opzioni,
  null::text as unita,
  f.help_text as aiuto,
  null::text as chi_compila,
  null::text as livello,
  null::text as stampa,
  false as archiviato,
  coalesce(u.documenti, 0)::bigint as documenti_con_valore,
  f.created_at as aggiornato_il,
  '/azienda/impostazioni/campi-personalizzati'::text as gestito_in
from public.marketing_custom_fields f
left join uso u
  on u.provenienza = 'custom_field' and u.chiave = f.id::text
where f.deleted_at is null

union all

select
  'modulo_cantiere'::text as provenienza,
  m.company_id,
  case when m.tipo = 'verbale' then 'modulo_verbale' else 'modulo_rapportino' end as oggetto,
  m.id::text as definizione_id,
  m.id::text as modulo_id,
  m.nome as modulo_nome,
  c->>'chiave' as chiave,
  c->>'etichetta' as nome,
  c->>'tipo' as tipo,
  (c->>'obbligatorio')::boolean is true as obbligatorio,
  coalesce(array(select jsonb_array_elements_text(c->'opzioni')), '{}'::text[]) as opzioni,
  nullif(c->>'unita', '') as unita,
  nullif(c->>'aiuto', '') as aiuto,
  coalesce(nullif(c->>'chi', ''), 'tutti') as chi_compila,
  coalesce(nullif(c->>'livello', ''), 'rapportino') as livello,
  coalesce(nullif(c->>'stampa', ''), 'interno') as stampa,
  (c->>'archiviato')::boolean is true as archiviato,
  coalesce(u.documenti, 0)::bigint as documenti_con_valore,
  m.aggiornato_il,
  case when m.tipo = 'verbale'
       then '/azienda/impostazioni/rapportini-cantiere#verbali'
       else '/azienda/impostazioni/rapportini-cantiere#campi-propri' end as gestito_in
from public.moduli_cantiere m
cross join lateral jsonb_array_elements(case when jsonb_typeof(m.schema->'campi') = 'array' then m.schema->'campi' else '[]'::jsonb end) c
left join uso u
  on u.provenienza = 'modulo_cantiere'
 and u.company_id = m.company_id
 and u.oggetto = (case when m.tipo = 'verbale' then 'modulo_verbale' else 'modulo_rapportino' end)
 and u.chiave = c->>'chiave'
where m.deleted_at is null
  and c->>'chiave' is not null
  -- Il registro è una pagina di impostazioni: chi ha solo «Commesse: vedi» (l'app di cantiere) non lo legge.
  and public.has_permission_for_company((select auth.uid()), 'can_view_settings_orders', m.company_id);

grant select on public.v_campi_personalizzati_azienda to authenticated;
revoke all on public.v_campi_personalizzati_azienda from anon;
comment on view public.v_campi_personalizzati_azienda is
  'Registro unico: i campi personalizzati dell''azienda nei due impianti (marketing_custom_fields e moduli_cantiere). Legge coi permessi di chi chiede. Nessun valore e spostato: i valori dei rapportini restano in campo_rapportini.campi_extra.';
