-- Regole facoltative per accordi a misura. Nessuna riscrittura dello storico.
set local lock_timeout = '3s';
alter table public.generale_contratti
  add column if not exists accordo_unitario boolean not null default false,
  add column if not exists codice_ore text,
  add column if not exists codice_mezzo text,
  add column if not exists codice_attrezzatura text,
  add column if not exists pregresso_esterno numeric(14,2) not null default 0 check (pregresso_esterno >= 0);
alter table public.appalto_rendiconto_righe add column if not exists costo_unitario_analisi numeric(18,6);

-- Compatibilità con listini elaborati in double e arrotondati a due decimali
-- prima del coefficiente. Per i mezzi centesimi confrontare il prodotto
-- binario esatto con la soglia decimale, senza un secondo arrotondamento.
create or replace function private.analisi_unitaria(costo numeric, fattore numeric)
returns numeric language plpgsql immutable strict set search_path = '' as $$
declare
  x numeric := costo * fattore;
  prodotto float8;
  scala numeric;
  intero numeric;
begin
  if x>=1000000000000 or mod(x * 100, 1) <> 0.5 then return round(x,2); end if;
  prodotto := costo::float8 * fattore::float8;
  scala := power(2::numeric, greatest(0, 52 - floor(log(2, x))::int));
  intero := (prodotto * scala::float8)::bigint;
  if intero < x * scala or (intero = x * scala and mod(floor(x*100),2)=0)
    then return trunc(x,2); end if;
  return round(x,2);
end $$;

-- Prima si cerca il codice della risorsa. I codici orari di contratto
-- valgono solo per risorse senza codice e con unità compatibile.
create or replace function private.codice_accordo(c public.generale_contratti, categoria text, codice text, unita text)
returns text language sql immutable set search_path = '' as $$
  select lower(btrim(coalesce(nullif(btrim(codice),''),
    case when c.accordo_unitario and lower(btrim(unita)) in ('h','ora','ore') then
      case categoria when 'manodopera' then c.codice_ore when 'mezzo' then c.codice_mezzo
                     when 'voce' then c.codice_attrezzatura end end)))
$$;

create or replace function private.unita_accordo(u text) returns text language sql immutable set search_path = '' as $$
  select case when lower(btrim(u)) in ('h','ora','ore') then 'h' else lower(btrim(u)) end
$$;

revoke all on function private.analisi_unitaria(numeric,numeric) from public, anon, authenticated;
revoke all on function private.codice_accordo(public.generale_contratti,text,text,text) from public, anon, authenticated;
revoke all on function private.unita_accordo(text) from public, anon, authenticated;

create or replace function private.riga_prezzo_accordo() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  c public.generale_contratti;
  codice_risorsa text;
  costo numeric;
  pu numeric;
begin
  select k.* into c from public.orders o join public.generale_contratti k
    on k.generale_id=o.commessa_generale_id and k.company_id=o.company_id
    where o.id=new.order_id and o.deleted_at is null and k.accordo_unitario;
  new.costo_unitario_analisi := null;
  if not found or new.rendiconto_giornaliero_id is null or new.prezzo_a_mano or new.extra_contratto then return new; end if;
  select coalesce(nullif(btrim(t.codice),''),nullif(btrim(tt.codice),''),nullif(btrim(tl.codice),''))
    into codice_risorsa from (select 1) base
    left join public.appalto_tariffe t on t.id=new.tariffa_id and t.company_id=c.company_id
    left join public.tariffe_aziendali tt on tt.id=t.tariffa_id and tt.company_id=c.company_id
    left join public.tariffe_aziendali tl on tl.id=new.listino_voce_id and tl.company_id=c.company_id;
  select case when count(*)=1 then max(e.prezzo) end into pu
    from public.generale_elenco_prezzi e where e.generale_id=c.generale_id and e.analisi is null
      and lower(btrim(e.codice))=private.codice_accordo(c,new.categoria,codice_risorsa,new.unita_misura)
      and private.unita_accordo(e.unita_misura)=private.unita_accordo(new.unita_misura);
  if pu is null and new.categoria='materiale' then
    if new.prelievo_stock_id is not null then
      perform public.warehouse_access_v2(c.company_id,'can_edit_warehouse');
      select w.unit_cost into costo from public.warehouse_stock w
        where w.id=new.prelievo_stock_id and w.company_id=c.company_id;
    elsif new.costo_interno>0 then
      costo := case when new.tariffa_id is not null then
      (private.prezzo_tariffa_committente(new.order_id,new.tariffa_id,new.data)->>'costo_unitario')::numeric
      else (private.rendiconto_giornaliero_prezzo(new.order_id,new.listino_voce_id,new.data)->>'costo_unitario')::numeric end;
    end if;
    if costo>0 and (new.prelievo_stock_id is not null or round(costo*new.quantita,2)=new.costo_interno) then
      new.costo_unitario_analisi := costo;
      pu := round(private.analisi_unitaria(costo,(1+c.analisi_spese_generali_pct/100)*(1+c.analisi_utile_pct/100))*c.coefficiente_prezzi,4);
    end if;
  end if;
  if exists (select 1 from public.generale_elenco_prezzi e where e.generale_id=c.generale_id
       and e.analisi is null and lower(btrim(e.codice))=private.codice_accordo(c,new.categoria,codice_risorsa,new.unita_misura)
       group by lower(btrim(e.codice)) having count(*)>1) then
    raise exception 'Codice di elenco ambiguo. Correggi i duplicati nel contratto.' using errcode='22023';
  end if;
  new.prezzo_unitario := coalesce(pu,0);
  new.prezzo_fonte := case when pu>0 then 'committente' else 'mancante' end;
  return new;
end $$;
revoke all on function private.riga_prezzo_accordo() from public, anon, authenticated;
drop trigger if exists zz_prezzo_accordo on public.appalto_rendiconto_righe;
create trigger zz_prezzo_accordo before insert on public.appalto_rendiconto_righe
  for each row execute function private.riga_prezzo_accordo();

create or replace function public.generale_misure_da_rendiconti(
  p_generale_id uuid, p_al date default current_date, p_applica boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare
  v_azienda uuid := public.generale_sal_controlla(p_generale_id);
  c record;
  regole public.generale_contratti;
  base numeric;
  v_fattore numeric;
  v_prezzo_analisi numeric;
  v_mat uuid;
  v_att uuid;
  v_voce uuid;
  v_prezzo numeric;
  v_soggetto boolean;
  v_q numeric;
  v_desc text;
  v_viste uuid[] := '{}';
  v_nuove integer := 0;
  v_aggiornate integer := 0;
  v_uguali integer := 0;
  v_in_sal integer := 0;
  v_tolte integer := 0;
  v_importo numeric := 0;
  dettagli jsonb := '{}';
  sede jsonb;
  v_senza jsonb := '[]'::jsonb;
  v_dopo_sal jsonb := '[]'::jsonb;
  v_pos integer;
  r record;
  m record;
begin
  if p_al is null then
    raise exception 'Scegli fino a che giorno prendere i rendiconti.' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('generale-sal:' || p_generale_id::text, 0));

  select * into regole from public.generale_contratti where generale_id=p_generale_id;
  select coalesce(k.coefficiente_prezzi, 1) as coeff, coalesce(k.ribasso_pct, 0) as ribasso,
         coalesce(k.analisi_spese_generali_pct, 15) as sg, coalesce(k.analisi_utile_pct, 10) as utile
    into c from public.generale_contratti k where k.generale_id = p_generale_id;
  v_fattore := 1 - c.ribasso / 100;
  v_prezzo_analisi := round(round((1 + c.sg / 100) * (1 + c.utile / 100), 4) * c.coeff, 4);

  select e.id into v_mat from public.generale_elenco_prezzi e
   where e.generale_id = p_generale_id and e.analisi = 'materiali' order by e.posizione limit 1;
  select e.id into v_att from public.generale_elenco_prezzi e
   where e.generale_id = p_generale_id and e.analisi = 'attrezzature' order by e.posizione limit 1;

  for r in
    with righe as (
      select a.id, a.order_id, a.data, a.descrizione, a.categoria, a.quantita, a.unita_misura,
             coalesce(a.maggiorazione_pct, 0) as magg, a.costo_interno, a.costo_unitario_analisi, a.prezzo_a_mano, a.extra_contratto,
             o.order_code, o.description as localita,
             lower(btrim(coalesce(nullif(btrim(t.codice), ''), nullif(btrim(tt.codice), ''), nullif(btrim(tl.codice), '')))) as codice
        from public.appalto_rendiconto_righe a
        join public.orders o on o.id = a.order_id
         and o.commessa_generale_id = p_generale_id and o.deleted_at is null
        left join public.appalto_tariffe t on t.id = a.tariffa_id
        left join public.tariffe_aziendali tt on tt.id = t.tariffa_id
        left join public.tariffe_aziendali tl on tl.id = a.listino_voce_id
       where a.stato = 'confermata' and a.sal_id is null and a.data <= p_al
    )
    select x.*, e.id as voce_id, e.prezzo as voce_prezzo, e.soggetto_ribasso as voce_soggetta
      from righe x
      left join lateral (
        select ep.*,count(*) over () as candidati from public.generale_elenco_prezzi ep
        where ep.generale_id=p_generale_id and ep.analisi is null
          and lower(btrim(ep.codice))=private.codice_accordo(regole,x.categoria,x.codice,x.unita_misura)
          and (not regole.accordo_unitario or private.unita_accordo(ep.unita_misura)=private.unita_accordo(x.unita_misura))
      ) e on not regole.accordo_unitario or e.candidati=1
     order by x.data, x.order_code, x.id
  loop
    v_voce := null; v_q := null;
    if regole.accordo_unitario and (r.prezzo_a_mano or r.extra_contratto or r.quantita<>round(r.quantita,3)) then
      v_voce := null;
    elsif r.voce_id is not null then
      v_voce := r.voce_id;
      v_prezzo := r.voce_prezzo;
      v_soggetto := r.voce_soggetta;
      v_q := round(r.quantita * (1 + r.magg / 100), 3);
      v_desc := r.descrizione || case when r.magg <> 0 then ' (' || case when r.magg > 0 then '+' else '' end
                                   || public.generale_numero_it(r.magg, 2) || '%)' else '' end;
    elsif regole.accordo_unitario then
      if r.categoria='materiale' and r.costo_unitario_analisi>0 and r.magg=0
         and round(r.quantita*r.costo_unitario_analisi,2)=r.costo_interno then
        base := private.analisi_unitaria(r.costo_unitario_analisi,(1+c.sg/100)*(1+c.utile/100));
        v_prezzo := round(base*c.coeff,4);
        v_soggetto := true;
        v_desc := r.descrizione;
        v_q := r.quantita;
        select id into v_voce from public.generale_elenco_prezzi
         where generale_id=p_generale_id and codice is null and descrizione=r.descrizione
           and unita_misura=r.unita_misura and prezzo_originale=base and prezzo=v_prezzo
           and soggetto_ribasso and analisi is null order by id limit 1;
        if v_voce is null and p_applica then
          insert into public.generale_elenco_prezzi(company_id,generale_id,descrizione,unita_misura,prezzo,prezzo_originale,soggetto_ribasso)
          values(v_azienda,p_generale_id,r.descrizione,r.unita_misura,base,base,true) returning id into v_voce;
        end if;
        v_voce := coalesce(v_voce,'00000000-0000-0000-0000-000000000000'::uuid);
      end if;
    elsif coalesce(r.categoria, '') <> 'manodopera' and coalesce(r.costo_interno, 0) > 0 then
      if r.categoria = 'materiale' then
        if v_mat is null and p_applica then
          select coalesce(max(e.posizione), 0) + 1 into v_pos from public.generale_elenco_prezzi e where e.generale_id = p_generale_id;
          insert into public.generale_elenco_prezzi (company_id, generale_id, codice, descrizione, unita_misura, prezzo, soggetto_ribasso, posizione, analisi, created_by)
          values (v_azienda, p_generale_id, 'AP.MAT',
                  'Analisi prezzi — materiali: costo documentato + spese generali + utile d''impresa (quantità = euro di costo)',
                  '€', 0, true, v_pos, 'materiali', auth.uid())
          returning id into v_mat;
        end if;
        v_voce := coalesce(v_mat, '00000000-0000-0000-0000-000000000000'::uuid);
      else
        if v_att is null and p_applica then
          select coalesce(max(e.posizione), 0) + 1 into v_pos from public.generale_elenco_prezzi e where e.generale_id = p_generale_id;
          insert into public.generale_elenco_prezzi (company_id, generale_id, codice, descrizione, unita_misura, prezzo, soggetto_ribasso, posizione, analisi, created_by)
          values (v_azienda, p_generale_id, 'AP.ATT',
                  'Analisi prezzi — attrezzature e noli senza voce in elenco: costo + spese generali + utile d''impresa (quantità = euro di costo)',
                  '€', 0, true, v_pos, 'attrezzature', auth.uid())
          returning id into v_att;
        end if;
        v_voce := coalesce(v_att, '00000000-0000-0000-0000-000000000000'::uuid);
      end if;
      v_prezzo := v_prezzo_analisi;
      v_soggetto := true;
      v_q := round(r.costo_interno, 2);
      v_desc := r.descrizione || ' — ' || public.generale_numero_it(r.quantita, 3) || ' ' || r.unita_misura || ' al costo';
    end if;

    if v_voce is null or v_q is null or v_q = 0 then
      v_senza := v_senza || jsonb_build_object(
        'riga_id', r.id, 'data', r.data, 'localita', coalesce(r.order_code || ' · ', '') || coalesce(r.localita, ''),
        'descrizione', r.descrizione, 'categoria', r.categoria, 'quantita', r.quantita, 'unita', r.unita_misura,
        'motivo', case
          when regole.accordo_unitario and (r.prezzo_a_mano or r.extra_contratto) then 'Prezzo manuale o extra contratto: verifica la tariffa prima di trasferire.'
          when regole.accordo_unitario and r.quantita<>round(r.quantita,3) then 'La quantità supera i tre decimali delle misure.'
          when regole.accordo_unitario then 'Controlla codice e unità della tariffa o il costo unitario originale del materiale.'
          when r.codice is null and coalesce(r.categoria, '') = 'manodopera' then 'La tariffa della riga non ha un codice: non si sa a che voce dell''elenco corrisponde.'
          when coalesce(r.categoria, '') = 'manodopera' then 'Nell''elenco non c''è una voce con il codice «' || r.codice || '».'
          when coalesce(r.costo_interno, 0) <= 0 and r.codice is not null then 'Nell''elenco non c''è una voce «' || r.codice || '» e la riga non ha un costo per l''analisi prezzi.'
          else 'Senza codice di elenco e senza costo: scrivi il costo nel rendiconto per portarla in analisi prezzi.' end);
      continue;
    end if;

    v_viste := array_append(v_viste, r.id);
    select * into m from public.generale_misure gm where gm.rendiconto_riga_id = r.id;
    if found then
      if m.sal_id is not null then
        v_in_sal := v_in_sal + 1;
        if m.voce_id is distinct from v_voce or m.quantita is distinct from v_q or m.data is distinct from r.data
           or m.figlia_id is distinct from r.order_id then
          v_dopo_sal := v_dopo_sal || jsonb_build_object('riga_id', r.id, 'data', r.data, 'descrizione', r.descrizione,
                                                          'quantita_sal', m.quantita, 'quantita_oggi', v_q);
        end if;
        continue;
      end if;
      if m.voce_id is distinct from v_voce or m.quantita is distinct from v_q or m.data is distinct from r.data
         or m.figlia_id is distinct from r.order_id or m.descrizione is distinct from v_desc then
        if p_applica then
          update public.generale_misure
             set voce_id = v_voce, quantita = v_q, data = r.data, figlia_id = r.order_id, descrizione = v_desc, updated_at = now()
           where id = m.id;
        end if;
        v_aggiornate := v_aggiornate + 1;
      else
        v_uguali := v_uguali + 1;
      end if;
    else
      if p_applica then
        insert into public.generale_misure (company_id, generale_id, figlia_id, voce_id, data, quantita, descrizione,
                                            origine, rendiconto_riga_id, created_by)
        values (v_azienda, p_generale_id, r.order_id, v_voce, r.data, v_q, v_desc, 'rendiconto', r.id, auth.uid());
      end if;
      v_nuove := v_nuove + 1;
    end if;
    if regole.accordo_unitario then
      sede := dettagli -> r.order_id::text;
      dettagli := jsonb_set(dettagli, array[r.order_id::text], jsonb_build_object(
        'id', r.order_id, 'nome', coalesce(r.localita,r.order_code),
        'righe', coalesce((sede->>'righe')::integer,0)+1,
        'base', coalesce((sede->>'base')::numeric,0)+v_q*v_prezzo,
        'ribassato', coalesce((sede->>'ribassato')::numeric,0)+v_q*v_prezzo*case when v_soggetto then v_fattore else 1 end
      ));
    end if;
    v_importo := v_importo + round(v_q * v_prezzo * case when v_soggetto then v_fattore else 1 end, case when regole.accordo_unitario then 16 else 2 end);
  end loop;

  if p_applica and regole.accordo_unitario and jsonb_array_length(v_senza)>0 then
    raise exception 'Risolvi le righe senza tariffa prima del trasferimento.' using errcode='22023';
  end if;
  -- Misure nate da righe che non ci sono più (cancellate, tornate in bozza, finite in un SAL d'appalto).
  select count(*) into v_tolte from public.generale_misure gm
   where gm.generale_id = p_generale_id and gm.origine = 'rendiconto' and (not regole.accordo_unitario or gm.data <= p_al) and gm.sal_id is null
     and (gm.rendiconto_riga_id is null or not (gm.rendiconto_riga_id = any (v_viste)));
  if p_applica and v_tolte > 0 then
    delete from public.generale_misure gm
     where gm.generale_id = p_generale_id and gm.origine = 'rendiconto' and (not regole.accordo_unitario or gm.data <= p_al) and gm.sal_id is null
       and (gm.rendiconto_riga_id is null or not (gm.rendiconto_riga_id = any (v_viste)));
  end if;

  return jsonb_build_object(
    'applicato', p_applica, 'al', p_al,
    'nuove', v_nuove, 'aggiornate', v_aggiornate, 'invariate', v_uguali, 'tolte', v_tolte, 'gia_in_sal', v_in_sal,
    'importo_netto', round(v_importo, 2),
    'accordo_unitario',regole.accordo_unitario,
    'localita', (select jsonb_agg(value order by value->>'nome') from jsonb_each(dettagli)),
    'coefficiente', c.coeff, 'ribasso_pct', c.ribasso, 'prezzo_analisi', v_prezzo_analisi,
    'senza_voce', v_senza, 'cambiate_dopo_sal', v_dopo_sal);
end;
$fn$;
revoke all on function public.generale_misure_da_rendiconti(uuid, date, boolean) from public, anon;
grant execute on function public.generale_misure_da_rendiconti(uuid,date,boolean) to authenticated;

CREATE OR REPLACE FUNCTION public.generale_sal_voci_calcola(p_generale_id uuid, p_al date, p_avanzamenti jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  c public.generale_contratti%rowtype;
  v_voci jsonb := '[]'::jsonb;
  progressivo numeric := 0;
  quota numeric;
  v_lavori numeric := 0;
  v_lavori_contratto numeric;
  v_pct numeric;
  v_ordine integer := 0;
  r record;
begin
  select * into c from public.generale_contratti where generale_id = p_generale_id;
  if c.accordo_unitario and exists (
    select 1 from public.appalto_rendiconto_righe a join public.orders o on o.id=a.order_id
     where o.commessa_generale_id=p_generale_id and o.deleted_at is null and a.stato='confermata'
       and a.sal_id is null and a.data<=p_al and not exists (
          select 1 from public.generale_misure m where m.rendiconto_riga_id=a.id and m.generale_id=p_generale_id)
  ) then raise exception 'Trasferisci nelle misure tutte le righe confermate prima di creare il SAL.' using errcode='22023'; end if;
  for r in
    with figlie as (
      select o.id, o.order_code, o.description, coalesce(o.total_amount, 0) as importo,
             coalesce(o.percentuale_avanzamento, 0) as avanzamento,
             exists (select 1 from public.generale_computo k where k.figlia_id = o.id and k.generale_id = p_generale_id)
               or exists (select 1 from public.generale_misure m where m.figlia_id = o.id and m.generale_id = p_generale_id) as a_misura
        from public.orders o
       where o.commessa_generale_id = p_generale_id and o.deleted_at is null
    )
    select f.*,
           -- Il codice da solo («O-0004») non dice dov'è il lavoro: codice e località insieme.
           coalesce(nullif(btrim(f.order_code), '') || coalesce(' · ' || nullif(btrim(f.description), ''), ''),
                    f.description) as etichetta
      from figlie f
     order by f.order_code nulls last, f.description
  loop
    if r.a_misura then
      declare m record;
      begin
        for m in
          select e.id as voce_id, e.codice, e.descrizione, e.unita_misura,
                 round(e.prezzo * case when e.soggetto_ribasso then 1 - coalesce(c.ribasso_pct, 0) / 100 else 1 end, 4) as prezzo_netto,
                 e.prezzo * case when e.soggetto_ribasso then 1 - coalesce(c.ribasso_pct, 0) / 100 else 1 end as prezzo_esatto,
                 sum(x.quantita) as quantita
            from public.generale_misure x
            join public.generale_elenco_prezzi e on e.id = x.voce_id
           where x.generale_id = p_generale_id and x.figlia_id = r.id and x.data <= p_al
           group by e.id
          having sum(x.quantita) > 0
           order by e.posizione, e.codice nulls last, e.descrizione, e.id
        loop
          -- Ripartizione dei centesimi per differenza sul cumulato.
          quota := round(m.quantita*m.prezzo_esatto,2);
          if c.accordo_unitario then
            quota := round(progressivo+m.quantita*m.prezzo_esatto,2)-round(progressivo,2);
            progressivo := progressivo+m.quantita*m.prezzo_esatto;
          end if;
          v_ordine := v_ordine + 1;
          v_voci := v_voci || jsonb_build_object(
            'ordine', v_ordine, 'tipo', 'misure', 'figlia_id', r.id, 'voce_id', m.voce_id,
            'descrizione', r.etichetta || ' · ' || coalesce(m.codice || ' ', '') || m.descrizione
                           || ' — ' || public.generale_numero_it(m.quantita, 3) || ' ' || m.unita_misura
                           || ' × ' || public.generale_numero_it(m.prezzo_netto, 4) || ' €',
            'importo_contrattuale', quota,
            'percentuale', 100,
            'importo', quota,
            'quantita', m.quantita, 'prezzo', m.prezzo_netto, 'unita', m.unita_misura);
          v_lavori := v_lavori + quota;
        end loop;
      end;
    elsif r.importo > 0 then
      v_pct := least(100, greatest(0, round(coalesce((p_avanzamenti ->> r.id::text)::numeric, r.avanzamento), 2)));
      v_ordine := v_ordine + 1;
      v_voci := v_voci || jsonb_build_object(
        'ordine', v_ordine, 'tipo', 'avanzamento', 'figlia_id', r.id, 'voce_id', null,
        'descrizione', case when r.order_code is not null and r.description is not null
                            then r.order_code || ' · ' || r.description else r.etichetta end,
        'importo_contrattuale', r.importo, 'percentuale', v_pct,
        'importo', round(r.importo * v_pct / 100, 2),
        'quantita', null, 'prezzo', null, 'unita', null);
      v_lavori := v_lavori + round(r.importo * v_pct / 100, 2);
    end if;
  end loop;
  if coalesce(c.oneri_sicurezza, 0) > 0 then
    v_lavori_contratto := public.generale_contratto_valore(p_generale_id) - c.oneri_sicurezza;
    if v_lavori_contratto > 0 then
      v_pct := least(100, greatest(0, round(v_lavori / v_lavori_contratto * 100, 2)));
      v_ordine := v_ordine + 1;
      v_voci := v_voci || jsonb_build_object(
        'ordine', v_ordine, 'tipo', 'sicurezza', 'figlia_id', null, 'voce_id', null,
        'descrizione', 'Oneri della sicurezza (non soggetti a ribasso)',
        'importo_contrattuale', c.oneri_sicurezza, 'percentuale', v_pct,
        'importo', round(c.oneri_sicurezza * v_pct / 100, 2),
        'quantita', null, 'prezzo', null, 'unita', null);
    end if;
  end if;
  return jsonb_build_object(
    'voci', v_voci,
    'cumulativo', coalesce((select sum((x ->> 'importo')::numeric) from jsonb_array_elements(v_voci) x), 0));
end;
$function$;

revoke all on function public.generale_sal_voci_calcola(uuid, date, jsonb) from public, anon, authenticated;

create or replace function public.generale_sal_soldi(p_generale_id uuid, p_numero integer, p_cumulativo numeric, p_sal_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  c public.generale_contratti%rowtype;
  limite numeric;
  v_precedente numeric;
  v_lordo numeric;
  v_ritenuta_pct numeric;
  v_ritenuta numeric := 0;
  v_recupero_pct numeric;
  v_recuperato numeric;
  v_residuo numeric := 0;
  v_recupero numeric := 0;
begin
  select * into c from public.generale_contratti where generale_id = p_generale_id;
  if c.pregresso_esterno>0 or c.accordo_unitario then
    limite := least(public.generale_contratto_valore(p_generale_id),c.tetto_accordo);
    if limite is null and c.pregresso_esterno>0 then raise exception 'Definisci il limite del contratto per verificare il residuo.' using errcode='22023'; end if;
    if p_cumulativo+c.pregresso_esterno>limite then
      raise exception 'SAL oltre il residuo di % euro. Pregresso esterno: % euro.',p_cumulativo+c.pregresso_esterno-limite,c.pregresso_esterno using errcode='22023';
    end if;
    if c.accordo_unitario and exists (
      select 1 from public.appalto_rendiconto_righe a join public.orders o on o.id=a.order_id
      where o.commessa_generale_id=p_generale_id and o.deleted_at is null and a.stato='confermata'
        and a.sal_id is null and a.data <= coalesce((select periodo_al from public.generale_sal where sal_id=p_sal_id),'-infinity'::date)
        and not exists(select 1 from public.generale_misure m where m.rendiconto_riga_id=a.id and m.generale_id=p_generale_id)
    ) then raise exception 'Trasferisci nelle misure tutte le righe confermate prima di emettere il SAL.' using errcode='22023'; end if;
  end if;
  select coalesce((
    select s.importo_totale from public.sal_records s
     where s.order_id = p_generale_id and s.id is distinct from p_sal_id and s.numero_sal < p_numero
       and s.stato in ('emesso', 'approvato', 'firmato')
     order by s.numero_sal desc limit 1), 0)
    into v_precedente;
  v_lordo := round(p_cumulativo - v_precedente, 2);
  v_ritenuta_pct := coalesce(c.ritenuta_pct, 0);
  v_recupero_pct := coalesce(c.anticipazione_pct, 0);

  select coalesce(sum(gs.recupero_anticipazione), 0) into v_recuperato
    from public.generale_sal gs
    join public.sal_records s on s.id = gs.sal_id
   where gs.generale_id = p_generale_id and gs.sal_id is distinct from p_sal_id
     and s.stato in ('emesso', 'approvato', 'firmato');
  v_residuo := greatest(0, coalesce(c.anticipazione_importo, 0) - v_recuperato);

  if v_lordo > 0 then
    v_ritenuta := round(v_lordo * v_ritenuta_pct / 100, 2);
    v_recupero := least(v_residuo, round(v_lordo * v_recupero_pct / 100, 2));
  end if;

  return jsonb_build_object(
    'numero', p_numero, 'cumulativo', p_cumulativo, 'precedente', v_precedente, 'lordo', v_lordo,
    'ritenuta_pct', v_ritenuta_pct, 'ritenuta', v_ritenuta,
    'recupero_pct', v_recupero_pct, 'recupero', v_recupero, 'anticipazione_residua', v_residuo,
    'netto', v_lordo - v_ritenuta - v_recupero);
end;
$$;
revoke all on function public.generale_sal_soldi(uuid,integer,numeric,uuid) from public, anon, authenticated;
