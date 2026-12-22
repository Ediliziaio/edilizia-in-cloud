do $migration$
declare
  def text := pg_get_functiondef('public.cg_valore_commesse(uuid)'::regprocedure);
  punto text := '  diritti := coalesce(private.office_company_rights(p_company_id)';
begin
  if position('public._cg_assert_lettura(p_company_id)' in def)>0 then return; end if;
  if position(punto in def)=0 then raise exception 'Definizione cg_valore_commesse inattesa'; end if;
  execute replace(def,punto,'  perform public._cg_assert_lettura(p_company_id);'||chr(10)||punto);
end
$migration$;
