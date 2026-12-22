-- Solo sul clone di Demo Azienda 2 dopo fascicolo-demo.sql
begin;
create table if not exists public.estere_fx_demo(
 tx uuid primary key references public.bank_transactions, valuta text not null,
 debito numeric(16,2) not null check(debito>0), quota numeric(16,2) not null check(quota>0 and quota<=debito),
 storico numeric(16,2) not null check(storico>0), spese numeric(16,2) not null check(spese>=0),
 scrittura uuid unique references public.contabilita_scritture);
alter table public.estere_fx_demo enable row level security;
revoke all on public.estere_fx_demo from public,anon,authenticated;
create or replace function public.estere_chiusura_demo(p_id uuid,p_azione text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 c constant uuid:='d3000000-0000-4000-a000-000000000001'; f public.fatture_ricevute;
 piano jsonb; x record; ids uuid[]; t uuid; tot numeric; residuo numeric; s uuid; righe jsonb; q numeric; delta numeric;
begin
 if c is distinct from public.get_my_company_id() or not exists(select from public.estere_pilota where company_id=c and operatore=auth.uid())
 or not exists(select from public.companies where id=c and name='Demo Azienda 2 · Locale')
 or not exists(select from public.user_roles where user_id=auth.uid() and role='company_admin')
 then raise exception 'Demo non abilitata'; end if;
 select * into strict f from public.fatture_ricevute where id=p_id and company_id=c and company_cost_id is not null for update;
 if p_azione='abbina' then
 if (select count(*) from public.fatture_ricevute where company_id=c and upper(trim(numero_fattura))=upper(trim(f.numero_fattura))
 and upper(trim(cedente_ragione_sociale))=upper(trim(f.cedente_ragione_sociale)))<>1 then raise exception 'Riferimento ambiguo'; end if;
 select array_agg(v.id order by v.id),sum(-v.amount) into ids,tot from (
 select b.id,b.amount from public.bank_transactions b where b.company_id=c and b.status='booked' and b.currency='EUR'
 and b.amount<0 and b.transaction_type='debit' and b.reconciliation_status is distinct from 'ignored'
 and upper(trim(b.reference))=upper(trim(f.numero_fattura)) and trim(b.reference)<>''
 and upper(trim(b.counterparty_name))=upper(trim(f.cedente_ragione_sociale)) and trim(b.counterparty_name)<>''
 and not exists(select from public.bank_reconciliations r where r.transaction_id=b.id and r.unmatched_at is null)
 and not exists(select from public.estere_fx_demo z where z.tx=b.id)
 order by b.id for update) v;
 residuo:=(public.dettaglio_pagamento_costo(f.company_cost_id)->>'residuo')::numeric;
 if residuo=0 and ids is null then return jsonb_build_object('abbinati',0); end if;
 if tot is null or tot is distinct from residuo then raise exception 'Importi da verificare'; end if;
 foreach t in array ids loop
 select id into strict s from public.rate_fornitori where company_id=c and fattura_ricevuta_id=p_id and company_cost_id=f.company_cost_id and stato not in ('pagata','stornata');
 perform public.riconcilia_movimento_su_documenti(t,jsonb_build_array(jsonb_build_object('tipo','rata_fornitore','id',s,'importo',(select -amount from public.bank_transactions where id=t))),null);
 end loop;
 if (public.dettaglio_pagamento_costo(f.company_cost_id)->>'residuo')::numeric is distinct from 0 then raise exception 'Saldo discordante'; end if;
 return jsonb_build_object('abbinati',cardinality(ids));
 elsif p_azione='cambi' then
 perform 1 from public.estere_piano where company_id=c for share;
 perform 1 from public.contabilita_conti where company_id=c order by id for share;
 piano:=public.estere_conti(c);
 if (piano->>'valido')::boolean is not true then raise exception 'Verifica i conti aziendali';end if;
 for x in select z.*,b.amount,b.booking_date from public.estere_fx_demo z join public.bank_transactions b on b.id=z.tx
 where b.company_id=c and b.status='booked' and b.currency='EUR' and b.amount<0 and b.reference='FX-'||f.numero_fattura and z.scrittura is null
 order by b.id for update of z,b loop
 if -x.amount<=x.spese or exists(select from public.bank_reconciliations where transaction_id=x.tx and unmatched_at is null) then raise exception 'Movimento da verificare'; end if;
 q:=round(x.storico*x.quota/x.debito,2);
 delta:=-x.amount-x.spese-q;
 select jsonb_agg(jsonb_build_object('conto_id',a.id,'dare',greatest(v.n,0),'avere',greatest(-v.n,0))) into righe
 from (values ('fornitore',q),('banca',x.amount),('commissioni',x.spese),('perdite',greatest(delta,0)),('utili',least(delta,0))) v(cod,n)
 join public.contabilita_conti a on a.company_id=c and a.id::text=(piano->'conti'->>v.cod) and a.attivo and a.movimentabile where v.n<>0;
 if jsonb_array_length(righe) is distinct from 2+(x.spese>0)::int+(delta<>0)::int then raise exception 'Conti mancanti'; end if;
 s:=public.contabilita_inserisci_scrittura(c,x.booking_date,'Saldo demo '||x.quota||' '||x.valuta,'Cambio '||x.tx,null,null,righe,'manuale',null,null);
 update public.estere_fx_demo set scrittura=s where tx=x.tx;
 end loop;
 elsif p_azione is distinct from 'leggi' then raise exception 'Azione sconosciuta'; end if;
 return jsonb_build_object('registrate',(select count(z.scrittura) from public.estere_fx_demo z join public.bank_transactions b on b.id=z.tx where b.company_id=c and b.reference='FX-'||f.numero_fattura));
end $$;
revoke all on function public.estere_chiusura_demo(uuid,text) from public,anon;
grant execute on function public.estere_chiusura_demo(uuid,text) to authenticated;
notify pgrst,'reload schema';
commit;
