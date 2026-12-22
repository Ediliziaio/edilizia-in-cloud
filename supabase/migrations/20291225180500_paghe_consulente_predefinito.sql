-- Nessun aggiornamento dello storico. La prima nota richiede il prospetto
-- confermato, salvo scelta esplicita dell'azienda di usare i cedolini.
-- Le scadenze dei netti conservano la regola precedente, anche per chi
-- ha già scelto consulente (senza nuove scadenze) o solo archivio.
create or replace function private.paghe_scadenza_da_cedolino(c uuid,d date)
returns boolean language sql stable security definer set search_path='' as $$
 select coalesce((select fonte='cedolini' from private.paghe_fonti where azienda=c and dal<=d order by dal desc,versione desc limit 1),true)
 and not exists(select from private.paghe_revisioni where azienda=c and periodo=date_trunc('month',d)::date and scrittura is not null)
$$;
revoke all on function private.paghe_scadenza_da_cedolino(uuid,date) from public,anon;
grant execute on function private.paghe_scadenza_da_cedolino(uuid,date) to authenticated,service_role;

create or replace function private.paghe_fonte_automatica(c uuid,d date)
returns boolean language sql stable security definer set search_path='' as $$
 select coalesce((select fonte='cedolini' from private.paghe_fonti where azienda=c and dal<=d order by dal desc,versione desc limit 1),false)
 and not exists(select from private.paghe_revisioni where azienda=c and periodo=date_trunc('month',d)::date and scrittura is not null)
$$;
revoke all on function private.paghe_fonte_automatica(uuid,date) from public,anon;
grant execute on function private.paghe_fonte_automatica(uuid,date) to authenticated,service_role;

do $patch$
declare src text;
begin
 src:=pg_get_functiondef('private.stipendio_scadenza_allinea()'::regprocedure);
 if strpos(src,'private.paghe_scadenza_da_cedolino(')=0 then
   if strpos(src,'private.paghe_fonte_automatica(')=0 then raise exception 'Trigger stipendi inatteso';end if;
   execute replace(src,'private.paghe_fonte_automatica(','private.paghe_scadenza_da_cedolino(');
 end if;
 src:=pg_get_functiondef('public.paghe_mese(uuid,int,int,text,jsonb)'::regprocedure);
 if strpos(src,'''scadenzeAutomatiche''')=0 then
   if strpos(src,'fonte_attuale:=coalesce(fonte_attuale,''cedolini'');')=0 or strpos(src,'''fonte'',fonte_attuale,''versione'',cur')=0 then
     raise exception 'Versione inattesa di paghe_mese';
   end if;
   src:=replace(src,'fonte_attuale:=coalesce(fonte_attuale,''cedolini'');','fonte_attuale:=coalesce(fonte_attuale,''consulente'');');
   execute replace(src,'''fonte'',fonte_attuale,''versione'',cur','''fonte'',fonte_attuale,''scadenzeAutomatiche'',private.paghe_scadenza_da_cedolino(p_company,d),''versione'',cur');
 end if;
end $patch$;
