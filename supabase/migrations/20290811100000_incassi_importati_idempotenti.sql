begin;
set local lock_timeout='3s';
set local statement_timeout='60s';
-- Le ricevute native richiedono movimenti_cassa_native/eventi fiscali: non possono
-- rappresentare invoice_payments. Una ricevuta privata conserva anche il tombstone
-- dopo uno storno; nessuna tabella pubblica o registro contabile viene duplicato.
create table private.incassi_importati_richieste (
 company_id uuid not null, chiave uuid not null, invoice_id uuid not null,
 actor_id uuid not null, payload jsonb, pagamento_id uuid,
 sigillata boolean not null default false,
 created_at timestamptz not null default now(),
 primary key(company_id,chiave), unique(pagamento_id),
 check ((sigillata and pagamento_id is null and payload is null)
   or (not sigillata and pagamento_id is not null and jsonb_typeof(payload)='object'))
);
alter table private.incassi_importati_richieste enable row level security;
revoke all on private.incassi_importati_richieste from public,anon,authenticated,service_role;

-- Solo archivio operativo: non crea pagamenti né aggiorna fatture. Non espone
-- importi o payload. La scrittura economica rimane nella RPC INVOKER sotto RLS.
create function private.incasso_importato_ricevuta(p_company uuid,p_invoice uuid,p_key uuid,
 p_payload jsonb default null,p_pagamento uuid default null,p_sigilla boolean default false)
returns jsonb language plpgsql security definer set search_path='' as $f$
declare precedente private.incassi_importati_richieste; pagamento public.invoice_payments;
 fattura_budget public.invoices; pagamenti_locali numeric; note_credito numeric; budget numeric; banca_certificata numeric;
begin
 if auth.uid() is null or p_key is null or p_company is null or p_invoice is null
  or public.user_can_access_company(p_company) is not true
  or public.puo_incassare_fatture(p_company) is not true
  or public.utente_sola_lettura(p_company)
  or public.commercial_document_access(p_company,'invoices',p_invoice,'view') is not true then
  raise exception 'Accesso negato' using errcode='42501';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('incasso-importato:'||p_company::text||':'||p_key::text,0));
 -- Ricontrollo dopo l'attesa; nessuna autorizzazione viene memorizzata nella ricevuta.
 if public.user_can_access_company(p_company) is not true
  or public.puo_incassare_fatture(p_company) is not true or public.utente_sola_lettura(p_company)
  or public.commercial_document_access(p_company,'invoices',p_invoice,'view') is not true then
  raise exception 'Accesso negato' using errcode='42501';end if;
 select * into precedente from private.incassi_importati_richieste where company_id=p_company and chiave=p_key;
 if found then
  if precedente.actor_id is distinct from auth.uid() or precedente.invoice_id is distinct from p_invoice then
   raise exception 'Richiesta non disponibile' using errcode='42501';end if;
  if precedente.sigillata then
   if p_payload is not null then raise exception 'Richiesta precedente chiusa. Aggiorna i dati prima di proseguire.' using errcode='PT409';end if;
   return jsonb_build_object('esito','non_registrato');
  end if;
  if p_payload is not null and precedente.payload is distinct from p_payload then
   raise exception 'Richiesta già usata con dati diversi' using errcode='PT409';end if;
  select * into pagamento from public.invoice_payments p where p.id=precedente.pagamento_id
   and p.invoice_id=p_invoice and p.company_id=p_company and p.created_by=auth.uid()
   and p.amount=(precedente.payload->>'importo')::numeric
   and p.payment_date=(precedente.payload->>'data')::date
   and p.payment_method is not distinct from precedente.payload->>'metodo';
  if not found then raise exception 'Incasso precedente modificato o annullato: verifica i pagamenti prima di proseguire.' using errcode='PT409';end if;
  return jsonb_build_object('esito','registrato','pagamento_id',pagamento.id,'replayed',true);
 end if;
 if p_sigilla then
  if p_payload is not null or p_pagamento is not null then raise exception 'Ricevuta non valida' using errcode='22023';end if;
  insert into private.incassi_importati_richieste(company_id,chiave,invoice_id,actor_id,sigillata)
   values(p_company,p_key,p_invoice,auth.uid(),true);
  return jsonb_build_object('esito','non_registrato');
 end if;
 if p_pagamento is null then return jsonb_build_object('esito','non_registrato');end if;
 select * into pagamento from public.invoice_payments p where p.id=p_pagamento and p.company_id=p_company
  and p.invoice_id=p_invoice and p.created_by=auth.uid()
  and p.amount=(p_payload->>'importo')::numeric and p.payment_date=(p_payload->>'data')::date
  and p.payment_method is not distinct from p_payload->>'metodo';
 if not found or p_payload is null then raise exception 'Pagamento non verificabile' using errcode='23514';end if;
 -- Il trigger nativo applica il delta soltanto a XML. FIC/altre importate
 -- conservano paid_amount del provider, anche quando il push è disattivato.
 -- Il sigillo finale vede tutte le righe autorizzate della fattura (non una
 -- somma parziale sotto RLS). Un errore qui annulla INSERT, prima nota e trigger
 -- nella medesima transazione: non conferma un pagamento oltre il budget.
 select * into fattura_budget from public.invoices i where i.id=p_invoice and i.company_id=p_company and i.deleted_at is null for update;
 if not found or fattura_budget.total is null or fattura_budget.total<=0
  or fattura_budget.total::text in ('NaN','Infinity','-Infinity')
  or coalesce(fattura_budget.paid_amount,0)::text in ('NaN','Infinity','-Infinity')
  or exists(select 1 from public.invoice_payments p where p.invoice_id=p_invoice and (p.company_id is distinct from p_company or p.amount is null or p.amount::text in ('NaN','Infinity','-Infinity')))
 then raise exception 'Dati incasso da verificare prima di proseguire.' using errcode='23514';end if;
 select coalesce(sum(p.amount),0) into pagamenti_locali from public.invoice_payments p where p.invoice_id=p_invoice and p.company_id=p_company;
 select coalesce(sum(abs(n.total)),0) into note_credito from public.invoices n where n.company_id=p_company and n.credited_invoice_id=p_invoice
  and n.deleted_at is null and n.status not in ('draft','cancelled','canceled','void','deleted');
 -- Senza una provenienza certificata non sappiamo se il saldo FIC comprende
 -- gli incassi locali: né la somma né il massimo possono attestare la realtà.
 -- Nessuna riattivazione del push e nessun dato esterno viene riscritto.
 if fattura_budget.external_provider is distinct from 'xml_import' and coalesce(fattura_budget.paid_amount,0)>0 then
  -- Eccezione stretta: soltanto la baseline bancaria privata, ancora collegata
  -- alla riconciliazione e al suo pagamento locale, ha provenienza dimostrata.
  select coalesce(sum(a.amount),0) into banca_certificata from private.bank_imported_allocations a
   join public.bank_reconciliations r on r.id=a.reconciliation_id and r.company_id=a.company_id
    and r.invoice_id=a.invoice_id and r.unmatched_at is null and r.matched_amount=a.amount
   where a.company_id=p_company and a.invoice_id=p_invoice and a.reversed_at is null
    and exists(select 1 from public.invoice_payments p where p.company_id=a.company_id and p.invoice_id=a.invoice_id
      and p.reference='recon:'||a.reconciliation_id::text and p.amount=a.amount);
  if abs(coalesce(fattura_budget.paid_amount,0)-banca_certificata)>0.004 then
   raise exception 'Saldo esterno e incassi locali senza provenienza certa: verifica la riconciliazione prima di aggiungere un incasso.' using errcode='PT409';end if;
 end if;
 if note_credito::text in ('NaN','Infinity','-Infinity') then raise exception 'Note di credito da verificare.' using errcode='23514';end if;
 budget:=greatest(0,round(fattura_budget.total-note_credito,2));
 if greatest(coalesce(fattura_budget.paid_amount,0),pagamenti_locali,0)>budget then
  raise exception 'Importo superiore al residuo: aggiorna la fattura.' using errcode='23514';end if;

 insert into private.incassi_importati_richieste(company_id,chiave,invoice_id,actor_id,payload,pagamento_id)
  values(p_company,p_key,p_invoice,auth.uid(),p_payload,p_pagamento);
 return jsonb_build_object('esito','registrato','pagamento_id',p_pagamento,'replayed',false);
end $f$;
revoke all on function private.incasso_importato_ricevuta(uuid,uuid,uuid,jsonb,uuid,boolean) from public,anon,service_role;
grant execute on function private.incasso_importato_ricevuta(uuid,uuid,uuid,jsonb,uuid,boolean) to authenticated;

create function public.registra_incasso_importato_idempotente(p_company uuid,p_invoice uuid,p_key uuid,
 p_importo numeric,p_data date,p_metodo text)
returns jsonb language plpgsql security invoker set search_path='' as $f$
declare fattura public.invoices; esito jsonb; pagamento uuid; storni numeric; residuo numeric; dati jsonb;
begin
 if auth.uid() is null or p_company is null or p_invoice is null or p_key is null
  or public.user_can_access_company(p_company) is not true or public.puo_incassare_fatture(p_company) is not true
  or public.utente_sola_lettura(p_company) then raise exception 'Accesso negato' using errcode='42501';end if;
 if p_importo is null or p_importo::text in ('NaN','Infinity','-Infinity') or p_importo<=0
  or p_importo<>round(p_importo,2) or p_importo>=10000000000
  or p_data is null or p_data<date '1900-01-01' or p_data>(now() at time zone 'Europe/Rome')::date
  or p_metodo is null or p_metodo not in ('bank_transfer','cash','card','check','riba','other') then
  raise exception 'Importo, data o metodo non validi' using errcode='22023';end if;
 -- Lettura con le policy native prima di accedere alla ricevuta privata.
 select * into fattura from public.invoices i where i.id=p_invoice and i.company_id=p_company and i.deleted_at is null;
 if not found then raise exception 'Fattura non disponibile' using errcode='42501';end if;
 dati:=jsonb_build_object('importo',p_importo,'data',p_data,'metodo',p_metodo);
 esito:=private.incasso_importato_ricevuta(p_company,p_invoice,p_key,dati);
 if esito->>'esito'='registrato' then return esito;end if;
 select * into fattura from public.invoices i where i.id=p_invoice and i.company_id=p_company and i.deleted_at is null for update;
 if not found or fattura.external_provider is null or fattura.document_type in ('credit_note','TD04','TD08','proforma')
  or fattura.status in ('draft','cancelled','canceled','void','deleted','credited') then
  raise exception 'Fattura non incassabile' using errcode='23514';end if;
 select coalesce(sum(abs(n.total)),0) into storni from public.invoices n where n.company_id=p_company
  and n.credited_invoice_id=p_invoice and n.deleted_at is null and n.status not in ('draft','cancelled','canceled','void','deleted');
 residuo:=greatest(0,round(coalesce(fattura.total,0)-storni-coalesce(fattura.paid_amount,0),2));
 if p_importo>residuo then raise exception 'Importo superiore al residuo: aggiorna la fattura.' using errcode='23514';end if;
 -- Nessuna SECDEF qui: INSERT e tutti i trigger contabili nativi restano sotto RLS.
 insert into public.invoice_payments(invoice_id,company_id,amount,payment_date,payment_method,created_by)
  values(p_invoice,p_company,p_importo,p_data,p_metodo,auth.uid()) returning id into pagamento;
 return private.incasso_importato_ricevuta(p_company,p_invoice,p_key,dati,pagamento);
end $f$;
revoke all on function public.registra_incasso_importato_idempotente(uuid,uuid,uuid,numeric,date,text) from public,anon,service_role;
grant execute on function public.registra_incasso_importato_idempotente(uuid,uuid,uuid,numeric,date,text) to authenticated;

create function public.recupera_incasso_importato_pendente(p_company uuid,p_invoice uuid,p_key uuid)
returns text language plpgsql security invoker set search_path='' as $f$
declare esito jsonb;
begin
 if auth.uid() is null or public.user_can_access_company(p_company) is not true or public.puo_incassare_fatture(p_company) is not true
  or public.utente_sola_lettura(p_company) then raise exception 'Accesso negato' using errcode='42501';end if;
 if not exists(select 1 from public.invoices i where i.id=p_invoice and i.company_id=p_company and i.deleted_at is null) then
  raise exception 'Fattura non disponibile' using errcode='42501';end if;
 esito:=private.incasso_importato_ricevuta(p_company,p_invoice,p_key,null,null,true);
 return esito->>'esito';
end $f$;
revoke all on function public.recupera_incasso_importato_pendente(uuid,uuid,uuid) from public,anon,service_role;
grant execute on function public.recupera_incasso_importato_pendente(uuid,uuid,uuid) to authenticated;
notify pgrst,'reload schema';
commit;
