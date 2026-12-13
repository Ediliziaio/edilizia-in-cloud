begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

-- La verifica di view_values chiamava due volte lo stesso padre con gli stessi
-- argomenti. A ogni livello si raddoppiava il lavoro: non sono due permessi
-- diversi. Gli altri controlli, i limiti di profondità e i cicli restano identici.
do $antenati$
declare definition text;old text:=$old$IF field IN('quote_id','order_id','invoice_id','quote_section_id','survey_id','survey_section_id') AND NOT private.commercial_ancestor_allowed$old$;
begin
 definition:=pg_get_functiondef('private.commercial_ancestor_allowed(uuid,uuid,jsonb,text,integer,text[])'::regprocedure);
 if cardinality(string_to_array(definition,old))<>2 then raise exception 'Struttura verifica antenati non riconosciuta';end if;
 execute replace(definition,old,$new$IF p_action IS DISTINCT FROM 'view_values' AND field IN('quote_id','order_id','invoice_id','quote_section_id','survey_id','survey_section_id') AND NOT private.commercial_ancestor_allowed$new$);
end $antenati$;

-- Lo storico conserva già una lettura privilegiata che maschera i costi per
-- permesso. Ne deriva un ingresso privato più stretto, con visibilità d'ufficio
-- e commerciale esplicite: nessuna concessione sulle colonne grezze.
do $rapportini$
declare entry oid:='public.rapportini_costi(date,date,uuid,uuid)'::regprocedure;raw record;rls record;guard_oid regprocedure;guard_name text;definition text;body text;old text;
begin
 select p.*,n.nspname into strict raw from private.fattura_rpc_implementazioni(entry) x join pg_proc p on p.oid=x.funzione join pg_namespace n on n.oid=p.pronamespace where p.prosecdef;
 select p.*,n.nspname into strict rls from private.fattura_rpc_implementazioni(entry) x join pg_proc p on p.oid=x.funzione join pg_namespace n on n.oid=p.pronamespace where not p.prosecdef;
 definition:=pg_get_functiondef(raw.oid);
 old:=format('FUNCTION %I.%I(',raw.nspname,raw.proname);
 if position(old in definition)=0 or position('and public.check_staff_visibility(auth.uid(), o.assigned_to) is true;' in definition)=0 then raise exception 'Lettore costi rapportini non riconosciuto';end if;
 definition:=replace(definition,old,'FUNCTION private.rapportini_costi_visibili(');
 definition:=replace(definition,'and public.check_staff_visibility(auth.uid(), o.assigned_to) is true;',
  'and public.check_staff_visibility(auth.uid(), o.assigned_to) is true
       and private.office_visible_order(o.id) is true
       and public.commercial_ancestor_access(c,to_jsonb(r),''view'') is true;');
 execute definition;
 revoke all on function private.rapportini_costi_visibili(date,date,uuid,uuid) from public,anon,authenticated,service_role;
 grant execute on function private.rapportini_costi_visibili(date,date,uuid,uuid) to authenticated;

 -- Il clone invoker continua a controllare identità, azienda e moduli. Le sole
 -- colonne finanziarie arrivano dall'ingresso protetto, anziché da tabelle negate.
 definition:=pg_get_functiondef(rls.oid);
 old:=substring(rls.prosrc from position('  return query' in rls.prosrc));
 if position('  return query' in rls.prosrc)=0 or position('public.campo_rapportini r' in old)=0 or position('public.orders o' in old)=0 then raise exception 'Ramo RLS rapportini non riconosciuto';end if;
 body:=left(rls.prosrc,position('  return query' in rls.prosrc)-1)||'  return query select * from private.rapportini_costi_visibili(p_da,p_a,p_order_id,p_employee_id); end; ';
 execute replace(definition,rls.prosrc,body);

 -- Le date da sole non indicano un'azienda: il vecchio dispatcher controllava
 -- tutte le aziende configurate e sceglieva RLS anche per un admin del demo.
 definition:=pg_get_functiondef(entry);
 old:='private.commercial_rpc_restricted(NULL::uuid,';
 if cardinality(string_to_array(definition,old))<>2 then raise exception 'Dispatcher rapportini non riconosciuto';end if;
 execute replace(definition,old,'private.commercial_rpc_restricted(public.get_effective_company_id(),');
 guard_name:=(regexp_match(pg_get_functiondef(entry),'(public[.]commercial_guard_rpc_[0-9]+)'))[1];
 guard_oid:=to_regprocedure(guard_name||'(date,date,uuid,uuid)');
 if guard_oid is null then raise exception 'Ingresso legacy rapportini non riconosciuto';end if;
 definition:=pg_get_functiondef(guard_oid);
 old:='private.commercial_rpc_assert_legacy(NULL::uuid,';
 if cardinality(string_to_array(definition,old))<>2 then raise exception 'Guardia legacy rapportini non riconosciuta';end if;
 execute replace(definition,old,'private.commercial_rpc_assert_legacy(public.get_effective_company_id(),');
end $rapportini$;

-- I crediti fiscali vengono restituiti soltanto per l'appalto a misura. Nel
-- demo erano 8 commesse su 215, ma si ricostruivano fatture e quote anche per
-- le altre 207. Rimangono complete le quote dei documenti condivisi.
do $crediti_necessari$
declare r record;definition text;old text:='private.fattura_crediti_per_commessa_scope(p_company_id,coalesce(p_ids,''{}''::uuid[]),null)';n integer:=0;
begin
 for r in select p.oid from private.fattura_rpc_implementazioni('public.commesse_importi_finanziari(uuid,uuid[])'::regprocedure) x join pg_proc p on p.oid=x.funzione loop
  definition:=pg_get_functiondef(r.oid);
  if cardinality(string_to_array(definition,old))<>2 then raise exception 'Lettore crediti elenco non riconosciuto';end if;
  execute replace(definition,old,'private.fattura_crediti_per_commessa_scope(p_company_id,array(select necessario.id from public.orders necessario where necessario.company_id=p_company_id and necessario.id=any(p_ids) and necessario.deleted_at is null and necessario.order_type=''appaltatore_lavoro'' and necessario.valorizzazione=''a_misura'' and importi),null)');
  n:=n+1;
 end loop;
 if n<>2 then raise exception 'Servono entrambi i lettori dei crediti';end if;
end $crediti_necessari$;
commit;
