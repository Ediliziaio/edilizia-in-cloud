-- Proposta locale: uno storno può rendere incerto uno scarico già valorizzato
-- anche quando la merce è stata ricevuta con una consegna DDT ordinaria.
-- Non modifica scritture, costi, giacenze o periodi chiusi. Per prudenza la
-- segnalazione non termina automaticamente al possibile azzeramento delle scorte.
create or replace function private.ddt_ordinario_scarico_con_storno(p_company uuid,p_stock uuid,p_data timestamptz)
returns boolean language sql stable security definer set search_path='' as $$
 select case when not exists (select 1 from public.fattura_ddt_quantita storno where storno.company_id=p_company and storno.rettifica_di is not null) then false else exists (
  select 1 from public.warehouse_movements carico
  join public.ddt_consegne consegna on consegna.movimento_id=carico.id and consegna.company_id=carico.company_id
   and consegna.stock_item_id=carico.stock_item_id and consegna.tipo='ingresso'
  join public.fattura_ddt_quantita originale on originale.company_id=consegna.company_id
   and originale.ddt_riga=consegna.riga_id and originale.rettifica_di is null
  join public.fattura_ddt_quantita storno on storno.company_id=originale.company_id and storno.rettifica_di=originale.id
  where carico.company_id=p_company and carico.stock_item_id=p_stock and carico.movement_type='carico'
    and carico.created_at<=p_data
 ) end
$$;
revoke all on function private.ddt_ordinario_scarico_con_storno(uuid,uuid,timestamptz) from public,anon,authenticated,service_role;

do $patch$
declare def text; n int; marker text:='private.ddt_ordinario_scarico_con_storno(';
 pattern constant text := 'COALESCE\((wm\.)?costo_provvisorio,\s*false\)';
begin
 if to_regclass('private.office_order_economics_base') is null then raise exception 'Vista economica privata assente'; end if;
 def:=pg_get_viewdef('private.office_order_economics_base'::regclass,true);
 if position(marker in def)>0 then return; end if;
 select count(*) into n from regexp_matches(def,pattern,'gi');
 if n<>1 then raise exception 'Guardia costi provvisori non trovata: applicare prima la proposta margine (%).',n; end if;
 def:=regexp_replace(def,pattern,'(\& OR private.ddt_ordinario_scarico_con_storno(wm.company_id,wm.stock_item_id,wm.created_at))','i');
 execute 'create or replace view private.office_order_economics_base as '||def;
end
$patch$;
