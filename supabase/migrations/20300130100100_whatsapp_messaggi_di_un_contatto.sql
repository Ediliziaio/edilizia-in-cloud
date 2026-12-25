-- Messaggi WhatsApp di una persona: prima si trovano, poi si controllano i permessi.
--
-- Misurato il 24/12/2026 in produzione: 4,2 s per i messaggi di un numero, su un'azienda con 9.347
-- messaggi e regole commerciali attive. Il filtro sul numero è un ILIKE, che per Postgres può rivelare
-- dati a chi non li deve vedere: sotto RLS lo si valuta DOPO tutte le regole, su ogni messaggio
-- dell'azienda. Stesso difetto nel ramo ristretto di conversazione_dettagli_invio (1,7 s di media).
--
-- Qui una funzione interna trova gli id col numero giusto, senza darli a nessuno, e il lettore
-- legge quelle sole righe con le regole di accesso di chi chiama, tutte quante: chi non vedeva un
-- messaggio continua a non vederlo. Nessuna regola cambia.
set local lock_timeout='3s';
set local statement_timeout='60s';

-- La definizione che si sostituisce resta qui: supabase/rollback/20300130100100_whatsapp_messaggi_di_un_contatto.sql rimette esattamente quella.
create table if not exists private.definizioni_sostituite(
  versione text not null, oggetto text not null, definizione text not null, conservata_il timestamptz not null default now(),
  primary key(versione,oggetto));
alter table private.definizioni_sostituite enable row level security;
revoke all on private.definizioni_sostituite from public,anon,authenticated;
insert into private.definizioni_sostituite(versione,oggetto,definizione)
  select '20300130100100',p.oid::regprocedure::text,pg_get_functiondef(p.oid) from pg_proc p
   where p.pronamespace='private'::regnamespace and p.prokind='f' and not p.prosecdef and p.proname ~ '^commercial_rls_rpc_[0-9]+$'
     and strpos(p.prosrc,'Accesso negato alla conversazione')>0 and strpos(p.prosrc,'v_piattaforma')>0 and strpos(p.prosrc,'private.whatsapp_candidati')=0
  on conflict do nothing;

create or replace function private.whatsapp_candidati(p_company uuid, p_contatto uuid, p_coda text, p_modo text)
returns uuid[]
language plpgsql stable security definer set search_path to ''
as $function$
declare v_ids uuid[]; v_coda text:=regexp_replace(coalesce(p_coda,''),'[^0-9]','','g');
begin
  -- La stessa condizione che ogni riga deve comunque superare nelle regole della tabella.
  if private.commercial_member(auth.uid(),p_company) is not true then return '{}'; end if;
  if p_modo='numero' then
    if v_coda='' then return '{}'; end if;
    select array_agg(w.id order by w.created_at desc,w.id) into v_ids from public.whatsapp_messages w
     where w.company_id=p_company and (strpos(w.to_phone,v_coda)>0 or strpos(w.from_phone,v_coda)>0);
  elsif p_modo='scheda' then
    select array_agg(w.id order by w.created_at desc,w.id) into v_ids from public.whatsapp_messages w
     where w.company_id=p_company and (w.contact_id=p_contatto
       or (w.contact_id is null and v_coda<>'' and strpos(case w.direction when 'inbound' then w.from_phone when 'outbound' then w.to_phone end,v_coda)>0));
  elsif p_modo='conversazione' then
    select array_agg(w.id order by w.created_at desc,w.id) into v_ids from public.whatsapp_messages w
     where w.company_id=p_company and (w.contact_id=p_contatto
       or (w.contact_id is null and length(p_coda)>=8
           and right(regexp_replace(coalesce(case when w.direction='inbound' then w.from_phone else w.to_phone end,''),'[^0-9]','','g'),9)=p_coda));
  else
    raise exception 'Modo non previsto' using errcode='22023';
  end if;
  return coalesce(v_ids,'{}');
end $function$;

create or replace function private.email_candidati(p_company uuid, p_contatto uuid, p_email text)
returns uuid[]
language plpgsql stable security definer set search_path to ''
as $function$
declare v_ids uuid[];
begin
  if private.commercial_member(auth.uid(),p_company) is not true then return '{}'; end if;
  select array_agg(e.id order by e.received_at desc,e.id) into v_ids from public.email_inbox e
   where e.company_id=p_company and (e.matched_contact_id=p_contatto or (p_email is not null and lower(e.from_email)=p_email));
  return coalesce(v_ids,'{}');
end $function$;

-- Con p_contatto: i messaggi del contatto e, tra quelli senza contatto, quelli del suo numero nei due sensi.
-- Senza: tutti i messaggi da o verso quel numero. Mai più di p_limite, dai più recenti.
create or replace function public.whatsapp_messaggi_contatto(p_company_id uuid, p_coda text, p_contatto uuid default null, p_limite integer default 200)
returns setof public.whatsapp_messages
language plpgsql stable set search_path to ''
as $function$
declare v_ids uuid[]; v_da integer:=1; v_n integer; v_tot integer:=0; v_limite integer:=least(greatest(coalesce(p_limite,200),1),500);
begin
  v_ids:=private.whatsapp_candidati(p_company_id,p_contatto,p_coda,case when p_contatto is null then 'numero' else 'scheda' end);
  -- A gruppi, dai più recenti: le regole di accesso si controllano solo finché serve.
  while v_da<=cardinality(v_ids) and v_tot<v_limite loop
    return query select w.* from public.whatsapp_messages w
      where w.company_id=p_company_id and w.id=any(v_ids[v_da:v_da+v_limite-1])
      order by w.created_at desc,w.id limit v_limite-v_tot;
    get diagnostics v_n=row_count;
    v_tot:=v_tot+v_n; v_da:=v_da+v_limite;
  end loop;
end $function$;

-- Le due funzioni interne danno solo id, e servono solo ai lettori qui sotto: lo schema private non è esposto dall'API.
revoke all on function private.whatsapp_candidati(uuid,uuid,text,text) from public,anon;
revoke all on function private.email_candidati(uuid,uuid,text) from public,anon;
revoke all on function public.whatsapp_messaggi_contatto(uuid,text,uuid,integer) from public,anon;
grant execute on function private.whatsapp_candidati(uuid,uuid,text,text) to authenticated;
grant execute on function private.email_candidati(uuid,uuid,text) to authenticated;
grant execute on function public.whatsapp_messaggi_contatto(uuid,text,uuid,integer) to authenticated;

-- Il ramo ristretto dei dettagli di invio (quello con le regole di chi legge). L'altro non ha il difetto:
-- legge da proprietario, dopo il controllo di accesso alla conversazione.
do $dettagli$
declare v_ddl text; v_punti text[]:=array[
$p$       and (w.contact_id = p_entita_id
            or (w.contact_id is null and length(v_tail) >= 8
                and right(regexp_replace(coalesce(case when w.direction = 'inbound' then w.from_phone else w.to_phone end, ''), '[^0-9]', '', 'g'), 9) = v_tail))
$p$,
$p$       and w.id = any (v_messaggi)
$p$,
$p$       and (ei.matched_contact_id = p_entita_id
            or (v_email is not null and lower(ei.from_email) = v_email))
$p$,
$p$       and ei.id = any (v_ricevute)
$p$,
$p$  v_piattaforma text;
begin
$p$,
$p$  v_piattaforma text;
  v_messaggi uuid[];
  v_ricevute uuid[];
begin
$p$,
$p$  return query
  (
$p$,
$p$  -- Prima gli id dei messaggi di quella persona, poi le regole di accesso solo su quelli.
  v_messaggi := private.whatsapp_candidati(v_company, p_entita_id, v_tail, 'conversazione');
  v_ricevute := private.email_candidati(v_company, p_entita_id, v_email);

  return query
  (
$p$];
begin
  select pg_get_functiondef(p.oid) into strict v_ddl
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace
   where n.nspname='private' and p.prokind='f' and not p.prosecdef and p.proname ~ '^commercial_rls_rpc_[0-9]+$'
     and strpos(p.prosrc,'Accesso negato alla conversazione')>0 and strpos(p.prosrc,'v_piattaforma')>0;
  if strpos(v_ddl,'private.whatsapp_candidati')=0 then
    for i in 1..4 loop
      if (length(v_ddl)-length(replace(v_ddl,v_punti[2*i-1],'')))<>length(v_punti[2*i-1]) then
        raise exception 'Dettagli di invio: punto % non riconosciuto',i;
      end if;
      v_ddl:=replace(v_ddl,v_punti[2*i-1],v_punti[2*i]);
    end loop;
    execute v_ddl;
  end if;
end $dettagli$;
