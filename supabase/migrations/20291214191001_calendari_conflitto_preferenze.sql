-- Allinea anche le installazioni che hanno già eseguito la prima versione.
do $fix$
declare
  f regprocedure := 'public.salva_calendario_team(uuid,uuid,uuid,uuid,timestamptz,timestamptz,boolean,text,text,text[],text,boolean)'::regprocedure;
  body text := pg_get_functiondef(f);
begin
  if strpos(body,quote_literal('40001'))>0 then
    execute replace(body,quote_literal('40001'),quote_literal('PT409'));
  end if;
end $fix$;
notify pgrst,'reload schema';
