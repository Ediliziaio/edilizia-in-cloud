-- Nessun aggiornamento dello storico. La categoria resta disponibile ai client precedenti.
alter table public.company_costs add column if not exists conto_generale_id uuid
  references public.contabilita_conti(id);

create or replace function private.uscita_valida_conto()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare
  descr text;
  categoria text;
begin
  if new.conto_generale_id is not null then
    select c.descrizione into descr
    from public.contabilita_conti c join public.companies a on a.id = c.company_id
    where c.company_id = new.company_id and c.id = new.conto_generale_id
      and c.attivo and c.movimentabile and c.natura = 'costo'
      and a.contabilita_generale_attiva and new.senza_fattura;
    if not found then
      raise exception 'Conto di costo non disponibile per questa uscita' using errcode = '23514';
    end if;
    if tg_op = 'UPDATE' and old.conto_generale_id = new.conto_generale_id then
      if new.category is not distinct from old.category then return new; end if;
      if new.category is distinct from descr then
        raise exception 'Seleziona il conto dal piano aziendale' using errcode = '23514';
      end if;
    end if;
    new.category := descr;
  elsif tg_op = 'INSERT' and new.senza_fattura then
    -- Solo categorie bancarie già riconosciute, mai la causale libera del movimento.
    categoria := btrim(regexp_replace(lower(new.category), '[_[:space:]]+', ' ', 'g'));
    if categoria in ('spese bancarie','spesa bancaria','commissioni bancarie','commissione bancaria','oneri bancari','commissioni sepa') then
      with candidati as (
        select c.id, case
          when btrim(regexp_replace(lower(c.descrizione), '[_[:space:]]+', ' ', 'g')) = categoria then 1
          when c.codice_standard = '40.02' then 2
          when c.codice_standard is null and c.codice = '40.02' then 3
        end as priorita
        from public.contabilita_conti c join public.companies a on a.id = c.company_id
        where c.company_id = new.company_id and a.contabilita_generale_attiva
          and c.attivo and c.movimentabile and c.natura = 'costo'
      )
      select (array_agg(id))[1] into new.conto_generale_id from candidati
      where priorita = (select min(priorita) from candidati) having count(*) = 1;
    end if;
  end if;
  return new;
end $$;
revoke all on function private.uscita_valida_conto() from public, anon, authenticated;
create or replace trigger uscita_valida_conto before insert or update of
  company_id, senza_fattura, category, conto_generale_id on public.company_costs
  for each row execute function private.uscita_valida_conto();

-- Mantiene firma, autorizzazioni e regole speciali delle scritture esistenti.
do $patch$
declare
  f record;
  corpo text;
  campi constant text := 'c.category AS costo_categoria, c.name AS costo_nome';
  ramo constant text := E'ELSE\n          v_contro := coalesce(r.costo_nome, r.description);';
begin
  for f in select p.oid from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where ((n.nspname='private' and p.proname in ('fattura_conto_generale_genera',format('commercial_raw_rpc_%s', to_regprocedure('public.contabilita_genera_da_documenti(uuid,integer,uuid)')::oid),format('commercial_rls_rpc_%s', to_regprocedure('public.contabilita_genera_da_documenti(uuid,integer,uuid)')::oid)))
      or (n.nspname='public' and p.proname='contabilita_genera_da_documenti'))
      and p.prosrc like '%c.category AS costo_categoria%'
      and oidvectortypes(p.proargtypes)='uuid, integer, uuid'
  loop
    corpo := pg_get_functiondef(f.oid);
    if strpos(corpo,'conto_uscita_esplicito') > 0 then continue; end if;
    if cardinality(string_to_array(corpo,campi)) <> 2 or cardinality(string_to_array(corpo,ramo)) <> 2 then
      raise exception 'Generatore % inatteso', f.oid::regprocedure;
    end if;
    corpo := replace(corpo,campi,campi || ', case when c.senza_fattura and c.company_id=p_company then c.conto_generale_id end as conto_uscita_esplicito');
    execute replace(corpo,ramo,$nuovo$ELSIF r.direction = 'uscita' AND r.conto_uscita_esplicito IS NOT NULL
          AND NOT (coalesce(v_cedolini,false) AND lower(coalesce(r.category,'')) ~ '(stipend|salari|retribuz)' AND k ? '13.30') THEN
          IF NOT EXISTS (SELECT 1 FROM public.contabilita_conti cc WHERE cc.company_id=p_company
            AND cc.id=r.conto_uscita_esplicito AND cc.attivo AND cc.movimentabile AND cc.natura='costo') THEN
            RAISE EXCEPTION 'Verifica il conto di costo della uscita %', r.cost_id;
          END IF;
          v_contro := coalesce(r.costo_nome, r.description);
          v_righe := public.contabilita_riga(r.conto_uscita_esplicito::text,'dare',tot,v_contro)
                  || public.contabilita_riga(k->>v_banca,'avere',tot,NULL);
        $nuovo$ || ramo);
  end loop;
end $patch$;
notify pgrst, 'reload schema';
