-- Solo il ramo rate. Una copertura per costo, anche se ha più rate pagate.
set local lock_timeout='3s';
do $patch$
declare
  ddl text;
begin
  select pg_get_functiondef(p.oid) into strict ddl
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='private' and p.prokind='f' and p.prosecdef
      and p.proname ~ '^commercial_raw_rpc_[0-9]+$'
      and (md5(replace(p.prosrc,'quelle senza si tolgono già dalla','quelle senza si tolgono gia dalla'))='b9fd6230a2a818e0362856a07582f5a1' or strpos(p.prosrc,'-- coperture_elenco_1512')>0);
  if strpos(ddl,'-- coperture_elenco_1512')>0 then return; end if;
  if not exists (select from pg_proc where oid='private.fornitore_residuo_rata(public.rate_fornitori)'::regprocedure
       and md5(prosrc)='6c37423733d7e0a2609f17f8c766175f') then
    raise exception 'Regole residuo rata cambiate, verificare la copertura';
  end if;
  ddl:=replace(ddl,'  select c.id, f.id, f.numero_fattura,
         coalesce(s.name, f.cedente_ragione_sociale),
         r.scadenza', $new$  -- coperture_elenco_1512
  with costi_pagati as materialized (
    select distinct r.company_cost_id
    from public.rate_fornitori r
    join public.company_costs c on c.id=r.company_cost_id and c.company_id=r.company_id
    where r.company_id=p_company and r.stato='pagata' and c.annullato_il is null
      and public.puo_gestire_scadenze(p_company)
  ), scoperte as materialized (
    select c.company_cost_id, k.rata_id, k.scoperto
    from costi_pagati c
    cross join lateral private.rate_copertura_visibile(c.company_cost_id) k
    where k.scoperto>0.005
  )
  select c.id, f.id, f.numero_fattura,
         coalesce(s.name, f.cedente_ragione_sociale),
         r.scadenza$new$);
  ddl:=replace(ddl,'round(private.fornitore_residuo_rata(r), 2)','round(k.scoperto, 2)');
  ddl:=replace(ddl,'from public.rate_fornitori r
    join public.company_costs c on c.id = r.company_cost_id','from public.rate_fornitori r
    join scoperte k on k.company_cost_id=r.company_cost_id and k.rata_id=r.id
    join public.company_costs c on c.id = r.company_cost_id');
  ddl:=replace(ddl,'     and private.fornitore_residuo_rata(r) > 0.005','');
  if strpos(ddl,'join scoperte k')=0 or strpos(ddl,'-- coperture_elenco_1512')=0
     or strpos(ddl,'fornitore_residuo_rata')>0 then raise exception 'Lettore pagamenti non riconosciuto'; end if;
  execute ddl;
end $patch$;
