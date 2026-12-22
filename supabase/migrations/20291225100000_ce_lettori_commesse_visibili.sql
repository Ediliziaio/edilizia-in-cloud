-- I due lettori conservano i diritti del chiamante. Nessuna modifica a ruoli,
-- controlli di attivazione, dati commerciali o documenti.
set local lock_timeout = '3s';
set local statement_timeout = '45s';

-- L'aliquota sulla squadra appartiene all'incarico. Calcolarne l'imponibile
-- in una proiezione dedicata, distinta dagli importi protetti di orders.
create or replace function private.ce_incarichi_importi(p_ordine uuid)
returns table(id uuid, order_id uuid, external_team_id uuid, ce_contratto_id uuid, notes text, netto numeric)
language sql stable security invoker set search_path = '' as $f$
  select t.id,t.order_id,t.external_team_id,t.ce_contratto_id,t.notes::text,
    t.total_cost / nullif(1 + coalesce(t.vat_rate,0)/100,0)
  from public.order_external_teams t
  where t.order_id=p_ordine and t.total_cost>0
$f$;
revoke all on function private.ce_incarichi_importi(uuid) from public,anon;
grant execute on function private.ce_incarichi_importi(uuid) to authenticated, service_role;

do $patch$
declare
  api regprocedure := 'private.ce_incarichi_sal(uuid)'::regprocedure;
  testo text := pg_get_functiondef(api);
begin
  if strpos(testo,'private.ce_incarichi_importi(p_ordine)')=0 then
    if (select md5(prosrc) from pg_proc where oid=api)<>'127a3ff3ad14ed97db39bc1216d72e15' then
      raise exception 'Definizione di copertura incarichi cambiata';
    end if;
    testo := replace(testo,'public.order_external_teams t','private.ce_incarichi_importi(p_ordine) t');
    testo := replace(testo,'t.total_cost / nullif(1 + coalesce(t.vat_rate,0)/100,0) netto','t.netto');
    execute replace(testo,' and t.total_cost>0','');
  end if;

  -- L'IVA della commessa serve al calcolo del lordo nel lettore interno.
  -- La funzione dedicata verifica la visibilità e il wrapper filtra il risultato.
  api := 'private.office_quadro_pagamenti_raw(uuid)'::regprocedure;
  testo := pg_get_functiondef(api);
  if strpos(testo,'private.ordine_riga_reale(p_order_id)')=0 then
    if (select md5(prosrc) from pg_proc where oid=api)<>'87c269859d250e777b11df10279db733' then
      raise exception 'Definizione del quadro pagamenti cambiata';
    end if;
    execute replace(testo,'FROM public.orders WHERE id = p_order_id AND deleted_at IS NULL',
      'FROM private.ordine_riga_reale(p_order_id) WHERE id = p_order_id AND deleted_at IS NULL');
  end if;
  -- Registro tecnico di integrità. Vincolare sia l'impronta precedente che
  -- quella collaudata, senza deroghe alle verifiche sui privilegi.
  if not exists (select from pg_proc where oid=api and not prosecdef
     and md5(prosrc)='8b5e61977cc1ed619dd92247b1f05711'
     and has_function_privilege('authenticated',oid,'execute')
     and not has_function_privilege('anon',oid,'execute')) then
    raise exception 'Lettore o privilegi inattesi per il quadro pagamenti';
  end if;
  update private.commessa_importi_lettori_verificati
  set body_md5='8b5e61977cc1ed619dd92247b1f05711', verificato_il=current_date,
      motivo='Quadro invoker. IVA da ordine_riga_reale per la sola commessa visibile, importi filtrati dal wrapper. Uscite riconciliate con gli incarichi.'
  where funzione='private.office_quadro_pagamenti_raw' and body_md5='aaa392833df1a14846c0730a66e54de6';
  if not exists (select from private.commessa_importi_lettori_verificati
    where funzione='private.office_quadro_pagamenti_raw' and body_md5='8b5e61977cc1ed619dd92247b1f05711') then
    raise exception 'Registro del lettore quadro pagamenti inatteso';
  end if;
  if exists (select from private.commessa_importi_lettori_scoperti
    where funzione like 'private.ce_incarichi_sal(%' or funzione like 'private.office_quadro_pagamenti_raw(%') then
    raise exception 'Lettori delle commesse non conformi';
  end if;
end
$patch$;

-- Identica parte uscite nel percorso di chi ha accesso ai soli costi.
-- Preserva integralmente la verifica dei diritti, la proiezione finale e
-- l'assenza di rate e SAL cliente in questa funzione.
do $uscite$
declare
  api regprocedure := 'private.office_quadro_uscite_raw(uuid)'::regprocedure;
  testo text := pg_get_functiondef(api);
  fonte text := pg_get_functiondef('private.office_quadro_pagamenti_raw(uuid)'::regprocedure);
  inizio text := chr(10)||'costi AS (';
  fine text := chr(10)||'uscite_stato AS (';
  sezione text;
begin
  if strpos(testo,'private.ce_incarichi_sal(')>0 then return; end if;
  if (select md5(prosrc) from pg_proc where oid=api)<>'2b5cd1abeffde4631183c588f0ed84f8'
    or strpos(testo,inizio)=0 or strpos(fonte,inizio)=0 or strpos(testo,fine)<=strpos(testo,inizio)
    or strpos(fonte,fine)<=strpos(fonte,inizio) then
    raise exception 'Sezione uscite non riconosciuta';
  end if;
  sezione := substr(fonte,strpos(fonte,inizio),strpos(fonte,fine)-strpos(fonte,inizio));
  if strpos(sezione,'private.ce_incarichi_sal(')=0 or strpos(sezione,'sal_cliente')>0 then
    raise exception 'Sezione costi inattesa';
  end if;
  execute left(testo,strpos(testo,inizio)-1)||sezione||substr(testo,strpos(testo,fine));
end
$uscite$;
