-- La commessa di un preventivatore (serramenti, bagni, tetti, clima, elettrico, termoidraulico,
-- pavimenti, piscine, ristrutturazione) nasce anche da un preventivo segnato vinto a mano
-- (stato 'accettato') senza firma nel sistema: accordo a voce o contratto firmato fuori dall'app.
-- Caricare il contratto firmato non è obbligatorio (decisione del 22/12/2026); si può fare dopo.
-- Il fotovoltaico resta com'è: lì «firmato» è il contratto stesso.
-- Restano tutti gli altri controlli: una sola commessa per preventivo, varianti, eliminati e annullati.
--
-- 1. modulo_contratto (lo legge il pulsante «Crea la commessa») dice anche se il preventivo è vinto.
-- 2. converti_modulo_commessa_atomic accetta firmato OPPURE vinto.
-- Cambia solo il corpo delle copie interne dell'involucro di sicurezza (o della copia pubblica).
do $commessa_da_vinto$
declare
  passo record;
  instradamento text;
  suffisso text;
  firma regprocedure;
  firme regprocedure[];
  vecchio text;
  nuovo text;
begin
  for passo in
    select * from (values
      ('public.modulo_contratto(text,uuid)', '(text,uuid)',
       $a$    'ordine_id', q->>'ordine_id',$a$,
       $a$    'ordine_id', q->>'ordine_id',
    -- commessa_da_vinto_senza_firma
    'vinto', chiave <> 'fv' and q->>'stato' = 'accettato',$a$,
       '%modulo_contratto_di%'),
      ('public.converti_modulo_commessa_atomic(text,uuid,boolean,boolean,text,uuid[])', '(text,uuid,boolean,boolean,text,uuid[])',
       $a$  if not (contratto->>'firmato')::boolean then
    raise exception 'Il preventivo non è firmato: la commessa nasce dal contratto. Fallo firmare (firma digitale o accettazione dal link) oppure registra la firma su carta.'$a$,
       $a$  -- commessa_da_vinto_senza_firma: basta il preventivo vinto, il contratto caricato è facoltativo.
  if not (contratto->>'firmato')::boolean and not (chiave <> 'fv' and q->>'stato' = 'accettato') then
    raise exception 'Il preventivo non è ancora vinto: segnalo come vinto (anche senza firma, dall''elenco dei preventivi) oppure mandalo in firma.'$a$,
       '%modulo_famiglia_in_commessa%')
    ) as v(api, argomenti, prima, dopo, impronta)
  loop
    select prosrc into strict instradamento from pg_proc where oid = passo.api::regprocedure;
    suffisso := substring(instradamento from 'private[.]commercial_rls_rpc_([0-9]+)');
    if suffisso is not null then
      if position('commercial_guard_rpc_' || suffisso in instradamento) = 0 then
        raise exception 'Instradamento RPC non riconosciuto per %', passo.api;
      end if;
      firme := array[
        ('private.commercial_raw_rpc_' || suffisso || passo.argomenti)::regprocedure,
        ('private.commercial_rls_rpc_' || suffisso || passo.argomenti)::regprocedure];
    elsif instradamento like '%commercial_%' or instradamento not like passo.impronta then
      raise exception 'Implementazione non riconosciuta per %', passo.api;
    else
      firme := array[passo.api::regprocedure];
    end if;
    foreach firma in array firme loop
      select prosrc into strict vecchio from pg_proc where oid = firma;
      if position('commessa_da_vinto_senza_firma' in vecchio) > 0 then continue; end if;
      if position(passo.prima in vecchio) = 0 then
        raise exception 'Versione inattesa di %', firma;
      end if;
      nuovo := replace(vecchio, passo.prima, passo.dopo);
      execute replace(pg_get_functiondef(firma), vecchio, nuovo);
      if (select prosrc from pg_proc where oid = firma) is distinct from nuovo then
        raise exception 'Corpo non aggiornato per %', firma;
      end if;
    end loop;
  end loop;
end
$commessa_da_vinto$;
