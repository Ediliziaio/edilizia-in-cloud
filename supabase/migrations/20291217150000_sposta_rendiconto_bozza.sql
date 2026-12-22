-- Operazione atomica per bozze autonome, senza spostare costi di altri documenti.
create table if not exists private.storico_spostamenti_rendiconto (
 id uuid primary key default gen_random_uuid(), company_id uuid not null, documento uuid not null,
 origine uuid not null, destinazione uuid not null, numero_origine int not null, numero_destinazione int not null,
 motivo text not null, autore uuid not null, registrato timestamptz not null default now()
);
revoke all on private.storico_spostamenti_rendiconto from public, anon, authenticated;
create or replace function public.sposta_rendiconto_bozza(p_id uuid,p_origine uuid,p_destinazione uuid,p_motivo text,p_riapri boolean default false)
returns integer language plpgsql security definer set search_path = '' as $$
declare d public.rendiconti_giornalieri%rowtype; n integer; precedente text := current_setting('eic.rendiconto_giornaliero',true);
begin
 if auth.uid() is null or p_destinazione is null or p_origine is null or p_origine=p_destinazione or coalesce(length(trim(p_motivo)),0) not between 3 and 500 then
   raise exception 'Seleziona una nuova commessa e indica la motivazione'; end if;
 perform 1 from public.orders where id in (p_origine,p_destinazione) order by id for update;
 perform private.rendiconto_giornaliero_puo_scrivere(p_origine);
 perform private.rendiconto_giornaliero_puo_scrivere(p_destinazione);
 select * into strict d from public.rendiconti_giornalieri where id=p_id and order_id=p_origine for update;
 if not exists(select 1 from public.orders a join public.orders b on b.customer_id=a.customer_id and b.company_id=a.company_id
  where a.id=p_origine and b.id=p_destinazione and a.company_id=d.company_id and a.deleted_at is null and b.deleted_at is null)
 then raise exception 'Scegli una commessa dello stesso cliente'; end if;
 perform 1 from public.appalto_rendiconto_righe where rendiconto_giornaliero_id=p_id for update;
 if exists(select 1 from public.warehouse_movements where rendiconto_id=p_id) then raise exception 'Movimenti di magazzino collegati'; end if;
 if p_riapri and d.stato='confermato' and d.accettato_il is null and d.accettato_da_nome is null and d.rapportino_id is null then
   perform public.rendiconto_giornaliero_riapri(p_id);
   select * into strict d from public.rendiconti_giornalieri where id=p_id and order_id=p_origine;
   p_motivo := '[Riapertura] ' || trim(p_motivo);
 elsif p_riapri then raise exception 'Stato cambiato o documento vincolato';
 end if;
 if d.stato <> 'bozza' or d.accettato_il is not null or d.accettato_da_nome is not null or d.rapportino_id is not null
 or exists(select 1 from public.rendiconto_giornaliero_rapportini where rendiconto_giornaliero_id=p_id)
 or exists(select 1 from public.appalto_rendiconto_righe r where r.rendiconto_giornaliero_id=p_id and
 (r.company_id<>d.company_id or r.order_id<>p_origine or r.stato<>'bozza' or r.prezzo_fonte='cantiere' or
 num_nonnulls(r.fase_id,r.sal_id,r.rapportino_id,r.da_rapportino_id,r.voce_computo_id,r.prelievo_stock_id,r.consumo_id,r.tariffa_id,r.voce_libera_id)>0))
 then raise exception 'Spostamento bloccato. Verifica stato, rapportini, tariffe e collegamenti alla commessa.'; end if;
 select coalesce(max(numero),0)+1 into n from public.rendiconti_giornalieri where order_id=p_destinazione;
 update public.rendiconti_giornalieri set order_id=p_destinazione,numero=n,updated_at=now() where id=p_id;
 perform set_config('eic.rendiconto_giornaliero','1',true);
 update public.appalto_rendiconto_righe set order_id=p_destinazione,updated_at=now() where rendiconto_giornaliero_id=p_id;
 perform set_config('eic.rendiconto_giornaliero',coalesce(precedente,''),true);
 insert into private.storico_spostamenti_rendiconto(company_id,documento,origine,destinazione,numero_origine,numero_destinazione,motivo,autore)
 values(d.company_id,p_id,p_origine,p_destinazione,d.numero,n,trim(p_motivo),auth.uid());
 return n;
end $$;
revoke all on function public.sposta_rendiconto_bozza(uuid,uuid,uuid,text,boolean) from public,anon;
grant execute on function public.sposta_rendiconto_bozza(uuid,uuid,uuid,text,boolean) to authenticated;
