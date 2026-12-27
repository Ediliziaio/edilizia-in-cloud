-- Due cose che il cliente e il titolare vedevano scritte male.
-- 1. La scadenza nata da una fattura emessa non riceveva la modalità di pagamento della fattura: nello Scadenzario era «—»
--    e il filtro «Bonifico» non la trovava. Vale per le scadenze nuove.
-- 2. La fattura da più DDT scriveva le date nelle note per il cliente come «2026-12-27» invece di «27/12/2026».
-- Nessun dato già registrato viene toccato.
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $modalita$
declare testo text; nuovo text;
begin
 testo:=pg_get_functiondef('public.sync_scadenza_da_documento_fiscale()'::regprocedure);
 if position('NEW.metodo_pagamento_codice' in testo)>0 then return; end if;
 nuovo:=replace(testo,'auto_source, notes, rata_numero, created_at)','auto_source, notes, rata_numero, created_at, payment_method)');
 nuovo:=replace(nuovo,'''documento_fiscale'', v_tag, v_i, now());','''documento_fiscale'', v_tag, v_i, now(), nullif(NEW.metodo_pagamento_codice, ''''));');
 nuovo:=replace(nuovo,'auto_source, notes, created_at)','auto_source, notes, created_at, payment_method)');
 nuovo:=replace(nuovo,'''documento_fiscale'', v_tag, now());','''documento_fiscale'', v_tag, now(), nullif(NEW.metodo_pagamento_codice, ''''));');
 if (length(nuovo)-length(replace(nuovo,'NEW.metodo_pagamento_codice','')))/length('NEW.metodo_pagamento_codice')<>2
  or (length(nuovo)-length(replace(nuovo,', payment_method)','')))/length(', payment_method)')<>2 then
  raise exception 'Scadenza da fattura: testo diverso da quello atteso';
 end if;
 execute nuovo;
end $modalita$;

DO $date$
declare f regprocedure; testo text; nuovo text;
begin
 foreach f in array array[
  'public.documento_fattura_da_ddt_multipli(uuid,uuid[],jsonb)',
  'private.authorization_billing_ddts_native(uuid,uuid[],jsonb)'
 ]::regprocedure[] loop
  testo:=pg_get_functiondef(f);
  if position('to_char((e->>''data_emissione'')::date,''DD/MM/YYYY'')' in testo)>0 then continue; end if;
  nuovo:=replace(testo,''' del ''||(e->>''data_emissione''),'', '')',''' del ''||to_char((e->>''data_emissione'')::date,''DD/MM/YYYY''),'', '')');
  if nuovo=testo then raise exception 'Note della fattura da DDT non trovate in %',f; end if;
  execute nuovo;
 end loop;
end $date$;
