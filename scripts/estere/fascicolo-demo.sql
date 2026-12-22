-- Esclusivamente sul clone senza rete. Le simulazioni non modificano lo stato fiscale.
create table if not exists public.estere_ritorni_demo(
 documento uuid primary key references public.documenti_fiscali, ricevuta uuid not null,
 operatore uuid not null, creato timestamptz not null default now());
alter table public.estere_ritorni_demo enable row level security;
revoke all on public.estere_ritorni_demo from public,anon,authenticated;
create or replace function public.estere_fascicolo_demo(p_id uuid,p_tx uuid default null,p_doc uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare c constant uuid:='d3000000-0000-4000-a000-000000000001'; f public.fatture_ricevute; r uuid; m numeric; saldo jsonb;
begin
 if c is distinct from public.get_my_company_id() or not exists(select from public.estere_pilota where company_id=c and operatore=auth.uid())
 or not exists(select from public.companies where id=c and name='Demo Azienda 2 · Locale')
 or not exists(select from public.user_roles where user_id=auth.uid() and role='company_admin')
 then raise exception 'Demo non abilitata'; end if;
 select * into strict f from public.fatture_ricevute where id=p_id and company_id=c and company_cost_id is not null for update;
 if p_doc is not null then
  if p_tx is not null or not exists(select from public.documenti_fiscali d where d.id=p_doc and d.company_id=c
  and d.fattura_ricevuta_id=p_id and d.tipo in ('integrazione_servizi_estero','integrazione_beni_ue','integrazione_beni_extra_ue')
  and d.deleted_at is null and d.totale_da_pagare=0 and d.imponibile_totale=f.imponibile_totale)
  then raise exception 'Integrazione non coerente'; end if;
  insert into public.estere_ritorni_demo(documento,ricevuta,operatore) values(p_doc,p_id,auth.uid()) on conflict do nothing;
 end if;
 if p_tx is not null then
  select -amount into strict m from public.bank_transactions where company_id=c and id=p_tx and currency='EUR' and amount<0 and status='booked'
  and external_transaction_id like 'demo-'||p_id::text||'-%' for update;
  if exists(select from public.bank_reconciliations where transaction_id=p_tx and unmatched_at is null) then raise exception 'Movimento già utilizzato'; end if;
  select id into strict r from public.rate_fornitori where company_id=c and fattura_ricevuta_id=p_id and company_cost_id=f.company_cost_id and stato not in ('pagata','stornata');
  perform public.riconcilia_movimento_su_documenti(p_tx,jsonb_build_array(jsonb_build_object('tipo','rata_fornitore','id',r,'importo',m)),null);
 end if;
 saldo:=public.dettaglio_pagamento_costo(f.company_cost_id);
 return jsonb_build_object('saldo',saldo->'residuo','ritorni',(select count(*) from public.estere_ritorni_demo where ricevuta=p_id),
 'movimenti',(select jsonb_agg(jsonb_build_object('id',t.id,'importo',-t.amount,'data',t.booking_date,'usato',exists(select from public.bank_reconciliations b where b.transaction_id=t.id and b.unmatched_at is null)) order by t.booking_date,t.id)
 from public.bank_transactions t where t.company_id=c and t.external_transaction_id like 'demo-'||p_id::text||'-%' and t.currency='EUR' and t.status='booked' and t.amount<0));
end $$;
revoke all on function public.estere_fascicolo_demo(uuid,uuid,uuid) from public,anon;
grant execute on function public.estere_fascicolo_demo(uuid,uuid,uuid) to authenticated;
notify pgrst,'reload schema';
