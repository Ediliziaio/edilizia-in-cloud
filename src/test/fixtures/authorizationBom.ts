import {readFileSync} from 'node:fs';
import reconciled from './authorization-bom-native.json';
import columns from './authorization-bom-schema.json';
const ident=(value:string)=>'"'+value.replaceAll('"','""')+'"';
const historical=(file:string,name:string)=>{
 const source=readFileSync('supabase/migrations/'+file,'utf8');
 const regex=new RegExp('create\\s+(?:or\\s+replace\\s+)?function\\s+public\\.'+name+'\\s*\\([\\s\\S]*?\\bas\\s+(\\$\\w*\\$)([\\s\\S]*?)\\1','ig');
 const matches=[...source.matchAll(regex)];if(!matches.length)throw Error('Missing native material function '+name);return matches.at(-1)![0]+';';
};
export const nativeBomFunction=(signature:keyof typeof reconciled.functions,rename?:string)=>{
 const definition=reconciled.functions[signature],file=definition.source.split(' +')[0],name=signature.split('(')[0];
 const source=historical(file,name),start=/\bas\s+(\$\w*\$)/i.exec(source);if(!start)throw Error('Missing native material delimiter');
 const delimiter=start[1],header=source.slice(0,start.index+start[0].length);
 return(rename?header.replace(new RegExp('public\\.'+name+'(?=\\s*\\()','i'),rename):header)+definition.body+delimiter+';';
};
const table=(name:keyof typeof columns)=>`CREATE TABLE public.${name}(${columns[name].map(column=>
 ident(column.name)+' '+column.type+(column.notnull?' NOT NULL':'')+(column.default?' DEFAULT '+column.default:'')+(column.name==='id'?' PRIMARY KEY':'')
).join(',')});`;
const maskedColumns=columns.order_items.map(column=>{
 const name=ident(column.name),value='order_items.'+name;
 if(['purchase_price','standard_cost','costo_stimato_iniziale','deposit_amount','balance_amount','prezzo_prima_ordine','preparazione_prezzo'].includes(column.name))return `CASE WHEN public.has_permission_for_company(auth.uid(),'can_view_costs',public.get_my_company_id()) OR public.has_permission_for_company(auth.uid(),'can_manage_purchasing',public.get_my_company_id()) THEN ${value} ELSE NULL::${column.type} END AS ${name}`;
 if(['unit_price','discount_percent'].includes(column.name))return `CASE WHEN coalesce(((SELECT public.authorization_order_money_read_context())->public.get_order_company_id(order_items.order_id)::text->>'prices')::boolean,true) THEN ${value} ELSE NULL::${column.type} END AS ${name}`;
 return value;
}).join(',');
/** Controlled original row-source/RLS lab. Business functions/triggers below are
 * repository bodies reconciled byte-for-byte with read-only live metadata.
 * The commercial factory, stock and financial callback chain require replay. */
export const authorizationBomFixture=`
-- Native schema usage: 20290801123100 commercial_resource_access, line491.
GRANT USAGE ON SCHEMA private TO authenticated,service_role;
GRANT SELECT ON public.orders TO authenticated;
CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$SELECT coalesce(nullif(current_setting('request.jwt.claim.role',true),''),nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'role')$$;
${readFileSync('supabase/migrations/20290902120000_action_permissions_orders.sql','utf8').match(/CREATE FUNCTION private\.authorization_orders_lock\([\s\S]*?\$fn\$;/)![0]}
${readFileSync('supabase/migrations/20290902120000_action_permissions_orders.sql','utf8').match(/CREATE FUNCTION private\.authorization_order_allowed\([\s\S]*?\$fn\$;/)![0]}
${readFileSync('supabase/migrations/20290902125000_action_permissions_order_reads.sql','utf8').match(/CREATE FUNCTION private\.authorization_orders_read_grant\([\s\S]*?\$fn\$;/)![0]}
CREATE TYPE public.app_role AS ENUM('super_admin','company_admin','company_staff','employee','subcontractor','customer','salesperson','call_center','accountant');
ALTER TABLE public.user_roles ALTER COLUMN role TYPE public.app_role USING role::public.app_role;
ALTER TABLE public.orders ADD COLUMN order_code text,ADD COLUMN assigned_to uuid,ADD COLUMN deleted_at timestamptz;
ALTER TABLE public.orders ADD COLUMN destination_warehouse_id uuid;
CREATE TABLE public.order_work_phases(id uuid PRIMARY KEY,company_id uuid REFERENCES public.companies(id),order_id uuid REFERENCES public.orders(id),name text,position integer DEFAULT 0,updated_at timestamptz DEFAULT now());
${table('order_items')}
${table('materiali_fasi_validazione')}
${table('scomposizioni_voce')}
${table('scomposizioni_voce_componenti')}
${table('company_fasi_settings')}
${table('order_item_misure_storico')}
${table('materiali_variazioni')}
${table('planimetrie_conteggi')}
ALTER TABLE public.materiali_fasi_validazione ADD UNIQUE(phase_id),ADD CHECK(stato IN('bozza','da_validare','validata'));
ALTER TABLE public.scomposizioni_voce ADD CHECK(origine IN('manuale','ai','standard'));
CREATE TABLE public.purchase_orders(id uuid PRIMARY KEY,company_id uuid,status text);
CREATE TABLE public.purchase_order_items(id uuid PRIMARY KEY,company_id uuid,purchase_order_id uuid,order_item_id uuid);
CREATE TABLE public.supplier_rfq_items(id uuid PRIMARY KEY,rfq_id uuid,company_id uuid);
CREATE FUNCTION public.get_effective_company_id() RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT public.get_my_company_id()$$;
CREATE FUNCTION public.has_role(_actor uuid,_role public.app_role) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=_actor AND role=_role)$$;
${historical('20281118110000_permessi_fase3_ruoli.sql','e_solo_campo')}
${nativeBomFunction('can_see_order(uuid,uuid,uuid)')}
${nativeBomFunction('acquisti_materiali_da_ordinare(uuid)')}
CREATE TABLE public.notifications(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,user_id uuid,type text,title text,body text,entity_type text,entity_id uuid,action_url text);
CREATE TABLE private.authorization_test_bom_source(order_id uuid PRIMARY KEY,visible boolean NOT NULL DEFAULT true,editable boolean NOT NULL DEFAULT true);
CREATE FUNCTION private.office_visible_order(_order uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$SELECT EXISTS(
 SELECT 1 FROM public.orders o JOIN private.authorization_test_bom_source scope ON scope.order_id=o.id
 WHERE o.id=_order AND o.company_id=public.get_my_company_id() AND o.deleted_at IS NULL AND scope.visible
 AND(public.has_permission_for_company(auth.uid(),'can_view_orders',o.company_id) OR private.authorization_orders_read_grant(o.company_id)))$$;
CREATE FUNCTION public.commercial_row_access(_company uuid,_row jsonb,_action text DEFAULT 'view') RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$SELECT EXISTS(
 SELECT 1 FROM public.orders o JOIN private.authorization_test_bom_source scope ON scope.order_id=o.id
 WHERE o.id=coalesce(_row->>'order_id',_row->>'id')::uuid AND o.company_id=_company AND scope.visible AND(_action='view' OR scope.editable))$$;
${historical('20281023011000_materiali_per_fase_base_dati.sql','materiali_utente_in_azienda')}
${historical('20281023011000_materiali_per_fase_base_dati.sql','materiali_puo')}
${historical('20281023012000_materiali_per_fase_validazione_e_acquisti.sql','materiali_fase_in_acquisto')}
${historical('20281023012000_materiali_per_fase_validazione_e_acquisti.sql','materiali_notifica_permesso')}
CREATE FUNCTION public.utente_sola_lettura(_company uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT coalesce((SELECT sola_lettura FROM public.staff_permissions WHERE user_id=auth.uid() AND company_id=_company),false)$$;
CREATE FUNCTION public.puo_vedere_costi(_actor uuid,_company uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT public.has_permission_for_company(_actor,'can_view_costs',_company)$$;
${nativeBomFunction('misure_valore(jsonb,text)')}
${nativeBomFunction('misure_normalizza(jsonb)')}
${nativeBomFunction('misure_superficie(jsonb)')}
${nativeBomFunction('misure_scarto(jsonb,jsonb)')}
${nativeBomFunction('misure_riga_scrivi(uuid,jsonb,text,text,text,uuid,uuid,text,text)')}
${nativeBomFunction('misure_conferma(uuid,uuid[])','private.commercial_raw_rpc_77002503')}
CREATE FUNCTION public.misure_conferma(p_order uuid,p_righe uuid[] DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER AS $$BEGIN RETURN private.commercial_raw_rpc_77002503($1,$2);END$$;
${nativeBomFunction('misure_conferma(uuid,uuid[])','private.commercial_rls_rpc_77002503').replace(/security definer/i,'security invoker')}
GRANT EXECUTE ON FUNCTION private.commercial_rls_rpc_77002503(uuid,uuid[]) TO authenticated;
${nativeBomFunction('riga_misure_salva(uuid,jsonb,text,text)')}
${nativeBomFunction('materiale_quantita_da_tavola(uuid,uuid,jsonb,timestamp with time zone,text)')}
${nativeBomFunction('materiali_variazioni_decidi(uuid,uuid[],boolean)')}
${nativeBomFunction('materiali_fase_proteggi()')}
${nativeBomFunction('materiali_riga_proteggi()')}
${nativeBomFunction('scomposizione_approvazione()')}
REVOKE ALL ON FUNCTION public.misure_riga_scrivi(uuid,jsonb,text,text,text,uuid,uuid,text,text) FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER native_bom_state BEFORE INSERT OR UPDATE ON public.materiali_fasi_validazione FOR EACH ROW EXECUTE FUNCTION public.materiali_fase_proteggi();
CREATE TRIGGER native_bom_item BEFORE INSERT OR UPDATE OR DELETE ON public.order_items FOR EACH ROW EXECUTE FUNCTION public.materiali_riga_proteggi();
CREATE TRIGGER native_bom_decomposition BEFORE INSERT OR UPDATE ON public.scomposizioni_voce FOR EACH ROW EXECUTE FUNCTION public.scomposizione_approvazione();
${nativeBomFunction('materiali_fase_cambia_stato(uuid,text,text)','private.commercial_raw_rpc_77002501')}
${nativeBomFunction('materiali_tecnico_aggiorna(uuid,numeric,text)','private.commercial_raw_rpc_77002502')}
${nativeBomFunction('materiali_tecnico_aggiorna(uuid,numeric,text)','private.commercial_rls_rpc_77002502').replace(/security definer/i,'security invoker')}
GRANT EXECUTE ON FUNCTION private.commercial_rls_rpc_77002502(uuid,numeric,text) TO authenticated;
CREATE FUNCTION public.materiali_fase_cambia_stato(p_phase uuid,p_azione text,p_nota text DEFAULT NULL) RETURNS public.materiali_fasi_validazione LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$BEGIN RETURN private.commercial_raw_rpc_77002501($1,$2,$3);END$$;
CREATE FUNCTION public.materiali_tecnico_aggiorna(p_item uuid,p_quantita numeric,p_specifiche text DEFAULT NULL) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$BEGIN PERFORM private.commercial_raw_rpc_77002502($1,$2,$3);END$$;
REVOKE ALL ON FUNCTION private.commercial_raw_rpc_77002501(uuid,text,text),private.commercial_raw_rpc_77002502(uuid,numeric,text),private.commercial_raw_rpc_77002503(uuid,uuid[]) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.materiali_fase_cambia_stato(uuid,text,text),public.materiali_tecnico_aggiorna(uuid,numeric,text) TO authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.order_items,public.scomposizioni_voce TO authenticated;
GRANT SELECT ON public.scomposizioni_voce_componenti TO authenticated;
ALTER TABLE public.scomposizioni_voce_componenti ENABLE ROW LEVEL SECURITY;
CREATE POLICY native_bom_component_read ON public.scomposizioni_voce_componenti FOR SELECT TO authenticated USING(public.materiali_utente_in_azienda(company_id));
GRANT SELECT ON public.order_work_phases,public.materiali_fasi_validazione TO authenticated;
ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.materiali_fasi_validazione ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.scomposizioni_voce ENABLE ROW LEVEL SECURITY;
CREATE POLICY native_bom_item_read ON public.order_items FOR SELECT TO authenticated USING(private.office_visible_order(order_id));
CREATE POLICY native_bom_item_write ON public.order_items FOR ALL TO authenticated USING(private.office_visible_order(order_id) AND public.materiali_puo('can_edit_orders',public.get_my_company_id())) WITH CHECK(private.office_visible_order(order_id) AND public.materiali_puo('can_edit_orders',public.get_my_company_id()));
CREATE POLICY native_bom_state_read ON public.materiali_fasi_validazione FOR SELECT TO authenticated USING(public.materiali_utente_in_azienda(company_id));
CREATE POLICY native_bom_decomposition_read ON public.scomposizioni_voce FOR SELECT TO authenticated USING(public.materiali_utente_in_azienda(company_id));
CREATE POLICY native_bom_decomposition_write ON public.scomposizioni_voce FOR ALL TO authenticated USING(public.materiali_utente_in_azienda(company_id) AND(public.materiali_puo('can_edit_orders',company_id) OR public.materiali_puo('can_validate_bom',company_id))) WITH CHECK(public.materiali_utente_in_azienda(company_id));
${readFileSync('supabase/migrations/20290902167000_action_permissions_order_money_projection.sql','utf8').match(/CREATE FUNCTION private\.authorization_order_money_rights\([\s\S]*?\$fn\$;/)![0]}
CREATE FUNCTION public.get_order_company_id(_order uuid) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT company_id FROM public.orders WHERE id=_order$$;
-- Controlled original company facts; the monetary decision and the projection
-- CASE below are the actual historical implementations, including empty context.
CREATE FUNCTION private.office_company_rights(_company uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT private.authorization_order_money_rights(_company,jsonb_build_object('amounts',public.has_permission_for_company(auth.uid(),'can_view_order_amounts',_company),'costs',public.has_permission_for_company(auth.uid(),'can_view_costs',_company)))$$;
CREATE FUNCTION private.office_order_rights(_order uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT private.office_company_rights(public.get_order_company_id(_order))$$;
${readFileSync('supabase/migrations/20290902168000_action_permissions_order_money_readers.sql','utf8').match(/CREATE FUNCTION public\.authorization_order_money_read_context\([\s\S]*?\$fn\$;/)![0]}

CREATE FUNCTION private.authorization_order_item_native_read(_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$SELECT EXISTS(SELECT 1 FROM public.order_items i WHERE i.id=_id AND private.office_visible_order(i.order_id) AND public.has_permission_for_company(auth.uid(),'can_view_orders',public.get_my_company_id()))$$;
CREATE VIEW public.authorization_order_items WITH(security_barrier=true,security_invoker=false) AS SELECT ${maskedColumns} FROM public.order_items order_items WHERE private.authorization_order_item_native_read(order_items.id);
CREATE VIEW public.order_items_senza_prezzi WITH(security_barrier=true,security_invoker=false) AS SELECT * FROM public.authorization_order_items;
GRANT SELECT ON public.authorization_order_items,public.order_items_senza_prezzi TO authenticated,service_role;
`;
