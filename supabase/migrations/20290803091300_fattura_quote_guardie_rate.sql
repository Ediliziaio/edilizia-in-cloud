-- Rate e fattura condivisa: le vecchie RPC e gli UPDATE diretti devono
-- rispettare lo stesso controllo. Nessun movimento di cassa viene creato.
set local lock_timeout='3s';
set local statement_timeout='60s';

create or replace function private.fattura_quota_rata()
returns trigger language plpgsql security definer set search_path='' as $$
declare c uuid; totale numeric; s text; q numeric;
begin
 if new.documento_fiscale_id is null or (tg_op='UPDATE' and new.documento_fiscale_id is not distinct from old.documento_fiscale_id and new.order_id is not distinct from old.order_id) then return new; end if;
 select o.company_id into c from public.orders o where o.id=new.order_id and o.deleted_at is null;
 select pg_catalog.abs(d.totale_documento) into totale from public.documenti_fiscali d
  where d.id=new.documento_fiscale_id and d.company_id=c and d.deleted_at is null for update;
 if not found or totale is null or totale<=0 then raise exception 'Fattura non disponibile per la rata' using errcode='23514'; end if;
 select x.stato,x.importo into s,q from private.fattura_quota_stato(c,new.documento_fiscale_id,new.order_id) x;
 if not coalesce(s='intera' or (s='quota' and q=totale),false) then
   raise exception 'Collega alla rata solo una fattura interamente attribuita alla sua commessa' using errcode='23514';
 end if;
 -- Collegare una fattura intera a una rata è una scelta economica esplicita.
 -- Consolidarla evita che futuri riferimenti PA cambino il significato della rata.
 if not exists(select 1 from private.fattura_commessa_ripartizioni x where x.fattura_id=new.documento_fiscale_id and x.company_id=c) then
   insert into private.fattura_commessa_ripartizioni(company_id,fattura_id,confermata_da) values(c,new.documento_fiscale_id,auth.uid());
   insert into private.fattura_commessa_quote(company_id,fattura_id,ordine_id,importo)
   values(c,new.documento_fiscale_id,new.order_id,totale);
 end if;
 return new;
end $$;
revoke all on function private.fattura_quota_rata() from public,anon,authenticated;
drop trigger if exists fattura_quota_rata on public.order_installments;
create trigger fattura_quota_rata before insert or update of documento_fiscale_id,order_id on public.order_installments
 for each row execute function private.fattura_quota_rata();

-- La cancellazione/sostituzione delle quote avviene in una sola transazione:
-- verifichiamo il risultato finale, non la fase intermedia DELETE/INSERT.
create or replace function private.fattura_quote_rate_verifica()
returns trigger language plpgsql security definer set search_path='' as $$
declare v_fattura uuid; d public.documenti_fiscali%rowtype;
begin
 v_fattura:=case when tg_op='DELETE' then old.fattura_id else new.fattura_id end;
 select * into d from public.documenti_fiscali where id=v_fattura;
 if not found then return null; end if;
 if exists(select 1 from public.order_installments r join public.orders o on o.id=r.order_id
    where r.documento_fiscale_id=v_fattura and o.company_id=d.company_id
      and not exists(select 1 from private.fattura_commessa_quote q where q.company_id=d.company_id and q.fattura_id=d.id
       and q.ordine_id=r.order_id and q.importo=pg_catalog.abs(d.totale_documento))) then
   raise exception 'La fattura è collegata a una rata: occorre attribuirla interamente alla sua commessa' using errcode='23514';
 end if;
 return null;
end $$;
revoke all on function private.fattura_quote_rate_verifica() from public,anon,authenticated;
drop trigger if exists fattura_quote_rate_verifica on private.fattura_commessa_quote;
create constraint trigger fattura_quote_rate_verifica after insert or update or delete on private.fattura_commessa_quote
 deferrable initially deferred for each row execute function private.fattura_quote_rate_verifica();

-- Le quote consolidate non possono diventare parziali per un aumento del totale.
create or replace function private.fattura_quote_rate_totale()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if exists(select 1 from private.fattura_commessa_quote q where q.fattura_id=old.id and q.company_id=old.company_id)
    and exists(select 1 from public.order_installments r join public.orders o on o.id=r.order_id
      where r.documento_fiscale_id=old.id and o.company_id=old.company_id
      and not exists(select 1 from private.fattura_commessa_quote q where q.company_id=old.company_id and q.fattura_id=old.id
        and q.ordine_id=r.order_id and q.importo=pg_catalog.abs(new.totale_documento))) then
   raise exception 'Modifica prima la rata collegata: la fattura non sarebbe più interamente attribuita' using errcode='23514';
 end if;
 return new;
end $$;
revoke all on function private.fattura_quote_rate_totale() from public,anon,authenticated;
drop trigger if exists fattura_quote_rate_totale on public.documenti_fiscali;
create trigger fattura_quote_rate_totale before update of totale_documento on public.documenti_fiscali
 for each row execute function private.fattura_quote_rate_totale();

-- I normali percorsi cestino/scollegamento non conoscono ancora il nuovo
-- legame economico: si rifiuta l'operazione intera con istruzioni esplicite.
-- Nessun riferimento o importo viene cancellato automaticamente.
create or replace function private.fattura_quote_blocca_cestino()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if (tg_op='DELETE' or (old.deleted_at is null and new.deleted_at is not null))
    and exists(select 1 from private.fattura_commessa_quote q where q.company_id=old.company_id and q.ordine_id=old.id) then
   raise exception 'Questa commessa ha quote di fatture collegate: apri le fatture e rimuovi o riassegna le quote prima di eliminarla.' using errcode='23514';
 end if;
 return case when tg_op='DELETE' then old else new end;
end $$;
revoke all on function private.fattura_quote_blocca_cestino() from public,anon,authenticated;
drop trigger if exists fattura_quote_blocca_cestino on public.orders;
create trigger fattura_quote_blocca_cestino before delete or update of deleted_at on public.orders
 for each row execute function private.fattura_quote_blocca_cestino();

-- Le quote ricalcolano la distribuzione degli incassi: finché non esiste una
-- storicizzazione esplicita, vietiamo cambiamenti che sposterebbero il passato.
create or replace function private.fattura_quote_blocca_storico()
returns trigger language plpgsql security definer set search_path='' as $$
declare d public.documenti_fiscali%rowtype; origine public.documenti_fiscali%rowtype;
begin
 select * into d from public.documenti_fiscali where id=coalesce(new.fattura_id,old.fattura_id) for update;
 if not found then return coalesce(new,old); end if;
 if d.documento_correlato_id is not null and d.tipo::text in ('nota_credito','credit_note','TD04') then
  select * into origine from public.documenti_fiscali where id=d.documento_correlato_id and company_id=d.company_id for update;
 end if;
 if coalesce(d.importo_pagato,0)<>0 or coalesce(origine.importo_pagato,0)<>0
   or exists(select 1 from public.movimenti_cassa_native m where m.documento_id in (d.id,origine.id) and m.tipo='incasso')
   or exists(select 1 from public.documenti_fiscali nc where nc.company_id=d.company_id and nc.documento_correlato_id=d.id
     and nc.tipo::text in ('nota_credito','credit_note','TD04') and nc.deleted_at is null) then
  raise exception 'La fattura ha incassi o note di credito collegati: la ripartizione storica non può essere modificata automaticamente' using errcode='23514';
 end if;
 return coalesce(new,old);
end $$;
revoke all on function private.fattura_quote_blocca_storico() from public,anon,authenticated;
drop trigger if exists fattura_quote_blocca_storico on private.fattura_commessa_ripartizioni;
create trigger fattura_quote_blocca_storico before insert or update or delete on private.fattura_commessa_ripartizioni
 for each row execute function private.fattura_quote_blocca_storico();

-- Serializza inserimenti di incassi con la sostituzione delle quote. Questo non
-- crea movimenti né certifica che i dati storici preesistenti siano corretti.
create or replace function private.fattura_quote_lock_movimento()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 perform 1 from public.documenti_fiscali d where d.id in
  (case when tg_op<>'INSERT' then old.documento_id end, case when tg_op<>'DELETE' then new.documento_id end)
  order by d.id for update;
 return coalesce(new,old);
end $$;
revoke all on function private.fattura_quote_lock_movimento() from public,anon,authenticated;
drop trigger if exists fattura_quote_lock_movimento on public.movimenti_cassa_native;
create trigger fattura_quote_lock_movimento before insert or update or delete on public.movimenti_cassa_native
 for each row execute function private.fattura_quote_lock_movimento();

-- Una nota appena collegata non deve poter comparire tra la verifica delle
-- quote e il loro salvataggio; entrambe le transazioni bloccano la fattura.
-- Solo l'attribuzione intera e certa a una commessa è indipendente dai
-- criteri di ripartizione. In presenza di dubbi rimane la guardia conservativa.
create or replace function private.fattura_commessa_unica_certa(p_fattura uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select coalesce((select case
  when d.ordine_id is null or d.totale_documento is null or abs(d.totale_documento)=0 then false
  when exists(select 1 from private.fattura_commessa_ripartizioni r where r.fattura_id=d.id and r.company_id=d.company_id) then
   (select count(*)=1 and bool_and(q.ordine_id=d.ordine_id and q.importo=abs(d.totale_documento))
    from private.fattura_commessa_quote q where q.company_id=d.company_id and q.fattura_id=d.id)
  else not exists(select 1 from public.fattura_ordine f where f.company_id=d.company_id and f.fattura_id=d.id
    and (f.ordine_id<>d.ordine_id or (f.importo_associato is not null and f.importo_associato<>abs(d.totale_documento))))
 end from public.documenti_fiscali d where d.id=p_fattura and d.deleted_at is null),false)
$$;
revoke all on function private.fattura_commessa_unica_certa(uuid) from public,anon,authenticated;

create or replace function private.fattura_quote_lock_nota()
returns trigger language plpgsql security definer set search_path='' as $$
declare vecchia uuid; nuova uuid; origine public.documenti_fiscali%rowtype;
begin
 if tg_op<>'INSERT' and old.tipo::text in ('nota_credito','credit_note','TD04') then vecchia:=old.documento_correlato_id; end if;
 if tg_op<>'DELETE' and new.tipo::text in ('nota_credito','credit_note','TD04') then nuova:=new.documento_correlato_id; end if;
 -- Anche i due documenti coinvolti nel cambio collegamento vengono bloccati
 -- sempre nello stesso ordine per evitare inversioni tra transazioni concorrenti.
 for origine in select * from public.documenti_fiscali d where d.id in (vecchia,nuova) order by d.id for update loop
  if not private.fattura_commessa_unica_certa(origine.id) and (coalesce(origine.importo_pagato,0)<>0 or exists(select 1 from public.movimenti_cassa_native m where m.documento_id=origine.id and m.tipo='incasso')) then
   raise exception 'La fattura originaria ha incassi: non è possibile modificare automaticamente la nota di credito senza storicizzare le imputazioni' using errcode='23514';
  end if;
 end loop;
 return coalesce(new,old);
end $$;
revoke all on function private.fattura_quote_lock_nota() from public,anon,authenticated;
drop trigger if exists fattura_quote_lock_nota on public.documenti_fiscali;
create trigger fattura_quote_lock_nota before insert or delete or update of documento_correlato_id,tipo,company_id,stato,totale_documento,totale_da_pagare,deleted_at,sdi_stato on public.documenti_fiscali
 for each row execute function private.fattura_quote_lock_nota();
