import {describe,it,expect} from "vitest";
import {createHash} from "node:crypto";
import {readFileSync} from "node:fs";
import native from "../fixtures/authorization-billing-native-commands.json";
import edit from "../fixtures/authorization-billing-edit-native.json";
import numbering from "../fixtures/authorization-billing-numbering-native.json";
import guards from "../fixtures/authorization-billing-guards-native.json";
import {PGlite} from "@electric-sql/pglite";
import {authorizationBillingEditFixture} from "../fixtures/authorizationBillingEdit";
import {billingEmissionCanonicalSetup,billingHistoryFunction} from "../fixtures/authorizationBillingCanonicalNative";
import {authorizationBillingEmitFixture} from "../fixtures/authorizationBillingEmit";
import {AUTH_COMPANY_A as A,AUTH_STAFF as U} from "../fixtures/authorizationDatabase";
const body=(definition:string)=>{
 const match=/\bas\s+(\$[a-zA-Z0-9_]*\$)/i.exec(definition);if(!match)throw Error("Native SQL delimiter missing");
 const start=match.index+match[0].length;const end=definition.indexOf(match[1],start);if(end<0)throw Error("Native SQL body missing");return definition.slice(start,end);
};
const hash=(value:string)=>createHash("md5").update(value).digest("hex");
describe("fiscal native guards match the actual canonical historical definitions",()=>{
 it("keeps removal, native fiscal evidence and restoration identical to their exact historical definitions",()=>{
  const removal=body(billingHistoryFunction("20290611100000_annulla_fattura_mai_uscita","documento_elimina_bozza"));
  const evidence=body(billingHistoryFunction("20290611100000_annulla_fattura_mai_uscita","documento_fattura_mai_uscita"));
  const restoration=body(billingHistoryFunction("20290117100000_fatture_note_credito_cestino_ddt","documento_ripristina"))
   .replace(/'autofattura',\s*'fattura_riepilogativa'/g,"'autofattura','fattura_riepilogativa','reverse_charge_interno','integrazione_servizi_estero','integrazione_beni_ue','integrazione_beni_extra_ue'");
  expect(hash(removal)).toBe("9ed3378d3f2c6092f76d850f6b5c6743");expect(removal).toBe(body(native.functions.find(f=>f.signature==="private.commercial_rls_rpc_774742(uuid)")!.definition));
  expect(hash(evidence)).toBe("e7d5793224f32c4f1ca6a923f89a531a");expect(evidence).toBe(body(guards.functions.find(f=>f.signature==="private.commercial_raw_rpc_1425278(documenti_fiscali)")!.definition));
  expect(hash(restoration)).toBe("22905c640ab4940b9f3712fb91d09a85");expect(restoration).toBe(body(edit.functions.find(f=>f.signature==="private.commercial_rls_rpc_1153026(uuid)")!.definition));
 });
 it("applies the finite emitter to the exact canonical bodies and runs it with independent4",async()=>{
  const db=new PGlite();try{
   await db.exec(authorizationBillingEmitFixture(true));
   await db.exec("UPDATE private.authorization_actions SET binding_ready=true WHERE action_id IN('can_view_billing.1','can_view_billing.4');");
   await db.query(`UPDATE public.staff_permissions SET can_view_billing=false,can_view_prima_nota=false,action_permissions='{"version":1,"actions":{"can_view_billing.1":{"decision":"allow","scope":"company"},"can_view_billing.4":{"decision":"allow","scope":"company"}}}' WHERE user_id=$1 AND company_id=$2`,[U,A]);
   await db.query("INSERT INTO public.anagrafica_azienda(company_id,ragione_sociale)VALUES($1,'Canonical issuer')",[A]);
   const doc="ff650000-0000-4000-8000-000000000001";
   await db.query(`INSERT INTO public.documenti_fiscali(id,company_id,tipo,stato,numero,data_emissione,totale_documento,totale_da_pagare,importo_pagato,righe,cliente_snapshot)
    VALUES($1,$2,'fattura','bozza','Bozza CANONICAL','2026-01-01',100,100,0,'[{"descrizione":"Canonical service"}]','{"ragione_sociale":"Canonical customer"}')`,[doc,A]);
   await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)",[U]);await db.exec("SET ROLE authenticated");
   await db.query("SELECT public.authorization_billing_emit($1,$2,'2026-01-03')",[A,doc]);
   expect((await db.query("SELECT stato,numero_progressivo FROM public.documenti_fiscali WHERE id=$1",[doc])).rows).toEqual([{stato:"emessa",numero_progressivo:"1"}]);
  }finally{await db.close();}
 },30_000);
 it("replays the finite emission/numbering edits without using live definitions as expected values",async()=>{
  const db=new PGlite();try{
   await db.exec(authorizationBillingEditFixture()+billingEmissionCanonicalSetup());
   const fingerprints=(await db.query<{name:string;hash:string}>("SELECT proname name,md5(prosrc) hash FROM pg_proc WHERE oid IN('public.documento_emetti(uuid)'::regprocedure,'public.documento_emetti_oggi(uuid)'::regprocedure,'public.documento_emetti_in_data(uuid,date)'::regprocedure,'public.documento_assegna_numero(uuid,integer)'::regprocedure,'public.documento_numero_nella_serie(uuid,text,integer,integer,uuid)'::regprocedure) ORDER BY proname")).rows;
   expect(fingerprints).toEqual([{name:"documento_assegna_numero",hash:"b497ab5cb73beb3d4514123f35a5cfe6"},{name:"documento_emetti",hash:"27ecca577ec8543cbc102e160ac52823"},{name:"documento_emetti_in_data",hash:"fab755b9a165787bba79fe73d0b28583"},{name:"documento_emetti_oggi",hash:"3157313ed12aa436b3e2346ababbf432"},{name:"documento_numero_nella_serie",hash:"79520ef8b0d69ec4b327650858dd1d74"}]);
   for(const [name,nativeName] of [["documento_emetti(uuid)","private.commercial_raw_rpc_728597(uuid)"],["documento_assegna_numero(uuid,integer)","private.commercial_raw_rpc_768851(uuid,integer)"],["documento_numero_nella_serie(uuid,text,integer,integer,uuid)","documento_numero_nella_serie(uuid,text,integer,integer,uuid)"]]){
    const r=(await db.query<{hash:string;source:string}>("SELECT md5(prosrc) hash,prosrc source FROM pg_proc WHERE oid=$1::regprocedure",["public."+name])).rows[0];
    const current=numbering.functions.find(f=>f.signature===nativeName)!;
    const compact=(text:string)=>text.split("\n").map(line=>line.replace(/--.*$/," ")).join("\n").match(/'(?:''|[^'])*'|"(?:""|[^"])*"|[a-zA-Z_][a-zA-Z_0-9]*|\d+|::|<>|:=|[^\s]/g)?.join("\u001f");
    // The live emitter's only executable difference is its clearer message;
    // the predicate for private individuals is the same historical patch.
    const expected=body(current.definition).replace("Il cliente è obbligatorio: ragione sociale oppure nome, cognome e codice fiscale valido.","Il cliente è obbligatorio per emettere il documento");
    expect(compact(r.source),`${name} canonical ${r.hash}`).toBe(compact(expected));
   }
  }finally{await db.close();}
 },30_000);
 it("reconstructs the exact draft constructor with the finite historical type amendment",()=>{
  const original=body(readFileSync("supabase/migrations/20281012090000_documento_crea_nuova_bozza_solo_se_vuota.sql","utf8"));
  const canonical=original.replace(/'autofattura',\s*'fattura_riepilogativa'/g,"'autofattura','fattura_riepilogativa','reverse_charge_interno','integrazione_servizi_estero','integrazione_beni_ue','integrazione_beni_extra_ue'");
  expect(hash(canonical)).toBe("0a2bbe4cd518603e0b4556daa8ae0869");
  expect(canonical).toBe(body(native.functions.find(f=>f.signature==="private.commercial_rls_rpc_625683(uuid,jsonb)")!.definition));
 });
 it("keeps the original transactional copy/idempotency body byte-identical",()=>{
  const canonical=body(readFileSync("supabase/migrations/20290504093100_documento_copia_riprendibile.sql","utf8"));
  expect(hash(canonical)).toBe("69e9e49195f3baf6115295d726f5271b");
  expect(canonical).toBe(body(native.functions.find(f=>f.signature==="private.commercial_rls_rpc_1377966(uuid,uuid,uuid,jsonb)")!.definition));
 });
 it("accepts only the two exact update bodies, whose difference is six comment lines",()=>{
  const history=readFileSync("supabase/migrations/20280904020000_fattura_emessa_immutabile.sql","utf8");
  const original=body(history.slice(history.indexOf("CREATE OR REPLACE FUNCTION public.documento_fiscale_aggiorna(")));
  const anchor="  IF public.user_can_access_company(v_doc.company_id) IS NOT TRUE THEN\n    RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501';\n  END IF;\n";
  const addition="  IF NOT public.puo_gestire_documento_fiscale(v_doc.company_id, v_doc.tipo) THEN\n    RAISE EXCEPTION 'Non hai il permesso di modificare documenti fiscali (serve «Fatturazione»).' USING ERRCODE = '42501';\n  END IF;\n";
  const canonical=original.replace(anchor,anchor+addition);
  const current=body(edit.functions.find(f=>f.signature==="private.commercial_rls_rpc_600538(uuid,jsonb)")!.definition);
  expect(hash(canonical)).toBe("95cca21794c2259248bf0fb440487bc8");expect(hash(current)).toBe("bccf10b89f4b5fcd9ea932ad3fc38f22");
  const withoutComments=(text:string)=>text.split("\n").filter(line=>!line.trim().startsWith("--")).join("\n");
  expect(withoutComments(canonical)).toBe(withoutComments(current));
 });
});
