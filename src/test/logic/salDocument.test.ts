/// <reference types="node" />
import {describe,it,expect,vi} from "vitest";
import {readFileSync,writeFileSync} from "node:fs";
import ts from "typescript";
import {buildSalHtml,chiaveVoce,type SalRecord} from "../../../supabase/functions/generate-sal-pdf/render";
import {maturatoPrecedente} from "../../../supabase/functions/_shared/salNetto";
import { valoreContrattoSal, variantiAlVerbale } from "../../../supabase/functions/generate-sal-pdf/contract";
const record=(state="emesso"):SalRecord=>({id:"sal",numero_sal:3,data_emissione:"2026-10-14",stato:state,importo_totale:30000,note:"Lavori verificati dall'ufficio",order_id:"order",company_id:"company",sal_voci:[{id:"v",descrizione:"Opere murarie e finiture",importo_contrattuale:40000,percentuale_avanzamento:75,importo_sal:30000,note:null}]});
const company={ragione_sociale:"Azienda DEMO",partita_iva:null as null,colore_primario:"#1e3a5f",logo_url:null as null};
describe("Documento SAL progressivo",()=>{
  it("evidenzia il cumulativo e SOLO la quota nuova, non una seconda fattura",()=>{
    const html=buildSalHtml(record(),{description:"Ristrutturazione DEMO",order_code:"DEMO-ORD-01",total_amount:40000,indirizzo_lavori:"Via Esempio 10 · Cantiere DEMO",customer:{first_name:"Cliente",last_name:"DEMO",address:"Indirizzo fittizio"}},company,null,"DEMO",20000);
    expect(html).toContain("Quota nuova di questo SAL");expect(html).toContain("10.000,00");expect(html).toContain("30.000,00");expect(html).toContain("non è una fattura");expect(html).not.toContain("/firma-sal/");
    if(process.env.SAL_HTML_PROOF)writeFileSync(process.env.SAL_HTML_PROOF,html);
  });
  it("con il certificato dice il netto da pagare: ritenuta, acconto e certificati prima (15/11/2026)",()=>{
    // 30.000 di lavori, ritenuta 5% (1.500), acconto recuperato 6.000, certificati prima 14.000 → netto 8.500, con IVA 10% 9.350.
    const certificato={lavori_contrattuali:30000,varianti:0,ritenuta_pct:5,ritenuta:1500,recupero_anticipazione:6000,altre_detrazioni:0,acconti_precedenti:14000,rinviato:0,netto:8500};
    const html=buildSalHtml(record(),{description:"Lavori",order_code:"DEMO",total_amount:40000},company,null,undefined,20000,null,{aliquotaIva:10,certificato});
    expect(html).toContain("Netto di questo certificato");expect(html).toContain("recupero dell'acconto");expect(html).toContain("8.500,00");expect(html).toContain("9.350,00");
    expect(html).not.toContain("Quota nuova di questo SAL");
    expect(()=>buildSalHtml(record(),null,company,null,undefined,20000,null,{certificato:{...certificato,netto:9000}})).toThrow(/Certificato/);
  });
  it("SAL di contratto: un solo riepilogo fino al netto, «Contratto» non ripetuto (15/11/2026)",()=>{
    const contratto={periodo_dal:"2026-07-01",periodo_al:"2026-09-30",lordo:10000,ritenuta_pct:5,ritenuta:500,recupero_pct:10,recupero_anticipazione:1000,netto:8500,riferimento_contratto:"Contratto d'appalto del 15/01/2026",cig:null as null,cup:null as null,split_payment:false,reverse_charge:false};
    const html=buildSalHtml(record(),{description:"Lavori",order_code:"G",total_amount:40000},company,null,undefined,20000,contratto,{aliquotaIva:10});
    expect(html).toContain("Netto da liquidare");expect(html).not.toContain("Quota nuova di questo SAL");expect(html).not.toContain("Totale della quota, IVA inclusa");
    expect(html).not.toContain("Contratto Contratto");
  });
  it("per la firma con codice il committente ha il riquadro «Firma elettronica avanzata»; firmato, il riquadro verde (09/12/2026)",()=>{
    const o={description:"Lavori",order_code:"DEMO",total_amount:40000};
    const inFirma=buildSalHtml(record(),o,company,null,undefined,20000,null,{firmaElettronica:true});
    if(process.env.SAL_HTML_PROOF)writeFileSync(process.env.SAL_HTML_PROOF,inFirma);
    expect(inFirma).toContain("Sottoscrizioni");expect(inFirma).toContain("Firma elettronica avanzata");expect(inFirma).toContain("codice di verifica");
    expect(inFirma).not.toContain("Firmato online");
    const firmato=buildSalHtml(record("firmato"),o,company,null,undefined,20000,null,{firmaElettronica:true,firma:{nome:"Mario Rossi",il:"2026-12-09T09:30:00Z"}});
    expect(firmato).toContain("Firmato online da Mario Rossi");expect(firmato).not.toContain("Il committente firma dopo la lettura");
    expect(buildSalHtml(record(),o,company,null,undefined,20000,null,{})).not.toContain("Firma elettronica avanzata");
  });
  it("blocca voci assenti o incoerenti prima di produrre un documento",()=>{
    expect(()=>buildSalHtml({...record(),sal_voci:[]},null,company)).toThrow();expect(()=>buildSalHtml({...record(),importo_totale:29999},null,company)).toThrow();
    expect(()=>buildSalHtml({...record(),sal_voci:[{...record().sal_voci[0],percentuale_avanzamento:50}]},null,company)).toThrow();
  });
  it("include cliente e cantiere senza eseguire contenuti inseriti nei dati",()=>{
    const html=buildSalHtml(record(),{description:"Opere",order_code:"TEST",total_amount:40000,work_address:'<script>cantiere</script>',customer:{first_name:'<img src="x">',last_name:"DEMO",address:"Via prova"}},company);
    expect(html).toContain("Committente");expect(html).toContain("Via prova");expect(html).toContain("&lt;script&gt;cantiere");expect(html).not.toContain('<img src="x">');
  });
  it("foto e allegati scelti stanno in una pagina a sé, senza eseguire contenuti",()=>{
    const order={description:"Lavori",order_code:"DEMO",total_amount:40000};
    const html=buildSalHtml(record(),order,company,null,undefined,20000,null,{foto:[{url:"https://x.test/a.jpg?token=1",data:"2026-10-10T08:00:00Z",didascalia:"Getto <b>solaio</b>"}],allegati:["Libretto delle misure","<script>x</script>"]});
    expect(html).toContain("Documentazione fotografica");expect(html).toContain("https://x.test/a.jpg");expect(html).toContain("10/10/2026");
    expect(html).toContain("Allegati al verbale");expect(html).toContain("Libretto delle misure");expect(html).not.toContain("<script>x");expect(html).not.toContain("<b>solaio");
    if(process.env.SAL_FOTO_PROOF)writeFileSync(process.env.SAL_FOTO_PROOF,html);
    const senza=buildSalHtml(record(),order,company,null,undefined,20000);
    expect(senza).not.toContain("Documentazione fotografica");expect(senza).not.toContain("Allegati al verbale");
  });
  it("marca una bozza non emessa e rende innocue note HTML",()=>{
    const html=buildSalHtml({...record("bozza"),note:'<img src="x" onerror="alert(1)">'},null,company);
    expect(html).toContain("BOZZA - Non emessa");expect(html).toContain("Bozza del");expect(html).not.toContain("Emesso il");expect(html).toContain("&lt;img");expect(html).not.toContain('<img src="x"');
  });
});
function harness(options:{prepare?:boolean;state?:string;permitted?:boolean;editPermitted?:boolean;tokenError?:boolean;formato?:string}={}){
  let handler!:(req:Request)=>Promise<Response>;const insert=vi.fn();const rpc=vi.fn().mockImplementation((_name:string,input:{_permission:string})=>Promise.resolve({data:input._permission==="can_edit_orders" ? options.editPermitted??true : options.permitted??true,error:null as null}));
  const sal=record(options.state??"emesso");
  const db={auth:{getUser:async()=>({data:{user:{id:"user"}},error:null as null})},rpc,from:(table:string)=>{
    let columns="";const q={select:(value:string)=>{columns=value;return q;},eq:()=>q,is:()=>q,gte:()=>q,order:()=>q,limit:()=>q,lt:()=>q,in:()=>q,insert:(value:unknown)=>{insert(table,value);return q;},maybeSingle:async()=>({data:table==="companies"?{logo_url:null as null}:null,error:null as null}),single:async()=>({data:table==="sal_records"?sal:table==="orders"?{company_id:"company",description:"Cantiere TEST",order_code:"TEST",total_amount:40000}:table==="anagrafica_azienda"?company:{token:"generated"},error:options.tokenError&&table==="sal_signature_tokens"?{message:"fail"}:null}),then:(fn:(v:unknown)=>unknown)=>Promise.resolve({data:columns==="id,numero_sal,stato,importo_totale"?[{id:"prior",numero_sal:2,stato:"emesso",importo_totale:20000}]:[],error:null as null,count:0}).then(fn)};return q;
  }};
  const code=ts.transpileModule(readFileSync("supabase/functions/generate-sal-pdf/index.ts","utf8").replace(/^import .*;\n/gm,""),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  new Function("Deno","createClient","verifyCompanyAccess","getCorsHeaders","getBrandingForCompany","leggiAziendaDocumento","leggiColoriMarchio","buildSalHtml","chiaveVoce","maturatoPrecedente","valoreContrattoSal","variantiAlVerbale",code)(
    {serve:(h:typeof handler)=>{handler=h;},env:{get:()=>"TEST"}},()=>db,async()=>{},()=>({}),async()=>({siteUrl:"https://example.invalid",platformName:"DEMO",hidePoweredBy:true}),async()=>company,async()=>({colore_marchio:null as string|null,colore_secondario:null as string|null}),buildSalHtml,chiaveVoce,maturatoPrecedente,valoreContrattoSal,variantiAlVerbale);
  return {insert,rpc,run:()=>handler(new Request("https://example.invalid/sal",{method:"POST",headers:{Authorization:"Bearer TEST"},body:JSON.stringify({sal_id:"sal",company_id:"company",prepare_signature:options.prepare??false,formato:options.formato})}))};
}
describe("Anteprima separata dalla preparazione firma: handler reale, servizi simulati",()=>{
  it("una stampa non crea token né scrive dati",async()=>{const h=harness();const r=await h.run();expect(r.status).toBe(200);expect(await r.json()).toMatchObject({signature_url:null});expect(h.insert).not.toHaveBeenCalled();expect(h.rpc).toHaveBeenCalledWith("has_permission_for_company",expect.objectContaining({_permission:"can_view_order_amounts"}));});
  it("una bozza non riceve un link cliente",async()=>{const h=harness({prepare:true,state:"bozza"});expect((await h.run()).status).toBe(409);expect(h.insert).not.toHaveBeenCalled();});
  it("il link è un'azione esplicita di modifica e richiede permesso",async()=>{const h=harness({prepare:true,permitted:false});expect((await h.run()).status).toBe(403);expect(h.insert).not.toHaveBeenCalled();});
  it("la lettura degli importi non concede da sola la creazione del link",async()=>{const h=harness({prepare:true,editPermitted:false});expect((await h.run()).status).toBe(403);expect(h.insert).not.toHaveBeenCalled();});
  it("il fallimento di creazione token non è successo",async()=>{const h=harness({prepare:true,tokenError:true});expect((await h.run()).status).toBe(500);});
  it("una variante documentale firmata non riceve un secondo link",async()=>{const h=harness({prepare:true,state:"firmato"});expect((await h.run()).status).toBe(409);expect(h.insert).not.toHaveBeenCalled();});
});
