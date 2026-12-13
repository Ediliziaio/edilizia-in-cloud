-- Regressione su PostgreSQL locale con Demo Azienda 2 e import XML atomico applicato.
\set ON_ERROR_STOP on
begin;

do $test$
declare
  azienda constant uuid := 'd2000000-0000-4000-a000-000000000002';
  utente uuid;
  originale text := 'fatture-xml/'||azienda||'/emesse-importate/qa-riepilogo.xml';
  data_doc text := current_date::text;
  testata jsonb;
  ordinaria jsonb;
  split jsonb;
  righe jsonb := jsonb_build_array(jsonb_build_object('description','Posa', 'quantity',1,'unit_price',100,'line_net',100,'tax_rate',22,'line_tax',22,'line_gross',122));
  ids uuid[];
  crediti numeric[];
  esigibilita text[];
begin
  if inet_server_addr() is not null and not (inet_server_addr() <<= inet '127.0.0.0/8' or inet_server_addr() = inet '::1') then
    raise exception 'Eseguire questa prova sul database locale';
  end if;
  select p.id into strict utente
  from public.profiles p join public.user_roles r on r.user_id=p.id
  where p.company_id=azienda and r.role::text='company_admin' and not coalesce(p.is_blocked,false)
  limit 1;

  testata:=jsonb_build_object('company_id',azienda,'document_type','invoice','external_document_type','TD01',
    'status','issued','issue_date',data_doc,'due_date',current_date+30,'client_company_name','Cliente QA',
    'subtotal',100,'tax_amount',22,'total',122,'external_provider','xml_import','external_xml_url',originale);
  ordinaria:=testata||jsonb_build_object('invoice_number','QA XML I','external_id','invoice|QA XML I|'||data_doc,
    'external_tax_summary',jsonb_build_array(jsonb_build_object('aliquota','22.00','natura',null,'imponibile',100,'imposta',22,'esigibilita','I')));
  split:=testata||jsonb_build_object('invoice_number','QA XML S','external_id','invoice|QA XML S|'||data_doc,
    'external_tax_summary',jsonb_build_array(jsonb_build_object('aliquota','22.00','natura',null,'imponibile',100,'imposta',22,'esigibilita','S')));

  set local role service_role;
  ids:=public.importa_xml_emessa_atomica(utente,azienda,jsonb_build_array(
    jsonb_build_object('documento',ordinaria,'righe',righe),jsonb_build_object('documento',split,'righe',righe)
  ));
  reset role;
  select array_agg(s.amount order by array_position(ids,s.invoice_id)) into crediti
  from public.scadenze s where s.company_id=azienda and s.invoice_id=any(ids);
  select array_agg(v.riepilogo_iva->0->>'esigibilita' order by array_position(ids,v.id)) into esigibilita
  from public.fatture_vendite_iva v where v.company_id=azienda and v.id=any(ids);
  if crediti is distinct from array[122::numeric,100::numeric]
    or esigibilita is distinct from array['I','S'] then
    raise exception 'Lotto IVA non conservato: scadenze %, regimi %',crediti,esigibilita;
  end if;

  ordinaria:=ordinaria||jsonb_build_object('invoice_number','QA XML T1','external_id','invoice|QA XML T1|'||data_doc);
  split:=split||jsonb_build_object('invoice_number','QA XML T2','external_id','invoice|QA XML T2|'||data_doc);
  split:=jsonb_set(split,'{external_tax_summary,0,imposta}','"errata"'::jsonb);
  begin
    set local role service_role;
    perform public.importa_xml_emessa_atomica(utente,azienda,jsonb_build_array(
      jsonb_build_object('documento',ordinaria,'righe',righe),jsonb_build_object('documento',split,'righe',righe)
    ));
    raise exception 'Lotto accettato con imposta non numerica';
  exception when invalid_parameter_value then
    if sqlerrm<>'Riepilogo IVA XML non valido' then raise; end if;
  end;
  if exists(select 1 from public.invoices where company_id=azienda and invoice_number in ('QA XML T1','QA XML T2')) then
    raise exception 'Lotto incompleto dopo un errore sul secondo corpo';
  end if;
end $test$;

rollback;
