-- Nessuna riscrittura di dati. Si mantengono firme, proprietari, permessi e wrapper.
-- I nomi interni commercial_raw_rpc dipendono dagli OID della singola installazione.
set local lock_timeout='3s';
do $patch$
declare
  fn regprocedure;
  ddl text;
  precedente text;
  firma text;
  r record;
begin
  if exists (select from pg_proc p join pg_namespace n on n.oid=p.pronamespace
      where n.nspname='private' and (
        (proname='bank_movimento_links' and md5(prosrc)<>'54760956ae6255d1b7157ac103bf3c7a') or
        (proname='fornitore_quote_banca' and md5(prosrc)<>'64e84c2e2dc3b75fac5fcd2d5665c081') or
        (proname='rate_copertura_visibile' and md5(prosrc) not in ('0fe3ef83552b36b808302eff47c2086f','f578830a4fbfdc877eebb1a293fa8744')) or
        (proname='fornitore_residuo_rata_con_anticipi' and md5(prosrc)<>'ff5bfc0a89a1f3b9d834db3823fe53cb'))) then
    raise exception 'Le regole di copertura sono cambiate. Verificare la parità prima di applicare la migrazione.';
  end if;
  for r in select * from (values
    ('saldi','efd43b02ff82d026d386ef7d8c7c7b02'),
    ('ricevute','a06b047705b42e071a045f5d8e501805'),
    ('movimenti','9f366e46aaff56a7c9928c415422b72c'),
    ('candidati','424b2bececf80054a1fa90b8bb76f05a')
  ) v(nome,impronta) loop
    firma := 'letture_1512_'||r.nome;
    select p.oid::regprocedure,pg_get_functiondef(p.oid) into strict fn,ddl
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname in ('private','public') and p.prokind='f' and p.prosecdef
      and (p.proname ~ '^commercial_raw_rpc_[0-9]+$' or p.proname in
        ('fatture_ricevute_calcola_saldi','fatture_ricevute_saldi','bank_movimenti_elenco','bank_candidati_movimento'))
      and (md5(p.prosrc)=r.impronta or strpos(p.prosrc,firma)>0);
    if strpos(ddl,firma)>0 then continue; end if;
    precedente:=ddl;
    if r.nome='saldi' then
      -- Le quote per documento escludono quelle già associate a una rata.
      ddl:=replace(ddl,'  ), rate as (',$new$  ), quote_banca as materialized ( -- letture_1512_saldi
        select b.rata_fornitore_id rata,
          case when b.rata_fornitore_id is null then b.fattura_ricevuta_id end fattura,
          sum(b.matched_amount) versato
        from public.bank_reconciliations b
        where b.company_id=p_company_id and b.unmatched_at is null
          and b.payment_source->>'tipo'='quota_fornitore'
        group by 1,2
      ), rate as ($new$);
      ddl:=replace(ddl,'cross join lateral (select private.fornitore_quote_banca(r.company_id,null,r.id) versato) b',
         'left join quote_banca b on b.rata=r.id');
      ddl:=replace(ddl,'r.importo-b.versato','r.importo-coalesce(b.versato,0)');
      ddl:=replace(ddl,'private.fornitore_quote_banca(p_company_id,f.id,null)','coalesce(qb.versato,0)');
      ddl:=replace(ddl,'left join rate r on r.fattura_ricevuta_id = f.id',
         'left join quote_banca qb on qb.fattura=f.id left join rate r on r.fattura_ricevuta_id = f.id');
      if strpos(ddl,'qb on qb.fattura')=0 then raise exception 'Join fattura mancante'; end if;

    elsif r.nome='ricevute' then
      -- Solo costi con rate positive, senza banca né anticipi. Per tutti gli altri
      -- rimane la copertura completa per rata. Il progressivo include anche le
      -- rate di altri anni del costo ed esclude le stornate.
      ddl:=replace(ddl,'  ), scoperte as (',$new$  ), interessati as materialized ( -- letture_1512_ricevute
        select distinct r.company_cost_id costo from public.rate_fornitori r
        join saldi s on s.id=r.fattura_ricevuta_id
        where r.company_id=p_company_id and r.stato='pagata'
      ), piano as materialized (
        select r.* from public.rate_fornitori r join interessati i on i.costo=r.company_cost_id
        where r.company_id=p_company_id and r.stato<>'stornata'
      ), speciali as materialized (
        select company_cost_id costo from piano where importo is null or importo<=0
        union select costo_id from private.anticipi_compensazioni_al(p_company_id,current_date)
        union select r.company_cost_id from piano r join public.bank_reconciliations b
          on b.rata_fornitore_id=r.id and b.company_id=p_company_id and b.unmatched_at is null
        union select r.company_cost_id from piano r join public.bank_reconciliations b
          on b.fattura_ricevuta_id=r.fattura_ricevuta_id and b.rata_fornitore_id is null
          and b.company_id=p_company_id and b.unmatched_at is null
        union select cost_id from public.prima_nota_entries where company_id=p_company_id
          and (amount<0 or amount is null or direction is null)
      ), cassa as materialized (
        select p.cost_id,sum(case when p.direction='uscita' then p.amount else -p.amount end) versato
        from public.prima_nota_entries p join interessati i on i.costo=p.cost_id
        where p.company_id=p_company_id group by 1
      ), semplici as materialized (
        select r.id,round(least(r.importo,greatest(0,
          sum(r.importo) over(partition by r.company_cost_id order by r.scadenza nulls last,r.numero,r.id
            rows unbounded preceding)-coalesce(c.versato,0))),2) residuo
        from piano r left join cassa c on c.cost_id=r.company_cost_id
        where not exists(select from speciali x where x.costo=r.company_cost_id)
      ), scoperte as materialized ($new$);
      ddl:=replace(ddl,'cross join lateral (select private.fornitore_residuo_rata(r) residuo offset 0) v',
        'left join semplici z on z.id=r.id cross join lateral (select coalesce(z.residuo,private.fornitore_residuo_rata(r)) residuo offset 0) v');

    elsif r.nome='movimenti' then
      -- Se la ricerca non usa i collegamenti basta il residuo per i totali.
      -- Per i movimenti storici con puntatori usiamo sempre la logica originale.
      ddl:=replace(ddl,'DECLARE result jsonb;', $new$DECLARE result jsonb;
        completi boolean := btrim(coalesce(p_filters->>'search',''))<>''
          or coalesce(p_filters->>'linked','all')<>'all' or nullif(p_filters->>'target','') is not null;$new$);
      ddl:=replace(ddl,'private.bank_movimento_links(p_company,b.id) links FROM base b',
        $new$private.bank_movimento_links(p_company,b.id) links FROM base b where completi
        union all
        select b.*,case when t.id is null
          or t.linked_invoice_id is not null or t.linked_cost_id is not null
          or t.linked_installment_id is not null or t.linked_scadenza_id is not null
          or a.incompleto then private.bank_movimento_links(p_company,b.id)
        else jsonb_build_object('remaining',case when b.chiuso_senza_documento is not null then 0
          else greatest(0,abs(b.amount)-coalesce(a.versato,0)) end) end links
        from base b -- letture_1512_movimenti
        left join public.bank_transactions t on t.id=b.id and t.company_id=p_company
        left join (select transaction_id,sum(matched_amount) versato,bool_or(matched_amount is null) incompleto
          from public.bank_reconciliations where company_id=p_company and unmatched_at is null group by 1
        ) a on a.transaction_id=b.id where not completi$new$);
      ddl:=replace(ddl,'jsonb_agg(to_jsonb(p) ORDER BY',
        $new$jsonb_agg(case when p.links ? 'financial' then to_jsonb(p)
          else to_jsonb(p)||jsonb_build_object('links',private.bank_movimento_links(p_company,p.id)) end ORDER BY$new$);
      if strpos(ddl,'p.links ?')=0 then raise exception 'Dettagli della pagina mancanti'; end if;
    else
      -- Gli anticipi sono già aggregati dalla funzione. Calcolare una sola volta
      -- le rate precedenti e quelle chiuse, anche quando il testo restringe la ricerca.
      ddl:=replace(ddl,'  ), candidates AS MATERIALIZED (',$new$  ), quote as ( -- letture_1512_candidati
        select rata_fornitore_id id,sum(matched_amount) versato from public.bank_reconciliations
        where company_id=p_company and unmatched_at is null and payment_source->>'tipo'='quota_fornitore'
          and rata_fornitore_id is not null group by 1
      ), importi_rate as (
        select r.*, r.importo-coalesce(qb.versato,0) netto
        from public.rate_fornitori r left join quote qb on qb.id=r.id
        where r.company_id=p_company and r.stato<>'stornata'
          and exists(select from rate_filtrate rf where (rf.rata).company_cost_id=r.company_cost_id)
      ), piano as materialized (
        select r.id,r.netto,r.company_cost_id,
          sum(greatest(0,r.netto)) filter(where r.stato='pagata') over(partition by r.company_cost_id)
            -case when r.stato='pagata' then greatest(0,r.netto) else 0 end chiuse,
          sum(greatest(0,r.netto)) filter(where r.stato<>'pagata') over(partition by r.company_cost_id
            order by coalesce(nullif(r.scadenza,date '9999-12-31'),date 'infinity'),r.numero,r.id
            rows between unbounded preceding and 1 preceding) precedenti,
          bool_or(r.numero is null) over(partition by r.company_cost_id) ambiguo
        from importi_rate r
      ), cassa as materialized (
        select pn.cost_id,sum(case when pn.direction='uscita' then pn.amount else -pn.amount end) versato
        from public.prima_nota_entries pn where pn.company_id=p_company and exists(select from rate_filtrate)
        group by 1
      ), candidates AS MATERIALIZED ($new$);
      ddl:=replace(ddl,'private.fornitore_residuo_rata_con_anticipi(rf.rata,ac.saldo)',
        $new$case when pr.ambiguo or pr.id is null then private.fornitore_residuo_rata_con_anticipi(rf.rata,ac.saldo)
          when pr.netto is not null then round(greatest(0,pr.netto-greatest(0,
            coalesce(ca.versato,0)+coalesce(ac.saldo,0)-coalesce(pr.chiuse,0)-coalesce(pr.precedenti,0))),2) end$new$);
      ddl:=replace(ddl,'FROM rate_filtrate rf','FROM rate_filtrate rf left join piano pr on pr.id=rf.id left join cassa ca on ca.cost_id=pr.company_cost_id');
    end if;
    if ddl=precedente or strpos(ddl,firma)=0 then raise exception 'Versione non riconosciuta %',fn; end if;
    execute ddl;
  end loop;
end $patch$;
