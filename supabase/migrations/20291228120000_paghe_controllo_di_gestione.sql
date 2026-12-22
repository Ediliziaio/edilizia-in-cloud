-- Controllo di gestione: il costo del personale è quello vero.
--
-- 1. Nei mesi con la prima nota del consulente confermata vale il costo di quella scrittura (compenso
--    dell'amministratore, contributi dell'azienda, Cassa Edile, INAIL, INPS dei collaboratori). Negli altri
--    mesi restano i cedolini, più la parte dell'azienda dei versamenti alla Cassa Edile registrati.
-- 2. Lo stipendio pagato nel mese dopo è il costo del mese del cedolino, non un costo in più.

set local lock_timeout='3s';

create or replace function private.cg_personale_prima_nota(p_company uuid, p_anno int, p_da int, p_a int)
returns table(mese int, importo numeric, sostituisce boolean, con_tfr boolean)
language plpgsql stable security definer set search_path='' as $$
begin
 perform public._cg_assert_lettura(p_company);
 return query
 with note as (
  select extract(month from s.data_registrazione)::int m,
   sum(r.dare-r.avere) tot,
   bool_or(coalesce(k.codice_standard,k.codice)='30.12') tfr
  from public.contabilita_scritture s
  join public.contabilita_righe r on r.scrittura_id=s.id and r.company_id=s.company_id
  join public.contabilita_conti k on k.id=r.conto_id and k.company_id=s.company_id and k.natura in ('costo','ricavo')
  where s.company_id=p_company and s.origine='cedolini'
   and s.data_registrazione>=make_date(p_anno,p_da,1) and s.data_registrazione<(make_date(p_anno,p_a,1)+interval '1 month')::date
   and exists(select from private.paghe_revisioni p where p.azienda=s.company_id and p.scrittura=s.id)
   and not exists(select from public.contabilita_scritture t where t.storno_di=s.id)
  group by 1), edile as (
  select v.mese m, sum(greatest(v.importo-coalesce(v.quota_lavoratori,0),0)) tot
  from public.cassa_edile_versamenti v
  where v.company_id=p_company and v.anno=p_anno and v.mese between p_da and p_a group by 1)
 select n.m, n.tot, true, n.tfr from note n
 union all
 select e.m, e.tot, false, false from edile e where not exists(select from note n where n.m=e.m);
end $$;
revoke all on function private.cg_personale_prima_nota(uuid,int,int,int) from public, anon;
grant execute on function private.cg_personale_prima_nota(uuid,int,int,int) to authenticated;

create or replace function private.cg_personale_da_cedolini(p_company uuid, p_anno integer, p_da integer, p_al integer)
returns table(mese int, importo numeric) language sql stable set search_path='' as $$
  with buste as (
   select c.mese::int m, sum(coalesce(c.lordo,0)+coalesce(c.contributi_datore,0)) base,
    sum(round(coalesce(c.lordo,0)/13.5,2)) tfr
   from public.cedolini c
   where c.company_id=$1 and c.anno=$2 and c.mese between $3 and $4 and c.stato in ('emesso','pagato')
   group by 1 having sum(coalesce(c.lordo,0)+coalesce(c.contributi_datore,0))>0
  ), nota as (
   -- Chi legge coi soli propri permessi vede la prima nota solo se può leggere la contabilità.
   select p.* from private.cg_personale_prima_nota($1,$2,$3,$4) p
   where current_user<>'authenticated' or public.contabilita_puo_leggere($1)
  )
  select coalesce(b.m,n.mese),
   case when n.sostituisce then n.importo + case when n.con_tfr then 0 else coalesce(b.tfr,0) end
        else b.base+b.tfr+coalesce(n.importo,0) end
   + private.cg_tfr_rivalutazione_mesi($1,$2,coalesce(b.m,n.mese),coalesce(b.m,n.mese))
  from buste b full join nota n on n.mese=b.m
  where b.m is not null or n.sostituisce
$$;

create or replace function pg_temp.paghe_applica(p_marca text, p_da text, p_a text, p_attese int, p_facoltativa boolean default false) returns void
language plpgsql as $$
declare f record; def text; n int := 0;
begin
 for f in select p.oid, p.oid::regprocedure::text nome from pg_catalog.pg_proc p join pg_catalog.pg_namespace s on s.oid=p.pronamespace
  where s.nspname in ('private','public') and p.prokind='f' and position(p_marca in p.prosrc)>0 loop
  n := n+1; def := pg_catalog.pg_get_functiondef(f.oid);
  if position(p_a in def)>0 then continue; end if;
  if (length(def)-length(replace(def,p_da,'')))/length(p_da)<>1 then raise exception 'Testo atteso non trovato in %', f.nome; end if;
  execute replace(def,p_da,p_a);
 end loop;
 if n=0 and p_facoltativa then raise notice 'Niente da correggere per «%»', left(p_marca,60); return; end if;
 if n<p_attese then raise exception 'Trovate % funzioni su % per «%»', n, p_attese, left(p_marca,60); end if;
end $$;

-- Il dettaglio della voce quadra col conto economico: la differenza fra cedolini e prima nota ha la sua riga.
select pg_temp.paghe_applica('''etichetta'', ''Rivalutazione del fondo TFR'', ''totale'', v_riv_tfr',
$da$          'etichetta', 'Rivalutazione del fondo TFR', 'totale', v_riv_tfr, 'count', 1));
      END IF;
$da$,
$a$          'etichetta', 'Rivalutazione del fondo TFR', 'totale', v_riv_tfr, 'count', 1));
      END IF;
      SELECT coalesce(sum(p.importo),0)-coalesce(v_totale,0) INTO v_riv_tfr
        FROM private.cg_personale_da_cedolini(v_company_id,p_anno,coalesce(p_mese,1),coalesce(p_mese,12)) p;
      IF v_riv_tfr <> 0 THEN
        v_righe := COALESCE(v_righe, '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
          'id', NULL, 'source_table', 'cg_personale_prima_nota',
          'data', make_date(p_anno, COALESCE(p_mese, 12), 1),
          'descrizione', 'Prima nota del personale e Cassa Edile, oltre ai cedolini',
          'controparte', NULL, 'voce_chiave', 'prima_nota_personale', 'categoria', 'prima_nota',
          'importo', v_riv_tfr));
        v_raggr := COALESCE(v_raggr, '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
          'etichetta', 'Prima nota del personale e Cassa Edile', 'totale', v_riv_tfr, 'count', 1));
        v_totale := v_totale + v_riv_tfr;
      END IF;
$a$, 2);

-- Il bonifico degli stipendi entro il 20, o dei contributi, paga i cedolini del mese prima.
do $$
declare def text; da text; a text; d text := 'COALESCE(bt.value_date, bt.booking_date)';
begin
 def := pg_catalog.pg_get_viewdef('public.v_cg_costi_classificati'::regclass,true);
 da := 'ce.anno = EXTRACT(year FROM '||d||')::integer AND ce.mese = EXTRACT(month FROM '||d||')::integer AND';
 a := '(ce.anno * 12 + ce.mese = (EXTRACT(year FROM '||d||') * 12::numeric + EXTRACT(month FROM '||d||')) OR ce.anno * 12 + ce.mese = (EXTRACT(year FROM '||d||') * 12::numeric + EXTRACT(month FROM '||d||') - 1::numeric) AND ("left"(COALESCE(v.codice, vt.codice), 2) = ''07''::text OR EXTRACT(day FROM '||d||') <= 20::numeric)) AND';
 if position('- 1::numeric' in def)>0 then return; end if;
 if (length(def)-length(replace(def,da,'')))/length(da)<>1 then raise exception 'La vista dei costi non ha il testo atteso'; end if;
 execute 'create or replace view public.v_cg_costi_classificati with (security_invoker=true) as '||replace(def,da,a);
end $$;
