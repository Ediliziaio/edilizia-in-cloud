import {readFileSync} from "node:fs";
/** Definitions are reconstructed by executing their finite historical edits;
 * the candidate never accepts normalized or arbitrarily equivalent SQL. */
const history=(name:string)=>readFileSync(`supabase/migrations/${name}.sql`,"utf8");
export function billingHistoryFunction(file:string,name:string){
 const text=history(file);const start=text.toLowerCase().indexOf(`create or replace function public.${name}(`);
 if(start<0)throw Error(`Missing canonical ${name}`);
 const rest=text.slice(start);const delimiter=/\bas\s+(\$\w*\$)/i.exec(rest);
 if(!delimiter)throw Error(`Missing canonical delimiter ${name}`);
 const end=rest.indexOf(delimiter[1],delimiter.index+delimiter[0].length);
 return rest.slice(0,end+delimiter[1].length)+";";
}
export function billingEmissionCanonicalSetup(){
 const emitter=billingHistoryFunction("20280927220000_numerazione_documenti_formato_configurabile","documento_emetti");
 const notes=history("20290117100000_fatture_note_credito_cestino_ddt");
 const notePatches=notes.slice(notes.indexOf("create or replace function pg_temp.history_fragment"),notes.indexOf("$migrazione$;")+"$migrazione$;".length);
 const typeExtension=`DO $types$DECLARE d text;name text;BEGIN
 FOREACH name IN ARRAY ARRAY['documento_emetti(uuid)','documento_emetti_oggi(uuid)','documento_assegna_numero(uuid,integer)','documento_numero_nella_serie(uuid,text,integer,integer,uuid)'] LOOP
 d:=pg_get_functiondef(('public.'||name)::regprocedure);
 d:=regexp_replace(d,$old$'autofattura',\\s*'fattura_riepilogativa'$old$,$new$'autofattura','fattura_riepilogativa','reverse_charge_interno','integrazione_servizi_estero','integrazione_beni_ue','integrazione_beni_extra_ue'$new$,'g');EXECUTE d;
 END LOOP;END $types$;`;
 return emitter+notePatches
  +billingHistoryFunction("20281001150000_numero_fattura_sulla_bozza","documento_numero_nella_serie")
  +billingHistoryFunction("20281001150000_numero_fattura_sulla_bozza","documento_assegna_numero")
  +billingHistoryFunction("20261019082105_emissione_bozza_data_corrente","documento_emetti_oggi")
  +"REVOKE ALL ON FUNCTION public.documento_numero_nella_serie(uuid,text,integer,integer,uuid) FROM PUBLIC,anon,authenticated;"
  +typeExtension+history("20290317120000_emissione_privati_e_storni_stessa_azienda")
  +history("20290423122600_nota_credito_formato_progressivo_manuale")
  +billingHistoryFunction("20290728120000_documento_emetti_in_data","documento_emetti_in_data");
}
