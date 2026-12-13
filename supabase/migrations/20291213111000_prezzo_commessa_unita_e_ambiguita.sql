-- Evoluzione della funzione di 20290318120100 e del collegamento per nome di 20290901340000.
create or replace function private.prezzo_voce_commessa_raw(p_order uuid, p_tariffa uuid, p_data date)
returns jsonb
language plpgsql
stable security definer
set search_path to ''
as $$
declare
  o record; t record; a record;
  v_data date := coalesce(p_data, current_date);
  v_fonte text; v_prezzo numeric;
begin
  select x.id, x.company_id, x.customer_id, x.appalto_contratto_id into o
    from public.orders x where x.id = p_order and x.deleted_at is null;
  if not found then return null; end if;

  -- Le RPC delegate con SECURITY INVOKER mantengono il contesto dell'azienda.
  if current_setting('role', true) = 'authenticated' then
    if auth.uid() is null or o.company_id is distinct from public.get_my_company_id() then
      return null;
    end if;
  end if;

  select x.id, x.codice, x.nome,
         case when nullif(x.unita_fatturazione, '') is null
                   or (x.unita_fatturazione = 'pz' and nullif(x.unita, '') is not null and x.unita <> 'pz')
              then x.unita else x.unita_fatturazione end as unita, nullif(x.prezzo_vendita, 0) as prezzo,
         coalesce(nullif(x.costo_interno, 0), nullif(x.prezzo_costo, 0), nullif(x.costo_default, 0)) as costo
    into t
    from public.tariffe_aziendali x
   where x.id = p_tariffa and x.company_id = o.company_id;
  if not found then return null; end if;

  -- Il contratto legato alla commessa vince; altrimenti quello in vigore del committente della commessa.
  -- Prima il contratto fissato sulla commessa. Non trasferire quantità tra unità
  -- diverse per somiglianza del nome. Solo una corrispondenza univoca è automatica.
  select at.id, count(*) over (partition by at.contratto_id, at.tariffa_id is null,
         tc.prezzo_unitario is not null) as candidati, at.tariffa_id is null as per_nome, at.prezzo_unitario, at.unita_misura, at.contratto_id, tc.prezzo_unitario as prezzo_cantiere,
         coalesce(at.maggiorazione_straordinario_pct, c.maggiorazione_straordinario_pct, 0) as magg
    into a
    from public.appalto_tariffe at
    join public.appalto_contratti c on c.id = at.contratto_id and c.company_id = o.company_id
    left join public.appalto_tariffe_commessa tc on tc.company_id = o.company_id and tc.order_id = o.id and tc.tariffa_id = at.id
   where at.company_id = o.company_id
     and (at.tariffa_id = t.id or (
       at.tariffa_id is null and private.nome_voce_normale(at.descrizione) = private.nome_voce_normale(t.nome)
       and nullif(private.unita_normale(at.unita_misura), '') = private.unita_normale(t.unita)))
     and at.attivo
     and (at.valido_dal is null or at.valido_dal <= v_data)
     and (at.valido_al is null or at.valido_al >= v_data)
     and (c.id = o.appalto_contratto_id
          or (o.customer_id is not null and c.committente_id = o.customer_id and c.attivo
              and (c.valido_dal is null or c.valido_dal <= v_data)
              and (c.valido_al is null or c.valido_al >= v_data)))
   order by coalesce(c.id = o.appalto_contratto_id, false) desc,
            (at.tariffa_id is not null) desc, (tc.prezzo_unitario is not null) desc,
            c.valido_dal desc nulls last, at.ordine, at.id
   limit 1;

  if a.per_nome and a.candidati > 1 then
    v_fonte := 'mancante'; v_prezzo := null;
    a.id := null; a.contratto_id := null;
  elsif a.id is not null and a.prezzo_cantiere is not null then
    v_fonte := 'cantiere'; v_prezzo := a.prezzo_cantiere;
  elsif a.id is not null then
    v_fonte := 'committente'; v_prezzo := a.prezzo_unitario;
  elsif t.prezzo is not null then
    v_fonte := 'generale'; v_prezzo := t.prezzo;
  else
    v_fonte := 'mancante'; v_prezzo := null;
  end if;

  return jsonb_build_object(
    'tariffa_id', t.id, 'codice', t.codice, 'descrizione', t.nome,
    'unita', case when a.id is not null then a.unita_misura else coalesce(nullif(btrim(t.unita), ''), 'cad') end,
    'unita_generale', coalesce(nullif(btrim(t.unita), ''), 'cad'),
    'unita_diverse', a.id is not null and private.unita_normale(a.unita_misura) <> private.unita_normale(t.unita),
    'abbinamento_ambiguo', coalesce(a.per_nome and a.candidati > 1, false),
    'prezzo', v_prezzo, 'fonte', v_fonte,
    'prezzo_generale', t.prezzo,
    'appalto_tariffa_id', a.id, 'contratto_id', a.contratto_id,
    'maggiorazione_straordinario_pct', case when a.id is not null then a.magg else 0 end,
    'costo_unitario', t.costo, 'data', v_data);
end $$;

-- Conserva l'eventuale grant esplicito usato dal ramo commercial_rls_rpc.
-- CREATE OR REPLACE non aggiunge privilegi ad authenticated nei DB che ne sono privi.
revoke all on function private.prezzo_voce_commessa_raw(uuid, uuid, date) from public, anon;
