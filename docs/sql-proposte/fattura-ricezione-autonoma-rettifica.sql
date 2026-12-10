-- Proposta locale: rettifiche append-only, senza riscrivere la quota originaria.
-- Note di credito solo con quantità e prezzo netto unitario coincidenti;
-- variazioni di solo prezzo e associazioni miste DDT restano da gestire a parte.
create table if not exists public.fattura_ricezione_autonoma_rettifiche (
 id uuid primary key default gen_random_uuid(), company_id uuid not null references public.companies(id),
 quota_id uuid not null references public.fattura_ricezione_autonoma_quote(id),
 quantita numeric not null check(quantita>0 and quantita<=1000000000),
 nota_credito_id uuid references public.fatture_ricevute(id), nota_credito_riga text,
 motivo text not null check(length(btrim(motivo)) between 3 and 1000),
 request_id uuid not null, created_by uuid not null, created_at timestamptz not null default now(),
 identita_confermata boolean not null default false,
 check ((nota_credito_id is null)=(nota_credito_riga is null)), check (nota_credito_id is null or identita_confermata), unique(company_id,request_id)
);
create index if not exists fra_rettifiche_quota_idx on public.fattura_ricezione_autonoma_rettifiche(company_id,quota_id);
create index if not exists fra_rettifiche_nota_idx on public.fattura_ricezione_autonoma_rettifiche(company_id,nota_credito_id,nota_credito_riga);
alter table public.fattura_ricezione_autonoma_rettifiche enable row level security;
revoke all on public.fattura_ricezione_autonoma_rettifiche from public,anon,authenticated;

-- L'unicità della coppia è garantita dalla RPC sotto lock sui residui attivi.
do $unique$
declare n text;
begin
 select conname into n from pg_constraint where conrelid='public.fattura_ricezione_autonoma_quote'::regclass and contype='u'
 and pg_get_constraintdef(oid)='UNIQUE (company_id, fattura_id, fattura_riga, ricezione_id)';
 if n is not null then execute format('alter table public.fattura_ricezione_autonoma_quote drop constraint %I',n); end if;
end $unique$;

do $patch$
declare def text; a text; b text;
begin
 select pg_get_functiondef('public.fattura_collega_ricezione_autonoma(uuid,text,uuid,numeric,uuid,boolean)'::regprocedure) into def;
 if position('FATTURA_RICEZIONE_RETTIFICHE_V1' in def)>0 then return; end if;
 a:='select coalesce(sum(quantita),0) into q_ricevuta from public.fattura_ricezione_autonoma_quote where company_id=f.company_id and ricezione_id=rec.id;';
 b:='-- FATTURA_RICEZIONE_RETTIFICHE_V1
 select coalesce(sum(q.quantita-coalesce((select sum(z.quantita) from public.fattura_ricezione_autonoma_rettifiche z where z.company_id=q.company_id and z.quota_id=q.id),0)),0) into q_ricevuta from public.fattura_ricezione_autonoma_quote q where q.company_id=f.company_id and q.ricezione_id=rec.id;';
 if position(a in def)=0 then raise exception 'Residuo ricezione diverso dalla versione attesa'; end if; def:=replace(def,a,b);
 a:='select coalesce(sum(quantita),0) into q_fattura from public.fattura_ricezione_autonoma_quote where company_id=f.company_id and fattura_id=f.id and fattura_riga=p_riga;';
 b:='select coalesce(sum(q.quantita-coalesce((select sum(z.quantita) from public.fattura_ricezione_autonoma_rettifiche z where z.company_id=q.company_id and z.quota_id=q.id and z.nota_credito_id is null),0)),0) into q_fattura from public.fattura_ricezione_autonoma_quote q where q.company_id=f.company_id and q.fattura_id=f.id and q.fattura_riga=p_riga;';
 if position(a in def)=0 then raise exception 'Residuo fattura diverso dalla versione attesa'; end if; def:=replace(def,a,b);
 a:='exists(select 1 from public.fattura_ricezione_autonoma_quote where company_id=f.company_id and fattura_id=f.id and fattura_riga=p_riga and ricezione_id=rec.id)';
 b:='exists(select 1 from public.fattura_ricezione_autonoma_quote q where q.company_id=f.company_id and q.fattura_id=f.id and q.fattura_riga=p_riga and q.ricezione_id=rec.id and q.quantita>coalesce((select sum(z.quantita) from public.fattura_ricezione_autonoma_rettifiche z where z.company_id=q.company_id and z.quota_id=q.id),0))';
 if position(a in def)=0 then raise exception 'Controllo duplicati diverso dalla versione attesa'; end if; def:=replace(def,a,b);
 execute def;
end $patch$;

create or replace function public.fattura_rettifica_ricezione_autonoma(p_quota uuid,p_quantita numeric,p_motivo text,p_nota uuid,p_nota_riga text,p_request_id uuid,p_conferma_identita boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare q public.fattura_ricezione_autonoma_quote%rowtype; rec public.warehouse_oda_scan_receipts_v3%rowtype;
 f public.fatture_ricevute%rowtype; nota public.fatture_ricevute%rowtype; pi public.purchase_order_items%rowtype;
 voce jsonb; massimo numeric; imponibile numeric; gia numeric; n int; replay jsonb; result jsonb; nuova uuid;
begin
 select * into q from public.fattura_ricezione_autonoma_quote where id=p_quota;
 if not found or auth.uid() is null or public.utente_bloccato() or public.utente_e_cliente_esterno() or public.utente_sola_lettura(q.company_id)
  or not coalesce(public.user_can_access_company(q.company_id),false)
  or not coalesce(public.has_permission_for_company(auth.uid(),'can_manage_purchasing',q.company_id) or public.e_super_admin_dentro(q.company_id),false) then
  raise exception 'Non puoi rettificare questa quota.' using errcode='42501'; end if;
 if p_nota is not null and p_conferma_identita is distinct from true then raise exception 'Conferma esplicitamente che la nota riguarda lo stesso articolo.' using errcode='22023'; end if;
 if p_quantita is null or p_quantita<=0 or p_quantita>1000000000 or p_quantita::text in ('NaN','Infinity','-Infinity')
   or length(btrim(coalesce(p_motivo,''))) not between 3 and 1000 or ((p_nota is null)<>(p_nota_riga is null)) then
  raise exception 'Controlla quantità, motivo e nota di credito.' using errcode='22023'; end if;
 replay:=public.warehouse_claim_v2(q.company_id,p_request_id,'rettifica-fattura-ricezione',jsonb_build_object('quota',p_quota,'quantita',p_quantita,'motivo',p_motivo,'nota',p_nota,'riga',p_nota_riga,'identita_confermata',p_conferma_identita));
 if replay is not null then return replay; end if;
 -- Ordine stabile fra documenti, poi ricezione e quota: la RPC di associazione
 -- usa anch'essa il lock fattura prima della ricezione.
 perform 1 from public.fatture_ricevute where company_id=q.company_id and id in(q.fattura_id,p_nota) order by id for update;
 select * into f from public.fatture_ricevute where id=q.fattura_id and company_id=q.company_id;
 select * into rec from public.warehouse_oda_scan_receipts_v3 where id=q.ricezione_id and company_id=q.company_id for update;
 if not found then raise exception 'Ricezione non disponibile.' using errcode='42501'; end if;
 perform public.warehouse_access_v2(q.company_id,'can_edit_warehouse'); perform public.warehouse_location_access_v3(q.company_id,rec.warehouse_id);
 begin
  perform 1 from public.purchase_orders where id=rec.purchase_order_id and company_id=q.company_id for update nowait;
  select * into pi from public.purchase_order_items where id=rec.purchase_order_item_id and company_id=q.company_id and purchase_order_id=rec.purchase_order_id for update nowait;
 exception when lock_not_available then
  raise exception 'Ordine in aggiornamento: riprova la stessa operazione.' using errcode='PT409';
 end;
 if pi.id is null then raise exception 'Riga di ordine non disponibile.' using errcode='42501'; end if;
 perform private.fattura_ricezione_blocca_stock(q.company_id,pi.stock_item_id);
 select * into q from public.fattura_ricezione_autonoma_quote where id=p_quota and company_id=q.company_id for update;
 select coalesce(sum(quantita),0) into gia from public.fattura_ricezione_autonoma_rettifiche where company_id=q.company_id and quota_id=q.id;
 if gia+p_quantita>q.quantita+0.000001 then raise exception 'La rettifica supera la quota residua.' using errcode='PT409'; end if;
 if p_nota is not null then
  select * into nota from public.fatture_ricevute where id=p_nota and company_id=q.company_id;
  if not found or not public.e_nota_credito_ricevuta(nota.tipo_documento) or nota.fornitore_id is distinct from f.fornitore_id
   or nota.stato in ('rifiutata','scartata','annullata','eliminata') or jsonb_typeof(nota.righe) is distinct from 'array' then
   raise exception 'Nota di credito non valida per questo fornitore.' using errcode='22023'; end if;
  if exists(select 1 from public.fattura_ddt x where x.company_id=q.company_id and x.fattura_ricevuta_id=nota.id)
    or exists(select 1 from public.fattura_ddt_quantita x where x.company_id=q.company_id and x.fattura_id=nota.id)
    or exists(select 1 from public.ddt_valorizzazioni x where x.company_id=q.company_id and x.fattura_id=nota.id) then
   raise exception 'Nota già collegata a DDT: riconciliazione separata necessaria.' using errcode='PT409'; end if;
  select count(*),min(z::text)::jsonb into n,voce from jsonb_array_elements(nota.righe) with ordinality t(z,i) where coalesce(z->>'numero_linea',i::text)=p_nota_riga;
  if n<>1 then raise exception 'Riga nota di credito non univoca.' using errcode='22023'; end if;
  massimo:=abs(public.fattura_numero(voce->>'quantita')); imponibile:=abs(public.fattura_numero(voce->>'imponibile'));
  select * into pi from public.purchase_order_items where id=rec.purchase_order_item_id and company_id=q.company_id;
  if massimo is null or massimo<=0 or imponibile is null or abs(imponibile/massimo-q.prezzo_unitario)>0.0001
    or public.fattura_unita(coalesce(voce->>'unita_misura',voce->>'unita',voce->>'um'))='' or public.fattura_unita(coalesce(voce->>'unita_misura',voce->>'unita',voce->>'um')) is distinct from public.fattura_unita(pi.unit_of_measure) then
   raise exception 'Quantità, unità o prezzo della nota di credito non coincidono con la quota.' using errcode='22023'; end if;
  select coalesce(sum(quantita),0) into gia from public.fattura_ricezione_autonoma_rettifiche where company_id=q.company_id and nota_credito_id=nota.id and nota_credito_riga=p_nota_riga;
  if gia+p_quantita>massimo+0.000001 then raise exception 'La nota di credito supera il residuo.' using errcode='PT409'; end if;
 end if;
 insert into public.fattura_ricezione_autonoma_rettifiche(company_id,quota_id,quantita,nota_credito_id,nota_credito_riga,motivo,request_id,created_by,identita_confermata)
 values(q.company_id,q.id,p_quantita,p_nota,p_nota_riga,btrim(p_motivo),p_request_id,auth.uid(),coalesce(p_conferma_identita,false)) returning id into nuova;
 result:=jsonb_build_object('rettifica_id',nuova,'quota_id',q.id,'quantita',p_quantita,'ricezione_id',q.ricezione_id);
 update public.warehouse_operation_requests set response=result where company_id=q.company_id and request_id=p_request_id;
 return result;
end $$;
revoke all on function public.fattura_rettifica_ricezione_autonoma(uuid,numeric,text,uuid,text,uuid,boolean) from public,anon;
grant execute on function public.fattura_rettifica_ricezione_autonoma(uuid,numeric,text,uuid,text,uuid,boolean) to authenticated;

-- Una nota già utilizzata qui non può essere ripartita anche tramite DDT.
do $patch$
declare def text; a text; b text;
begin
 select pg_get_functiondef('private.fattura_ricezione_autonoma_guardia()'::regprocedure) into def;
 if position('FATTURA_RICEZIONE_NOTA_V1' in def)>0 then return; end if;
 a:='if exists(select 1 from public.fattura_ricezione_autonoma_quote q where q.company_id=company and q.fattura_id=fid) then';
 b:='-- FATTURA_RICEZIONE_NOTA_V1
  if exists(select 1 from public.fattura_ricezione_autonoma_quote q where q.company_id=company and q.fattura_id=fid) or exists(select 1 from public.fattura_ricezione_autonoma_rettifiche z where z.company_id=company and z.nota_credito_id=fid) then';
 if position(a in def)=0 then raise exception 'Guardia DDT diversa dalla versione attesa'; end if; execute replace(def,a,b);
end $patch$;
create or replace function private.fattura_ricezione_nota_immutabile() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if (new.righe is distinct from old.righe or new.fornitore_id is distinct from old.fornitore_id or new.company_id is distinct from old.company_id or new.tipo_documento is distinct from old.tipo_documento or (coalesce(new.stato in ('rifiutata','scartata','annullata','eliminata'),false) is distinct from coalesce(old.stato in ('rifiutata','scartata','annullata','eliminata'),false)))
 and exists(select 1 from public.fattura_ricezione_autonoma_rettifiche z where z.company_id=old.company_id and z.nota_credito_id=old.id) then
  raise exception 'La nota ha quote già collegate: modifica tramite riconciliazione.' using errcode='PT409'; end if;
 return new;
end $$;
revoke all on function private.fattura_ricezione_nota_immutabile() from public,anon,authenticated,service_role;
drop trigger if exists fattura_ricezione_nota_immutabile on public.fatture_ricevute;
create trigger fattura_ricezione_nota_immutabile before update on public.fatture_ricevute for each row execute function private.fattura_ricezione_nota_immutabile();
