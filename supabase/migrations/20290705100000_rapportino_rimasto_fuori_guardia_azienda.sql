-- `rapportino_rimasto_fuori` è SECURITY DEFINER ed eseguibile da `authenticated`, ma non
-- controllava azienda e permessi: la guardia mancava del tutto.
-- Ora è la stessa della vista che la usa (`v_rapportini_da_rendicontare`): vedere la commessa e
-- avere «Venduto e importi». Il service role resta libero, per edge function e trigger.
-- Chi non ha diritto riceve un elenco vuoto, come già accade per un rapportino non approvato.
-- Regola: una SECURITY DEFINER aperta ad `authenticated` porta la guardia nel proprio corpo.
create or replace function public.rapportino_rimasto_fuori(p_rapportino_id uuid)
 returns table(sorgente text, riferimento_id uuid, descrizione text, quantita numeric, unita text, vendita_proposta numeric, motivo text)
 language plpgsql
 stable security definer
 set search_path to ''
as $function$
declare v_r record;
begin
  select cr.order_id, cr.company_id, cr.data_lavoro, cr.approvato, cr.annullato_at,
         cr.mezzi_usati, cr.materiali_usati
    into v_r
    from public.campo_rapportini cr
   where cr.id = p_rapportino_id;
  if not found or not coalesce(v_r.approvato, false) or v_r.annullato_at is not null then
    return;
  end if;
  if not exists (select 1 from public.orders o where o.id = v_r.order_id and o.deleted_at is null) then
    return;
  end if;

  -- Dentro una definer `current_user` è il proprietario: il ruolo vero si legge da auth.role().
  if coalesce(auth.role(), '') <> 'service_role' then
    if not public.puo_vedere_commessa(v_r.order_id) then
      return;
    end if;
    if not coalesce((private.office_order_rights(v_r.order_id) ->> 'amounts')::boolean, false) then
      return;
    end if;
  end if;

  return query
  select 'manodopera'::text,
         c.employee_id,
         coalesce(c.persona, 'Manodopera')::text,
         c.quantita,
         'ora'::text,
         null::numeric,
         c.motivo
    from public.appalto_righe_da_rapportino_calcola(p_rapportino_id) c
   where not exists (
     select 1
       from public.appalto_rendiconto_righe rr
      where (rr.rapportino_id = p_rapportino_id
             and rr.voce_libera_id is null
             and rr.mezzo_id is null
             and rr.employee_id is not distinct from c.employee_id
             and rr.maggiorazione_pct = coalesce(c.maggiorazione_pct, 0))
         or (rr.rapportino_id is null
             and rr.order_id = v_r.order_id
             and rr.data = v_r.data_lavoro
             and c.employee_id is not null
             and rr.employee_id = c.employee_id));

  return query
  select 'voce_libera'::text,
         v.id,
         v.descrizione,
         v.quantita,
         v.unita,
         coalesce(v.vendita_unitaria, v.vendita_proposta),
         case
           when coalesce(v.vendita_unitaria, 0) <= 0
             then 'Prezzo di vendita non indicato: mettilo sulla voce, oppure scrivi la riga a mano'
         end
    from public.rapportino_voci_libere v
   where v.rapportino_id = p_rapportino_id
     and not exists (
       select 1 from public.appalto_rendiconto_righe rr where rr.voce_libera_id = v.id);

  return query
  with usati as (
    select case when m->>'mezzo_id' ~* '^[0-9a-f-]{36}$' then (m->>'mezzo_id')::uuid end as mezzo_id,
           coalesce(nullif(btrim(m->>'nome'), ''), 'Mezzo') as nome,
           case when m->>'ore' ~ '^[0-9]+([.,][0-9]+)?$' then replace(m->>'ore', ',', '.')::numeric end as ore
      from jsonb_array_elements(
             case when jsonb_typeof(v_r.mezzi_usati) = 'array' then v_r.mezzi_usati else '[]'::jsonb end) m
  ), viaggi as (
    select nullif(btrim(v.viaggio->>'mezzo'), '') as mezzo_nominato
      from public.rapportino_voci_libere v
     where v.rapportino_id = p_rapportino_id and v.viaggio is not null
  ), con_prezzo as (
    select u.*,
           mz.id as mezzo_vero,
           mz.tariffa_id,
           nullif((private.prezzo_voce_commessa_raw(v_r.order_id, mz.tariffa_id, v_r.data_lavoro)->>'prezzo')::numeric, 0) as prezzo
      from usati u
      left join public.mezzi mz on mz.id = u.mezzo_id
  )
  select 'mezzo'::text,
         p.mezzo_id,
         p.nome,
         p.ore,
         'ora'::text,
         p.prezzo,
         case
           when p.mezzo_vero is null then 'Mezzo non più in anagrafica: scrivi la riga a mano'
           when p.tariffa_id is null then 'Il mezzo non ha una voce di listino per la vendita: impostala sulla scheda del mezzo, oppure scrivi la riga a mano'
           when p.prezzo is null then 'Prezzo del mezzo da definire nel listino'
           when coalesce(p.ore, 0) <= 0 then 'Ore del mezzo non indicate nel rapportino'
           when exists (select 1 from viaggi vg where vg.mezzo_nominato is null)
             then 'Forse già fatturato come voce di trasporto scritta a mano: controlla prima di creare la riga'
         end
    from con_prezzo p
   where not exists (
       select 1 from viaggi vg
        where vg.mezzo_nominato is not null
          and p.nome ilike '%' || vg.mezzo_nominato || '%')
     and not exists (
       select 1 from public.appalto_rendiconto_righe rr
        where rr.rapportino_id = p_rapportino_id
          and rr.mezzo_id is not null
          and rr.mezzo_id is not distinct from p.mezzo_id);

  return query
  with usati as (
    select coalesce(nullif(btrim(m->>'nome'), ''), 'Materiale') as nome,
           case when m->>'quantita' ~ '^[0-9]+([.,][0-9]+)?$' then replace(m->>'quantita', ',', '.')::numeric end as q,
           coalesce(nullif(btrim(m->>'unita'), ''), 'cad') as unita
      from jsonb_array_elements(
             case when jsonb_typeof(v_r.materiali_usati) = 'array' then v_r.materiali_usati else '[]'::jsonb end) m
  )
  select 'materiale'::text, null::uuid, u.nome, u.q, u.unita, null::numeric,
         'I materiali segnati in cantiere non si valorizzano da soli: aggiungili come voce del rapportino, oppure scrivi la riga a mano'::text
    from usati u;
end;
$function$;
