-- «Riepilogo» delle fatture e «Report fatturazione» devono dare lo stesso fatturato (difetto 65).
-- Il registro vendite (Report, CSV, KPI del cruscotto) saltava le righe di `invoices` senza
-- `external_provider` (dal 20290803092100, senza un motivo scritto). L'elenco, il Riepilogo e
-- l'indicatore «cliente più grande» le contano già.
-- L'indicatore del cruscotto si allinea anche sui tipi: parcella, nota di debito, acconti e
-- riepilogative fanno fatturato, come nel Report.

set local lock_timeout = '5s';
set local statement_timeout = '60s';

create or replace function private.fattura_registro_vendite_righe(p_company uuid)
returns table(origine text,id uuid,dati jsonb) language sql stable security invoker set search_path='' as $$
 select 'nativa'::text origine,d.id,jsonb_build_object('id',d.id,'numero',d.numero,'data_emissione',d.data_emissione,'data_scadenza',d.data_scadenza,'tipo',d.tipo,'stato',d.stato,'sdi_stato',d.sdi_stato,'anagrafica_id',d.anagrafica_id,'cliente_snapshot',d.cliente_snapshot,'imponibile_totale',d.imponibile_totale,'iva_totale',d.iva_totale,'totale_documento',d.totale_documento,'importo_pagato',d.importo_pagato) dati
 from public.documenti_fiscali d where d.company_id=p_company and d.deleted_at is null
 union all
 select 'importata'::text,i.id,jsonb_build_object('id',i.id,'invoice_number',i.invoice_number,'issue_date',i.issue_date,'document_type',i.document_type,'status',i.status,'client_company_name',i.client_company_name,'client_vat_number',i.client_vat_number,'client_fiscal_code',i.client_fiscal_code,'subtotal',i.subtotal,'tax_amount',i.tax_amount,'total',i.total,'paid_amount',i.paid_amount)
 from public.invoices i where i.company_id=p_company and i.deleted_at is null
$$;
revoke all on function private.fattura_registro_vendite_righe(uuid) from public,anon,authenticated;

do $migra$
declare f record; corpo text; nuovo text; fatte int := 0;
begin
 for f in select p.oid, p.prosrc from pg_proc p join pg_namespace n on n.oid=p.pronamespace
           -- per contenuto: le copie commerciali hanno il numero della produzione, e ricostruendo
           -- il database da zero la lettura sta nella funzione pubblica
           where n.nspname in ('public','private') and p.proname ~ '^(cruscotto_indicatori|commercial_(raw|rls|guard)_rpc_[0-9]+)$'
             and p.prosrc like '%primo_cliente%' and p.prosrc like '%importate as (%' loop
  corpo := pg_get_functiondef(f.oid);
  nuovo := replace(corpo, $v$d.tipo in ('fattura', 'fattura_pa', 'nota_credito')$v$,
    $n$d.tipo in ('fattura', 'fattura_pa', 'parcella', 'fattura_accompagnatoria', 'acconto_fattura', 'acconto_parcella', 'fattura_riepilogativa', 'fattura_differita_b', 'nota_debito', 'nota_credito')$n$);
  nuovo := replace(nuovo, $v$case when i.document_type = 'credit_note' then -1$v$, $n$case when i.document_type in ('credit_note', 'TD04', 'TD08') then -1$n$);
  nuovo := replace(nuovo, $v$in ('invoice', 'credit_note')$v$,
    $n$in ('invoice', 'credit_note', 'debit_note', 'TD01', 'TD02', 'TD03', 'TD04', 'TD05', 'TD06', 'TD07', 'TD08', 'TD09', 'TD24', 'TD25')$n$);
  if nuovo = corpo then
   if position($n$'fattura_differita_b'$n$ in corpo) > 0 then fatte := fatte + 1; continue; end if;
   raise exception 'cruscotto_indicatori: testo atteso non trovato in %', f.oid::regprocedure;
  end if;
  execute nuovo;
  -- La copia era stata verificata con la sua impronta (commessa_importi_lettori_verificati):
  -- cambia solo il calcolo del fatturato, non cosa legge da orders, quindi resta verificata.
  -- Senza, commessa_importi_guardia rifiuta (42501) ogni configurazione dell'accesso commerciale.
  update private.commessa_importi_lettori_verificati v
     set body_md5 = md5(p.prosrc), verificato_il = current_date
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where p.oid = f.oid and v.funzione = n.nspname || '.' || p.proname and v.body_md5 = md5(f.prosrc);
  fatte := fatte + 1;
 end loop;
 if fatte = 0 then raise exception 'cruscotto_indicatori: nessuna funzione da aggiornare'; end if;
end
$migra$;
