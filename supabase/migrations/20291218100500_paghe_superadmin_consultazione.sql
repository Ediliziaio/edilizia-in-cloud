-- Il supporto può simulare solo nell'azienda attiva. Le azioni contabili
-- e il download degli originali restano riservati all'amministratore aziendale.
do $patch$
declare src text; target regprocedure; guard text; replacement text;
begin
 foreach target in array array['public.paghe_mese(uuid,int,int,text,jsonb)'::regprocedure,
                              'public.paghe_riscontri(uuid,int,int)'::regprocedure] loop
  src:=pg_get_functiondef(target);
  if strpos(src,'/* paghe_supporto_lettura */')>0 then continue;end if;
  guard:='public.e_amministratore_di(p_company) is not true';
  if strpos(src,guard)=0 or strpos(src,'public.contabilita_puo_scrivere(p_company) is not true')=0 then
    raise exception 'Controlli paghe inattesi per %',target;
  end if;
  replacement:='/* paghe_supporto_lettura */ public.utente_bloccato() is not false or
  (public.e_amministratore_di(p_company) is not true and
   (public.is_super_admin(auth.uid()) is not true or public.get_effective_company_id() is distinct from p_company
    or p_company is null';
  if target='public.paghe_mese(uuid,int,int,text,jsonb)'::regprocedure then
    replacement:=replacement||' or coalesce(p_azione,'''') not in (''leggi'',''anteprima'')';
    if strpos(src,'if p_azione=''leggi'' then return risposta;')=0 then raise exception 'Risposta mensile inattesa';end if;
    src:=replace(src,'if p_azione=''leggi'' then return risposta;',
    'if p_azione=''leggi'' then
       if not coalesce(public.e_amministratore_di(p_company),false) then
          risposta:=(risposta-''storico''-''accessi'')||jsonb_build_object(''solaLettura'',true);
       end if;
       return risposta;');
  end if;
  execute replace(src,guard,replacement||'))');
 end loop;
end
$patch$;
