-- PROPOSTA: non applicata. Resta fuori da supabase/migrations finché non c'è l'ok, perché lì
-- dentro andrebbe in produzione al primo push.
--
-- Programmazione: gli operai vedono solo quello che l'ufficio ha pubblicato, e l'avviso guarda
-- il contenuto (22/12/2026).
--
-- 1. campo_mio_programma leggeva le righe vive della giornata: un ritocco salvato e non ancora
--    pubblicato arrivava subito nell'app, senza avviso e con «Visto» ancora acceso. Ora la
--    pubblicazione conserva una copia del programma e l'app legge quella.
-- 2. L'avviso confrontava un testo con dentro l'id della riga e senza nota, mezzi, compagni e
--    lavorazione: cambiando la nota non arrivava niente, e a contenuto uguale un id nuovo mandava
--    «Cambio di programma». Ora si confronta il contenuto e l'avviso dice cosa è cambiato.
-- 3. Ripubblicare una giornata già passata non avvisa nessuno.
--
-- Come si applica: PRIMA questa, poi il push del codice (la riga dell'ufficio «gli operai vedono
-- ancora…» è vera solo con la copia). Le due funzioni si modificano nel corpo vivo, dietro il
-- dispatcher commerciale quando c'è: ogni punto da cambiare deve esserci una volta sola,
-- altrimenti si ferma tutto. Si può rilanciare. Per tornare indietro bastano le definizioni di
-- prima: salvare pg_get_functiondef delle due funzioni prima di applicarla.
-- Serve la 20291226140000.

set local lock_timeout = '3s';
set local statement_timeout = '60s';

-- ── Dove sta la copia ───────────────────────────────────────────────────────
-- Fino a oggi qui c'erano solo le impronte, apposta senza una seconda copia di note e indirizzi.
-- Per mostrare agli operai quello che è stato pubblicato una copia serve: una per giornata,
-- l'ultima, sparisce con la giornata e non la legge nessuno se non le funzioni qui sotto.
alter table private.programmazione_ultima_pubblicazione add column if not exists programma jsonb;
comment on column private.programmazione_ultima_pubblicazione.programma is
  'Il programma come è stato pubblicato: è quello che gli operai vedono nell''app. Vuoto per le giornate pubblicate prima di questa colonna.';

alter table public.programmazione_avvisi add column if not exists cambiato text[];
comment on column public.programmazione_avvisi.cambiato is
  'Cosa è cambiato e la persona non ha ancora visto, con le parole che legge (orario, nota…). Vale finché visto_at è vuoto.';

-- Una scheda della giornata. Persone, mezzi, commessa e lavorazione restano come id: i nomi si
-- leggono al momento, così chi viene cancellato non resta scritto qui.
create or replace function private.programmazione_scheda(i public.programmazione_interventi)
returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object(
  'id',i.id,'tipo',i.tipo,'order_id',i.order_id,'fonte_id',i.fonte_id,'titolo',i.titolo,'codice',i.codice,'indirizzo',i.indirizzo,
  'inizio',to_char(i.inizio,'HH24:MI'),'fine',to_char(i.fine,'HH24:MI'),'momento',i.momento,'note',i.note,
  'capo',i.capo_hr_profilo_id,'posizione',i.posizione,
  'fase_id',i.fase_id,'fase_assistenza_id',i.fase_assistenza_id,'fase_manutenzione_id',i.fase_manutenzione_id,
  'persone',coalesce((select jsonb_agg(p.hr_profilo_id order by p.posizione,p.hr_profilo_id) from public.programmazione_persone p where p.intervento_id=i.id),'[]'::jsonb),
  'mezzi',coalesce((select jsonb_agg(m.mezzo_id order by m.mezzo_id) from public.programmazione_mezzi m where m.intervento_id=i.id),'[]'::jsonb))
$$;

create or replace function private.programmazione_programma(p_giornata uuid)
returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(private.programmazione_scheda(i) order by i.posizione,i.id),'[]'::jsonb)
   from public.programmazione_interventi i where i.giornata_id=p_giornata
$$;

create or replace function private.programmazione_memorizza_pubblicazione()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into private.programmazione_ultima_pubblicazione(giornata_id,pubblicata_at,impronte,programma)
 values(new.id,new.pubblicata_at,private.programmazione_impronte(new.id),private.programmazione_programma(new.id))
 on conflict (giornata_id) do update set pubblicata_at=excluded.pubblicata_at,impronte=excluded.impronte,programma=excluded.programma;
 return new;
end $$;

-- ── Cosa è cambiato per una persona ─────────────────────────────────────────
-- La firma è un'impronta per voce, senza l'id della riga: si confronta quello che la persona
-- legge, nell'ordine in cui lo legge. p_schede = le sue schede. Le voci hanno già il nome che va
-- nell'avviso.
create or replace function private.programmazione_firma(p_schede jsonb,p_profilo uuid)
returns text language sql immutable set search_path='' as $$
 select jsonb_build_object(
  'lavori della giornata',md5(jsonb_agg(jsonb_build_array(s->>'tipo',coalesce(s->>'order_id',s->>'fonte_id',s->>'titolo')) order by n)::text),
  'orario',md5(jsonb_agg(jsonb_build_array(s->>'inizio',s->>'fine',s->>'momento') order by n)::text),
  'luogo',md5(jsonb_agg(jsonb_build_array(s->>'titolo',nullif(btrim(s->>'indirizzo'),'')) order by n)::text),
  'lavorazione',md5(jsonb_agg(coalesce(s->>'fase_assistenza_id',s->>'fase_manutenzione_id',s->>'fase_id') order by n)::text),
  'capocantiere',md5(jsonb_agg(coalesce(s->>'capo'=p_profilo::text,false) order by n)::text),
  'compagni',md5(jsonb_agg((select coalesce(jsonb_agg(c order by c collate "C"),'[]'::jsonb) from jsonb_array_elements_text(s->'persone') c where c<>p_profilo::text) order by n)::text),
  'mezzi',md5(jsonb_agg((select coalesce(jsonb_agg(m order by m collate "C"),'[]'::jsonb) from jsonb_array_elements_text(s->'mezzi') m) order by n)::text),
  'nota',md5(jsonb_agg(nullif(btrim(s->>'note'),'') order by n)::text)
 )::text
 from (select s,row_number()over(order by case s->>'momento' when 'prima' then 0 when 'dopo' then 3 else case when s->>'inizio' is null then 2 else 1 end end,s->>'inizio',(s->>'posizione')::integer) n
         from jsonb_array_elements(p_schede) s) x
$$;

-- Le voci cambiate fra due firme, più quelle che la persona non ha ancora visto. Una firma del
-- formato di prima (cominciava con l'id della riga) non sa dire cosa è cambiato.
create or replace function private.programmazione_cosa_cambia(p_prima text,p_dopo text,p_da_vedere text[] default null)
returns text[] language plpgsql immutable set search_path='' as $$
declare
 v_prima jsonb; v_dopo jsonb; v_voce text; v_cambi text[]:='{}';
begin
 if left(p_prima,1)='{' then v_prima:=p_prima::jsonb; v_dopo:=p_dopo::jsonb; end if;
 foreach v_voce in array array['lavori della giornata','orario','luogo','lavorazione','capocantiere','compagni','mezzi','nota'] loop
  if v_prima->>v_voce is distinct from v_dopo->>v_voce or v_voce=any(p_da_vedere) then
   -- Cambiati i lavori è cambiato tutto il resto: si dice solo quello.
   if v_voce='lavori della giornata' then return array[v_voce]; end if;
   v_cambi:=v_cambi||v_voce;
  end if;
 end loop;
 return nullif(v_cambi,'{}');
end $$;

revoke all on function private.programmazione_scheda(public.programmazione_interventi),private.programmazione_programma(uuid),
 private.programmazione_memorizza_pubblicazione(),private.programmazione_firma(jsonb,uuid),
 private.programmazione_cosa_cambia(text,text,text[]) from public,anon,authenticated;

-- ── Pubblicare ──────────────────────────────────────────────────────────────
do $pubblica$
declare
 v_f constant regprocedure:=private.programmazione_sorgente_nativa('public.programmazione_pubblica(uuid,date,integer)');
 v_def text:=pg_get_functiondef(v_f);
 v_punto text[];
begin
 if strpos(v_def,'private.programmazione_firma(')>0 then
  raise notice 'programmazione_pubblica: già aggiornata';
  return;
 end if;
 foreach v_punto slice 1 in array array[
  -- La firma sul contenuto.
  [$s$string_agg(concat_ws('|', i.id, to_char(i.inizio, 'HH24:MI'), to_char(i.fine, 'HH24:MI'), i.momento, i.titolo, i.indirizzo, i.capo_hr_profilo_id = h.id),
                        '§' order by case i.momento when 'prima' then 0 when 'dopo' then 3 else case when i.inizio is null then 2 else 1 end end, i.inizio, i.posizione) as firma,$s$,
   $s$private.programmazione_firma(jsonb_agg(private.programmazione_scheda(i)), h.id) as firma,$s$],
  [$s$left(x.righe, 600)$s$,
   $s$left(concat_ws(E'\n', 'Cambiato: ' || array_to_string(private.programmazione_cosa_cambia(a.firma, x.firma), ', ') || '.', x.righe), 600)$s$],
  -- Niente avvisi per una giornata già passata.
  [$s$where x.user_id is not null and a.firma is distinct from x.firma;$s$,
   $s$where x.user_id is not null and a.firma is distinct from x.firma and p_giorno >= v_oggi;$s$],
  [$s$join public.hr_profili h on h.id = a.hr_profilo_id and h.user_id is not null$s$,
   $s$join public.hr_profili h on h.id = a.hr_profilo_id and h.user_id is not null and p_giorno >= v_oggi$s$],
  -- Quello che non ha ancora visto si somma: due ritocchi di fila non nascondono il primo.
  [$s$do update set firma = excluded.firma, avvisato_at = now(), visto_at = null$s$,
   $s$do update set firma = excluded.firma, avvisato_at = now(), visto_at = null,
     cambiato = private.programmazione_cosa_cambia(programmazione_avvisi.firma, excluded.firma, case when programmazione_avvisi.visto_at is null then programmazione_avvisi.cambiato end)$s$]
 ] loop
  if (length(v_def)-length(replace(v_def,v_punto[1],'')))/length(v_punto[1])<>1 then
   raise exception 'programmazione_pubblica: «%» non c''è una volta sola, la funzione viva non è quella letta',v_punto[1];
  end if;
  v_def:=replace(v_def,v_punto[1],v_punto[2]);
 end loop;
 execute v_def;
 raise notice 'programmazione_pubblica: aggiornata';
end $pubblica$;

-- ── L'operaio vede il suo giorno ────────────────────────────────────────────
-- Solo giornate pubblicate, solo i suoi lavori, come erano alla pubblicazione. Per le giornate
-- pubblicate prima della copia si leggono le righe vive, come si è sempre fatto.
do $campo$
declare
 v_pubblica constant regprocedure:='public.campo_mio_programma(date)'::regprocedure;
 v_f constant regprocedure:=private.programmazione_sorgente_nativa('public.campo_mio_programma(date)');
 v_nome text; v_def text; v_numero text;
begin
 v_def:=pg_get_functiondef(v_f);
 if strpos(v_def,'programmazione_ultima_pubblicazione')=0
  and (strpos(v_def,'join public.programmazione_persone p on p.hr_profilo_id = h.id')=0 or strpos(v_def,'i.fase_manutenzione_id')=0) then
  raise exception 'campo_mio_programma: la funzione viva non è quella letta';
 end if;
 select format('%I.%I',n.nspname,p.proname) into v_nome from pg_proc p join pg_namespace n on n.oid=p.pronamespace where p.oid=v_f;
 execute format($f$create or replace function %s(p_giorno date)
returns jsonb language sql stable security definer set search_path=public as $corpo$
  with mie as (
    select h.id as io, g.company_id, a.visto_at, a.cambiato, s.*
      from public.hr_profili h
      join public.programmazione_giornate g on g.company_id = h.company_id and g.giorno = p_giorno and g.stato = 'pubblicata'
      left join private.programmazione_ultima_pubblicazione u on u.giornata_id = g.id and u.pubblicata_at = g.pubblicata_at
      left join public.programmazione_avvisi a on a.giornata_id = g.id and a.hr_profilo_id = h.id
      cross join lateral jsonb_to_recordset(coalesce(u.programma, private.programmazione_programma(g.id))) as s(
        id uuid, tipo text, order_id uuid, titolo text, codice text, indirizzo text, inizio text, fine text, momento text, note text,
        capo uuid, posizione integer, fase_id uuid, fase_assistenza_id uuid, fase_manutenzione_id uuid, persone jsonb, mezzi jsonb)
     where h.user_id = auth.uid() and s.persone ? h.id::text
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', i.id, 'giorno', p_giorno, 'tipo', i.tipo, 'titolo', i.titolo, 'codice', i.codice,
           'orderId', (select o.id from public.orders o where o.id = i.order_id and o.company_id = i.company_id),
           'indirizzo', i.indirizzo, 'inizio', i.inizio, 'fine', i.fine, 'momento', i.momento,
           'capo', i.capo = i.io, 'note', i.note,
           'visto', i.visto_at is not null, 'cambiato', case when i.visto_at is null then to_jsonb(i.cambiato) end,
           'fase', coalesce((select f.nome from public.assistenza_lavorazioni f where f.id = i.fase_assistenza_id and f.company_id = i.company_id), (select f.nome from public.manutenzione_lavorazioni f where f.id = i.fase_manutenzione_id and f.company_id = i.company_id), (select f.name from public.order_work_phases f where f.id = i.fase_id)),
           'faseId', coalesce(i.fase_assistenza_id, i.fase_manutenzione_id, i.fase_id),
           'compagni', coalesce((select jsonb_agg(concat_ws(' ', h2.nome, h2.cognome) order by c.n) from jsonb_array_elements_text(i.persone) with ordinality c(id, n) join public.hr_profili h2 on h2.id = c.id::uuid and h2.company_id = i.company_id where h2.id <> i.io), '[]'::jsonb),
           'mezzi', coalesce((select jsonb_agg(concat_ws(' ', m.nome, m.targa) order by m.nome) from jsonb_array_elements_text(i.mezzi) c(id) join public.mezzi m on m.id = c.id::uuid and m.company_id = i.company_id), '[]'::jsonb)
         ) order by case i.momento when 'prima' then 0 when 'dopo' then 3 else case when i.inizio is null then 2 else 1 end end, i.inizio, i.posizione), '[]'::jsonb)
    from mie i
$corpo$$f$,v_nome);

 -- Dietro il dispatcher commerciale anche chi è ristretto usa questo corpo: restituisce solo i
 -- lavori di chi chiama, e il ramo «rls» leggerebbe tabelle che nessuno può leggere dal browser.
 -- Stesso passaggio della 20290823151000; se è già così non cambia niente.
 v_def:=pg_get_functiondef(v_pubblica);
 v_numero:=substring(v_def from 'private\.commercial_rls_rpc_([0-9]+)\(');
 if v_f<>v_pubblica and v_numero is not null then
  execute format('grant execute on function %s(date) to authenticated',v_nome);
  execute replace(v_def,format('private.commercial_rls_rpc_%s(',v_numero),v_nome||'(');
 end if;
 raise notice 'campo_mio_programma: legge la versione pubblicata';
end $campo$;

-- ── Le giornate già pubblicate, da oggi in poi ──────────────────────────────
-- Se nessuno le ha toccate dopo la pubblicazione, quello che c'è è quello che è stato pubblicato:
-- si preparano la copia e le firme nuove, così la prima ripubblicazione avvisa solo chi ha un
-- cambio vero. Sono dati tecnici: nessuna giornata cambia e nessun avviso parte. Una giornata
-- ritoccata e non ancora ripubblicata resta com'è: alla prossima pubblicazione avvisa tutti.
insert into private.programmazione_ultima_pubblicazione(giornata_id,pubblicata_at,impronte,programma)
select g.id,g.pubblicata_at,private.programmazione_impronte(g.id),private.programmazione_programma(g.id)
  from public.programmazione_giornate g
 where g.stato='pubblicata' and not g.modificata_dopo and g.pubblicata_at is not null
   and g.giorno>=(now() at time zone 'Europe/Rome')::date
on conflict (giornata_id) do update set pubblicata_at=excluded.pubblicata_at,impronte=excluded.impronte,programma=excluded.programma
 where programmazione_ultima_pubblicazione.programma is null;

update public.programmazione_avvisi a set firma=q.firma
  from (select i.giornata_id,h.id as hr_profilo_id,private.programmazione_firma(jsonb_agg(private.programmazione_scheda(i)),h.id) as firma
          from public.programmazione_giornate g
          join public.programmazione_interventi i on i.giornata_id=g.id
          join public.programmazione_persone p on p.intervento_id=i.id
          join public.hr_profili h on h.id=p.hr_profilo_id
         where g.stato='pubblicata' and not g.modificata_dopo and g.giorno>=(now() at time zone 'Europe/Rome')::date
           -- Le stesse schede che guarda programmazione_pubblica.
           and private.programmazione_scope_fonte(g.company_id,to_jsonb(i),h.user_id)
           and (i.order_id is null or private.programmazione_scope_cantiere(g.company_id,i.order_id,h.user_id))
         group by i.giornata_id,h.id) q
 where a.giornata_id=q.giornata_id and a.hr_profilo_id=q.hr_profilo_id and left(a.firma,1)<>'{';
