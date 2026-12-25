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
  it("solo periodo: ritenuta, recupero e altre detrazioni di QUESTO SAL, una per riga (23/12/2026)",()=>{
    // A tutto oggi: ritenuta 1.500, recupero 6.000. Col SAL prima erano 1.000 e 4.000: del periodo restano 500 e 2.000.
    const certificato={lavori_contrattuali:30000,varianti:0,ritenuta_pct:5,ritenuta:1500,recupero_anticipazione:6000,altre_detrazioni:0,acconti_precedenti:15000,rinviato:0,netto:7500};
    const certificatoPrecedente={ritenuta_pct:5,ritenuta:1000,recupero_anticipazione:4000,altre_detrazioni:0,rinviato:0,netto:15000};
    const verbale=(x:object)=>conto(buildSalHtml(record(),{description:"Lavori",order_code:"DEMO",total_amount:40000},company,null,undefined,20000,null,{aliquotaIva:10,certificato,esisteSalPrecedente:true,formato:"periodo",...x}));
    expect(verbale({certificatoPrecedente})).toEqual(["Lavori di questo SAL 10.000,00 €","Detrazioni e conguagli del periodo","ritenuta di garanzia 5% −500,00 €","recupero dell'acconto −2.000,00 €","Netto di questo certificato 7.500,00 €","IVA 10% 750,00 €","Da pagare con questo SAL, IVA inclusa 8.250,00 €"]);
    // Il SAL prima non ha certificato: quello che c'è in mezzo non si inventa, si dice in una riga sola.
    expect(verbale({certificatoPrecedente:null})).toContain("conguaglio rispetto ai SAL precedenti −2.500,00 €");
    // Il verbale completo resta a tutto oggi, con i certificati prima tolti alla fine.
    expect(verbale({formato:"completo"})).toEqual(["Lavori eseguiti a tutto il presente SAL 30.000,00 €","A dedurre, a tutto oggi","ritenuta di garanzia 5% −1.500,00 €","recupero dell'acconto −6.000,00 €","certificati dei SAL precedenti −15.000,00 €","Netto di questo certificato 7.500,00 €","IVA 10% 750,00 €","Da pagare con questo SAL, IVA inclusa 8.250,00 €"]);
  });
  it("il «Precedente» di una sottofase è l'importo certificato allora, non la percentuale sul contratto di oggi (23/12/2026)",()=>{
    // La sottofase valeva 8.000 ed era al 50% (4.000 certificati). Oggi vale 10.000: rifare il conto direbbe 5.000.
    const sal=record();
    const voce={...sal.sal_voci[0],id:"v",fase_id:"f",sal_voci_sottofasi:[{sottofase_id:"s",posizione:1,descrizione:"Muratura",unita:"m²",quantita_contratto:100,quantita_a_oggi:75,importo_contrattuale:10000,percentuale_avanzamento:75,importo_sal:7500}]};
    const sottofase=(misure:Record<string,{quantita:number|null;unita:string|null;importo:number|null}>)=>{
      const html=buildSalHtml({...sal,sal_voci:[voce]},{description:"Lavori",order_code:"DEMO",total_amount:40000},company,null,undefined,20000,null,{fasiPrecedenti:{f:20000},vociPrecedenti:{[chiaveVoce(voce.descrizione)]:20000},sottofasiPrecedenti:{s:50},misurePrecedenti:misure});
      return testo(html,"tr.riga-sottofase td.num");
    };
    expect(sottofase({s:{quantita:50,unita:"m²",importo:4000}})).toEqual(["10.000,00","50%","75%","7.500,00","4.000,00","3.500,00"]);
    expect(sottofase({})).toEqual(["10.000,00","50%","75%","7.500,00","5.000,00","2.500,00"]);
  });
  it("i riferimenti stanno su una riga quando sono tre, e la spiegazione delle barre non si ripete (23/12/2026)",()=>{
    const verbale=(ordine:object,x:object={})=>buildSalHtml(record(),{description:"Lavori",order_code:"DEMO",total_amount:40000,...ordine},company,null,undefined,20000,null,{vociPrecedenti:{[chiaveVoce(record().sal_voci[0].descrizione)]:20000},...x});
    const parti=(html:string)=>[testo(html,".sal-parti .etichetta").length,testo(html,".sal-parti.tre").length];
    expect(parti(verbale({client_name:"Cliente DEMO",indirizzo_lavori:"Via Esempio 10"}))).toEqual([3,1]);
    expect(parti(verbale({client_name:"Cliente DEMO"}))).toEqual([2,0]);
    // La legenda dell'avanzamento dice già i colori: la frase sotto la tabella compare solo se quella non c'è.
    const spiegazioni=(html:string)=>[testo(html,".sal-legenda").length,(html.match(/Barra: in grigio/g)??[]).length];
    expect(spiegazioni(verbale({}))).toEqual([1,0]);
  });
  it("il conto e le firme stanno sempre sullo stesso foglio: note ed elenchi lunghi vengono prima (23/12/2026)",()=>{
    const elenco=Array.from({length:12},(_,i)=>`Allegato numero ${i+1}`);
    const fogli=(note:string|null,allegati:string[]=[])=>{const html=buildSalHtml({...record(),note},{description:"Lavori",order_code:"DEMO",total_amount:40000},company,null,undefined,0,null,{allegati});
      expect([".sal-conto",".sal-firme"].map(s=>testo(html,`.sal-fine ${s}`).length)).toEqual([1,1]);
      // Quello che può essere lungo sta fuori dal blocco che non si divide, e si legge prima.
      return [testo(html,".sal-fine .sal-note, .sal-fine .sal-allegati").length,testo(html,".sal-note, .sal-allegati").length];};
    expect(fogli(null)).toEqual([0,0]);expect(fogli("Nota breve",["Libretto"])).toEqual([2,2]);
    expect(fogli("Nota lunga. ".repeat(60))).toEqual([0,1]);expect(fogli(null,elenco)).toEqual([0,1]);
  });
  it("allegati e note si leggono PRIMA delle firme, e nessun importo è scritto «−0,00»",()=>{
    const order={description:"Lavori",order_code:"DEMO",total_amount:40000};
    for(const formato of ["completo","periodo","sintetico"] as const)for(const allegati of [["Libretto delle misure"],Array.from({length:12},(_,i)=>`Allegato numero ${i+1}`)]){
      const html=buildSalHtml(record(),order,company,null,undefined,0,null,{formato,allegati,aliquotaIva:10});
      expect(html.indexOf("Allegati al verbale")).toBeGreaterThan(0);
      expect(html.indexOf("Allegati al verbale")).toBeLessThan(html.indexOf(">Sottoscrizioni<"));
      expect(html.indexOf("Lavori verificati dall")).toBeLessThan(html.indexOf(">Sottoscrizioni<"));
      expect(html.match(/Allegati al verbale/g)).toHaveLength(1);
      expect(html).not.toMatch(/[-−]0,00/);
    }
  });
});
/** Le parole di ogni elemento, con gli spazi normali. */
const testo=(html:string,selettore:string)=>[...new DOMParser().parseFromString(html,"text/html").querySelectorAll(selettore)].map(e=>(e.textContent??"").replace(/\s+/g," ").trim());
/** Le righe del conto del verbale: «cosa quanto». */
const conto=(html:string)=>[...new DOMParser().parseFromString(html,"text/html").querySelectorAll("table.sal-conto tr")].map(r=>[...r.querySelectorAll("td")].map(c=>(c.textContent??"").replace(/\s+/g," ").trim()).join(" "));
const CERTIFICATI:Record<string,object>={
  sal:{lavori_contrattuali:30000,varianti:0,ritenuta_pct:5,ritenuta:1500,recupero_anticipazione:6000,altre_detrazioni:0,altre_detrazioni_nota:null as string|null,acconti_precedenti:15000,rinviato:0,netto:7500},
  prior:{ritenuta_pct:5,ritenuta:1000,recupero_anticipazione:4000,altre_detrazioni:0,rinviato:0,netto:15000},
};
function harness(options:{prepare?:boolean;state?:string;permitted?:boolean;editPermitted?:boolean;tokenError?:boolean;formato?:string;certificati?:boolean;certificatoPrimaRotto?:boolean}={}){
  let handler!:(req:Request)=>Promise<Response>;const letti:string[]=[];const insert=vi.fn();const rpc=vi.fn().mockImplementation((_name:string,input:{_permission:string})=>Promise.resolve({data:input._permission==="can_edit_orders" ? options.editPermitted??true : options.permitted??true,error:null as null}));
  const sal=record(options.state??"emesso");
  const db={auth:{getUser:async()=>({data:{user:{id:"user"}},error:null as null})},rpc,from:(table:string)=>{
    let columns="";let salCercato="";const q={select:(value:string)=>{columns=value;return q;},eq:(colonna:string,valore:unknown)=>{if(colonna==="sal_id")salCercato=String(valore);return q;},is:()=>q,not:()=>q,gte:()=>q,order:()=>q,limit:()=>q,lt:()=>q,in:()=>q,insert:(value:unknown)=>{insert(table,value);return q;},maybeSingle:async()=>table==="sal_certificati" && options.certificati ? (letti.push(salCercato),salCercato==="prior" && options.certificatoPrimaRotto ? {data:null as null,error:{message:"rotto"}} : {data:CERTIFICATI[salCercato],error:null as null}) : ({data:table==="companies"?{logo_url:null as null}:table==="orders_visibili"?{id:"order"}:null,error:null as null}),single:async()=>({data:table==="sal_records"?sal:table==="orders"?{company_id:"company",description:"Cantiere TEST",order_code:"TEST",total_amount:40000}:table==="anagrafica_azienda"?company:{token:"generated"},error:options.tokenError&&table==="sal_signature_tokens"?{message:"fail"}:null}),then:(fn:(v:unknown)=>unknown)=>Promise.resolve({data:columns==="id,numero_sal,stato,importo_totale"?[{id:"prior",numero_sal:2,stato:"emesso",importo_totale:20000}]:[],error:null as null,count:0}).then(fn)};return q;
  }};
  const code=ts.transpileModule(readFileSync("supabase/functions/generate-sal-pdf/index.ts","utf8").replace(/^import .*;\n/gm,""),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  new Function("Deno","createClient","verifyCompanyAccess","getCorsHeaders","getBrandingForCompany","leggiAziendaDocumento","leggiColoriMarchio","buildSalHtml","chiaveVoce","maturatoPrecedente","valoreContrattoSal","variantiAlVerbale",code)(
    {serve:(h:typeof handler)=>{handler=h;},env:{get:()=>"TEST"}},()=>db,async()=>{},()=>({}),async()=>({siteUrl:"https://example.invalid",platformName:"DEMO",hidePoweredBy:true}),async()=>company,async()=>({colore_marchio:null as string|null,colore_secondario:null as string|null}),buildSalHtml,chiaveVoce,maturatoPrecedente,valoreContrattoSal,variantiAlVerbale);
  return {insert,rpc,letti,run:()=>handler(new Request("https://example.invalid/sal",{method:"POST",headers:{Authorization:"Bearer TEST"},body:JSON.stringify({sal_id:"sal",company_id:"company",prepare_signature:options.prepare??false,formato:options.formato})}))};
}
describe("Anteprima separata dalla preparazione firma: handler reale, servizi simulati",()=>{
  it("una stampa non crea token né scrive dati",async()=>{const h=harness();const r=await h.run();expect(r.status).toBe(200);expect(await r.json()).toMatchObject({signature_url:null});expect(h.insert).not.toHaveBeenCalled();expect(h.rpc).toHaveBeenCalledWith("has_permission_for_company",expect.objectContaining({_permission:"can_view_order_amounts"}));});
  it("una bozza non riceve un link cliente",async()=>{const h=harness({prepare:true,state:"bozza"});expect((await h.run()).status).toBe(409);expect(h.insert).not.toHaveBeenCalled();});
  it("il link è un'azione esplicita di modifica e richiede permesso",async()=>{const h=harness({prepare:true,permitted:false});expect((await h.run()).status).toBe(403);expect(h.insert).not.toHaveBeenCalled();});
  it("la lettura degli importi non concede da sola la creazione del link",async()=>{const h=harness({prepare:true,editPermitted:false});expect((await h.run()).status).toBe(403);expect(h.insert).not.toHaveBeenCalled();});
  it("il fallimento di creazione token non è successo",async()=>{const h=harness({prepare:true,tokenError:true});expect((await h.run()).status).toBe(500);});
  it("una variante documentale firmata non riceve un secondo link",async()=>{const h=harness({prepare:true,state:"firmato"});expect((await h.run()).status).toBe(409);expect(h.insert).not.toHaveBeenCalled();});
});
describe("Le detrazioni del periodo nel gestore vero (23/12/2026)",()=>{
  it("solo periodo: legge anche il certificato del SAL prima e scrive le due voci separate",async()=>{
    const h=harness({certificati:true,formato:"periodo"});const r=await h.run();expect(r.status).toBe(200);
    expect(h.letti).toEqual(["sal","prior"]);
    const righe=conto((await r.json() as {html:string}).html);
    expect(righe).toContain("ritenuta di garanzia 5% −500,00 €");expect(righe).toContain("recupero dell'acconto −2.000,00 €");
  });
  it("il certificato di prima non si legge: il verbale si ferma, non scrive un conguaglio inventato",async()=>{
    const r=await harness({certificati:true,formato:"periodo",certificatoPrimaRotto:true}).run();
    expect(r.status).toBeGreaterThanOrEqual(400);expect(JSON.stringify(await r.json())).toContain("Certificato del SAL precedente non leggibile");
  });
  it("completo: quel certificato non serve, e non si legge",async()=>{const h=harness({certificati:true});expect((await h.run()).status).toBe(200);expect(h.letti).toEqual(["sal"]);});
});
