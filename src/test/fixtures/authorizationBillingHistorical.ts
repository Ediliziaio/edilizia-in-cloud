import {readFileSync} from "node:fs";
import {authorizationBillingDeleteFixture} from "./authorizationBillingDelete";
import {authorizationBillingSourcesFixture} from "./authorizationBillingSources";
import {authorizationBillingArtifactsFixture} from "./authorizationBillingArtifacts";
import {authorizationBillingStorageFixture} from "./authorizationBillingStorage";
import {authorizationBillingAttachmentsFixture} from "./authorizationBillingAttachments";
import {billingHistoryFunction} from "./authorizationBillingCanonicalNative";
import sources from "./authorization-billing-source-commands.json";
import guards from "./authorization-billing-guards-native.json";
export const historicalBillingMigration=(name:string)=>readFileSync(`supabase/migrations/${name}.sql`,"utf8");
const discovery=()=>{
 const s=historicalBillingMigration("20290803090000_fattura_rpc_implementazioni");return s.slice(s.indexOf("create function private.fattura_rpc_implementazioni"),s.indexOf("-- Anche una funzione SECURITY DEFINER"));
};
/** The canonical history may leave the exact public native DEFINER in place.
 * This fixture executes the historical discovery code, not a live OID lookup. */
export function authorizationBillingHistoricalBefore(publicExecution=true){
 const full=authorizationBillingDeleteFixture();const final=historicalBillingMigration("20290810204000_action_permissions_billing_delete_commands");const at=full.lastIndexOf(final);
 if(at<0)throw Error("Missing removal migration boundary");
 const evidence=billingHistoryFunction("20290611100000_annulla_fattura_mai_uscita","documento_fattura_mai_uscita");
 const removal=billingHistoryFunction("20290611100000_annulla_fattura_mai_uscita","documento_elimina_bozza");
 const restore=billingHistoryFunction("20290117100000_fatture_note_credito_cestino_ddt","documento_ripristina").replace(/'autofattura',\s*'fattura_riepilogativa'/g,"'autofattura','fattura_riepilogativa','reverse_charge_interno','integrazione_servizi_estero','integrazione_beni_ue','integrazione_beni_extra_ue'");
 return full.slice(0,at)+"DROP TABLE private.commercial_rpc_versions;DROP FUNCTION public.commercial_guard_rpc_1425278(public.documenti_fiscali);\n"+evidence+removal+restore+`
REVOKE ALL ON FUNCTION public.documento_fattura_mai_uscita(public.documenti_fiscali)FROM PUBLIC,anon,authenticated,service_role;
${publicExecution?"GRANT EXECUTE ON FUNCTION public.documento_fattura_mai_uscita(public.documenti_fiscali)TO authenticated;":""}
DROP FUNCTION private.fattura_rpc_implementazioni(regprocedure);
`+discovery();
}
export function authorizationBillingHistoricalFollowing(){
 const base=authorizationBillingDeleteFixture();let sourceTail=authorizationBillingSourcesFixture().slice(base.length);
 // Reconstruct every source constructor directly from its historical file.
 const sourceFiles=[['documento_fattura_da_ddt','20290423122000_documento_fattura_da_ddt_atomica'],['documento_fattura_da_ddt_multipli','20290808090000_ddt_fatturazione_cumulativa'],['assistenza_crea_fattura','20290724103200_assistenza_scadenza_atomica'],['manutenzione_crea_fattura_canone','20290724103400_manutenzione_fatture_canone']];
 for(const [name,file]of sourceFiles){const f=sources.functions.find(f=>f.signature.startsWith(name+'('));if(!f)throw Error('Missing native source '+name);sourceTail=sourceTail.replace(f.definition,()=>billingHistoryFunction(file,name));}
 const start=sourceTail.indexOf('ALTER FUNCTION private.fattura_rpc_implementazioni(regprocedure) RENAME TO billing_remove_native_discovery;');const end=sourceTail.indexOf(historicalBillingMigration('20290810205000_action_permissions_billing_source_constructors'),start);
 if(start<0||end<0)throw Error('Missing source discovery boundary');sourceTail=sourceTail.slice(0,start)+'DROP FUNCTION private.fattura_rpc_implementazioni(regprocedure);\n'+discovery()+sourceTail.slice(end);
 const artifacts=authorizationBillingArtifactsFixture();const storage=authorizationBillingStorageFixture();let storageTail=storage.slice(artifacts.length);
 // Parse both clauses from their actual canonical migrations before2070's
 // exact pg_get_expr guard. A JSON snapshot is not the expected value here.
 const oldFinance=historicalBillingMigration('20281118140000_permessi_prestazioni');const finance=oldFinance.slice(oldFinance.lastIndexOf('alter policy permessi_file_uffici'));
 const oldOriginal=historicalBillingMigration('20290803092200_originali_xml_emesse_visibilita_storage');const original=oldOriginal.slice(oldOriginal.indexOf('create policy originale_xml_emessa_visibile'),oldOriginal.lastIndexOf('commit;'));
 const policySetup=finance+'\n'+historicalBillingMigration('20290117140000_documenti_fiscali_file_permessi')+'\nDROP POLICY originale_xml_emessa_visibile ON storage.objects;\n'+original;
 const storageMigration=historicalBillingMigration('20290810207000_action_permissions_billing_artifact_storage');storageTail=storageTail.replace(storageMigration,()=>policySetup+'\n'+storageMigration);
 return sourceTail+artifacts.slice(base.length)+storageTail+authorizationBillingAttachmentsFixture().slice(storage.length);
}

/** The registry spelling comes from the actual factory serialization; the
 * public wrapper and both bodies are the pinned fiscal definitions. */
export function authorizationBillingHistoricalCompositeRegistry(){
 const wrapper=guards.functions.find(f=>f.signature.startsWith("documento_fattura_mai_uscita("));
 if(!wrapper)throw Error("Missing composite wrapper");
 return `CREATE TABLE private.commercial_rpc_versions(signature text PRIMARY KEY,implementation text,original_definition text);
 INSERT INTO private.commercial_rpc_versions SELECT 'documento_fattura_mai_uscita(documenti_fiscali)','conditional_invoker',pg_get_functiondef('public.documento_fattura_mai_uscita(public.documenti_fiscali)'::regprocedure);
 `+guards.functions.filter(f=>f.signature.includes("1425278")).map(f=>f.definition+";").join("\n")+wrapper.definition+`;
 CREATE FUNCTION public.commercial_guard_rpc_1425278(p_doc public.documenti_fiscali)RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $guard$
 BEGIN PERFORM private.commercial_rpc_assert_legacy(NULL::uuid,ARRAY[]::uuid[]);RETURN private.commercial_raw_rpc_1425278($1);END $guard$;
 REVOKE ALL ON FUNCTION private.commercial_raw_rpc_1425278(public.documenti_fiscali)FROM PUBLIC,anon,authenticated,service_role;
 `;
}
