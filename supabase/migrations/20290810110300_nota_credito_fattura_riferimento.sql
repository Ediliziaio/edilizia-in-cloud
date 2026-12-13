-- Creata con Supabase CLI il 04/12/2026, ordinata dopo le dipendenze fiscali.
set local lock_timeout = '3s';
set local statement_timeout = '60s';
alter table public.documenti_fiscali add column if not exists fattura_riferimento jsonb not null default '{}'::jsonb;
alter table public.documenti_fiscali drop constraint if exists documento_fattura_riferimento_oggetto;
alter table public.documenti_fiscali add constraint documento_fattura_riferimento_oggetto
 check (jsonb_typeof(fattura_riferimento)='object' and octet_length(fattura_riferimento::text)<=2000);

create or replace function public.cerca_fatture_nota_credito(p_company_id uuid,p_anagrafica_id uuid,p_testo text default '')
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare result jsonb;
begin
 if auth.uid() is null or public.user_can_access_company(p_company_id) is not true then raise exception 'Accesso non autorizzato' using errcode='42501';end if;
 if length(coalesce(p_testo,''))>200 then raise exception 'Ricerca troppo lunga' using errcode='22023';end if;
 with cliente as (
   select * from public.anagrafiche_native where id=p_anagrafica_id and company_id=p_company_id
 ), fatture as (
   select 'native'::text fonte,d.id,d.numero,d.data_emissione data,d.cliente_snapshot->>'ragione_sociale' cliente
   from public.documenti_fiscali d join cliente a on a.id=d.anagrafica_id
   where d.company_id=p_company_id and d.deleted_at is null
     and d.tipo in ('fattura','fattura_pa','fattura_riepilogativa','fattura_accompagnatoria','parcella','acconto')
     and d.stato not in ('bozza','annullata','rifiutata') and coalesce(d.sdi_stato,'')<>'NS'
   union all
   select 'importate',i.id,i.invoice_number,i.issue_date,i.client_company_name
   from public.invoices i join cliente a on (
     a.cliente_id=i.client_id
     or (nullif(a.partita_iva,'') is not null and upper(a.partita_iva)=upper(i.client_vat_number))
     or (nullif(a.codice_fiscale,'') is not null and upper(a.codice_fiscale)=upper(i.client_fiscal_code)))
   where i.company_id=p_company_id and i.deleted_at is null
     and lower(coalesce(i.document_type,'invoice')) in ('invoice','fattura','td01','td02','td03','td06','td24','td25')
     and lower(coalesce(i.status,'')) not in ('draft','bozza','cancelled','annullata','deleted','rifiutata')
 ), scelte as (
   select * from fatture where strpos(lower(concat_ws(' ',numero,cliente,data::text)),lower(btrim(coalesce(p_testo,''))))>0
   order by data desc,id,fonte limit 50
 ) select coalesce(jsonb_agg(to_jsonb(s) order by data desc,id,fonte),'[]'::jsonb) into result from scelte s;
 return result;
end $$;
revoke all on function public.cerca_fatture_nota_credito(uuid,uuid,text) from public,anon;
grant execute on function public.cerca_fatture_nota_credito(uuid,uuid,text) to authenticated;

-- Trigger invoker: la fattura selezionata deve essere visibile anche tramite RLS.
create or replace function public.nota_credito_verifica_riferimento()
returns trigger language plpgsql security invoker set search_path='' as $$
declare originale record; cliente record; rif jsonb; data_originale date;
begin
 new.fattura_riferimento:=coalesce(new.fattura_riferimento,'{}'::jsonb);
 if new.tipo<>'nota_credito' then return new;end if;
 rif:=coalesce(new.fattura_riferimento,'{}'::jsonb);
 if tg_op='UPDATE' and (old.sdi_id_trasmissione is not null or old.stato in ('inviata_sdi','consegnata','accettata'))
   and (rif is distinct from old.fattura_riferimento or new.documento_correlato_id is distinct from old.documento_correlato_id) then
   raise exception 'Il riferimento di una nota già trasmessa non si modifica' using errcode='23514';
 end if;
 -- Gli avanzamenti SDI/pagamenti conservano il riferimento storico. Anche le
 -- note emesse prima di questa migrazione devono continuare a funzionare.
 if tg_op='UPDATE' and old.tipo='nota_credito' and old.stato not in ('bozza','annullata')
   and not (new.stato='emessa' and old.stato is distinct from new.stato)
   and rif is not distinct from old.fattura_riferimento
   and new.documento_correlato_id is not distinct from old.documento_correlato_id
   and new.anagrafica_id is not distinct from old.anagrafica_id
   and new.data_emissione is not distinct from old.data_emissione then return new;end if;
 if new.documento_correlato_id is not null then
   select d.numero,d.data_emissione data,d.anagrafica_id,d.cliente_snapshot into originale
     from public.documenti_fiscali d where d.id=new.documento_correlato_id and d.company_id=new.company_id
       and d.deleted_at is null and d.tipo in ('fattura','fattura_pa','fattura_riepilogativa','fattura_accompagnatoria','parcella','acconto')
       and d.stato not in ('bozza','annullata','rifiutata') and coalesce(d.sdi_stato,'')<>'NS';
   if not found or (
     (originale.anagrafica_id is not null and originale.anagrafica_id=new.anagrafica_id)
     or (nullif(new.cliente_snapshot->>'partita_iva','') is not null and upper(new.cliente_snapshot->>'partita_iva')=upper(originale.cliente_snapshot->>'partita_iva'))
     or (nullif(new.cliente_snapshot->>'codice_fiscale','') is not null and upper(new.cliente_snapshot->>'codice_fiscale')=upper(originale.cliente_snapshot->>'codice_fiscale'))
   ) is not true then
     raise exception 'Seleziona una fattura emessa dello stesso cliente e della stessa azienda' using errcode='23514';
   end if;
   rif:=jsonb_build_object('fonte','native','id',new.documento_correlato_id,'numero',originale.numero,'data',originale.data);
 elsif rif->>'fonte'='importate' then
   select * into cliente from public.anagrafiche_native where id=new.anagrafica_id and company_id=new.company_id;
   select i.invoice_number numero,i.issue_date data into originale from public.invoices i
    where i.id=(rif->>'id')::uuid and i.company_id=new.company_id and i.deleted_at is null
      and lower(coalesce(i.document_type,'invoice')) in ('invoice','fattura','td01','td02','td03','td06','td24','td25')
      and lower(coalesce(i.status,'')) not in ('draft','bozza','cancelled','annullata','deleted','rifiutata')
      and (i.client_id=cliente.cliente_id
        or (nullif(cliente.partita_iva,'') is not null and upper(cliente.partita_iva)=upper(i.client_vat_number))
        or (nullif(cliente.codice_fiscale,'') is not null and upper(cliente.codice_fiscale)=upper(i.client_fiscal_code)));
   if not found then raise exception 'La fattura importata non appartiene a questo cliente e azienda' using errcode='23514';end if;
   rif:=jsonb_build_object('fonte','importate','id',rif->>'id','numero',originale.numero,'data',originale.data);
 elsif rif<>'{}'::jsonb and coalesce(rif->>'fonte','')<>'manuale' then
   raise exception 'Riferimento alla fattura non valido' using errcode='23514';
 end if;
 if length(coalesce(rif->>'numero',''))>20 then raise exception 'Il numero della fattura originaria deve avere al massimo 20 caratteri' using errcode='23514';end if;
 if nullif(rif->>'data','') is not null then
   if rif->>'data' !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'Data della fattura originaria non valida' using errcode='23514';end if;
   data_originale:=(rif->>'data')::date;
 end if;
 if new.stato not in ('bozza','annullata') then
   if nullif(btrim(rif->>'numero'),'') is null or data_originale is null then raise exception 'Inserisci numero e data della fattura originaria prima di emettere la nota di credito' using errcode='23514';end if;
   if data_originale>new.data_emissione then raise exception 'La nota di credito non può precedere la fattura originaria' using errcode='23514';end if;
 end if;
 new.fattura_riferimento:=rif;
 return new;
end $$;
revoke all on function public.nota_credito_verifica_riferimento() from public,anon,authenticated;
drop trigger if exists nota_credito_riferimento_valido on public.documenti_fiscali;
create trigger nota_credito_riferimento_valido before insert or update of fattura_riferimento,documento_correlato_id,anagrafica_id,tipo,stato,data_emissione
 on public.documenti_fiscali for each row execute function public.nota_credito_verifica_riferimento();
