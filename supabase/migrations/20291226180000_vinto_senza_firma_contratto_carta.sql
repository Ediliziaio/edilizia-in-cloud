-- Un preventivo classico segnato «Vinto senza firma» (accordo a voce, contratto firmato fuori
-- dall'app: status 'accettata' e signed_at vuoto) deve poter ricevere dopo il contratto su carta.
-- Prima «Firmato su carta» lo rifiutava come «già firmato» e l'unica strada era riaprirlo.
-- Vale anche se è già diventato commessa ('convertita'): lo stato resta quello, si aggiunge
-- il contratto. Resta rifiutato solo chi ha già la firma (signed_at).
--
-- Conserva firma, proprietario, ACL e instradamento della funzione esistente: cambia solo il
-- corpo, nella copia pubblica o nelle due copie interne dell'involucro di sicurezza.
do $vinto_senza_firma$
declare
  api regprocedure := 'public.preventivo_firmato_su_carta(uuid,text,text,text,date,text,boolean)'::regprocedure;
  instradamento text;
  suffisso text;
  firma regprocedure;
  firme regprocedure[];
  vecchio text;
  nuovo text;
begin
  select prosrc into strict instradamento from pg_proc where oid = api;
  suffisso := substring(instradamento from 'private[.]commercial_rls_rpc_([0-9]+)');
  if suffisso is not null then
    if position('commercial_guard_rpc_' || suffisso in instradamento) = 0 then
      raise exception 'Instradamento RPC non riconosciuto per %', api;
    end if;
    firme := array[
      ('private.commercial_raw_rpc_' || suffisso || '(uuid,text,text,text,date,text,boolean)')::regprocedure,
      ('private.commercial_rls_rpc_' || suffisso || '(uuid,text,text,text,date,text,boolean)')::regprocedure
    ];
  elsif instradamento like '%commercial_%' or instradamento not like '%contratti-carta%' then
    raise exception 'Implementazione non riconosciuta per %', api;
  else
    firme := array[api];
  end if;
  foreach firma in array firme loop
    select prosrc into strict vecchio from pg_proc where oid = firma;
    if position('vinto_senza_firma_su_carta' in vecchio) > 0 then continue; end if;
    if position($a$if q.status in ('accettata', 'convertita') then$a$ in vecchio) = 0
      or position($a$if q.status not in ('bozza', 'inviata', 'scaduta') then$a$ in vecchio) = 0
      or position($a$set status = 'accettata',$a$ in vecchio) = 0
      or position($a$return jsonb_build_object('quote_id', q.id, 'status', 'accettata');$a$ in vecchio) = 0 then
      raise exception 'Versione inattesa di %', firma;
    end if;
    nuovo := replace(vecchio, $a$if q.status in ('accettata', 'convertita') then$a$,
      $a$-- vinto_senza_firma_su_carta: un vinto senza firma riceve qui il suo contratto.
  if q.status in ('accettata', 'convertita') and q.signed_at is not null then$a$);
    nuovo := replace(nuovo, $a$if q.status not in ('bozza', 'inviata', 'scaduta') then$a$,
      $a$if q.status not in ('bozza', 'inviata', 'scaduta', 'accettata', 'convertita') then$a$);
    nuovo := replace(nuovo, $a$set status = 'accettata',$a$,
      $a$set status = case when q.status = 'convertita' then 'convertita' else 'accettata' end,$a$);
    nuovo := replace(nuovo, $a$return jsonb_build_object('quote_id', q.id, 'status', 'accettata');$a$,
      $a$return jsonb_build_object('quote_id', q.id, 'status', case when q.status = 'convertita' then 'convertita' else 'accettata' end);$a$);
    execute replace(pg_get_functiondef(firma), vecchio, nuovo);
    if (select prosrc from pg_proc where oid = firma) is distinct from nuovo then
      raise exception 'Corpo non aggiornato per %', firma;
    end if;
  end loop;
end
$vinto_senza_firma$;
