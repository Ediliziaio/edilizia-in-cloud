-- Anche un aggiornamento diretto del ticket deve rispettare l'azienda e le
-- autorizzazioni di lettura sul documento fiscale collegato.
create or replace function public.assistenza_verifica_documento_azienda()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if new.documento_fiscale_id is not null and not exists (
    select 1 from public.documenti_fiscali d
    where d.id = new.documento_fiscale_id and d.company_id = new.company_id and d.deleted_at is null
  ) then raise exception 'Il documento non è disponibile per questa azienda' using errcode = '42501'; end if;
  return new;
end $$;
revoke all on function public.assistenza_verifica_documento_azienda() from public, anon, authenticated;
drop trigger if exists assistenza_documento_azienda on public.tickets;
create trigger assistenza_documento_azienda before insert or update of documento_fiscale_id, company_id on public.tickets for each row execute function public.assistenza_verifica_documento_azienda();

-- Una variazione del corrispettivo non modifica automaticamente un documento
-- già emesso o una scadenza: occorre prima riconciliare il collegamento.
create or replace function public.assistenza_proteggi_corrispettivo()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if (old.documento_fiscale_id is not null or old.scadenza_id is not null or old.pagato is true)
    and (new.a_pagamento is distinct from old.a_pagamento
      or new.importo_finale is distinct from old.importo_finale
      or new.importo_preventivato is distinct from old.importo_preventivato) then
    raise exception 'Corrispettivo collegato a fattura, scadenza o incasso: riconcilia prima il documento' using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function public.assistenza_proteggi_corrispettivo() from public, anon, authenticated;
drop trigger if exists assistenza_corrispettivo_collegato on public.tickets;
create trigger assistenza_corrispettivo_collegato before update of a_pagamento, importo_finale, importo_preventivato on public.tickets for each row execute function public.assistenza_proteggi_corrispettivo();

-- Una sola scadenza manuale per l'intervento, anche se il client riprova.
-- La fattura ha il proprio flusso di rate: non generarne un doppione qui.
create or replace function public.assistenza_crea_scadenza(p_ticket uuid, p_importo numeric)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_ticket public.tickets%rowtype;
  v_id uuid;
  v_trovate integer;
  v_importo_esistente numeric;
begin
  if auth.uid() is null then raise exception 'Accesso richiesto' using errcode = '42501'; end if;
  if p_importo is null or round(p_importo,2) <= 0 or p_importo > 100000000 or p_importo::text in ('NaN','Infinity','-Infinity') then
    raise exception 'Inserisci un importo valido e positivo';
  end if;
  select * into v_ticket from public.tickets where id = p_ticket for update;
  if not found then raise exception 'Intervento non disponibile' using errcode = '42501'; end if;
  if v_ticket.a_pagamento is distinct from true or v_ticket.pagato is true then
    raise exception 'La scadenza è disponibile solo per interventi a pagamento non ancora incassati';
  end if;
  if round(coalesce(v_ticket.importo_finale,v_ticket.importo_preventivato,0),2) <> round(p_importo,2) then
    raise exception 'Salva prima l’importo dell’intervento';
  end if;
  if v_ticket.scadenza_id is not null then
    select id, amount into v_id, v_importo_esistente from public.scadenze where id = v_ticket.scadenza_id and company_id = v_ticket.company_id and ticket_id = v_ticket.id;
    if not found then raise exception 'La scadenza collegata non è disponibile: verifica prima di crearne un’altra'; end if;
    if v_importo_esistente <> round(p_importo,2) then raise exception 'Esiste già una scadenza con importo diverso: controllala nello scadenzario'; end if;
    return v_id;
  end if;
  if v_ticket.documento_fiscale_id is not null then
    raise exception 'Intervento già collegato a una fattura: gestisci le scadenze dalla fattura';
  end if;
  select count(*) into v_trovate from public.scadenze
    where company_id = v_ticket.company_id and ticket_id = v_ticket.id and notes = 'Generata dalla scheda assistenza';
  if v_trovate > 1 then raise exception 'Sono presenti più scadenze per questo intervento: verifica prima di procedere'; end if;
  if v_trovate = 1 then
    select id, amount into v_id, v_importo_esistente from public.scadenze where company_id = v_ticket.company_id and ticket_id = v_ticket.id and notes = 'Generata dalla scheda assistenza';
    if v_importo_esistente <> round(p_importo,2) then raise exception 'Esiste già una scadenza con importo diverso: controllala nello scadenzario'; end if;
  else
    insert into public.scadenze(company_id,ticket_id,order_id,contact_id,tipo,direction,description,amount,due_date,status,notes)
    values(v_ticket.company_id,v_ticket.id,v_ticket.order_id,v_ticket.customer_id,'incasso_cliente','entrata',
      'Assistenza — ' || coalesce(v_ticket.subject,'intervento'),round(p_importo,2),
      (now() at time zone 'Europe/Rome')::date + 30,'da_pagare','Generata dalla scheda assistenza') returning id into v_id;
  end if;
  update public.tickets set scadenza_id = v_id where id = v_ticket.id and company_id = v_ticket.company_id;
  if not found then raise exception 'Non è stato possibile collegare la scadenza'; end if;
  return v_id;
end;
$$;
revoke all on function public.assistenza_crea_scadenza(uuid,numeric) from public, anon;
grant execute on function public.assistenza_crea_scadenza(uuid,numeric) to authenticated;

-- La creazione nativa e il collegamento al ticket sono un'unica transazione.
-- Un retry riapre il documento già associato invece di crearne uno nuovo.
create or replace function public.assistenza_crea_fattura(p_ticket uuid, p_dati jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_ticket public.tickets%rowtype;
  v_doc jsonb;
  v_id uuid;
begin
  if auth.uid() is null then raise exception 'Accesso richiesto' using errcode = '42501'; end if;
  select * into v_ticket from public.tickets where id = p_ticket for update;
  if not found then raise exception 'Intervento non disponibile' using errcode = '42501'; end if;
  if v_ticket.documento_fiscale_id is not null then
    if not exists (select 1 from public.documenti_fiscali d where d.id = v_ticket.documento_fiscale_id and d.company_id = v_ticket.company_id and d.deleted_at is null) then
      raise exception 'La fattura collegata non è disponibile: verifica prima di crearne un’altra';
    end if;
    return jsonb_build_object('id',v_ticket.documento_fiscale_id,'riutilizzata',true);
  end if;
  if v_ticket.scadenza_id is not null then raise exception 'Esiste una scadenza manuale: riconciliala prima di creare la fattura'; end if;
  if v_ticket.pagato is true then raise exception 'Intervento già segnato come incassato: verifica l’incasso prima di creare la fattura'; end if;
  if v_ticket.a_pagamento is distinct from true then raise exception 'Salva prima l’intervento come a pagamento'; end if;
  if p_dati is null or p_dati->>'tipo' is distinct from 'fattura' then raise exception 'Tipo di documento non valido'; end if;
  if jsonb_typeof(p_dati->'righe') is distinct from 'array' then raise exception 'La fattura deve contenere almeno una prestazione'; end if;
  if jsonb_array_length(p_dati->'righe') = 0 then raise exception 'La fattura deve contenere almeno una prestazione'; end if;
  if nullif(p_dati->>'ordine_id','') is not null and (p_dati->>'ordine_id')::uuid is distinct from v_ticket.order_id then
    raise exception 'La commessa indicata non coincide con l’intervento';
  end if;
  v_doc := public.documento_crea(v_ticket.company_id,p_dati);
  if v_doc->>'riutilizzata' = 'true' then raise exception 'La fattura proposta esiste già: verifica il documento prima di collegarlo'; end if;
  v_id := (v_doc->>'id')::uuid;
  if v_id is null or not exists (select 1 from public.documenti_fiscali d where d.id = v_id and d.company_id = v_ticket.company_id and d.deleted_at is null) then
    raise exception 'Fattura non disponibile dopo la creazione';
  end if;
  update public.tickets set documento_fiscale_id = v_id where id = v_ticket.id and company_id = v_ticket.company_id and documento_fiscale_id is null;
  if not found then raise exception 'Non è stato possibile collegare la fattura'; end if;
  return v_doc;
end;
$$;
revoke all on function public.assistenza_crea_fattura(uuid,jsonb) from public, anon;
grant execute on function public.assistenza_crea_fattura(uuid,jsonb) to authenticated;
