-- Usa solo le quote visibili e attive, prima di conteggi e paginazione.
do $ricerca$
declare
  api regprocedure := 'public.bank_movimenti_elenco(uuid,jsonb,integer,integer)'::regprocedure;
  argomenti text := '(uuid,jsonb,integer,integer)';
  firma regprocedure;
  firme regprocedure[];
  rotta text;
  suffisso text;
  prima text;
  dopo text;
begin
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

      if position('quota_visibile' in prima)>0 then continue; end if;
      dopo := replace(prima,$old$e.links->'financial',e.links->'contexts'$old$,
        $new$case when valori_banca is null then (e.links->'financial')::text
          else (select string_agg(concat_ws(' ',f->>'label',(select string_agg(j->>'label',' ') from jsonb_array_elements(f->'jobs') j)),' ') from jsonb_array_elements(e.links->'financial') f) end,
        case when valori_banca is null then (e.links->'contexts')::text
          else (select string_agg(concat_ws(' ',c->>'label',c->>'note'),' ') from jsonb_array_elements(e.links->'contexts') c) end$new$);
      dopo := replace(dopo,'abs(e.amount)=any(valori_banca)',
        $new$abs(e.amount)=any(valori_banca)
        OR (valori_banca is not null AND (
          ((e.links->>'remaining')::numeric > 0 AND (e.links->>'remaining')::numeric=any(valori_banca))
          OR EXISTS (SELECT 1 FROM jsonb_array_elements(e.links->'financial') quota_visibile
            WHERE abs((quota_visibile->>'amount')::numeric)=any(valori_banca))
        ))$new$);
      if position('quota_visibile' in dopo)=0 or position('string_agg(j->>' in dopo)=0 then
        raise exception 'Filtro inatteso per %',firma;
      end if;
      execute replace(pg_get_functiondef(firma),prima,dopo);
      if (select prosrc from pg_proc where oid=firma) is distinct from dopo then raise exception 'Aggiornamento incompleto %',firma; end if;
    end loop;
end
$ricerca$;
