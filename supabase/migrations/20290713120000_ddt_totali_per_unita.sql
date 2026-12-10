-- Solo unità omogenee e note possono formare un totale unico. La colonna
-- legacy NOT NULL conserva0 interno se il totale non è significativo;
-- le quantità delle righe e i movimenti per articolo restano inalterati.
set local lock_timeout = '3s';
set local statement_timeout = '60s';

-- Revisione usata dal compare-and-set: anche0→0 nelle quantità miste deve
-- invalidare un controllo precedente quando cambiano righe o consegne.
alter table public.ddt_ricezione add column if not exists updated_at timestamptz not null default now();

create or replace function public.ddt_quantita_omogenea(p_ddt uuid)
returns numeric language sql stable security invoker set search_path = '' as $$
 select case when count(*)=0 then 0
   when count(distinct public.ddt_unita(r.unita_misura))=1
     and bool_and(public.ddt_unita(r.unita_misura) <> ''
       and r.quantita is not null and r.quantita>=0
       and r.quantita::text not in ('NaN','Infinity','-Infinity'))
   then sum(r.quantita) else null end
 from public.ddt_righe r
 join public.ddt_ricezione d on d.id=r.ddt_ricezione_id and d.company_id=r.company_id
 where r.ddt_ricezione_id=p_ddt;
$$;
revoke all on function public.ddt_quantita_omogenea(uuid) from public,anon;
grant execute on function public.ddt_quantita_omogenea(uuid) to authenticated,service_role;

-- Anche i vecchi percorsi OdA che riscrivono il riepilogo non possono
-- reintrodurre somme fra UM diverse quando la bolla ha righe dettagliate.
create or replace function public.ddt_testata_quantita_coerente()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
 if exists(select 1 from public.ddt_righe r where r.ddt_ricezione_id=new.id and r.company_id=new.company_id) then
   new.quantita_ricevuta:=coalesce(public.ddt_quantita_omogenea(new.id),0);
 end if;
 return new;
end;
$$;
revoke all on function public.ddt_testata_quantita_coerente() from public,anon,authenticated;
drop trigger if exists ddt_testata_quantita_coerente on public.ddt_ricezione;
create trigger ddt_testata_quantita_coerente before update of quantita_ricevuta
 on public.ddt_ricezione for each row execute function public.ddt_testata_quantita_coerente();

-- Preserva permessi e controlli attuali della RPC: cambia soltanto l'aggregato.
do $migrazione$
declare
 definizione text:=pg_get_functiondef('public.ddt_documento_registra(uuid,jsonb,boolean)'::regprocedure);
 vecchio text:='quantita_ricevuta=(select coalesce(sum(quantita),0) from ddt_righe where ddt_ricezione_id=v_id)';
 nuovo text:='quantita_ricevuta=coalesce(public.ddt_quantita_omogenea(v_id),0)';
begin
 if position(nuovo in definizione)>0 then return;end if;
 if position(vecchio in definizione)=0 then raise exception 'Totale DDT non aggiornato: il corpo di ddt_documento_registra è cambiato';end if;
 execute replace(definizione,vecchio,nuovo);
end;
$migrazione$;

-- Aggiornare solo updated_at non ricalcola il riepilogo né cambia stato.
create or replace function public.ddt_testata_revisione()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin new.updated_at:=clock_timestamp();return new;end;
$$;
revoke all on function public.ddt_testata_revisione() from public,anon,authenticated;
drop trigger if exists ddt_testata_revisione on public.ddt_ricezione;
create trigger ddt_testata_revisione before update on public.ddt_ricezione
 for each row execute function public.ddt_testata_revisione();

-- Manutenzione metadata dopo una modifica child già autorizzata dalla sua RLS.
-- Il chiamante può modificare righe senza poter aggiornare campi business della
-- testata: il trigger definer aggiorna SOLO updated_at sullo stesso tenant.
-- Non è eseguibile come RPC; nessun permesso business viene aggiunto.
create or replace function public.ddt_quantita_tocca_testata()
returns trigger language plpgsql security definer set search_path = '' as $$
declare precedente uuid; successiva uuid; azienda_precedente uuid; azienda_successiva uuid; testata record; aggiornate integer;
begin
 if tg_op<>'INSERT' then azienda_precedente:=old.company_id;end if;
 if tg_op<>'DELETE' then azienda_successiva:=new.company_id;end if;
 if tg_table_name='ddt_righe' then
   if tg_op<>'INSERT' then precedente:=old.ddt_ricezione_id;end if;
   if tg_op<>'DELETE' then successiva:=new.ddt_ricezione_id;end if;
 else
   if tg_op<>'INSERT' then precedente:=old.ddt_id;end if;
   if tg_op<>'DELETE' then successiva:=new.ddt_id;end if;
 end if;
 for testata in select distinct v.id,v.company_id from (values(precedente,azienda_precedente),(successiva,azienda_successiva)) v(id,company_id) where v.id is not null order by v.id,v.company_id loop
   update public.ddt_ricezione set updated_at=clock_timestamp() where id=testata.id and company_id=testata.company_id;
   get diagnostics aggiornate=row_count;
   -- Durante DELETE CASCADE la testata può essere già stata eliminata.
   -- Negli altri casi, non saltare silenziosamente la protezione della revisione.
   if aggiornate=0 and (tg_op<>'DELETE' or exists(select 1 from public.ddt_ricezione d where d.id=testata.id)) then
     raise exception 'Testata DDT non aggiornabile: controlla azienda e permessi prima di modificare le righe o le consegne' using errcode='42501';
   end if;
 end loop;
 return null;
end;
$$;
revoke all on function public.ddt_quantita_tocca_testata() from public,anon,authenticated;
drop trigger if exists ddt_righe_tocca_quantita_testata on public.ddt_righe;
create trigger ddt_righe_tocca_quantita_testata after insert or update or delete
 on public.ddt_righe for each row execute function public.ddt_quantita_tocca_testata();
drop trigger if exists ddt_consegne_tocca_quantita_testata on public.ddt_consegne;
create trigger ddt_consegne_tocca_quantita_testata after insert or update or delete
 on public.ddt_consegne for each row execute function public.ddt_quantita_tocca_testata();
