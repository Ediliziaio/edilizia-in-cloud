-- Solo ricerca, mai interpretazione di un pagamento da registrare.
-- Le cifre senza separatori possono indicare euro interi o euro e centesimi.
-- Normalizziamo una volta per chiamata, prima dei filtri e della paginazione.
do $ricerca$
declare
  api regprocedure;
  firma regprocedure;
  firme regprocedure[];
  rotta text;
  suffisso text;
  argomenti text;
  elenco boolean;
  prima text;
  dopo text;
  dichiarazione text := $decl$
  cifre_banca text := regexp_replace(translate(q, '€' || chr(160) || chr(8239), ''), '[[:space:]]', '', 'g');
  valori_banca numeric[] := case
    when length(cifre_banca) > 32 then null
    when cifre_banca ~ '^[0-9]{3,}$' then array[cifre_banca::numeric, cifre_banca::numeric / 100]
    when cifre_banca ~ '^[+−-]?[0-9]{1,3}([.][0-9]{3})+(,[0-9]{1,2})?$'
      then array[abs(replace(replace(replace(cifre_banca,'−','-'),'.',''),',','.')::numeric)]
    when cifre_banca ~ '^[+−-]?[0-9]+([.,][0-9]{1,2})?$'
      then array[abs(replace(replace(cifre_banca,'−','-'),',','.')::numeric)]
  end;
$decl$;
  vecchio_parser text := $old$BEGIN IF q~'^[-+]?[0-9.,]+( *€)?$' THEN amount_q:=CASE WHEN strpos(q,',')>0 OR q~'^[0-9]{1,3}(\.[0-9]{3})+$' THEN replace(replace(replace(q,'€',''),'.',''),',','.')::numeric ELSE replace(q,'€','')::numeric END;END IF;EXCEPTION WHEN OTHERS THEN amount_q:=NULL;END;$old$;
begin
  foreach elenco in array array[true,false] loop
    argomenti := case when elenco then '(uuid,jsonb,integer,integer)' else '(uuid,uuid,text,boolean)' end;
    api := ((case when elenco then 'public.bank_movimenti_elenco' else 'public.bank_candidati_movimento' end) || argomenti)::regprocedure;
    select prosrc into strict rotta from pg_proc where oid=api;
    suffisso := substring(rotta from 'private[.]commercial_rls_rpc_([0-9]+)');
    if suffisso is not null and position('commercial_guard_rpc_' || suffisso in rotta)>0 then
      firme := array[
        ('private.commercial_raw_rpc_' || suffisso || argomenti)::regprocedure,
        ('private.commercial_rls_rpc_' || suffisso || argomenti)::regprocedure
      ];
    elsif rotta like '%commercial_%' or rotta not like '%public.bank_transactions%' then
      raise exception 'Instradamento inatteso per %',api;
    else
      firme := array[api];
    end if;
    foreach firma in array firme loop
      select prosrc into strict prima from pg_proc where oid=firma;
      if position('valori_banca numeric[]' in prima)>0 then continue; end if;
      if elenco then
        dopo := replace(prima,'amount_q numeric;',dichiarazione);
        dopo := replace(dopo,vecchio_parser,'');
        dopo := replace(dopo,'abs(e.amount)=amount_q','abs(e.amount)=any(valori_banca)');
        if position('amount_q' in dopo)>0 or position('abs(e.amount)=any(valori_banca)' in dopo)=0 then
          raise exception 'Ricerca movimenti inattesa per %',firma;
        end if;
      else
        dopo := replace(prima,'q text:=lower(btrim(p_search));','q text:=lower(btrim(p_search));' || dichiarazione);
        dopo := replace(dopo,$old$v_cerca_testo := q<>'' AND q !~ '^[0-9][0-9.,]*$';$old$,
          $new$v_cerca_testo := q<>'' AND valori_banca is null;$new$);
        dopo := replace(dopo,$old$strpos(lower(concat_ws(' ',p.description,p.notes,p.reference_number,p.amount,p.entry_date)),q)>0$old$,
          $new$p.amount=any(valori_banca) OR strpos(lower(concat_ws(' ',p.description,p.notes,p.reference_number,p.entry_date)),q)>0$new$);
        dopo := replace(dopo,$old$strpos(lower(concat_ws(' ',titolo,sottotitolo,residuo)),q)>0$old$,
          $new$residuo=any(valori_banca) OR strpos(lower(concat_ws(' ',titolo,sottotitolo)),q)>0$new$);
        if regexp_count(dopo,'=any\((valori_banca)\)')<>2 or
           (position('v_cerca_testo' in prima)>0 and position('AND valori_banca is null;' in dopo)=0) then
          raise exception 'Ricerca documenti inattesa per %',firma;
        end if;
      end if;
      if position(dichiarazione in dopo)=0 then raise exception 'Dichiarazioni inattese per %',firma; end if;
      execute replace(pg_get_functiondef(firma),prima,dopo);
      if (select prosrc from pg_proc where oid=firma) is distinct from dopo then
        raise exception 'Aggiornamento incompleto per %',firma;
      end if;
    end loop;
  end loop;
end
$ricerca$;
