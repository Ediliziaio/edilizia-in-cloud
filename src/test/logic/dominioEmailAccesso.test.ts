import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { describe, expect, it, vi } from "vitest";
import { emailSettingsAllowed } from "../../../supabase/functions/_shared/authorizationEmail";

type Opzioni = { amministrate?: string[]; permesso?: boolean; solaLettura?: boolean; accesso?: boolean; errorePermessi?: boolean; utente?: boolean; grantDns?: boolean };
function prepara(o: Opzioni = {}) {
  const file = ts.createSourceFile("index.ts", readFileSync("supabase/functions/manage-email-domain/index.ts", "utf8"), ts.ScriptTarget.Latest, true);
  const funzione = file.statements.find((s): s is ts.FunctionDeclaration => ts.isFunctionDeclaration(s) && s.name?.text === "authorize");
  if (!funzione) throw new Error("Autorizzazione dominio non trovata");
  const verificaAccesso = vi.fn(async () => { if (o.accesso === false) throw new Error("Non autorizzato: accesso negato a questa azienda"); });
  const contesto = vm.createContext({ verifyCompanyAccess: verificaAccesso, emailSettingsAllowed });
  vm.runInContext(ts.transpileModule(funzione.getText(file) + "\nglobalThis.autorizza = authorize;", { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText, contesto);
  const userClient = {
    auth: { getUser: async () => ({ data: { user: o.utente === false ? null : { id: "utente" } } }) },
    rpc: async () => ({ data: o.amministrate ?? [], error: o.errorePermessi ? new Error("lettura fallita") : null }),
  };
  const admin = {
    rpc: async (nome: string): Promise<{data:boolean;error:Error|null}> => ({ data: nome === "has_role" ? false : nome === "authorization_email_settings_check" ? o.grantDns ?? false : o.permesso ?? false, error: null }),
    from: () => {
      const q = { select: () => q, eq: () => q, maybeSingle: async (): Promise<{data:{sola_lettura:boolean};error:Error|null}> => ({data:{sola_lettura:o.solaLettura ?? false},error:null}) };
      return q;
    },
  };
  return { verificaAccesso, run: (scrittura = true) => contesto.autorizza(userClient,admin,"seconda-azienda",scrittura) as Promise<unknown> };
}

describe("Autorizzazione dominio email multi-azienda", () => {
  it("accetta il solo grant DNS dopo il controllo nativo dell'azienda senza concedere marketing", async () => {
    const f=prepara({permesso:false,grantDns:true});
    await expect(f.run()).resolves.toMatchObject({userId:"utente",isSuperAdmin:false});
    expect(f.verificaAccesso).toHaveBeenCalled();
    await expect(prepara({permesso:false,grantDns:true,accesso:false}).run()).rejects.toThrow("Non autorizzato");
  });
  it("riconosce l'amministratore della seconda azienda senza usare il ruolo globale", async () => {
    const f = prepara({ amministrate:["prima-azienda","seconda-azienda"] });
    await expect(f.run()).resolves.toMatchObject({userId:"utente",isSuperAdmin:false});
    expect(f.verificaAccesso).toHaveBeenCalledWith(expect.anything(),"utente","seconda-azienda");
  });
  it("un amministratore di un'altra azienda non ottiene la modifica", async () => {
    await expect(prepara({amministrate:["prima-azienda"]}).run()).rejects.toThrow("Non autorizzato");
  });
  it("un accesso revocato o scaduto resta rifiutato anche se la cache ruoli indica admin", async () => {
    await expect(prepara({amministrate:["seconda-azienda"],accesso:false}).run()).rejects.toThrow("Non autorizzato");
  });
  it("lo staff con permesso email modifica soltanto senza sola lettura", async () => {
    await expect(prepara({permesso:true}).run()).resolves.toBeDefined();
    await expect(prepara({permesso:true,solaLettura:true}).run()).rejects.toThrow("Non autorizzato");
  });
  it("la sola lettura consente di consultare il dominio", async () => {
    await expect(prepara({permesso:true,solaLettura:true}).run(false)).resolves.toBeDefined();
  });
  it("un errore di lettura dei permessi non concede accesso e non diventa una sessione scaduta", async () => {
    await expect(prepara({errorePermessi:true}).run()).rejects.toThrow("Impossibile verificare");
    await expect(prepara({utente:false}).run()).rejects.toThrow("Unauthorized");
  });
});

/** Real verification and auto-link bodies, no provider connection. */
async function verificaMittente(manageSender?: boolean, selected: string | null = null) {
  const {canaliDaCollegare}=await import("../../../supabase/functions/_shared/dominioEmailAzienda");
  const file=ts.createSourceFile("index.ts",readFileSync("supabase/functions/manage-email-domain/index.ts","utf8"),ts.ScriptTarget.Latest,true);
  const functions=["actionVerifyDomain","collegaComeMittente"].map(name=>{
    const fn=file.statements.find((s):s is ts.FunctionDeclaration=>ts.isFunctionDeclaration(s)&&s.name?.text===name);
    if(!fn)throw Error("Native domain function missing: "+name);return fn.getText(file);
  });
  let row:Record<string,unknown>={id:"domain",company_id:"company",domain:"azienda.example",is_active:false,ee_spf_verified:false,ee_dkim_verified:false,verification_attempts:0};
  const writes:Array<{table:string;patch:Record<string,unknown>;filters:Array<[string,unknown]>}>=[];
  const reads:string[]=[];
  const admin={from:(table:string)=>{
    let patch:Record<string,unknown>|null=null;const filters:Array<[string,unknown]>=[];
    const result=():{data:Record<string,unknown>|Array<{company_id:string}>;error:null}=>{
      if(table==="company_email_domains"){
        if(patch){row={...row,...patch};writes.push({table,patch,filters});}
        return {data:row,error:null};
      }
      if(patch){writes.push({table,patch,filters});return {data:[{company_id:"company"}],error:null};}
      reads.push(table);return {data:{company_id:"company",marketing_domain_id:selected,transactional_domain_id:null},error:null};
    };
    const q={select:()=>q,eq:(key:string,value:unknown)=>{filters.push([key,value]);return q;},is:(key:string,value:unknown)=>{filters.push([key,value]);return q;},update:(value:Record<string,unknown>)=>{patch=value;return q;},insert:(value:Record<string,unknown>)=>{patch=value;return q;},maybeSingle:async()=>result(),single:async()=>result(),then:(resolve:(value:unknown)=>unknown)=>Promise.resolve(result()).then(resolve)};
    return q;
  }};
  const context=vm.createContext({console,canaliDaCollegare,leggiFirmaElastic:async():Promise<null>=>null,COLONNA_MITTENTE:{marketing:"marketing_domain_id",transactional:"transactional_domain_id"},enforceRateLimit:async()=>{},leggiChiaveMarketing:async()=>"synthetic",eeVerifyDomain:async()=>({spf:true,dkim:true,tracking:true}),eeAddDomain:async()=>{},dominioSconosciutoAlProvider:()=>false,buildDnsRecords:():unknown[]=>[],spfDaMostrare:async():Promise<null>=>null,conDiagnosi:async(records:unknown)=>records});
  vm.runInContext(ts.transpileModule(functions.join("\n")+"\nglobalThis.verify=actionVerifyDomain;",{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText,context);
  const response=await context.verify(admin,"company","azienda.example",manageSender) as {collegati:string[];domain_row:{is_active:boolean}};
  return {response,writes,reads};
}

describe("Verifica DNS e autorità distinta sul mittente",()=>{
 it("mantiene l'auto-collegamento legacy al marketing senza cambiare il transazionale",async()=>{
  const {response,writes}=await verificaMittente();
  expect([...response.collegati]).toEqual(["marketing"]);
  expect(response.domain_row.is_active).toBe(true);
  const sender=writes.filter(w=>w.table==="company_email_preferences");
  expect(sender).toHaveLength(1);
  expect(sender[0]).toMatchObject({patch:{marketing_domain_id:"domain"},filters:[["company_id","company"],["marketing_domain_id",null]]});
  expect(sender[0].patch).not.toHaveProperty("transactional_domain_id");
 });
 it("il diniego dell'azione mittente conserva la verifica DNS ma non legge/scrive preferenze",async()=>{
  const {response,writes,reads}=await verificaMittente(false);
  expect(response.domain_row.is_active).toBe(true);expect([...response.collegati]).toEqual([]);
  expect(writes.some(w=>w.table==="company_email_preferences")).toBe(false);
  expect(reads).not.toContain("company_email_preferences");
 });
 it("non sovrascrive un mittente già scelto neppure con entrambe le autorità",async()=>{
  const {response,writes}=await verificaMittente(true,"previous-domain");
  expect([...response.collegati]).toEqual([]);
  expect(writes.some(w=>w.table==="company_email_preferences")).toBe(false);
 });
});
