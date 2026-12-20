-- Commessa sintetica, solo nel clone locale di Demo Azienda 2.
begin;
do $$ begin
 if current_database() !~ '^ce22_[a-f0-9]{10}$' or not exists(select from companies where id='d2000000-0000-4000-a000-000000000002' and email='ce22@example.invalid')
 then raise exception 'Solo clone CE22'; end if;
end$$;
select id utente from auth.users where email='ce22-admin@example.invalid' \gset
select set_config('request.jwt.claim.sub',:'utente',true) as utente, set_config('request.jwt.claims',jsonb_build_object('sub',:'utente','role','authenticated')::text,true) as claims \gset ce_
-- Budget del preventivo accettato. Vietato sovrascrivere un collegamento preesistente.
do $$
declare
 a constant uuid:='d2000000-0000-4000-a000-000000000002';
 o constant uuid:='d2330000-0000-4000-a000-000000000033';
 q constant uuid:='d2330000-0000-4000-a000-000000000034';
begin
 if not exists(select from orders where company_id=a and id=o and (quote_id is null or quote_id=q))
 then raise exception 'Commessa CE33 mancante o già collegata'; end if;
 insert into quotes(id,company_id,quote_number,created_by,status,client_name,title,total,subtotal,totale_costo_interno,totale_overhead)
 values(q,a,'CE33-P01',auth.uid(),'convertita','Famiglia Demo','Ristrutturazione Casa delle Magnolie',80000,80000,48472,8400)
 on conflict (id) do nothing;
 if not exists(select from quotes where company_id=a and id=q and totale_overhead=8400 and status='convertita')
 then raise exception 'Preventivo CE33 incoerente'; end if;
 update orders set quote_id=q,quote_number='CE33-P01' where company_id=a and id=o and quote_id is null;
 if (select consuntivo from v_ordine_marginalita where id=o) is distinct from 49320
    or (select margine from v_ordine_marginalita where id=o) is distinct from 30680
 then raise exception 'Il preventivo ha alterato i dati maturati'; end if;
end $$;
commit;
