// Input JSON solo dal clone demo. Nessun XML scritto su disco.
import {buildSync} from "esbuild";
import {tmpdir} from "node:os";
import {mkdtempSync,writeFileSync,unlinkSync,rmdirSync,readFileSync} from "node:fs";
import {execFileSync} from "node:child_process";
import assert from "node:assert/strict";
import {pathToFileURL} from "node:url";
const bundle=buildSync({entryPoints:["supabase/functions/_shared/generateXML.ts"],platform:"node",bundle:true,format:"esm",write:false});
const {generateXML}=await import("data:text/javascript;base64,"+Buffer.from(bundle.outputFiles[0].contents).toString("base64"));
const dir="src/test/fixtures/fatturapa-1.2.2/";
const schema=readFileSync(dir+"Schema_del_file_xml_FatturaPA_v1.2.2.xsd","utf8").replace("http://www.w3.org/TR/2002/REC-xmldsig-core-20020212/xmldsig-core-schema.xsd",pathToFileURL(dir+"xmldsig-core-schema.xsd").href);
const docs=JSON.parse(readFileSync(0,"utf8"));
assert.equal(docs.length,process.argv.includes("--completo")?89:19);
const azienda={ragione_sociale:"Demo locale",partita_iva:"01234567897",indirizzo_via:"Via Prova 1",indirizzo_cap:"20100",indirizzo_comune:"Milano",indirizzo_provincia:"MI",indirizzo_nazione:"IT",regime_fiscale:"RF01"};
let incomplete=0, validi=0;
const tmp=mkdtempSync(tmpdir()+"/xsd-estere-");
const xsd=tmp+"/schema.xsd";
writeFileSync(xsd,schema);
try {
for(const [i,d] of docs.entries()){
 assert.equal(d.company_id,"d3000000-0000-4000-a000-000000000001");
 assert.equal(d.stato,"bozza");
 const snap=d.cliente_snapshot;
 if(!snap.indirizzo_via||!snap.indirizzo_comune||!d.numero)incomplete++;
 if(process.argv.includes("--sintetico")){
   d.numero ||= "DEMO-"+(i+1);
   snap.indirizzo_via ||= "Via demo 1";
   snap.indirizzo_comune ||= "Varsavia";
 }
 const xml=generateXML(d,azienda,String(i+1).padStart(5,"0"));
 const td={integrazione_servizi_estero:"TD17",integrazione_beni_ue:"TD18",integrazione_beni_extra_ue:"TD19"}[d.tipo];
 assert(xml.includes("<TipoDocumento>"+td+"</TipoDocumento>"));
 assert(xml.includes("<IdDocumento>"+d.fattura_collegata.numero+"</IdDocumento>"));
 assert(!xml.includes("<DatiPagamento>"));
 try{
 execFileSync("xmllint",["--nonet","--noout","--schema",xsd,"-"],{input:xml,timeout:5000,stdio:["pipe","ignore","pipe"]});
 validi++;
 }catch{ /* Riporta solo conteggi, senza dati del documento. */ }
}
}finally{unlinkSync(xsd);rmdirSync(tmp)}
console.log({validi,incomplete,totale:docs.length});
if(validi!==docs.length)process.exitCode=1;
