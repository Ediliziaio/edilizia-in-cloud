import { readFileSync } from "node:fs";

const native=(file:string,name:string)=>{
 const source=readFileSync("supabase/migrations/"+file,"utf8"),start=source.indexOf("function "+name+"(");
 if(start<0)throw Error("Missing report core "+name);
 const tail=source.slice(start),delimiter=/\bas\s+(\$\w*\$)/i.exec(tail);
 if(!delimiter)throw Error("Missing report core body "+name);
 const end=tail.indexOf(delimiter[1],delimiter.index+delimiter[0].length);
 return "CREATE OR REPLACE "+tail.slice(0,end+delimiter[1].length+1);
};
const cancellation="20290502081700_anteprima_annullo_rapportino.sql";
const revocation="20281213170000_revoca_fatta_e_chi_unici.sql";
let correction=native("20290704300000_rapportino_correggi_tabella_subappaltatori.sql","public.rapportino_correggi");
correction=correction.replace(/begin/i,"begin\n  if not exists(select 1 from public.campo_rapportini cr where cr.id=p_id and private.rendiconto_accesso_commerciale(cr.order_id,'edit') and not public.utente_sola_lettura(cr.company_id)) then raise exception 'Rapportino non modificabile da questo utente' using errcode='42501';end if;");
correction=correction.replace("FUNCTION public.rapportino_correggi(","FUNCTION private.commercial_raw_rpc_770022(").replace("function public.rapportino_correggi(","function private.commercial_raw_rpc_770022(");
/** Native correction/cancellation bodies. The private core facade has the
 * factory's real call shape; only the full replay certifies the real factory. */
export const authorizationWorkReportOfficeFixture=`
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS assigned_to uuid;
ALTER TABLE public.campo_rapportini ADD COLUMN mezzi_usati jsonb DEFAULT '[]';
ALTER TABLE public.rapportino_voci_libere ADD COLUMN company_id uuid,ADD COLUMN order_id uuid,
 ADD COLUMN descrizione text,ADD COLUMN quantita numeric,ADD COLUMN unita text,ADD COLUMN costo_unitario numeric,
 ADD COLUMN vendita_unitaria numeric,ADD COLUMN viaggio jsonb,ADD COLUMN updated_at timestamptz DEFAULT now();
ALTER TABLE public.profiles ADD COLUMN first_name text,ADD COLUMN last_name text;
CREATE TABLE public.rapportino_modifiche(company_id uuid,order_id uuid,rapportino_id uuid,fatta_da uuid,fatta_da_nome text,motivo text,prima jsonb,dopo jsonb);
CREATE TABLE public.sottofasi_dal_rapportino(rapportino_id uuid REFERENCES public.campo_rapportini(id) ON DELETE CASCADE,
 subphase_id uuid,percentuale_prima integer,quantita_prima numeric,percentuale_dopo integer,quantita_dopo numeric,
 fatta_dal_rapportino boolean DEFAULT false,PRIMARY KEY(rapportino_id,subphase_id));
CREATE TABLE public.mezzi(id uuid PRIMARY KEY,company_id uuid);
CREATE OR REPLACE FUNCTION public.get_effective_company_id() RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT public.get_my_company_id()$$;
CREATE FUNCTION public.assert_company_access(uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$BEGIN IF NOT private.authorization_target_in_company($1,auth.uid()) THEN RAISE EXCEPTION 'Company denied' USING ERRCODE='42501';END IF;END$$;
CREATE FUNCTION public.check_staff_visibility(uuid,uuid) RETURNS boolean LANGUAGE sql STABLE AS $$SELECT true$$;
CREATE FUNCTION private.rendiconto_accesso_commerciale(uuid,text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$SELECT private.office_visible_order($1) AND public.has_permission_for_company(auth.uid(),'can_edit_orders',public.get_order_company_id($1))$$;
${native(cancellation,"private.campo_rapportino_verifica_annullo")}
${native(cancellation,"private.campo_rapportino_piano_annullo")}
${native(cancellation,"public.campo_rapportino_anteprima_annullo")}
${native(cancellation,"public.campo_rapportino_annulla")}
${native(cancellation,"public.campo_rapportino_conferma_annullo")}
${native(revocation,"public.sottofase_revoca_avanzata")}
${native(revocation,"public.campo_rapportino_avanzamento_approvato")}
${readFileSync("supabase/migrations/20290115130000_annullo_rapportino_riporta_avanzamento.sql","utf8")}
CREATE TRIGGER trg_campo_rapportino_avanzamento_approvato AFTER UPDATE ON public.campo_rapportini
 FOR EACH ROW EXECUTE FUNCTION public.campo_rapportino_avanzamento_approvato();
${correction}
${native("20290422150000_rapportini_modifica_e_fasi_idempotenti.sql","public.rapportino_voce_correggi")}
CREATE OR REPLACE FUNCTION public.rapportino_correggi(p_id uuid,p_updated_at timestamptz,p_campi jsonb,p_motivo text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$BEGIN PERFORM private.commercial_raw_rpc_770022($1,$2,$3,$4);END$$;
REVOKE ALL ON FUNCTION private.commercial_raw_rpc_770022(uuid,timestamptz,jsonb,text),private.campo_rapportino_verifica_annullo(uuid,timestamptz,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.rapportino_correggi(uuid,timestamptz,jsonb,text),public.campo_rapportino_anteprima_annullo(uuid,timestamptz),public.campo_rapportino_annulla(uuid,timestamptz,text),public.campo_rapportino_conferma_annullo(uuid,timestamptz,text,text) TO authenticated;
`;
