-- Proposta locale: uno storno può rendere incerto uno scarico già valorizzato.
-- Non modifica né importi né scritture di periodi chiusi; il contatore segnala
-- prudenzialmente anche scarichi successivi a una possibile giacenza azzerata.
create or replace function private.ricezione_autonoma_scarico_incerto(p_company uuid,p_stock uuid,p_data timestamptz)
returns boolean language sql stable security definer set search_path='' as $$
 select exists (
  select 1 from public.warehouse_movements carico
  join public.warehouse_oda_scan_receipts_v3 rec on rec.movimento_id=carico.id and rec.company_id=carico.company_id
  where carico.company_id=p_company and carico.stock_item_id=p_stock and carico.movement_type='carico'
    and carico.created_at<=p_data and rec.request_id is not null and rec.ddt_ricezione_id is null
    and private.ricezione_autonoma_costo_certo(p_company,rec.id) is null
 )
$$;
revoke all on function private.ricezione_autonoma_scarico_incerto(uuid,uuid,timestamptz) from public,anon,authenticated,service_role;

do $patch$
declare def text; n int; marker text:='private.ricezione_autonoma_scarico_incerto(';
 pattern constant text := 'COALESCE\((wm\.)?costo_provvisorio,\s*false\)';
begin
 if to_regclass('private.office_order_economics_base') is null then raise exception 'Vista economica privata assente'; end if;
 def:=pg_get_viewdef('private.office_order_economics_base'::regclass,true);
 if position(marker in def)>0 then return; end if;
 select count(*) into n from regexp_matches(def,pattern,'gi');
 if n<>1 then raise exception 'Guardia costi provvisori non trovata: applicare prima la proposta margine (%).',n; end if;
 def:=regexp_replace(def,pattern,'(\& OR private.ricezione_autonoma_scarico_incerto(wm.company_id,wm.stock_item_id,wm.created_at))','i');
 execute 'create or replace view private.office_order_economics_base as '||def;
end
$patch$;
