-- Fatture dei fornitori da controllare: un avviso solo, che si aggiorna (01/01/2027).
--
-- Ogni fattura con una bolla mancante o con quantità e prezzi che non tornano creava un avviso suo, e spesso due:
-- importandone un blocco ne arrivavano centinaia in un giorno, e non li leggeva nessuno. L'elenco da lavorare c'è già
-- (Attività → Eccezioni): l'avviso deve dire che c'è qualcosa, non ricopiarlo riga per riga.
--
-- Adesso ogni persona ha al massimo un avviso non letto, col numero di fatture aperte e l'ultima arrivata. Chi lo
-- legge ne riceve un altro alla prossima fattura. Sistemate tutte, l'avviso si chiude da solo. Con una fattura sola
-- restano il testo di prima e il collegamento diretto. I materiali a rischio dei cantieri non cambiano.
-- Gli avvisi già mandati non si toccano.

set local lock_timeout = '3s';

-- p_novita: il titolo di quello che si è appena aperto. Senza, si aggiorna soltanto un avviso che c'è già.
create or replace function private.operazioni_avviso_fatture(p_company uuid, p_user uuid, p_novita text default null)
returns void language plpgsql set search_path to '' as $$
declare v record; v_id uuid; v_titolo text; v_testo text; v_link text;
begin
  if p_user is null then return; end if;
  select n.id into v_id from public.notifications n
   where n.user_id = p_user and n.company_id = p_company and n.type = 'warning' and n.entity_type = 'operazioni_fatture'
     and not n.is_read and not n.is_dismissed
   order by n.created_at desc limit 1;
  if v_id is null and p_novita is null then return; end if;

  select count(distinct e.origine_id) fatture, count(*) filter (where e.tipo = 'ddt') bolle,
         count(*) filter (where e.tipo = 'pagamento') verifiche, min(e.scadenza) scadenza,
         min(e.titolo) filter (where e.tipo = 'ddt') titolo_bolle, min(e.titolo) titolo, min(e.origine_id::text) fattura
    into v from public.operazioni_eccezioni e
   where e.company_id = p_company and e.responsabile = p_user and e.tipo in ('ddt', 'pagamento') and e.chiusa_il is null;

  if v.fatture = 0 then
    update public.notifications set is_read = true, is_dismissed = true where id = v_id;
    return;
  elsif v.fatture = 1 then
    v_titolo := coalesce(v.titolo_bolle, v.titolo);
    v_testo := 'Da fare entro il ' || to_char(v.scadenza, 'DD/MM/YYYY');
    v_link := '/azienda/documenti/fatture-ricevute?fattura=' || v.fattura;
  else
    v_titolo := v.fatture || ' fatture dei fornitori da controllare';
    v_testo := concat_ws(' · ',
      case when v.bolle > 0 then 'Bolle da completare: ' || v.bolle end,
      case when v.verifiche > 0 then 'Da verificare prima del pagamento: ' || v.verifiche end)
      || coalesce(E'\nUltima: ' || p_novita, '');
    v_link := '/azienda/attivita?tab=eccezioni';
  end if;

  if v_id is not null then
    update public.notifications
       set title = v_titolo, body = v_testo, action_url = v_link,
           created_at = case when p_novita is null then created_at else now() end
     where id = v_id;
  -- Chi ha spento «Fatture ricevute» non riceve niente: una riga già archiviata per ogni fattura non serve a nessuno.
  elsif private.avviso_scelto(p_user, 'fatture', 'app') then
    insert into public.notifications(company_id, user_id, type, title, body, entity_type, action_url)
    values (p_company, p_user, 'warning', v_titolo, v_testo, 'operazioni_fatture', v_link);
  end if;
exception when others then
  -- L'avviso non è il lavoro: se non parte, la fattura resta nell'elenco da controllare.
  raise warning 'operazioni_avviso_fatture: %', sqlerrm;
end $$;
revoke all on function private.operazioni_avviso_fatture(uuid, uuid, text) from public, anon, authenticated;

create or replace function private.operazioni_eccezione_salva(p_company uuid, p_tipo text, p_origine uuid, p_commessa uuid,
  p_responsabile uuid, p_scadenza date, p_titolo text, p_dati jsonb)
returns void language plpgsql set search_path to '' as $$
declare e public.operazioni_eccezioni%rowtype;
begin
  insert into public.operazioni_eccezioni as x(company_id,tipo,origine_id,commessa_id,responsabile,scadenza,titolo,dati)
  values(p_company,p_tipo,p_origine,p_commessa,p_responsabile,p_scadenza,p_titolo,p_dati)
  on conflict(company_id,tipo,origine_id) do update set
    commessa_id=excluded.commessa_id,
    responsabile=case when x.chiusa_il is not null then excluded.responsabile else coalesce(x.responsabile,excluded.responsabile) end,
    scadenza=excluded.scadenza,titolo=excluded.titolo,dati=excluded.dati,chiusa_il=null,
    aperta_il=case when x.chiusa_il is not null then now() else x.aperta_il end,aggiornata_il=now()
  where (x.commessa_id,x.scadenza,x.titolo,x.dati,x.chiusa_il) is distinct from
    (excluded.commessa_id,excluded.scadenza,excluded.titolo,excluded.dati,null::timestamptz)
  returning x.* into e;
  -- Solo quello che si è aperto adesso fa partire un avviso: un ricalcolo no.
  if e.id is null or e.responsabile is null or e.aperta_il<>now() then return; end if;

  if e.tipo in ('ddt','pagamento') then
    perform private.operazioni_avviso_fatture(e.company_id,e.responsabile,e.titolo);
  else
    insert into public.notifications(company_id,user_id,type,title,body,entity_type,entity_id,action_url)
    select e.company_id,e.responsabile,'warning',e.titolo,
      concat('Da fare entro il ',to_char(e.scadenza,'DD/MM/YYYY')),
      'operazioni_eccezione',e.id,'/azienda/ordini/'||e.commessa_id::text
    where not exists(select 1 from public.notifications n where n.company_id=e.company_id
      and n.user_id=e.responsabile and n.entity_type='operazioni_eccezione' and n.entity_id=e.id
      and n.created_at>=e.aperta_il);
  end if;
end $$;
revoke all on function private.operazioni_eccezione_salva(uuid,text,uuid,uuid,uuid,date,text,jsonb) from public, anon, authenticated;

create or replace function private.operazioni_eccezione_chiudi(p_tipo text, p_origine uuid)
returns void language plpgsql set search_path to '' as $$
declare r record;
begin
  for r in
    update public.operazioni_eccezioni set chiusa_il=now(),aggiornata_il=now()
    where tipo=p_tipo and origine_id=p_origine and chiusa_il is null
    returning company_id,responsabile
  loop
    if p_tipo in ('ddt','pagamento') then perform private.operazioni_avviso_fatture(r.company_id,r.responsabile); end if;
  end loop;
end $$;
revoke all on function private.operazioni_eccezione_chiudi(text,uuid) from public, anon, authenticated;
