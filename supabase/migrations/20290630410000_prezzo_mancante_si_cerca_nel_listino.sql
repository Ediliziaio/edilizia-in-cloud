-- Il prezzo che manca: si cerca nel listino da dentro la riga, e la manodopera si sceglie una volta
-- ───────────────────────────────────────────────────────────────────────────────────────────────
-- 28/11/2026, guardando i dati veri invece delle impressioni.
--
-- COSA MANCA, IN NUMERI (tutte le aziende con rapportini):
--   * **mezzi**: 40 su 44 in Demo Azienda 2, 26 su 38 in Vulcano, 10 su 10 in Bonarrigo non hanno
--     una voce di listino collegata. Finché nessuno la collega, ogni riga «mezzo» nasce a zero.
--   * **manodopera**: `orders.tariffa_manodopera_id` — il campo che decide il prezzo delle ore di
--     una commessa — è scritto su **4 commesse su 212** in Demo 2, 1 su 88 in Vulcano, 0 su 2 in
--     Bonarrigo. Non per distrazione: **nessuna pagina dell'app lo scrive**, e la colonna non è
--     nemmeno in `orders_visibili`, quindi dal browser non si legge né si scrive. Si poteva mettere
--     solo da SQL. Il ripiego del 28/11 (`private.voce_manodopera_predefinita`) salva il caso in
--     cui la candidata è **una sola**: con 14 voci di manodopera nel listino generale di Demo 2 non
--     lo è, e la riga resta «prezzo da definire».
--   * **materiali**: si agganciano solo per nome identico.
--
-- COSA FA QUESTA MIGRAZIONE. Due porte, nessun indovinello:
--   1. `voci_listino_simili(commessa, testo, categoria)` — le voci che somigliano a quello che c'è
--      scritto nella riga, committente prima e generale poi, con la somiglianza (pg_trgm). È la
--      stessa idea di `mezzo_voci_suggerite`, ma parte dal testo della riga, così vale per la
--      manodopera, i materiali e le voci libere, non solo per i mezzi. Propone: applicare è
--      dell'interfaccia, e il prezzo resta quello della voce.
--   2. `commessa_voce_manodopera_imposta(commessa, voce)` — scrive `orders.tariffa_manodopera_id`
--      dall'app, la prima volta da quando esiste. Da lì in avanti le ore di quella commessa hanno
--      un prezzo da sole, in ogni rendiconto e in ogni rapportino.
-- Idempotente.

SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

create or replace function public.voci_listino_simili(
  p_order uuid, p_testo text, p_categoria text default null, p_limite integer default 8)
returns table (
  listino_voce_id uuid,
  appalto_tariffa_id uuid,
  descrizione text,
  unita text,
  prezzo numeric,
  fonte text,
  somiglianza real
)
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  o record;
  v_nome text := private.nome_confrontabile(p_testo);
  -- I tipi del listino generale che hanno senso per quella categoria di riga: fuori i noli quando
  -- si cercano delle ore, fuori la manodopera quando si cerca un mezzo.
  v_tipi text[] := case p_categoria
    when 'manodopera' then array['manodopera', 'posa']
    when 'mezzo' then array['nolo', 'altro', 'trasporto']
    when 'trasporto' then array['trasporto', 'nolo', 'altro']
    else null
  end;
begin
  if v_nome is null then return; end if;
  select x.id, x.company_id, x.customer_id, x.appalto_contratto_id into o
    from public.orders x where x.id = p_order and x.deleted_at is null;
  if not found then return; end if;
  if (select auth.uid()) is null
     or public.utente_bloccato() or public.utente_e_cliente_esterno()
     or not public.puo_vedere_commessa(p_order)
     or not public.has_permission_for_company((select auth.uid()), 'can_view_order_amounts', o.company_id) then
    return;
  end if;

  return query
    select null::uuid, at.id, at.descrizione, at.unita_misura, at.prezzo_unitario, 'committente'::text,
           public.similarity(private.nome_confrontabile(at.descrizione), v_nome) as somiglianza
      from public.appalto_tariffe at
      join public.appalto_contratti c on c.id = at.contratto_id and c.company_id = o.company_id
     where at.attivo
       and (c.id = o.appalto_contratto_id
            or (o.customer_id is not null and c.committente_id = o.customer_id and c.attivo))
       and public.similarity(private.nome_confrontabile(at.descrizione), v_nome) > 0.12
    union all
    select ta.id, null::uuid, ta.nome, ta.unita, ta.prezzo_vendita, 'generale'::text,
           public.similarity(private.nome_confrontabile(ta.nome), v_nome) as somiglianza
      from public.tariffe_aziendali ta
     where ta.company_id = o.company_id and coalesce(ta.attivo, true)
       and (v_tipi is null or ta.tipo = any(v_tipi))
       and public.similarity(private.nome_confrontabile(ta.nome), v_nome) > 0.12
     order by 7 desc, 3
     limit greatest(1, least(coalesce(p_limite, 8), 25));
end;
$function$;

revoke all on function public.voci_listino_simili(uuid, text, text, integer) from public, anon;
grant execute on function public.voci_listino_simili(uuid, text, text, integer) to authenticated;

comment on function public.voci_listino_simili(uuid, text, text, integer) is
  'Le voci di listino che somigliano al testo di una riga di rendiconto: committente prima, poi generale (filtrato per la categoria della riga). Propone, non applica.';

create or replace function public.commessa_voce_manodopera_imposta(p_order uuid, p_voce uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_company uuid;
  v_t record;
begin
  v_company := private.rendiconto_giornaliero_puo_scrivere(p_order);
  if p_voce is not null then
    select t.id, t.nome, t.prezzo_vendita, t.unita into v_t
      from public.tariffe_aziendali t
     where t.id = p_voce and t.company_id = v_company and coalesce(t.attivo, true);
    if not found then raise exception 'Voce di listino inesistente per questa azienda' using errcode = '23514'; end if;
  end if;
  update public.orders set tariffa_manodopera_id = p_voce, updated_at = now() where id = p_order;
  return jsonb_build_object(
    'tariffa_manodopera_id', p_voce,
    'descrizione', v_t.nome,
    'prezzo', v_t.prezzo_vendita,
    'unita', v_t.unita);
end;
$function$;

revoke all on function public.commessa_voce_manodopera_imposta(uuid, uuid) from public, anon;
grant execute on function public.commessa_voce_manodopera_imposta(uuid, uuid) to authenticated, service_role;

comment on function public.commessa_voce_manodopera_imposta(uuid, uuid) is
  'La voce di listino che vale per le ore di questa commessa (orders.tariffa_manodopera_id): prima del 28/11/2026 si poteva scrivere solo da SQL.';
