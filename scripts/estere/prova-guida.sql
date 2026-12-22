begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','d3000000-0000-4000-a000-000000000010',true);
do $$
declare
 c uuid:='d3000000-0000-4000-a000-000000000001';
 contenuto bytea:=convert_to('%PDF-1.7 demo invalid rate','UTF8');
 h text:=encode(sha256(contenuto),'hex');
begin
 begin
 perform estere_conferma_pdf(c,encode(contenuto,'base64'),h,
 '{"numero_fattura":"TEST-ROLLBACK-141","data_fattura":"2025-01-03","cedente_paese":"IE","tipo_documento":"TD01","iva_totale":0,"totale_documento":100,"imponibile_totale":100,"cedente_piva":"1234567A","cedente_ragione_sociale":"Demo","cedente_indirizzo":"Example Road","cedente_comune":"Dublin"}',
 '{"op":"servizi","operazione":"servizi","originale":true,"ordinaria":true,"aliquota":"27","ricezione":"2025-01-04","data":"2025-01-05"}');
 raise exception 'Accettata aliquota errata';
 exception when raise_exception then
  if sqlerrm<>'Aliquota non valida' then raise; end if;
 end;
 if exists(select from fatture_ricevute where company_id=c and numero_fattura='TEST-ROLLBACK-141')
 or exists(select from estere_allegati where company_id=c and impronta=h) then raise exception 'Transazione incompleta'; end if;
end $$;
rollback;
