-- Mantiene gli eventuali wrapper commerciali e i permessi di esecuzione esistenti.
do $permessi$
declare
 nome text;
 firma text;
 fn regprocedure;
 interno text;
 ddl text;
 prima text;
 dopo text;
begin
 foreach nome in array array['campo_ditta_schede','campo_ditta_operai','campo_ditta_operaio_salva'] loop
   firma := case when nome='campo_ditta_operaio_salva' then '(uuid,uuid,text,text,text,text,boolean)' else '()' end;
   fn := ('public.'||nome||firma)::regprocedure;
   select substring(prosrc from 'private[.]commercial_raw_rpc_[0-9]+') into interno from pg_proc where oid=fn;
   if interno is not null then fn := (interno||firma)::regprocedure; end if;
   ddl := pg_get_functiondef(fn);
   if nome='campo_ditta_operaio_salva' then
     prima := 'where ss.id = p_scheda_id and s.user_id = v_uid and s.company_id = ss.company_id;';
     dopo := 'where ss.id = p_scheda_id and s.user_id = v_uid and s.company_id = ss.company_id
              and s.is_active is true and public.utente_sola_lettura(ss.company_id) is false
              for share of s,ss;
              if v_ss.id is not null and length(btrim(coalesce(p_mansione,''''))) = 0 then
                raise exception ''Indica la mansione.'' using errcode = ''22023'';
              end if;';
   else
     prima := 'where s.user_id = auth.uid() and not public.utente_bloccato();';
     dopo := 'where s.user_id = auth.uid() and s.is_active is true and not public.utente_bloccato();';
   end if;
   if strpos(ddl,dopo)>0 then continue; end if;
   if strpos(ddl,prima)=0 or strpos(ddl,'public.subappaltatori_sicurezza')=0 then
     raise exception 'Definizione da verificare per %',nome;
   end if;
   execute replace(ddl,prima,dopo);
 end loop;
end $permessi$;
