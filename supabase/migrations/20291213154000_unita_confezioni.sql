-- Alias della stessa unità. Nessuna ipotesi sul contenuto della confezione.
set local lock_timeout='3s';
do $patch$
declare
  f regprocedure := 'public.unita_confrontabile(text)'::regprocedure;
  ddl text := pg_get_functiondef(f);
  ancora text := $a$when 'confezioni' then 'confezione'$a$;
begin
  if position($a$when 'conf.' then 'confezione'$a$ in ddl)=0 then
    if position(ancora in ddl)=0 then raise exception 'Definizione delle unità inattesa'; end if;
    execute replace(ddl,ancora,ancora || $a$ when 'conf.' then 'confezione' when 'conf' then 'confezione'$a$);
  end if;
  if public.unita_confrontabile(' CONF. ') is distinct from 'confezione'
    or public.unita_confrontabile('conf') is distinct from 'confezione'
    or public.unita_confrontabile('pz')='confezione' then raise exception 'Verifica confezioni fallita'; end if;
end $patch$;
