-- Laboratorio. Dopo il replay integrale, mai come migrazione automatica.
begin;
set local lock_timeout='3s';
create table if not exists private.saldi_documentati (
 azienda uuid not null, conto uuid not null, giorno date not null, valuta text not null,
 saldo numeric(18,2) not null, fonte text not null, autore uuid not null, inserito timestamptz not null default now(),
 primary key(azienda,conto,giorno)
);
revoke all on private.saldi_documentati from public,anon,authenticated,service_role;

create or replace function public.contabilita_quadratura_banca(p_company uuid,p_al date default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare al date:=coalesce(p_al,(now() at time zone 'Europe/Rome')::date);
 libri numeric; banca numeric; conti jsonb;
begin
 if public.contabilita_puo_leggere(p_company) is not true and coalesce(auth.role(),'')<>'service_role'
 then raise exception 'Accesso negato' using errcode='42501';end if;
 select coalesce(sum(r.dare-r.avere),0) into libri
 from public.contabilita_righe r join public.contabilita_conti c on c.id=r.conto_id
 join public.contabilita_scritture s on s.id=r.scrittura_id
 where s.company_id=p_company and c.natura='attivo' and c.voce_cee='C.IV.1'
 and s.data_registrazione<=al and s.esercizio>=(select private.contabilita_anno_partenza(p_company,al));
 with dati as (
 select a.id,coalesce(a.display_name,a.account_name,a.iban,'Conto') nome,a.iban,a.is_manual manuale,
 a.currency valuta,al-t.ultimo giorni_fermo,t.ultimo ultimo_movimento,t.n movimenti,t.aperti da_riconciliare,
 round(coalesce(t.importo,0),2) importo_da_riconciliare,
 case when e.saldo is not null then 'estratto'
      when a.is_manual then 'ricostruito'
      when (a.balance_updated_at at time zone 'Europe/Rome')::date=al and a.current_balance is not null then 'sincronizzato'
      else 'mancante' end fonte,
 round(case when e.saldo is not null then e.saldo
      when a.is_manual then a.opening_balance+coalesce(t.somma,0)
      when (a.balance_updated_at at time zone 'Europe/Rome')::date=al then a.current_balance end,2) saldo
 from public.bank_accounts a
 left join private.saldi_documentati e on e.azienda=p_company and e.conto=a.id and e.giorno=al and e.valuta=a.currency
 left join lateral (
 select count(*) n,sum(b.amount) somma,max(b.booking_date) ultimo,
 count(*) filter(where b.reconciliation_status is distinct from 'reconciled' and b.chiuso_senza_documento is null) aperti,
 sum(b.amount) filter(where b.reconciliation_status is distinct from 'reconciled' and b.chiuso_senza_documento is null) importo
 from public.bank_transactions b where b.company_id=a.company_id and b.account_id=a.id and b.booking_date<=al and b.status='booked'
 ) t on true
 where a.company_id=p_company and (e.saldo is not null or t.n>0 or
 (coalesce(a.is_active,true) and (a.created_at at time zone 'Europe/Rome')::date<=al))
 )
 select coalesce(jsonb_agg(to_jsonb(d) order by nome,id),'[]'),
 case when bool_and(saldo is not null and valuta='EUR') then sum(saldo) end into conti,banca from dati d;
 return jsonb_build_object('al',al,'contabile',round(libri,2),'banca',banca,'differenza',round(libri-banca,2),'conti',conti,'completa',banca is not null);
end $$;
revoke all on function public.contabilita_quadratura_banca(uuid,date) from public,anon;
grant execute on function public.contabilita_quadratura_banca(uuid,date) to authenticated,service_role;

-- NULL identifica uno storico non classificato. Nessuna deduzione dal testo libero.
alter table public.f24_entries add column if not exists origine_prima_nota uuid;
create table if not exists private.f24_eventi (
 id bigint generated always as identity primary key,azienda uuid not null,modello uuid not null,
 movimento uuid, precedente uuid,azione text not null,autore uuid,registrato timestamptz not null default clock_timestamp()
);
revoke all on private.f24_eventi from public,anon,authenticated,service_role;
create or replace function private.f24_proteggi_origine() returns trigger language plpgsql set search_path='' as $$
begin
 if pg_trigger_depth()=1 and ((tg_op='INSERT' and new.origine_prima_nota is not null) or
 (tg_op='UPDATE' and new.origine_prima_nota is distinct from old.origine_prima_nota)) then
 raise exception 'Origine riservata alla prima nota' using errcode='42501';end if;
 return new;
end $$;
drop trigger if exists f24_proteggi_origine on public.f24_entries;
create trigger f24_proteggi_origine before insert or update of origine_prima_nota on public.f24_entries
for each row execute function private.f24_proteggi_origine();
create or replace function private.f24_segue_prima_nota()
returns trigger language plpgsql security definer set search_path='' as $$
declare k uuid; f public.f24_entries; mov uuid; giorno date;
begin
 for k in select distinct x from unnest(array[
 case when tg_op<>'DELETE' then new.f24_id end,case when tg_op<>'INSERT' then old.f24_id end,
 (select p.f24_id from public.prima_nota_entries p where p.id=case when tg_op='DELETE' then old.reversal_of else new.reversal_of end)
 ]) x where x is not null order by x loop
 select * into f from public.f24_entries where id=k for update;
 continue when not found or f.stato='annullato' or (f.stato='pagato' and f.origine_prima_nota is null);
 select p.id,least(p.entry_date,(now() at time zone 'Europe/Rome')::date) into mov,giorno
 from public.prima_nota_entries p where p.company_id=f.company_id and p.f24_id=k and p.direction='uscita'
 and p.reversal_of is null and not exists(select from public.prima_nota_entries s where s.reversal_of=p.id)
 order by p.entry_date,p.id limit 1;
 if mov is distinct from f.origine_prima_nota or (mov is not null and giorno is distinct from f.data_pagamento) then
   -- Riapertura atomica in due passaggi. Il controllo fiscale vieta di cambiare
   -- campi diversi da stato, nota e data mentre il modello è pagato.
   if f.stato='pagato' then
     update public.f24_entries set stato='da_pagare',data_pagamento=null,updated_at=now(),
       note=case when note ~ 'Pagato in Prima nota il [0-9/]{10}$'
         then coalesce(nullif(regexp_replace(note,'( · )?Pagato in Prima nota il [0-9/]{10}$',''),''),'Movimento di Prima nota tolto')
         else concat_ws(' · ',note,'Storno prima nota '||f.origine_prima_nota) end
       where id=k;
   end if;
   if mov is null then
     update public.f24_entries set origine_prima_nota=null where id=k;
   else
     update public.f24_entries set stato='pagato',data_pagamento=giorno,origine_prima_nota=mov,updated_at=now(),
       note=concat_ws(' · ',nullif(note,''),'Pagato in Prima nota il '||to_char(giorno,'DD/MM/YYYY')) where id=k;
   end if;
   insert into private.f24_eventi(azienda,modello,movimento,precedente,azione,autore)
   values(f.company_id,k,mov,f.origine_prima_nota,case when mov is null then 'storno' else 'collegamento' end,auth.uid());
 end if;
 end loop;
 return null;
end $$;
revoke all on function private.f24_proteggi_origine(),private.f24_segue_prima_nota() from public,anon,authenticated;
commit;
