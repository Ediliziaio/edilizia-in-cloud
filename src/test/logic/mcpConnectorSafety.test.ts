import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";
import { createHash, webcrypto } from "node:crypto";
import { TextEncoder, TextDecoder } from "node:util";
import { createRequire } from "node:module";
import { argumentError, canonicalJson, domainError, validOAuthClaims, validRpcMessage } from "../../../supabase/functions/platform-mcp/protocol";
import { assistenteDelClient, statoCollegamentoAi } from "@/lib/aiConnector";
import { destinazioneNegata, REGOLE_STRUMENTI, SOLO_AMMINISTRATORI, motivoNegato } from "../../../supabase/functions/platform-mcp/permessiStrumenti";
import { assertCommercialServiceSurface } from "../../../supabase/functions/_shared/commercialService";

// @ts-expect-error Bundle JavaScript per Deno, generato dai sorgenti del wizard
import {catalogoInterventi,preparaIntervento,chiaveModello,modelloSincronizzato} from "../../../supabase/functions/platform-mcp/modelliVendita.mjs";
// @ts-expect-error Bundle JavaScript per Deno generato dal computo
import { nomiComputi, righeComputo } from "../../../supabase/functions/platform-mcp/modelliVendita.mjs";
// @ts-expect-error Regole del gestionale compilate per Deno da build-mcp-acquisti.mjs
import * as regoleAcquisti from "../../../supabase/functions/platform-mcp/regoleAcquisti.mjs";
const COMPANY = "10000000-0000-4000-8000-000000000001";
const ACTOR = "20000000-0000-4000-8000-000000000002";
const ENTITY = "30000000-0000-4000-8000-000000000003";
const REQUEST = "40000000-0000-4000-8000-000000000004";
const source = ["protocol.ts", "permessiStrumenti.ts", "lib.ts", "silvioTools.ts", "clientiTools.ts", "aziendaTools.ts", "renderTools.ts", "preventivoTools.ts", "acquisti.ts", "logistica.ts", "matricole.ts", "turni.ts", "revisioniCantiere.ts", "operazioniTools.ts", "revisionePreventivo.ts", "originaleFirmato.ts", "lavori.ts", "pdfChat.ts", "emailPreventivo.ts", "commessaIntervento.ts", "modelliTools.ts", "platformTools.ts", "assistenzaTools.ts", "automazioniTools.ts", "crmAvanzatoTools.ts", "marketingVenditaTools.ts", "index.ts"].map(file =>
  readFileSync(resolve("supabase/functions/platform-mcp", file), "utf8")
    .replace(/^import\s[\s\S]*?from\s+["'][^"']+["'];\s*/gm, "")
    .replace(/\bexport\s+/g, "")
).join("\n");
const ts = createRequire(import.meta.url)("typescript");
const compiled = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;

function server(options: { staff?: Record<string,boolean>; livello?: string; companyId?: string | null; superAdmin?: boolean; emailAmmessa?: boolean; authorized?: boolean; scopes?: string[]; rpcFailure?: boolean; recipient?: string; documentEmail?: string; completeFailure?: boolean; reserveFailure?: boolean } = {}) {
  const calls: { name: string; args: Record<string, any> }[] = [];
  const queries: { table: string; filters: Record<string, unknown> }[] = [];
  const logs: any[] = [];
  const receipts = new Map<string, any>();
  const rows: Record<string, any[]> = {
    api_keys: [{ id: ENTITY, company_id: options.companyId === undefined ? COMPANY : options.companyId, name: "Claude", scopes: options.scopes ?? ["*"],
      is_active: true, created_by: ACTOR, expires_at: null }],
    companies: [{ id: COMPANY, name: "Demo fittizia" }],
    quotes: [{ id: ENTITY, company_id: COMPANY, ai_close_probability_pct: 60, client_email: options.documentEmail ?? "cliente@example.test", status: "sent" }],
    employees: [], orders: [],
    staff_permissions: [{ user_id:ACTOR,company_id:COMPANY,...options.staff }],
    mcp_oauth_grants: [{ id:ENTITY,client_id:"Claude", user_id:ACTOR,company_id:COMPANY, ambito:"azienda", livello:options.livello ?? "operativo",invii:false }],
    user_roles: options.staff ? [{user_id:ACTOR,role:"salesperson"}] : options.superAdmin ? [{ user_id: ACTOR, role: "super_admin" }] : [],
    silvio_outbound_messages: [{ id: ENTITY, company_id: COMPANY, status: "queued", canale: "email" }],
  };
  const admin = {
    storage:{from:(bucket:string)=>({
      download:async(path:string)=>{calls.push({name:"download",args:{bucket,path}});return {data:new Blob(["%PDF-firma"]),error:null as null};},
      upload:async(path:string)=>{calls.push({name:"upload",args:{bucket,path}});return {error:null as null};},
      createSignedUrl:async(path:string,seconds:number)=>({data:{signedUrl:"https://example.test/storage/v1/object/sign/"+bucket+"/"+path+"?token=test"+seconds}})
    })},
    auth: {
      getUser: async (): Promise<{ data: { user: { id: string } }; error: null }> => ({ data: { user: { id: ACTOR } }, error: null }),
      admin: { getUserById: async (): Promise<{ data: { user: { id: string; email: string } }; error: null }> => ({ data: { user: { id: ACTOR, email: "titolare@example.test" } }, error: null }) },
    },
    from(table: string) {
      const filters: Record<string, unknown> = {};
      queries.push({ table, filters });
      let inserted: any = null, patch: any = null;
      const query: any = {
        eq(k: string, v: unknown) { filters[k] = v; return query; },
        is() { return query; }, ilike() { return query; }, or() { return query; }, gte() { return query; }, lt() { return query; },
        range() { return query; }, in() { return query; }, order() { return query; }, limit() { return query; },
        select() { return query; }, gt() { return query; }, update(v:any) { if(table==="social_posts") patch=v; return query; },
        insert(v: any) { inserted = v; if(table==="tasks")(rows.tasks??=[]).push(v); if(table==="email_outbox")(rows.email_outbox??=[]).push(v); if (table === "api_usage_log") logs.push(v); return query; },
        async maybeSingle() { return result(true); }, async single() { return result(true); },
        then(res: any, rej: any) { return Promise.resolve(result(false)).then(res, rej); },
      };
      function result(single: boolean): { data: any; error: null; count: number } {
        const selected = (rows[table] ?? []).filter(row => Object.entries(filters).every(([k, v]) => k === "key_hash" || row[k] === v));
        if(patch) for(const row of selected) Object.assign(row,patch);
        return { data: inserted ?? (single ? selected[0] ?? null : selected), error: null, count: selected.length };
      }
      return query;
    },
    rpc(name:string,args:Record<string,any>) {
      if(name.startsWith("programmazione_"))return {setHeader:(k:string,v:string)=>admin.risultatoRpc(name,{...args,[k]:v})};
      if(name==="acquisti_materiali_da_ordinare") return admin.from("validati").eq("company_id",args.p_company);
      if(name==="resolve_company_feature") return {maybeSingle:async()=>({data:{access_level:"enabled"},error:null as null})};
      return admin.risultatoRpc(name,args);
    },
    async risultatoRpc(name: string, args: Record<string, any>): Promise<{ data: any; error: { message: string } | null }> {
      calls.push({ name, args });
      if (name === "puo_approvare_post_social") return {data:!!rows.approvatori?.length,error:null};
      if(["programmazione_leggi","programmazione_lettura_operativa"].includes(name))return {data:rows.turni[0],error:null};
      if(name==="programmazione_verifica_giorni")return {data:{versioni:{[args.p_giornate[0].giorno]:rows.turni[0].versione},problemi:rows.problemi??[]},error:null};
      if(name==="programmazione_salva_giorni")return {data:{versioni:{[args.p_giornate[0].giorno]:rows.turni[0].versione+1}},error:null};
      if(name==="programmazione_pubblica_operativa")return {data:{accessi:1,avvisati:1,senza_app:0},error:null};
      if(name==="programmazione_calendario")return {data:rows.programmazione??[],error:null};
      if(name==="fattura_ddt_riepilogo")return {data:{manuale:true,costo:{privato:true}},error:null};
      if(name==="fattura_ricezione_note_candidati")return {data:{unita_da_verificare:false,candidati:rows.note},error:null};
      if(name==="fattura_rettifica_ricezione_autonoma")return {data:{rettifica_id:REQUEST,quota_id:args.p_quota,ricezione_id:ACTOR,quantita:args.p_quantita},error:null};
      if(name==="ricezione_autonoma_candidati_ddt")return {data:{candidati:rows.tardivi},error:null};
      if(name==="ricezione_autonoma_collega_ddt")return {data:{collegamento_id:REQUEST,quantita:args.p_quantita},error:null};
      if(name==="magazzino_matricole_documento"){
        const base={...args.p_dati,quantita:args.p_dati.matricole.length};
        const ok=args.p_azione==="ricevi_ddt"?{ricezione_id:ENTITY,collegamento_id:ACTOR}:{lotto_id:ENTITY};
        return {data:args.p_request?{...base,...ok}:{...base,versione:rows.versioni?.[0]??"v1"},error:null};
      }
      if(name==="warehouse_return_candidates_v2")return {data:rows.rientri??[],error:null};
      if(name==="warehouse_return_material_v2")return {data:{quantita:args.p_quantity,avanzano:1,valore_stornato:200},error:null};
      if(name==="fattura_ricezioni_autonome_candidati")return {data:rows.pagine?.[0],error:null};
      if(name==="fattura_collega_ricezione_autonoma")return {data:{collegamento_id:REQUEST,quantita:args.p_quantita},error:null};
      if(name==="warehouse_receive_oda_autonoma")return {data:{shipped_items:1,created_units:2,errors:[]},error:null};
      if(name==="rapportino_correggi"||name==="rapportino_voce_correggi") return {data:null,error:null};
      if(name==="mcp_voce_computo")return {data:args.p_versione?{salvata:true,voce_id:args.p_richiesta}:{versione:"v1",dopo:{importo:12}},error:null};
      if(name==="computo_crea_variante") return {data:REQUEST,error:null};
      if(name==="crea_oda_materiali_atomica") return {data:{poId:REQUEST},error:null};
      if(name==="ddt_ricezioni_documentali_riepilogo")return {data:rows.quoteDocumento??[],error:null};
      if(name==="ddt_conferma_consegna") return {data:{righe:1,gia_registrata:false},error:null};
      if (name === "modulo_contratto") return {data:rows.contratto?.[0],error:null};
      if (name === "converti_modulo_commessa_atomic") {
        const anteprima=rows.anteprima[0];
        return {data:args.p_anteprima?{...anteprima,materiali:anteprima.materiali.map((r:any)=>({...r,gruppo_id:webcrypto.randomUUID()}))}:{id:REQUEST},error:null};
      }
      if(name==="commessa_avvia")return rows.avvioFallito?{data:null,error:{message:"errore"}}:{data:{fasi:1,rate:2},error:null};
      if (name === "mcp_collega_opportunita") return {data:args.p_progetto,error:null};
      if (name === "mcp_bozza_intervento") return {data:{progetto_id:REQUEST},error:null};
      if (name === "mcp_stato_proposta") return {data:rows.proposte[0],error:null};
      if (name === "gare_pilot_role") return {data:"editor",error:null};
      if (name === "gare_blockers") return {data:["Firma"],error:null};
      if (["mcp_preavviso_ddt","gare_start_participation"].includes(name)) return {data:ENTITY,error:null};
      if (name === "mcp_e_admin_azienda") return {data:!options.staff || !!rows.adminAzienda?.length,error:null};
      if (name === "resolve_company_features") return {data:["preventivi_crm","crm_modulo","preventivi_analisi_costi","modulo_fotovoltaico_attivo",...(rows.moduliExtra??[]).map(r=>r.feature),...(rows.senzaBagni?[]:["modulo_bagni_attivo"])].map(feature_key=>({feature_key,is_enabled:true})),error:null};
      if (name === "mcp_authorize_principal") return { data: options.authorized !== false, error: null };
      if (name === "mcp_passi_lavoro") return {data:rows.passi,error:null};
      if (name === "mcp_reserve_tool_call" || name === "mcp_prenota_passo") {
        if (options.reserveFailure) return { data: null, error: { message: "missing function" } };
        const prev = receipts.get(args.p_request_id);
        if (prev) return { data: prev.fingerprint !== args.p_fingerprint ? { ok: false, error: "request_id già usato" }
          : prev.response ? { ok: true, cached: true, response: prev.response } : { ok: false, error: "Richiesta in corso" }, error: null };
        const receipt = webcrypto.randomUUID();
        receipts.set(args.p_request_id, { fingerprint: args.p_fingerprint, receipt });
        return { data: { ok: true, cached: false, receipt }, error: null };
      }
      if (name === "mcp_complete_tool_call") {
        if (options.completeFailure) return { data: null, error: { message: "connection lost" } };
        const row = [...receipts.values()].find(r => r.receipt === args.p_receipt);
        if (row) row.response = args.p_response;
        return { data: !!row, error: null };
      }
      // Il controllo commerciale dei vecchi strumenti del service role (#290): l'utente della chiave è ammesso.
      if (name === "commercial_service_surface_allowed") return { data: true, error: null };
      if (name === "mcp_superadmin_chiama") return { data: args.p_cosa === "home_aziende" ? [] : { ok: true }, error: null };
      if (name === "silvio_outbound_resolve_recipient") return { data: options.recipient === "missing" ? null : { email: options.recipient ?? "cliente@example.test" }, error: null };
      if (options.rpcFailure) return { data: { ok: false, error: "Errore di dominio simulato" }, error: null };
      return { data: { ok: true, outbound_id: ENTITY, status: "queued" }, error: null };
    },
  };
  let handler: (request: Request) => Promise<Response>;
  runInNewContext(compiled, {
    Deno: { env: { get: (key: string) => key === "SUPABASE_URL" ? "https://example.test" : "offline-only" }, serve: (h: typeof handler) => { handler = h; } },
    ...regoleAcquisti,nomiComputi,righeComputo,catalogoInterventi,preparaIntervento,chiaveModello,modelloSincronizzato,
    createClient: () => admin, getCorsHeaders: () => ({}),
    sendEmailUnified: () => { throw new Error("Real sending is forbidden in this test"); },
    changeCompanyPlan: () => { throw new Error("Plan changes are forbidden in this test"); },
    creaAzienda: () => { throw new Error("Company creation is forbidden in this test"); },
    emailSuperAdminConsentita: () => options.emailAmmessa === true,
    ruoloPrincipaleSilvio: (ruoli: string[]) => ruoli[0] ?? "company_staff",
    STRUMENTI_SILVIO: {},
    avvisaSuperAdmin: async (_admin: unknown, p: Record<string, any>) => { calls.push({ name: "avvisaSuperAdmin", args: p }); return { destinatari: 0, push_inviate: 0, push_fallite: 0, email_inviate: 0 }; },
    planimetriaDaSopralluogo: () => { throw new Error("Plan drawing is not exercised here"); },
    calcolaQuantita: () => ({}),
    // Gli import si tolgono: la funzione vera si passa qui (dal #290 la chiamano index, silvioTools e aziendaTools).
    assertCommercialServiceSurface,
    quoteStorageForActor:()=>admin,fvSchedeFirma:async():Promise<never[]>=>[],btoa,
    fotovoltaicoPdfOriginale:async()=>{
      if(rows.cambia)rows.fv_progetti[0].numero="altra revisione";
      return new TextEncoder().encode("%PDF-test");
    },
    AbortSignal,
    fetch: async (url:string|URL,opts:RequestInit) => {
      if(url instanceof URL && url.href==="https://example.test/storage/v1/object/sign/quote-pdfs/demo.pdf?token=test")
        return new Response("%PDF-demo",{headers:{"content-length":"9"}});
      if(typeof url!=="string") throw new Error("URL inatteso");
      if(url.endsWith("/generate-quote-pdf"))return Response.json({signed_url:"https://example.test/storage/v1/object/sign/quote-pdfs/demo.pdf?token=test"});
      if(url.endsWith("/fv-genera-pdf")&&JSON.parse(String(opts.body)).solo_anteprima===true)return Response.json({html:"<p>Test</p>",documento_verificato:JSON.parse(String(opts.body)).verifica_documento===true&&!rows.simulazione});
      throw new Error("Network calls are forbidden in this test"); },
    crypto: webcrypto, TextEncoder, TextDecoder, Request, Response, Headers, URL, atob,
    console: { error() {} },
  });
  const claims = {sub:ACTOR,iss:"https://example.test/auth/v1",aud:"offline-only",exp:Date.now()/1000+120,client_id:"Claude"};
  const token = "eyJhbGciOiJIUzI1NiJ9."+Buffer.from(JSON.stringify(claims)).toString("base64url")+".test";
  const post = async (body: unknown, authenticated = true) => {
    const response = await handler!(new Request("https://example.test/functions/v1/platform-mcp", {
      method: "POST", headers: { "content-type": "application/json", ...(authenticated ? (options.staff ? {authorization:"Bearer "+token} : { "x-api-key": "eic_live_offline" }) : {}) }, body: JSON.stringify(body),
    }));
    return { status: response.status, www: response.headers.get("www-authenticate"), body: await response.json() };
  };
  const call = (name: string, args: unknown = {}) => post({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } });
  return { post, call, calls, queries, logs, rows };
}

describe("Assistenti personali e modelli", () => {
  const elenco=async (s: ReturnType<typeof server>) => (await s.post({jsonrpc:"2.0",id:1,method:"tools/list"})).body.result.tools.map((t:{name:string})=>t.name);
  const input={cliente_nome:"Demo",voci:[{nome:"Modulo",quantita:2,prezzo_unitario:100}],request_id:REQUEST};
  it("ricontrolla la pagina prima della chiamata diretta e del replay",async()=>{
    const s=server({staff:{can_edit_preventivi:true,can_view_preventivi:true}});
    expect(await elenco(s)).toContain("crea_preventivo");
    expect((await s.call("crea_preventivo",input)).body.result.isError).not.toBe(true);
    s.rows.staff_permissions[0].can_view_preventivi=false;
    expect(await elenco(s)).not.toContain("crea_preventivo");
    expect((await s.call("crea_preventivo",input)).body.result.isError).toBe(true);
    expect(s.calls.filter(c=>c.name==="mcp_bozza_con_modello")).toHaveLength(1);
  });
  it("distingue sola lettura, posta, listino e moduli esclusi",async()=>{
    const s=server({staff:{can_view_preventivi:true,can_view_marketing_whatsapp:true}});
    const nomi=await elenco(s);
    expect(nomi).toContain("pdf_preventivo");
    for(const n of ["crea_preventivo","leggi_email","lista_listino","leggi_whatsapp","crea_azienda","lista_aziende"]) expect(nomi).not.toContain(n);
    expect((await s.call("leggi_email",{thread_id:"test"})).body.result.isError).toBe(true);
    expect(s.queries.some(q=>q.table==="email_inbox")).toBe(false);
  });
  it("separa ufficio acquisti, DDT e abilitazione pilota Gare",async()=>{
    const s=server({staff:{can_manage_purchasing:true}});
    expect(await elenco(s)).toContain("ordini_acquisto");
    expect(await elenco(s)).not.toContain("ddt_ricevuti");
    expect(await elenco(s)).not.toContain("gare_in_archivio");
    expect((await s.call("gare_in_archivio")).body.result.isError).toBe(true);
    s.rows.staff_permissions[0].can_view_orders=true;
    expect(await elenco(s)).toContain("ddt_ricevuti");
    s.rows.staff_permissions[0].only_my_warehouse=true;
    expect(await elenco(s)).not.toContain("ddt_ricevuti");
  });
  it("distingue gli ingressi della bolla dai residui globali e non somma unità diverse",async()=>{
    const s=server({staff:{can_view_orders:true,can_view_warehouse:true}});
    s.rows.ddt_ricezione=[{id:ENTITY,company_id:COMPANY}];
    s.rows.ddt_righe=[{id:REQUEST,company_id:COMPANY,ddt_ricezione_id:ENTITY,quantita:5,unita_misura:"pz",purchase_order_item_id:ACTOR}];
    s.rows.ddt_consegne=[{company_id:COMPANY,ddt_id:ENTITY,riga_id:REQUEST,tipo:"ingresso",quantita:3,unita_misura:"pz"}];
    s.rows.purchase_order_items=[{id:ACTOR,company_id:COMPANY,quantity:10,quantity_received:6,unit_of_measure:"pz"}];
    const verifica=async()=>JSON.parse((await s.call("verifica_righe_ddt",{ddt_id:ENTITY})).body.result.content[0].text).righe[0];
    expect(await verifica()).toMatchObject({quantita_bolla_meno_ingressi:2,residuo_ordine:4,verifica:"scostamento"});
    s.rows.ddt_consegne[0].unita_misura="kg";
    expect(await verifica()).toMatchObject({quantita_bolla_meno_ingressi:null,movimenti:null});
  });
  it("lo stato della proposta non restituisce argomenti ed esiti e verifica il permesso originale",async()=>{
    const s=server({staff:{can_view_preventivi:true,can_edit_preventivi:true},livello:"proponi"});
    s.rows.proposte=[{strumento:"crea_preventivo",stato:"approvata",destinazione:{},esito:"privato"}];
    const stato=async()=> (await s.call("stato_proposta",{proposta_id:ENTITY})).body.result;
    const esito=await stato();
    expect(esito.content[0].text).not.toContain("privato");
    expect(JSON.parse(esito.content[0].text)).toMatchObject({stato:"approvata",eseguita:false});
    s.rows.staff_permissions[0].can_view_preventivi=false;
    expect((await stato()).isError).toBe(true);
  });
  it("ritrova il progetto FV con link interno senza esporre lo storage",async()=>{
    const s=server({staff:{can_view_preventivi:true,can_view_marketing_opportunities:true}});
    s.rows.fv_progetti=[{id:ENTITY,company_id:COMPANY,annullato:false,numero:"FV1",pdf_vendita_url:"privato"}];
    const res=(await s.call("cerca_progetto_fotovoltaico",{numero:"FV1"})).body.result;
    expect(res.content[0].text).not.toContain("privato");
    expect(JSON.parse(res.content[0].text).progetti[0]).toMatchObject({numero:"FV1",documento_disponibile:true,apri:expect.stringContaining(ENTITY)});
    s.rows.staff_permissions[0].can_view_order_amounts=false;
    expect(await elenco(s)).not.toContain("cerca_progetto_fotovoltaico");
  });
  const permessiEdili={can_view_preventivi:true,can_edit_preventivi:true,can_view_marketing_opportunities:true,can_edit_marketing_opportunities:true};
  const bagno={chiave:"bagni/vasca-doccia",cliente:"Test",indirizzo:"Via Test",iva:10,confirmed:true,request_id:ENTITY,
    voci:[{descrizione:"Box",quantita:1,unita:"pz",prezzo_unitario:100}]};
  it("legge gli originali FV, classico e bagno, senza rigenerazione e senza sostituire un firmato mancante",async()=>{
    for(const tipo of ["fv","quote","bagni"]){
      const s=server({staff:permessiEdili});
      s.rows.fv_progetti=[progettoPdf()];
      s.rows.bgn_progetti=[{id:ENTITY,company_id:COMPANY,stato:"accettato",modello_snapshot:preparaIntervento(bagno.chiave,COMPANY,{}).snapshot}];
      if(tipo==="bagni")s.rows.quotes[0].source="modulo:bagni:"+ENTITY;
      const tool=tipo==="quote"?"pdf_preventivo":"pdf_preventivo_chat";
      const args=tipo==="quote"?{preventivo:ENTITY}:{chiave:tipo==="fv"?"fotovoltaico/nuovo":bagno.chiave,progetto_id:ENTITY};
      const leggi=async()=>(await s.call(tool,{...args,solo_firmato:true})).body.result;
      expect((await leggi()).isError).toBe(true);
      const path=COMPANY+"/firmati/"+REQUEST+(tipo==="fv"?"-completo":"")+".pdf";
      const hash=createHash("sha256").update("%PDF-firma").digest("hex");
      const firma={company_id:COMPANY,id:REQUEST,status:"signed",signed_at:"2026-12-15",tipo_documento:tipo==="fv"?"fv":"quote",
        fv_progetto_id:ENTITY,quote_id:ENTITY,signed_pdf_path:path,signed_pdf_hash:hash,firmatari_richiesti:1};
      s.rows.signature_requests=[firma];
      const r=await leggi();
      expect(JSON.parse(r.content[0].text)).toMatchObject({firmato:true,sha256:hash});
      expect(r.content[2].uri).toContain(path);
      firma.signed_pdf_hash="0".repeat(64);
      expect((await leggi()).isError).toBe(true);
      firma.signed_pdf_hash=hash;
      firma.firmatari_richiesti=2;
      expect((await leggi()).isError).toBe(true);
      firma.firmatari_richiesti=1;
      firma.signed_pdf_path=ACTOR+"/firmati/"+REQUEST+".pdf";
      expect((await leggi()).isError).toBe(true);
      expect(s.calls.filter(c=>c.name==="download")).toHaveLength(2);
      expect(s.calls.some(c=>c.name==="upload")).toBe(false);
    }
  });
  it("incorpora anche il PDF classico usando il link firmato restituito dal generatore",async()=>{
    const s=server({staff:permessiEdili});
    const r=await s.call("pdf_preventivo",{preventivo:ENTITY,incorpora:true});
    expect(r.body.result.content[2]).toMatchObject({type:"resource",resource:{mimeType:"application/pdf",blob:btoa("%PDF-demo")}});
  });
  it("consegna un PDF privato come risorsa o link e non salva il token nella ricevuta",async()=>{
    for(const incorpora of [true,false]){
      const s=server({staff:permessiEdili});
      s.rows.fv_progetti=[progettoPdf()];
      const r=await s.call("pdf_preventivo_chat",{chiave:"fotovoltaico/nuovo",progetto_id:ENTITY,incorpora});
      expect(r.body.result.content[2]).toMatchObject(incorpora?{type:"resource",resource:{mimeType:"application/pdf",blob:btoa("%PDF-test")}}:{type:"resource_link",mimeType:"application/pdf"});
      expect(r.body.result.content[1].text).toContain("token=test900");
      expect(JSON.stringify(s.calls)).not.toContain("token=test900");
    }
  });
  function progettoPdf(){
    return {company_id:COMPANY,id:ENTITY,annullato:false,prezzo_vendita_iva_inclusa:244,modello_snapshot:{
      version:1,capturedAt:new Date().toISOString(),companyId:COMPANY,modelId:"nuovo",template:{company_id:COMPANY,pdf_blocchi:{modulo_intervento:"nuovo"}}}};
  }
  it("blocca modello errato, cambio di revisione, altra impresa e importi nascosti prima del caricamento",async()=>{
    for(const caso of ["modello","revisione","azienda","importi","simulazione"]){
      const s=server({staff:{...permessiEdili,can_view_order_amounts:caso!=="importi"}});
      const p=progettoPdf();
      if(caso==="modello")p.modello_snapshot.modelId="accumulo";
      if(caso==="revisione")s.rows.cambia=[];
      if(caso==="simulazione")s.rows.simulazione=[];
      if(caso==="azienda")p.company_id=ACTOR;
      s.rows.fv_progetti=[p];
      const r=await s.call("pdf_preventivo_chat",{chiave:"fotovoltaico/nuovo",progetto_id:ENTITY});
      expect(r.body.result.isError,caso).toBe(true);
      expect(s.calls.some(c=>c.name==="upload")).toBe(false);
    }
  });
  it("cerca solo strumenti consentiti e filtra i rapportini per azienda e commessa",async()=>{
    const s=server({staff:{can_view_giornale_lavori:true,can_view_orders:true}});
    const guida=async()=>JSON.parse((await s.call("guida_piattaforma",{cerca:"rapportini"})).body.result.content[0].text);
    expect((await guida()).azioni).toContainEqual(expect.objectContaining({nome:"rapportini_commessa",modalita:"lettura",obbligatori:["commessa_id"]}));
    s.rows.campo_rapportini=[{id:REQUEST,company_id:COMPANY,order_id:ENTITY},{company_id:ACTOR,order_id:ENTITY},{company_id:COMPANY,order_id:ACTOR}];
    const leggi=async()=>(await s.call("rapportini_commessa",{commessa_id:ENTITY})).body.result;
    expect(JSON.parse((await leggi()).content[0].text).rapportini).toHaveLength(1);
    s.rows.staff_permissions[0].can_view_giornale_lavori=false;
    expect((await guida()).tool_disponibili).not.toContain("rapportini_commessa");
    expect((await leggi()).isError).toBe(true);
  });
  it("collega le scritture senza ripeterle e ricontrolla i permessi alla ripresa",async()=>{
    const s=server({staff:permessiEdili});
    const azione={...bagno,lavoro_id:ACTOR};
    const crea=async(a=azione)=>(await s.call("crea_preventivo_intervento",a)).body.result;
    const esito=await crea();
    expect(esito._meta).toMatchObject({lavoro_id:ACTOR,request_id:ENTITY,eic_riferimenti:{progetto_id:REQUEST}});
    expect(await crea()).toEqual(esito);
    expect((await crea({...azione,lavoro_id:COMPANY})).isError).toBe(true);
    expect(s.calls.filter(c=>c.name==="mcp_bozza_intervento")).toHaveLength(1);
    const controlli=s.calls.find(c=>c.name==="mcp_prenota_passo")?.args.p_controlli;
    expect(controlli).toEqual({chiave:bagno.chiave,voci:[]});
    s.rows.passi=[{strumento:"crea_preventivo_intervento",lavoro_id:ACTOR,request_id:ENTITY,stato:"eseguita",controlli,
      riferimenti:{progetto_id:REQUEST,link_pdf:"privato"},response:"privato"}];
    const riprendi=async()=>JSON.parse((await s.call("stato_lavoro",{lavoro_id:ACTOR})).body.result.content[0].text);
    expect((await riprendi()).passi[0].verifica).toEqual({strumento:"dettaglio_preventivo_intervento",parametri:{chiave:bagno.chiave,progetto_id:REQUEST}});
    expect((await riprendi()).passi[0].riferimenti).toEqual({progetto_id:REQUEST});
    expect(JSON.stringify(await riprendi())).not.toContain("privato");
    s.rows.senzaBagni=[];
    expect((await riprendi()).passi).toEqual([]);
    delete s.rows.senzaBagni;
    s.rows.staff_permissions[0].can_view_preventivi=false;
    expect((await riprendi()).passi).toEqual([]);
    expect(await elenco(server())).not.toContain("stato_lavoro");
  });
  it("rilegge solo valori di vendita e blocca anche una modifica sulla seconda pagina",async()=>{
    const s=server({staff:permessiEdili});
    s.rows.fv_progetti=[progettoPdf()];
    s.rows.fv_componenti_progetto=Array.from({length:26},(_,id)=>({id,progetto_id:ENTITY,prezzo_unitario_vendita:110,prezzo_unitario_netto:80,margine_pct:44}));
    const args={chiave:"fotovoltaico/nuovo",progetto_id:ENTITY};
    const leggi=async(offset:number)=>JSON.parse((await s.call("dettaglio_preventivo_intervento",{...args,offset})).body.result.content[0].text);
    const prima=await leggi(0);
    expect(prima.numero_righe).toBe(26);
    expect(prima.righe).toHaveLength(25);
    expect(prima.righe[0]).not.toHaveProperty("prezzo_unitario_netto");
    expect(prima.righe[0]).not.toHaveProperty("margine_pct");
    expect((await leggi(prima.prossimo_offset)).revisione).toBe(prima.revisione);
    s.rows.fv_componenti_progetto[25].prezzo_unitario_vendita=111;
    expect((await s.call("pdf_preventivo_chat",{...args,revisione:prima.revisione})).body.result.isError).toBe(true);
    expect(s.calls.some(c=>c.name==="upload")).toBe(false);
    const nuova=await leggi(0);
    expect(nuova.revisione).not.toBe(prima.revisione);
    expect((await s.call("pdf_preventivo_chat",{...args,revisione:nuova.revisione})).body.result.content[2].mimeType).toBe("application/pdf");
    s.rows.staff_permissions[0].can_view_order_amounts=false;
    expect((await s.call("dettaglio_preventivo_intervento",args)).body.result.isError).toBe(true);
  });
  const permessiConversione={...permessiEdili,can_view_orders:true,can_edit_orders:true};
  const leggiConversione="anteprima_commessa_intervento", salvaConversione="converti_commessa_intervento";
  function preparaConversione(){
    const s=server({staff:permessiConversione});
    s.rows.fv_progetti=[progettoPdf()];
    s.rows.contratto=[{firmato:true,contratto_firmato:{path:"privato"}}];
    s.rows.anteprima=[{impronta:"nativa",materiali:[{name:"Voce",quantity:2,unit_price:88}],fasi:[{name:"Montaggio",notes:"riservato"}],
      rate:[{label:"Saldo",amount:244}],imponibile:200,aliquota:22,totale:244,esclusi:1}];
    return s;
  }
  it("usa il motore aziendale con il codice corretto in tutti i dieci moduli e una sola scrittura",async()=>{
    for(const [modulo,pref] of Object.entries({fotovoltaico:"fv",bagni:"bgn",tetti:"tet",ristrutturazione:"rst",serramenti:"sr",climatizzazione:"clm",elettrico:"ele",pavimenti:"pav",termoidraulico:"idr",piscine:"pis"})){
      const s=preparaConversione();
      const m=catalogoInterventi.find((x:{modulo:string})=>x.modulo===modulo)!;
      s.rows.moduliExtra=[{feature:"modulo_"+modulo+"_attivo"}];
      const p=progettoPdf();
      s.rows[pref+"_progetti"]=[{...p,modello_snapshot:{...p.modello_snapshot,modulo,modelId:m.id,template:{company_id:COMPANY,pdf_blocchi:{modulo_intervento:m.id}}}}];
      const dati={chiave:m.chiave,progetto_id:ENTITY};
      const preview=(await s.call(leggiConversione,dati)).body.result;
      expect(preview.isError).not.toBe(true);
      const info=JSON.parse(preview.content[0].text);
      expect(info).toMatchObject({firmato:true,totale:244,materiali:[{nome:"Voce",quantita:2}],esclusi:1});
      expect(preview.content[0].text).not.toMatch(/nativa|privato|unit_price|riservato/);
      const args={...dati,revisione:info.revisione,confirmed:true,request_id:ENTITY};
      const risultato=(await s.call(salvaConversione,args)).body.result;
      expect(JSON.parse(risultato.content[0].text)).toMatchObject({commessa_id:REQUEST,creata:true,avvio_confermato:true});
      expect((await s.call(salvaConversione,args)).body.result).toEqual(risultato);
      const scritture=s.calls.filter(c=>c.name==="converti_modulo_commessa_atomic"&&!c.args.p_anteprima);
      expect(scritture).toHaveLength(1);
      expect(scritture[0].args).toMatchObject({p_impronta:"nativa",p_modulo:["bagni","tetti"].includes(modulo)?modulo:pref,p_progetto_id:ENTITY,p_voci_materiale:null});
      expect(s.calls.filter(c=>c.name==="commessa_avvia")).toHaveLength(1);
      s.rows.staff_permissions[0].can_edit_orders=false;
      expect((await s.call(salvaConversione,args)).body.result.isError).toBe(true);
    }
  });
  it("dopo un’interruzione riconosce solo la commessa che l’utente può rileggere nella stessa azienda",async()=>{
    const s=preparaConversione();
    const dati={chiave:"fotovoltaico/nuovo",progetto_id:ENTITY};
    s.rows.contratto=[{firmato:true,ordine_id:REQUEST}];
    s.rows.orders=[{company_id:ACTOR,id:REQUEST,order_code:"ORD-1"}];
    expect((await s.call(leggiConversione,dati)).body.result.isError).toBe(true);
    s.rows.orders[0].company_id=COMPANY;
    const esito=(await s.call(leggiConversione,dati)).body.result;
    expect(JSON.parse(esito.content[0].text)).toMatchObject({gia_convertito:true,codice:"ORD-1",commessa_id:REQUEST});
    const richiesta={...dati,revisione:"0".repeat(64),confirmed:true,request_id:ENTITY};
    expect((await s.call(salvaConversione,richiesta)).body.result.isError).toBe(true);
    expect(s.calls.some(c=>["converti_modulo_commessa_atomic","commessa_avvia"].includes(c.name))).toBe(false);
  });
  it("blocca firma mancante, doppioni, pagine superate e modifiche prima di creare una commessa",async()=>{
    const s=preparaConversione();
    const dati={chiave:"fotovoltaico/nuovo",progetto_id:ENTITY};
    for(const contratto of [{firmato:false},{firmato:true,ordine_id:REQUEST},{firmato:true,famiglia:{order_id:REQUEST}}]){
      s.rows.contratto=[contratto];
      expect((await s.call(leggiConversione,dati)).body.result.isError).toBe(true);
    }
    s.rows.contratto=[{firmato:true}];
    s.rows.anteprima[0].materiali=Array.from({length:26},(_,j)=>({name:"Prodotto "+j,quantity:1}));
    const info=JSON.parse((await s.call(leggiConversione,dati)).body.result.content[0].text);
    expect(info.prossimo_offset).toBe(25);
    const pagina={...dati,revisione:info.revisione,offset:25};
    expect(JSON.parse((await s.call(leggiConversione,pagina)).body.result.content[0].text).materiali).toHaveLength(1);
    const args={...dati,revisione:info.revisione,request_id:ENTITY};
    await s.call(salvaConversione,args);
    s.rows.anteprima[0].materiali[25].quantity=2;
    expect((await s.call(leggiConversione,pagina)).body.result.isError).toBe(true);
    expect((await s.call(salvaConversione,{...args,request_id:REQUEST,confirmed:true})).body.result.isError).toBe(true);
    expect(s.calls.some(c=>c.name==="converti_modulo_commessa_atomic"&&!c.args.p_anteprima)).toBe(false);
    const nuovo=JSON.parse((await s.call(leggiConversione,dati)).body.result.content[0].text);
    s.rows.avvioFallito=[{}];
    const r=(await s.call(salvaConversione,{...args,revisione:nuovo.revisione,request_id:ACTOR,confirmed:true})).body.result;
    expect(JSON.parse(r.content[0].text)).toMatchObject({creata:true,commessa_id:REQUEST,avvio_confermato:false});
    expect(await elenco(server({staff:permessiConversione,livello:"proponi"}))).not.toContain(salvaConversione);
    for(const k of ["can_view_orders","can_view_preventivi","can_view_order_amounts"]){
      const nomi=await elenco(server({staff:{...permessiConversione,[k]:false}}));
      expect(nomi).not.toContain(leggiConversione);
      expect(nomi).not.toContain(salvaConversione);
    }
  });
  it("distingue ricarico e margine sul ricavo e arrotonda il prezzo minimo verso l'alto",async()=>{
    const staff={...permessiEdili,can_view_costs:true,can_view_margins:true};
    const s=server({staff});
    const nome="simula_margine_preventivo";
    const simula=async(costo:number,prezzo?:number)=>(await s.call(nome,{costo_netto_eur:costo,margine_obiettivo_pct:30,...(prezzo?{vendita_netta_eur:prezzo}:{})})).body.result;
    expect(JSON.parse((await simula(56000,80000)).content[0].text)).toMatchObject({prezzo_minimo_eur:80000,margine_pct:30,ricarico_pct:42.86,obiettivo_raggiunto:true});
    expect(JSON.parse((await simula(100,142.85)).content[0].text)).toMatchObject({prezzo_minimo_eur:142.86,obiettivo_raggiunto:false,aumento_necessario_eur:0.01});
    expect(JSON.parse((await simula(70,102)).content[0].text)).toMatchObject({sconto_ulteriore_massimo_eur:2});
    expect((await simula(1.235)).isError).toBe(true);
    for(const k of ["can_view_margins","can_view_costs","can_view_order_amounts","can_view_preventivi"]){
      expect(await elenco(server({staff:{...staff,[k]:false}}))).not.toContain(nome);
    }
  });
  it("collega solo la revisione confermata con accesso a CRM e preventivi",async()=>{
    const staff={...permessiEdili,can_view_marketing_contacts:true};
    const s=server({staff});
    const stamp="2026-12-15T10:00:00Z";
    s.rows.fv_progetti=[{...progettoPdf(),stato:"bozza",updated_at:stamp}];
    const progetto={chiave:"fotovoltaico/nuovo",progetto_id:ENTITY};
    const {revisione}=JSON.parse((await s.call("dettaglio_preventivo_intervento",progetto)).body.result.content[0].text);
    const args={...progetto,revisione,opportunita_id:REQUEST,contatto_id:ACTOR,aggiornato_il:stamp,confirmed:true,request_id:ENTITY};
    const nome="collega_preventivo_opportunita";
    const go=async(a:Record<string,unknown>)=>(await s.call(nome,a)).body.result;
    expect((await go({...args,revisione:"0".repeat(64),request_id:REQUEST})).isError).toBe(true);
    expect(s.calls.some(c=>c.name==="mcp_collega_opportunita")).toBe(false);
    const res=await go(args);
    expect(JSON.parse(res.content[0].text)).toMatchObject({collegato:true,opportunita_id:REQUEST});
    expect(await go(args)).toEqual(res);
    expect(s.calls.filter(c=>c.name==="mcp_collega_opportunita")).toHaveLength(1);
    s.rows.fv_progetti[0].opportunita_crm_id=REQUEST;
    const rileggi=async()=>JSON.parse((await s.call("dettaglio_preventivo_intervento",progetto)).body.result.content[0].text);
    s.rows.marketing_opportunities=[{id:REQUEST,company_id:ACTOR}];
    expect(await rileggi()).not.toHaveProperty("opportunita_id");
    s.rows.marketing_opportunities[0].company_id=COMPANY;
    expect(await rileggi()).toMatchObject({opportunita_id:REQUEST});
    s.rows.staff_permissions[0].can_view_marketing_contacts=false;
    expect(await rileggi()).not.toHaveProperty("opportunita_id");
    expect((await go(args)).isError).toBe(true);
    expect(await elenco(server({staff,livello:"proponi"}))).not.toContain(nome);
    expect(await elenco(server({staff:{...staff,can_view_preventivi:false}}))).not.toContain(nome);
  });
  it("collega il ricontatto al contatto corrente e rispetta la revoca",async()=>{
    const staff={...permessiEdili,can_view_marketing_activities:true,can_view_marketing_contacts:true,can_edit_marketing_opportunities:true};
    const s=server({staff});
    const stamp="2026-12-15T10:00:00Z";
    s.rows.marketing_opportunities=[{id:ENTITY,company_id:COMPANY,contact_id:ACTOR,updated_at:stamp}];
    s.rows.marketing_contacts=[{id:ACTOR,company_id:COMPANY}];
    const args={opportunita_id:ENTITY,contatto_id:ACTOR,aggiornato_il:stamp,titolo:"Verifica offerta",scadenza:"2027-01-15",confirmed:true,request_id:REQUEST};
    const go=async(a:Record<string,unknown>)=>(await s.call("pianifica_ricontatto_opportunita",a)).body.result;
    for(const delta of [{scadenza:"2027-02-30"},{contatto_id:REQUEST},{aggiornato_il:"2026-12-14T10:00:00Z"}]){
      expect((await go({...args,...delta,request_id:webcrypto.randomUUID()})).isError).toBe(true);
    }
    expect(s.rows.tasks).toBeUndefined();
    const res=await go(args);
    expect(JSON.parse(res.content[0].text)).toMatchObject({messaggio_inviato:false});
    expect(await go(args)).toEqual(res);
    expect(s.rows.tasks).toEqual([expect.objectContaining({company_id:COMPANY,assigned_to:ACTOR,contact_id:ACTOR,opportunity_id:ENTITY})]);
    s.rows.staff_permissions[0].can_view_marketing_activities=false;
    expect((await go(args)).isError).toBe(true);
  });
  it("salva solo una bozza con il PDF verificato nella casella personale",async()=>{
    const staff={...permessiEdili,can_view_marketing_email:true};
    const s=server({staff});
    s.rows.fv_progetti=[progettoPdf()];
    const mailbox={id:ACTOR,user_id:ACTOR,company_id:COMPANY,status:"active",email_address:"mittente@example.test",provider:"demo"};
    s.rows.v_email_oauth_connections_meta=[mailbox,{...mailbox,id:REQUEST,user_id:REQUEST},{...mailbox,id:COMPANY,company_id:REQUEST}];
    const lista=JSON.parse((await s.call("caselle_email_personali")).body.result.content[0].text);
    expect(lista.caselle).toEqual([{casella_id:ACTOR,email:mailbox.email_address,provider:"demo"}]);
    const progetto={chiave:"fotovoltaico/nuovo",progetto_id:ENTITY};
    const {revisione}=JSON.parse((await s.call("dettaglio_preventivo_intervento",progetto)).body.result.content[0].text);
    const args={...progetto,revisione,casella_id:ACTOR,destinatario:"cliente@example.test",oggetto:"Preventivo",testo:"<b>Verifica</b>",confirmed:true,request_id:ENTITY};
    const draft=async(a:Record<string,unknown>)=>(await s.call("bozza_email_preventivo",a)).body.result;
    for(const delta of [{casella_id:REQUEST},{revisione:"0".repeat(64)},{oggetto:"A\nBcc: altro@example.test"},{destinatario:"a@test.it,b@test.it"},{confirmed:false},{link_pdf:"url"}]){
      expect((await draft({...args,...delta,request_id:webcrypto.randomUUID()})).isError).toBe(true);
    }
    expect(s.rows.email_outbox).toBeUndefined();
    const res=await draft(args);
    expect(JSON.parse(res.content[0].text)).toMatchObject({stato:"bozza",inviata:false});
    expect(await draft(args)).toEqual(res);
    expect(s.rows.email_outbox).toHaveLength(1);
    expect(s.rows.email_outbox[0]).toMatchObject({user_id:ACTOR,company_id:COMPANY,oauth_connection_id:ACTOR,status:"draft",to_emails:[args.destinatario],body_html:"<p>&lt;b&gt;Verifica&lt;/b&gt;</p>",attachments:[{mime:"application/pdf",storage_path:expect.stringContaining(ACTOR+"/tmp/")}]});
    expect(s.calls.filter(c=>c.name==="upload")).toHaveLength(1);
    s.rows.staff_permissions[0].can_view_marketing_email=false;
    expect((await draft(args)).isError).toBe(true);
    expect(await elenco(server({staff,livello:"proponi"}))).not.toContain("bozza_email_preventivo");
  });
  it("espone solo le edizioni dei moduli attivi e non sostituisce un modello mancante",async()=>{
    const s=server({staff:permessiEdili});
    const lista=JSON.parse((await s.call("catalogo_modelli_vendita")).body.result.content[0].text);
    expect(lista.totale).toBe(13);
    expect(lista.modelli.every((m:{modulo:string})=>["bagni","fotovoltaico"].includes(m.modulo))).toBe(true);
    for(const chiave of ["serramenti/finestre","bagni/inesistente","fotovoltaico/nuovo"]){
      const negato=await server({staff:permessiEdili}).call("crea_preventivo_intervento",{...bagno,chiave});
      expect(negato.body.result.isError).toBe(true);
    }
    expect(await elenco(server({staff:{...permessiEdili,can_view_marketing_opportunities:false}}))).not.toContain("catalogo_modelli_vendita");
    expect(await elenco(server({staff:{...permessiEdili,sola_lettura:true}}))).not.toContain("crea_preventivo_intervento");
    expect(await elenco(server({staff:permessiEdili,livello:"proponi"}))).not.toContain("crea_preventivo_intervento");
  });
  it("conserva il modello personalizzato della stessa azienda e apre il passo PDF",async()=>{
    const s=server({staff:permessiEdili});
    const {snapshot}=preparaIntervento(bagno.chiave,COMPANY,{});
    snapshot.template.cover_title="Copertina Demo";
    const contenuto={version:1,companyId:COMPANY,moduleId:snapshot.modelId,savedAt:snapshot.capturedAt,template:snapshot.template};
    s.rows.modelli_libreria_azienda=[{company_id:COMPANY,chiave:"eic:full-bgn-module:v1:"+COMPANY+":vasca-doccia",contenuto}];
    const risultato=await s.call("crea_preventivo_intervento",bagno);
    expect(JSON.parse(risultato.body.result.content[0].text)).toMatchObject({personalizzato:true,apri:expect.stringContaining("/bagni/"+REQUEST+"/modifica?step=pdf")});
    expect(s.calls.find(c=>c.name==="mcp_bozza_intervento")?.args.p_snapshot.template.cover_title).toBe("Copertina Demo");
    s.rows.senzaBagni=[];
    expect((await s.call("crea_preventivo_intervento",bagno)).body.result.isError).toBe(true);
    delete s.rows.senzaBagni;
    contenuto.companyId=ACTOR;
    expect((await s.call("crea_preventivo_intervento",{...bagno,request_id:ACTOR})).body.result.isError).toBe(true);
    expect(s.calls.filter(c=>c.name==="mcp_bozza_intervento")).toHaveLength(1);
    expect(s.calls.some(c=>c.name==="mcp_bozza_con_modello")).toBe(false);
  });
  it("applica i permessi di analisi costi e non confonde le versioni aziendali con i modelli standard",async()=>{
    const s=server({staff:{can_view_preventivi:true,can_view_costs:true,can_view_margins:true}});
    const dati={origine:"standard",nome:"Bagno Standard",misure:{lunghezza:4,larghezza:3,altezza:3,rivestimento:2,aperture:0,vaniRivestiti:0,sfrido:0}};
    const leggi=async(args:unknown)=>(await s.call("voci_modello_computo",args)).body.result;
    const esito=await leggi(dati);
    expect(esito.isError).not.toBe(true);
    expect(esito.content[0].text).not.toContain('"materiali":');
    expect((await leggi({...dati,origine:"azienda",versione:1})).isError).toBe(true);
    s.rows.staff_permissions[0].can_view_margins=false;
    expect(await elenco(s)).not.toContain("modelli_computo");
    expect((await leggi(dati)).isError).toBe(true);
  });
  const versione="2026-12-15T10:00:00Z";
  const scrittura={request_id:REQUEST,confirmed:true};
  const accessoAcquisti={can_view_orders:true,can_edit_orders:true,can_manage_purchasing:true,can_view_costs:true,can_view_warehouse:true,can_edit_warehouse:true};
  it("limita il profilo acquisti alla proiezione della RPC sulle commesse visibili",async()=>{
    const s=server({staff:{can_manage_purchasing:true,only_assigned:true}});
    s.rows.validati=[{company_id:COMPANY,id:ACTOR,order_id:ENTITY,commessa:"C-5",name:"Materiale",quantity:8,purchase_price:123,description:"privato"},
      {company_id:REQUEST,id:ENTITY,order_id:ENTITY,name:"altra azienda",quantity:10}];
    const r=(await s.call("materiali_validati_acquisti",{commessa_id:ENTITY})).body.result;
    expect(JSON.parse(r.content[0].text).materiali).toEqual([{codice_commessa:"C-5",commessa_id:ENTITY,materiale_id:ACTOR,nome:"Materiale",quantita_prevista:8}]);
    expect(s.queries.some(q=>q.table==="order_items")).toBe(false);
    const visibili=await elenco(s);
    expect(visibili).not.toContain("crea_bozza_ordine_materiali");
    expect(visibili).not.toContain("fabbisogno_acquisti_commessa");
    s.rows.staff_permissions[0].can_manage_purchasing=false;
    expect(await elenco(s)).not.toContain("materiali_validati_acquisti");
  });
  const logStaff={...accessoAcquisti,can_view_billing:true};
  it("oscura la logistica limitata e le azioni senza sessione operativa",async()=>{
    for(const extra of [{only_my_warehouse:true},{only_assigned:true},{can_view_warehouse:false}]){
      const tools=await elenco(server({staff:{...logStaff,...extra}}));
      for(const name of ["lotti_magazzino","matricole_lotto","anteprima_ricevi_matricole_ddt","ricevi_matricole_ddt","anteprima_crea_lotto_matricole","crea_lotto_matricole","anteprima_assegna_matricole_lotto","assegna_matricole_lotto","ddt_per_ricezioni_oda","collega_ddt_ricezione","note_credito_per_ricezione","rettifica_quota_ricezione","righe_fattura_fornitore","anteprima_reso_fornitore","conferma_reso_fornitore","cerca_matricola","materiali_restituibili_commessa","registra_rientro_commessa","ricezioni_per_fattura","collega_fattura_ricezione","anteprima_matricole_oda","ricevi_matricole_oda"]) expect(tools).not.toContain(name);
    }
    for(const extra of [{can_view_costs:false},{can_view_billing:false},{can_view_order_amounts:false}]){
      const tools=await elenco(server({staff:{...logStaff,...extra}}));
      expect(tools).not.toContain("ricezioni_per_fattura");
      expect(tools).not.toContain("collega_fattura_ricezione");
    }
    const p=await elenco(server({staff:logStaff,livello:"proponi"}));
    for(const name of ["ricevi_matricole_ddt","crea_lotto_matricole","assegna_matricole_lotto","collega_ddt_ricezione","rettifica_quota_ricezione","conferma_reso_fornitore","ricevi_matricole_oda","registra_rientro_commessa","collega_fattura_ricezione"])expect(p).not.toContain(name);
  });
  it("cerca la matricola esatta della sola azienda senza costi né note",async()=>{
    const s=server({staff:{can_view_warehouse:true}});
    s.rows.stock_units=[{company_id:COMPANY,id:ACTOR,serial_number:"A1",status:"available",purchase_price:100,notes:"privato"},{company_id:ACTOR,id:ENTITY,serial_number:"A1"},{company_id:COMPANY,id:REQUEST,serial_number:"A10"}];
    const info=JSON.parse((await s.call("cerca_matricola",{matricola:"A1"})).body.result.content[0].text);
    expect(info.unita).toEqual([{id:ACTOR,serial_number:"A1",status:"available"}]);
  });
  it("rientra una sola volta le matricole dello scarico ancora disponibili",async()=>{
    const s=server({staff:logStaff});
    s.rows.orders=[{company_id:COMPANY,id:ENTITY}];
    const r={id:"X:S",stockItemId:REQUEST,orderItemId:ACTOR,protocolVersion:2,verified:true,trackingMode:"serialized",avanzano:2,rientrati:1,serials:[{serial_number:"A1"},{serial_number:"B1"}]};
    s.rows.rientri=[r,{...r,blocked:"storico"},{...r,verified:false}];
    const info=JSON.parse((await s.call("materiali_restituibili_commessa",{commessa_id:ENTITY})).body.result.content[0].text);
    expect(info.materiali).toHaveLength(1);
    const args={commessa_id:ENTITY,candidato_id:r.id,quantita:1,matricole:["A1"],revisione:info.materiali[0].revisione,...scrittura};
    const run=async(a:unknown)=>(await s.call("registra_rientro_commessa",a)).body.result;
    for(const delta of [{matricole:["C"]},{matricole:["A1","A1"],quantita:2},{quantita:2},{quantita:3}]){
      expect((await run({...args,...delta,request_id:webcrypto.randomUUID()})).isError).toBe(true);
    }
    r.rientrati++;
    expect((await run({...args,request_id:webcrypto.randomUUID()})).isError).toBe(true);
    r.rientrati--;
    const ok=await run(args);
    expect(JSON.parse(ok.content[0].text)).toMatchObject({quantita:1,residuo:1});
    expect(await run(args)).toEqual(ok);
    expect(s.calls.filter(c=>c.name==="warehouse_return_material_v2").map(c=>c.args)).toEqual([{p_order_id:ENTITY,p_stock_item_id:REQUEST,p_order_item_id:ACTOR,p_quantity:1,p_serial_numbers:["A1"],p_request_id:REQUEST,p_expected_returned:1}]);
    s.rows.staff_permissions[0].can_edit_warehouse=false;
    expect((await run(args)).isError).toBe(true);
  });
  it("accetta il rientro frazionario sfuso e non restituisce il valore economico",async()=>{
    const s=server({staff:{...logStaff,can_view_costs:false}});
    s.rows.orders=[{company_id:COMPANY,id:ENTITY}];
    s.rows.rientri=[{id:"X:S",stockItemId:REQUEST,protocolVersion:2,verified:true,trackingMode:"fungible",avanzano:1.75,rientrati:0}];
    const info=JSON.parse((await s.call("materiali_restituibili_commessa",{commessa_id:ENTITY})).body.result.content[0].text);
    const args={commessa_id:ENTITY,candidato_id:"X:S",quantita:0.75,matricole:[] as string[],revisione:info.materiali[0].revisione,...scrittura};
    expect((await s.call("registra_rientro_commessa",{...args,matricole:["A1"],request_id:webcrypto.randomUUID()})).body.result.isError).toBe(true);
    const ok=JSON.parse((await s.call("registra_rientro_commessa",args)).body.result.content[0].text);
    expect(ok).toMatchObject({quantita:0.75,matricole:[],residuo:1});
    expect(ok).not.toHaveProperty("valore_stornato");
  });
  it("ferma la riconciliazione se manca la verifica dei costi o delle unità",async()=>{
    const s=server({staff:logStaff});
    s.rows.fatture_ricevute=[{company_id:COMPANY,id:ENTITY,fornitore_id:REQUEST}];
    const base={fattura_id:ENTITY,riga:"1"};
    const leggi=async()=>(await s.call("ricezioni_per_fattura",base)).body.result;
    s.rows.pagine=[{servizio_pronto:false,candidati:[]}];
    expect((await leggi()).isError).toBe(true);
    const c={ricezione_id:ACTOR,compatibile:true,puo_collegare:true,unita_da_verificare:true,residuo_ricezione:2};
    s.rows.pagine=[{servizio_pronto:true,documento_compatibile:true,riga:{numero:"1",prezzo_unitario:120,residuo:3},candidati:[c]}];
    const candidato=JSON.parse((await leggi()).content[0].text).candidati[0];
    expect(candidato.collegabile).toBe(false);
    const args={...base,ricezione_id:ACTOR,quantita:1,stesso_articolo:true,revisione:candidato.revisione,...scrittura};
    expect((await s.call("collega_fattura_ricezione",args)).body.result.isError).toBe(true);
    expect(s.calls.some(c=>c.name==="fattura_collega_ricezione_autonoma")).toBe(false);
  });
  it("riconcilia una quota entro entrambi i residui senza duplicare il carico",async()=>{
    const s=server({staff:logStaff});
    s.rows.fatture_ricevute=[{company_id:COMPANY,id:ENTITY,fornitore_id:REQUEST}];
    const riga={numero:"1",prezzo_unitario:120,residuo:3};
    const c={ricezione_id:ACTOR,compatibile:true,puo_collegare:true,unita_da_verificare:false,residuo_ricezione:2};
    s.rows.pagine=[{servizio_pronto:true,documento_compatibile:true,riga,candidati:[c]}];
    const base={fattura_id:ENTITY,riga:"1",dopo:REQUEST};
    const info=JSON.parse((await s.call("ricezioni_per_fattura",base)).body.result.content[0].text);
    expect(info.candidati[0].massimo).toBe(2);
    const args={...base,ricezione_id:ACTOR,quantita:1.5,stesso_articolo:true,revisione:info.candidati[0].revisione,...scrittura};
    const run=async(a:unknown)=>(await s.call("collega_fattura_ricezione",a)).body.result;
    for(const delta of [{quantita:2.1},{stesso_articolo:false},{ricezione_id:REQUEST},{fattura_id:ACTOR}]){
      expect((await run({...args,...delta,request_id:webcrypto.randomUUID()})).isError).toBe(true);
    }
    riga.prezzo_unitario++;
    expect((await run({...args,request_id:webcrypto.randomUUID()})).isError).toBe(true);
    riga.prezzo_unitario--;
    const ok=await run(args);
    expect(JSON.parse(ok.content[0].text)).toMatchObject({collegamento_id:REQUEST,quantita:1.5});
    expect(await run(args)).toEqual(ok);
    expect(s.calls.filter(c=>c.name==="fattura_collega_ricezione_autonoma")).toHaveLength(1);
    expect(s.calls.some(c=>c.name==="warehouse_receive_oda_autonoma")).toBe(false);
  });
  it("carica solo le matricole reali su riga autonoma non già associata a DDT",async()=>{
    const s=server({staff:logStaff});
    const company_id=COMPANY;
    s.rows.purchase_orders=[{company_id,id:ENTITY,status:"inviato",delivery_warehouse_id:REQUEST,supplier_id:ACTOR}];
    s.rows.purchase_order_items=[{company_id,id:ACTOR,purchase_order_id:ENTITY,stock_item_id:ENTITY,quantity:4,quantity_received:1,unit_of_measure:"pz"}];
    s.rows.warehouses=[{company_id,id:REQUEST,is_active:true}];
    s.rows.warehouse_stock=[{company_id,id:ENTITY,warehouse_id:REQUEST,tracking_mode:"serialized",unita_misura:"pz"}];
    const base={ordine_id:ENTITY,riga_id:ACTOR,data_ricezione:"2025-01-15",matricole:["M1","M2"]};
    const info=JSON.parse((await s.call("anteprima_matricole_oda",base)).body.result.content[0].text);
    expect(info.residuo_dopo).toBe(1);
    const args={...base,revisione:info.revisione,senza_ddt:true,...scrittura};
    const run=async(a:unknown)=>(await s.call("ricevi_matricole_oda",a)).body.result;
    for(const delta of [{senza_ddt:false},{matricole:["M1","M1"]},{matricole:["M1","M3"]},{data_ricezione:"2025-02-31"}]){
      expect((await run({...args,...delta,request_id:webcrypto.randomUUID()})).isError).toBe(true);
    }
    s.rows.ddt_righe=[{company_id,purchase_order_item_id:ACTOR}];
    expect((await run({...args,request_id:webcrypto.randomUUID()})).isError).toBe(true);
    s.rows.ddt_righe=[];
    const ok=await run(args);
    expect(JSON.parse(ok.content[0].text)).toMatchObject({quantita:2});
    expect(await run(args)).toEqual(ok);
    expect(s.calls.filter(c=>c.name==="warehouse_receive_oda_autonoma").map(c=>c.args.p_scans)).toEqual([[{oda_item_id:ACTOR,stock_item_id:ENTITY,quantity:2,expected_received:1,serial_numbers:base.matricole}]]);
  });
  it("distingue il residuo da ricevere dai resi sulla stessa riga e su altre bolle",async()=>{
    const s=server({staff:logStaff}),company_id=COMPANY;
    s.rows.ddt_ricezione=[{id:ENTITY,company_id,supplier_id:ACTOR}];
    s.rows.ddt_righe=[{id:ACTOR,company_id,ddt_ricezione_id:ENTITY,quantita:10,unita_misura:"pz"}];
    const ingresso={id:REQUEST,company_id,ddt_id:ENTITY,riga_id:ACTOR,tipo:"ingresso",destinazione:"magazzino",stock_item_id:ENTITY,warehouse_id:ACTOR,order_id:null as null,quantita:6,unita_misura:"pz"};
    const reso={...ingresso,id:ACTOR,tipo:"reso",consegna_origine_id:REQUEST,quantita:2};
    s.rows.ddt_consegne=[ingresso,reso,{...reso,id:ENTITY,ddt_id:ACTOR,quantita:1}];
    s.rows.quoteDocumento=[{riga_id:ACTOR,quantita:3}];
    s.rows.warehouse_stock=[{company_id,id:ENTITY,name:"Vite",warehouse_id:ACTOR,unita_misura:"pz",tracking_mode:"fungible",quantity:20}];
    const b=JSON.parse((await s.call("verifica_righe_ddt",{ddt_id:ENTITY})).body.result.content[0].text);
    expect(b.righe[0]).toMatchObject({residuo_ddt:1,ingressi_magazzino:[{ingresso_id:REQUEST}]});
    const base={ddt_id:ENTITY,riga_id:ACTOR,ingresso_id:REQUEST,quantita:3};
    const ante=async(q:number)=>(await s.call("anteprima_reso_fornitore",{...base,quantita:q})).body.result;
    expect((await ante(4)).isError).toBe(true);
    const info=JSON.parse((await ante(3)).content[0].text);
    expect(info).toMatchObject({residuo_ddt:1,ancora_restituibile_prima:3});
    const args={...base,...scrittura,revisione:info.revisione};
    const run=async(a:unknown)=>(await s.call("conferma_reso_fornitore",a)).body.result;
    s.rows.quoteDocumento[0].quantita=4;
    expect((await run({...args,request_id:webcrypto.randomUUID()})).isError).toBe(true);
    s.rows.quoteDocumento[0].quantita=3;
    const ok=await run(args);
    expect(JSON.parse(ok.content[0].text).registrato).toBe(true);
    expect(await run(args)).toEqual(ok);
    expect(s.calls.filter(c=>c.name==="ddt_conferma_consegna").map(c=>c.args.p_righe)).toMatchObject([[{tipo:"reso",residuo_atteso:1,quantita:3,consegna_origine_id:REQUEST}]]);
  });
  it("disambigua numeri fattura e rispetta la numerazione delle linee XML",async()=>{
    const s=server({staff:logStaff}),company_id=COMPANY;
    const f={id:ENTITY,company_id,numero_fattura:"FA1",righe:[{numero_linea:8,descrizione:"A"},{descrizione:"B"}]};
    s.rows.fatture_ricevute=[f,{...f,id:REQUEST},{...f,id:ACTOR,company_id:ACTOR}];
    const leggi=async(args:object)=>JSON.parse((await s.call("righe_fattura_fornitore",{numero:"FA1",...args})).body.result.content[0].text);
    expect((await leggi({})).fatture).toHaveLength(2);
    expect(s.calls.some(c=>c.name==="fattura_ddt_riepilogo")).toBe(false);
    const info=await leggi({fattura_id:ENTITY});
    expect(info.righe).toEqual([{riga:"8",descrizione:"A"},{riga:"2",descrizione:"B"}]);
    expect(info.ripartizione_ddt).toEqual({manuale:true});
  });
  it("isola i calendari di cantiere, conserva le bozze e omette i dati degli addetti",async()=>{
    const perm={can_view_calendar:true,can_view_orders:true,can_view_all_team_calendar:true};
    const s=server({staff:{...perm,only_assigned:true}});
    const io="calendario_cantieri_personale",team="calendario_cantieri_squadra";
    expect(await elenco(s)).toContain(io);
    expect(await elenco(s)).not.toContain(team);
    expect(await elenco(server({staff:{...perm,can_view_all_team_calendar:false}}))).not.toContain(team);
    const date={dal:"2026-12-01",al:"2026-12-31"};
    s.rows.programmazione=[{giorno:date.dal,stato:"bozza",numeroPersone:2,interventi:[{id:ACTOR,titolo:"Posa",persone:["privato"],indirizzo:"privato"}]}];
    expect((await s.call(team,date)).body.result.isError).toBe(true);
    expect((await s.call(io,{...date,al:"2027-01-01"})).body.result.isError).toBe(true);
    const result=(await s.call(io,date)).body.result.content[0].text;
    expect(result).not.toContain("privato");
    expect(JSON.parse(result).giornate[0]).toMatchObject({stato:"bozza",numero_persone:2});
    expect(s.calls.filter(c=>c.name==="programmazione_calendario").map(c=>c.args)).toEqual([{p_company_id:COMPANY,p_personale:true,p_dal:date.dal,p_al:date.al,"x-azienda-scheda":COMPANY}]);
    const full=server({staff:perm});
    await full.call(team,date);
    expect(full.calls.find(c=>c.name==="programmazione_calendario")?.args.p_personale).toBe(false);
  });
  it.each(["errore","nota_credito"])("rettifica una sola volta la quota verificata per %s",async causale=>{
    const s=server({staff:logStaff});
    s.rows.fatture_ricevute=[{company_id:COMPANY,id:ENTITY,fornitore_id:REQUEST}];
    const quota={quota_id:REQUEST,quantita:5,residuo:3,prezzo_unitario:100};
    const c={ricezione_id:ACTOR,compatibile:true,puo_collegare:true,unita_da_verificare:false,residuo_ricezione:3,quote:[quota]};
    s.rows.pagine=[{servizio_pronto:true,documento_compatibile:true,riga:{numero:"1",prezzo_unitario:100,residuo:3},candidati:[c]}];
    s.rows.note=[{nota_id:COMPANY,riga:"8",residuo:1}];
    const base={fattura_id:ENTITY,riga:"1"};
    const leggi=async(n:string,a:object)=>JSON.parse((await s.call(n,a)).body.result.content[0].text);
    const candidato=(await leggi("ricezioni_per_fattura",base)).candidati[0];
    expect(candidato.collegabile).toBe(false);
    expect(candidato.quote).toEqual([quota]);
    const q={...base,ricezione_id:ACTOR,quota_id:REQUEST};
    const nota=(await leggi("note_credito_per_ricezione",q)).note[0];
    const conNota=causale==="nota_credito";
    const args={...q,causale,quantita:1,motivo:"Rettifica confermata",...scrittura,...(conNota?{nota_id:COMPANY,nota_riga:"8",stesso_articolo:true,revisione:nota.revisione}:{revisione:candidato.revisione})};
    const run=async(a:object)=>(await s.call("rettifica_quota_ricezione",a)).body.result;
    for(const delta of [{quantita:conNota?2:4},{quota_id:ACTOR},conNota?{stesso_articolo:false}:{nota_id:COMPANY}]){
      expect((await run({...args,...delta,request_id:webcrypto.randomUUID()})).isError).toBe(true);
    }
    quota.residuo=2;
    expect((await run({...args,request_id:webcrypto.randomUUID()})).isError).toBe(true);
    quota.residuo=3;
    const ok=await run(args);
    expect(JSON.parse(ok.content[0].text)).toMatchObject({rettifica_id:REQUEST,quantita:1});
    expect(await run(args)).toEqual(ok);
    expect(s.calls.filter(c=>c.name==="fattura_rettifica_ricezione_autonoma").map(c=>c.args)).toMatchObject([{p_conferma_identita:conNota,p_nota:conNota?COMPANY:null}]);
  });
  it("documenta una ricezione già caricata solo entro i residui confermati",async()=>{
    const s=server({staff:accessoAcquisti});
    s.rows.purchase_orders=[{id:ENTITY,company_id:COMPANY,supplier_id:ACTOR}];
    const c={ddt_id:ACTOR,riga_id:REQUEST,ricezione_id:ENTITY,compatibile:true,unita_da_verificare:false,esclusa:false,residuo_ddt:2,residuo_ricezione:3};
    s.rows.tardivi=[c];
    const base={ordine_id:ENTITY};
    const leggi=async()=>JSON.parse((await s.call("ddt_per_ricezioni_oda",base)).body.result.content[0].text).candidati[0];
    const scelta=await leggi();
    const args={...base,ddt_id:ACTOR,riga_id:REQUEST,ricezione_id:ENTITY,stessa_merce:true,quantita:2,revisione:scelta.revisione,...scrittura};
    const run=async(a:object)=>(await s.call("collega_ddt_ricezione",a)).body.result;
    for(const delta of [{quantita:3},{stessa_merce:false},{ddt_id:REQUEST},{dopo_riga:ENTITY}]){
      expect((await run({...args,...delta,request_id:webcrypto.randomUUID()})).isError).toBe(true);
    }
    c.esclusa=true;
    expect((await leggi()).collegabile).toBe(false);
    c.esclusa=false;
    c.residuo_ricezione=2;
    expect((await run({...args,request_id:webcrypto.randomUUID()})).isError).toBe(true);
    c.residuo_ricezione=3;
    const ok=await run(args);
    expect(JSON.parse(ok.content[0].text).nuovo_carico).toBe(false);
    expect(await run(args)).toEqual(ok);
    expect(s.calls.filter(c=>c.name==="ricezione_autonoma_collega_ddt").map(c=>c.args)).toMatchObject([{p_quantita:2,p_residuo_ddt:2,p_residuo_ricezione:3}]);
    expect(s.calls.some(c=>c.name==="ddt_conferma_consegna")).toBe(false);
  });
  it("ricostruisce i soli riferimenti aziendali consentiti della matricola",async()=>{
    const s=server({staff:accessoAcquisti});
    s.rows.stock_units=[{company_id:COMPANY,id:ACTOR,serial_number:"P1",purchase_ddt_ricezione_id:ENTITY,lotto_id:REQUEST,reserved_order_id:ENTITY,delivered_to_order_id:REQUEST,purchase_price:123}];
    s.rows.ddt_ricezione=[{company_id:COMPANY,id:ENTITY,numero_ddt:"B1",note:"privato"}];
    s.rows.stock_lotti=[{company_id:COMPANY,id:REQUEST,codice_lotto:"L1"}];
    s.rows.orders=[{company_id:COMPANY,id:ENTITY,order_code:"O1"},{company_id:ACTOR,id:REQUEST,order_code:"privato"}];
    const info=JSON.parse((await s.call("traccia_matricola",{unita_id:ACTOR})).body.result.content[0].text);
    expect(info).toMatchObject({matricola:"P1",ddt:{numero:"B1"},lotto:{codice:"L1"},prenotata:{codice:"O1"},consegnata:null});
    expect(JSON.stringify(info)).not.toContain("privato");
    expect(info).not.toHaveProperty("purchase_price");
    s.rows.staff_permissions[0].can_view_orders=false;
    expect(await elenco(s)).not.toContain("traccia_matricola");
    expect(await elenco(s)).toContain("cerca_matricola");
  });
  it("filtra lotti e matricole per impresa, senza esporre costi o note",async()=>{
    const s=server({staff:{can_view_warehouse:true}});
    const a={company_id:COMPANY,id:ACTOR,codice_lotto:"L01",quantita:5,note:"privato"};
    s.rows.stock_lotti=[a,{...a,id:REQUEST,company_id:ENTITY}];
    const u={company_id:COMPANY,id:ENTITY,lotto_id:ACTOR,serial_number:"P1",status:"available",purchase_price:222};
    s.rows.stock_units=[u,{...u,id:REQUEST,company_id:ACTOR}];
    const list=JSON.parse((await s.call("lotti_magazzino",{codice_lotto:"L01"})).body.result.content[0].text);
    expect(list.lotti).toEqual([{codice_lotto:"L01",lotto_id:ACTOR,quantita_dichiarata:5}]);
    const info=JSON.parse((await s.call("matricole_lotto",{lotto_id:ACTOR})).body.result.content[0].text);
    expect(info.matricole).toEqual([{id:ENTITY,serial_number:"P1",status:"available"}]);
    expect((await s.call("matricole_lotto",{lotto_id:REQUEST})).body.result.isError).toBe(true);
    expect(await elenco(s)).not.toContain("crea_lotto_matricole");
  });
  it.each([
    ["ricevi_matricole_ddt","ricevi_ddt",{ddt_id:ACTOR,riga_id:ENTITY,data_ricezione:"2026-01-02"}],
    ["crea_lotto_matricole","crea_lotto",{articolo_id:ACTOR,codice_lotto:"L01"}],
    ["assegna_matricole_lotto","assegna_lotto",{articolo_id:ACTOR,lotto_id:ENTITY}]
  ] as const)("verifica revisione, permessi e replay per %s",async(nome,azione,campi)=>{
    const s=server({staff:accessoAcquisti});
    const base={...campi,matricole:["P1","P2"]};
    const ante=JSON.parse((await s.call("anteprima_"+nome,base)).body.result.content[0].text);
    expect(ante.quantita).toBe(2);
    const args={...base,...scrittura,revisione:ante.revisione};
    const run=async(a:object)=>(await s.call(nome,a)).body.result;
    for(const matricole of [["P1","P1"],["P1","P3"]]){
      expect((await run({...args,matricole,request_id:webcrypto.randomUUID()})).isError).toBe(true);
    }
    s.rows.versioni=["v2"];
    expect((await run({...args,request_id:webcrypto.randomUUID()})).isError).toBe(true);
    s.rows.versioni=["v1"];
    const ok=await run(args);
    expect(JSON.parse(ok.content[0].text).quantita).toBe(2);
    expect(await run(args)).toEqual(ok);
    const writes=s.calls.filter(c=>c.name==="magazzino_matricole_documento"&&c.args.p_request);
    expect(writes.map(c=>c.args)).toEqual([{p_company:COMPANY,p_azione:azione,p_dati:base,p_request:REQUEST,p_versione:"v1"}]);
    s.rows.staff_permissions[0].can_edit_warehouse=false;
    expect((await run(args)).isError).toBe(true);
  });
  const permessiTurni={can_view_calendar:true,can_view_all_team_calendar:true,can_view_operai:true,can_view_orders:true,can_edit_orders:true};
  function turniServer(){
    const s=server({staff:permessiTurni});
    s.rows.orders=[{company_id:COMPANY,id:ENTITY,order_code:"O1"}];
    s.rows.hr_profili=[{company_id:COMPANY,id:ACTOR,nome:"Ada",cognome:"Prova",attivo:true,email:"privato"}];
    s.rows.turni=[{esiste:true,stato:"bozza",letturaVerificata:true,versione:1,completa:true,interventi:[{id:REQUEST,orderId:ENTITY,tipo:"commessa",titolo:"Posa",inizio:"09:00",fine:"10:00",persone:[ACTOR],note:"privato",mezzi:[],esterni:[]}]}];
    return s;
  }
  it("crea una bozza con gli addetti selezionati senza pubblicazione automatica",async()=>{
    const s=turniServer();
    s.rows.turni=[{esiste:false,stato:"bozza",versione:0,completa:true,interventi:[]}];
    const base={giorno:"2098-01-03",inizio:"08:00",fine:"12:00",commessa_id:ENTITY,aggiungi:[ACTOR],capo_id:ACTOR};
    const ante=JSON.parse((await s.call("anteprima_turno_cantiere",base)).body.result.content[0].text);
    expect(ante.dopo.addetti).toEqual([{profilo_id:ACTOR,nome:"Ada Prova",responsabile:true}]);
    const args={...base,...scrittura,revisione:ante.revisione};
    const ok=(await s.call("salva_turno_cantiere",args)).body.result;
    expect(JSON.parse(ok.content[0].text)).toMatchObject({pubblicata:false,versione:1,intervento_id:ante.dopo.intervento_id});
    expect((await s.call("salva_turno_cantiere",args)).body.result).toEqual(ok);
    expect(s.calls.filter(c=>c.name==="programmazione_salva_giorni")).toHaveLength(1);
    expect(s.calls.some(c=>c.name==="programmazione_pubblica_operativa")).toBe(false);
  });
  it("preserva la giornata e blocca modifiche concorrenti, assenze e sovrapposizioni",async()=>{
    const s=turniServer();
    const base={giorno:"2098-01-04",inizio:"08:00",fine:"12:00",commessa_id:ENTITY,intervento_id:REQUEST};
    const altra={...s.rows.turni[0].interventi[0],id:ACTOR,orderId:COMPANY,inizio:"13:00",fine:"14:00"};
    s.rows.turni[0].interventi.push(altra);
    const ante=JSON.parse((await s.call("anteprima_turno_cantiere",base)).body.result.content[0].text);
    expect(JSON.stringify(ante)).not.toContain("privato");
    const run=async()=>(await s.call("salva_turno_cantiere",{...base,...scrittura,revisione:ante.revisione,request_id:webcrypto.randomUUID()})).body.result;
    s.rows.turni[0].versione++;
    expect((await run()).isError).toBe(true);
    s.rows.turni[0].versione--;
    s.rows.problemi=[{tipo:"sovrapposizione",bloccante:true},{tipo:"assenza",bloccante:true}];
    expect((await run()).isError).toBe(true);
    s.rows.problemi=[];
    expect(JSON.parse((await run()).content[0].text).versione).toBe(2);
    expect(s.calls.filter(c=>c.name==="programmazione_salva_giorni").map(c=>c.args.p_giornate[0].interventi)).toEqual([[{...s.rows.turni[0].interventi[0],inizio:"08:00",fine:"12:00",momento:null,capoId:null},altra]]);
  });
  it("pubblica solo con invii, avvisi espliciti e versione verificata",async()=>{
    const s=turniServer(),nome="pubblica_programma_cantieri";
    expect(await elenco(s)).not.toContain(nome);
    s.rows.mcp_oauth_grants[0].invii=true;
    const giorno="2098-01-05";
    const ante=JSON.parse((await s.call("anteprima_pubblicazione_cantieri",{giorno})).body.result.content[0].text);
    expect(JSON.stringify(ante)).not.toContain("privato");
    const args={giorno,revisione:ante.revisione,autorizza_avvisi:true,...scrittura};
    expect((await s.call(nome,{...args,autorizza_avvisi:false,request_id:webcrypto.randomUUID()})).body.result.isError).toBe(true);
    const ok=(await s.call(nome,args)).body.result;
    expect(JSON.parse(ok.content[0].text)).toMatchObject({pubblicata:true,avvisati:1});
    expect((await s.call(nome,args)).body.result).toEqual(ok);
    expect(s.calls.filter(c=>c.name==="programmazione_pubblica_operativa")).toHaveLength(1);
    for(const k of ["can_view_calendar","can_edit_orders","can_view_all_team_calendar","can_view_operai","can_view_orders"]){
      s.rows.staff_permissions[0][k]=false;
      expect((await s.call(nome,args)).body.result.isError).toBe(true);
      s.rows.staff_permissions[0][k]=true;
    }
  });
  const dirittiRap={...accessoAcquisti,can_view_giornale_lavori:true,can_edit_giornale_lavori:true};
  const idsRap={commessa_id:ENTITY,rapportino_id:ACTOR};
  function cantiereQA(){
    const s=server({staff:dirittiRap});
    s.rows.campo_rapportini=[{id:ACTOR,company_id:COMPANY,order_id:ENTITY,updated_at:"v1",ore_lavorate:6,stato:"inviato",presenze:[]}];
    s.rows.rapportino_voci_libere=[{id:REQUEST,company_id:COMPANY,order_id:ENTITY,rapportino_id:ACTOR,quantita:1,updated_at:"r1"}];
    s.rows.computo_uploads=[{company_id:COMPANY,order_id:ENTITY,id:ACTOR,stato:"contrattuale",updated_at:"c1"}];
    return s;
  }
  it("limita lo storico e separa accesso alle ore e ai costi",async()=>{
    const s=cantiereQA();
    s.rows.rapportino_modifiche=[{company_id:COMPANY,order_id:ENTITY,rapportino_id:ACTOR,prima:{ore_lavorate:4,gps:"segreto"},dopo:{ore_lavorate:6}}];
    s.rows.staff_permissions[0].can_view_costs=false;
    const nomi=await elenco(s);
    expect(nomi).toContain("rettifica_rapportino");
    for(const n of ["rettifica_voce_rapportino","voci_rapportino","computi_commessa","crea_variante_computo"])expect(nomi).not.toContain(n);
    const storico=(await s.call("storico_rapportino",idsRap)).body.result.content[0].text;
    expect(storico).not.toContain("segreto");
    expect(JSON.parse(storico).righe[0].campi).toEqual(["ore_lavorate"]);
    s.rows.staff_permissions[0].can_view_giornale_lavori=false;
    expect((await elenco(s))).not.toContain("rettifica_rapportino");
  });
  it.each([false,true])("vincola motivo, versione, permessi e replay della rettifica, voce=%s",async voce=>{
    const s=cantiereQA();
    const nome=voce?"rettifica_voce_rapportino":"rettifica_rapportino";
    const dati=voce?{quantita:3}:{ore_lavorate:8};
    const a={...idsRap,motivo:"Verifica in cantiere",...dati,...(voce?{voce_id:REQUEST}:{})};
    const piano=JSON.parse((await s.call("anteprima_"+nome,a)).body.result.content[0].text);
    expect(piano.dopo).toEqual(dati);
    const conferma={...a,...scrittura,revisione:piano.revisione};
    const prova=async(delta={})=>(await s.call(nome,{...conferma,request_id:webcrypto.randomUUID(),...delta})).body.result;
    expect((await prova({motivo:"Altro"})).isError).toBe(true);
    const r=voce?s.rows.rapportino_voci_libere[0]:s.rows.campo_rapportini[0];
    const prima=r.updated_at;
    r.updated_at="nuova";
    expect((await prova()).isError).toBe(true);
    r.updated_at=prima;
    if(voce)r.viaggio={km:1};else r.presenze=[{}];
    expect((await prova()).isError).toBe(true);
    if(voce)r.viaggio=null;else r.presenze=[];
    const ok=(await s.call(nome,conferma)).body.result;
    expect(JSON.parse(ok.content[0].text).rettificato).toBe(true);
    expect((await s.call(nome,conferma)).body.result).toEqual(ok);
    s.rows.staff_permissions[0].can_edit_orders=false;
    expect((await prova()).isError).toBe(true);
    const calls=s.calls.filter(c=>c.name===(voce?"rapportino_voce_correggi":"rapportino_correggi"));
    expect(calls).toHaveLength(1);
    expect(calls[0].args).toMatchObject({p_campi:dati,p_updated_at:prima});
  });
  it("distingue inserimento e modifica e verifica i dati anche con lo stesso identificativo di versione",async()=>{
    const s=cantiereQA();
    const a={commessa_id:ENTITY,computo_id:ACTOR,operazione:"aggiungi",descrizione:"Tubo",unita:"m",quantita:3,prezzo:4,motivo:"Integrazione"};
    const leggi=async(delta={})=>(await s.call("anteprima_voce_computo",{...a,...delta})).body.result;
    expect((await leggi({voce_id:ENTITY})).isError).toBe(true);
    expect((await leggi({operazione:"modifica"})).isError).toBe(true);
    const p=JSON.parse((await leggi()).content[0].text);
    expect(p.versione).toBeUndefined();
    const salva=async(delta={})=>(await s.call("salva_voce_computo",{...a,...scrittura,revisione:p.revisione,...delta})).body.result;
    expect((await salva({quantita:5,request_id:ENTITY})).isError).toBe(true);
    const ok=await salva();
    expect(JSON.parse(ok.content[0].text)).toMatchObject({salvata:true,voce_id:REQUEST});
    expect(await salva()).toEqual(ok);
    expect(s.calls.filter(c=>c.name==="mcp_voce_computo"&&c.args.p_versione)).toHaveLength(1);
  });
  it("crea una sola variante da un contrattuale della commessa selezionata",async()=>{
    const s=cantiereQA();
    const a={commessa_id:ENTITY,computo_id:ACTOR,titolo:"Variante terrazza",motivo:"Nuovi materiali"};
    const leggi=async(delta={})=>(await s.call("anteprima_variante_computo",{...a,...delta})).body.result;
    expect((await leggi({commessa_id:REQUEST})).isError).toBe(true);
    const p=JSON.parse((await leggi()).content[0].text);
    const conferma={...a,...scrittura,revisione:p.revisione};
    const crea=async(delta={})=>(await s.call("crea_variante_computo",{...conferma,...delta})).body.result;
    expect((await crea({titolo:"Diverso",request_id:ENTITY})).isError).toBe(true);
    const ok=await crea();
    expect(JSON.parse(ok.content[0].text)).toMatchObject({stato:"bozza",computo_id:REQUEST});
    expect(await crea()).toEqual(ok);
    s.rows.computo_uploads.push({...s.rows.computo_uploads[0],id:REQUEST,stato:"bozza",variante_di:ACTOR});
    expect((await leggi()).isError).toBe(true);
    expect(s.calls.filter(c=>c.name==="computo_crea_variante")).toHaveLength(1);
  });
  it("sottrae le coperture e salva una sola bozza per il fornitore verificato",async()=>{
    const s=server({staff:accessoAcquisti});
    s.rows.validati=[{id:ACTOR,company_id:COMPANY,order_id:ENTITY}];
    s.rows.order_items=[{id:ACTOR,"orders.company_id":COMPANY,order_id:ENTITY,name:"Canalina",supplier_id:REQUEST,quantity:12,purchase_price:4,vat_rate:22,unita_misura:"m",stock_item_id:ENTITY,warehouse_supply_quantity:2}];
    s.rows.suppliers=[{id:REQUEST,company_id:COMPANY,name:"Fornitore"}];
    s.rows.purchase_order_items=["bozza","inviato","annullato"].map(status=>({company_id:COMPANY,"purchase_orders.company_id":COMPANY,order_item_id:ACTOR,quantity:3,quantity_received:status==="inviato"?1:0,unit_of_measure:"m",purchase_orders:{status,id:status}}));
    const leggi=async()=>JSON.parse((await s.call("fabbisogno_acquisti_commessa",{commessa_id:ENTITY})).body.result.content[0].text);
    const piano=await leggi();
    expect(piano.materiali[0]).toMatchObject({residuo:4,da_scorta:2,in_bozza:3,emessi:3,ricevuti:1,ordinabile:true});
    const r={materiale_id:ACTOR,quantita:2.5};
    const args={commessa_id:ENTITY,fornitore_id:REQUEST,revisione:piano.revisione,righe:[r],...scrittura};
    const crea=async(a:unknown)=>(await s.call("crea_bozza_ordine_materiali",a)).body.result;
    for(const delta of [{fornitore_id:ACTOR},{righe:[r,r]},{righe:[{...r,quantita:5}]}]){
      expect((await crea({...args,...delta,request_id:webcrypto.randomUUID()})).isError).toBe(true);
    }
    s.rows.order_items[0].purchase_price=5;
    expect((await crea({...args,request_id:ENTITY})).isError).toBe(true);
    s.rows.order_items[0].purchase_price=4;
    const esito=await crea(args);
    expect(JSON.parse(esito.content[0].text)).toMatchObject({ordine_id:REQUEST,inviato:false,stato:"bozza"});
    expect(await crea(args)).toEqual(esito);
    const ordini=s.calls.filter(c=>c.name==="crea_oda_materiali_atomica");
    expect(ordini).toHaveLength(1);
    expect(ordini[0].args.p_righe).toMatchObject([{quantity:2.5,unit_price:4,order_item_id:ACTOR}]);
    s.rows.purchase_orders=[{order_id:ENTITY,company_id:COMPANY,supplier_id:REQUEST,status:"bozza",purchase_order_items:[]}];
    expect((await leggi()).materiali[0].ordinabile).toBe(false);
    s.rows.staff_permissions[0].can_view_costs=false;
    expect((await crea(args)).isError).toBe(true);
  });
  function arrivoProva(){
    const s=server({staff:accessoAcquisti});
    s.rows.ddt_ricezione=[{id:ENTITY,company_id:COMPANY,numero_ddt:"B1",destinazione:"magazzino",warehouse_id:ACTOR,purchase_order_id:REQUEST,supplier_id:ACTOR,stato:"atteso"}];
    s.rows.ddt_righe=[{id:ACTOR,ddt_ricezione_id:ENTITY,company_id:COMPANY,quantita:8,unita_misura:"pz",purchase_order_item_id:REQUEST}];
    s.rows.purchase_orders=[{id:REQUEST,company_id:COMPANY,supplier_id:ACTOR,delivery_warehouse_id:ACTOR,status:"parziale"}];
    s.rows.purchase_order_items=[{id:REQUEST,purchase_order_id:REQUEST,company_id:COMPANY,sku:"ART",quantity:10,quantity_received:3,unit_of_measure:"pz"}];
    s.rows.warehouses=[{id:ACTOR,company_id:COMPANY,is_active:true,name:"Nord"}];
    s.rows.warehouse_stock=[{id:REQUEST,company_id:COMPANY,warehouse_id:ACTOR,internal_code:"ART",tracking_mode:"fungible",unita_misura:"pz",name:"Prodotto"}];
    s.rows.ddt_consegne=[{company_id:COMPANY,ddt_id:ENTITY,riga_id:ACTOR,tipo:"ingresso",quantita:3,stock_item_id:REQUEST,warehouse_id:ACTOR,unita_misura:"pz",purchase_order_item_id:REQUEST}];
    return s;
  }
  it("riceve soltanto il parziale confermato, verifica residui e revoca e non crea nuovi articoli",async()=>{
    const s=arrivoProva();
    const dati={ddt_id:ENTITY,riga_id:ACTOR,quantita:2};
    const info=JSON.parse((await s.call("anteprima_ingresso_ddt",dati)).body.result.content[0].text);
    expect(info).toMatchObject({residuo_ddt_prima:5,residuo_ordine_prima:7,articolo_id:REQUEST});
    const args={...dati,...scrittura,revisione:info.revisione};
    const registra=async(a:unknown)=>(await s.call("conferma_ingresso_ddt",a)).body.result;
    await registra({...args,confirmed:false,request_id:webcrypto.randomUUID()});
    s.rows.ddt_consegne[0].quantita=4;
    expect((await registra({...args,request_id:ACTOR})).isError).toBe(true);
    s.rows.ddt_consegne[0].quantita=3;
    expect((await registra({...args,quantita:1,request_id:ENTITY})).isError).toBe(true);
    const risultato=await registra(args);
    expect(JSON.parse(risultato.content[0].text)).toMatchObject({registrata:true,operazione_id:REQUEST});
    expect(await registra(args)).toEqual(risultato);
    const rpc=s.calls.filter(c=>c.name==="ddt_conferma_consegna");
    expect(rpc).toHaveLength(1);
    expect(rpc[0].args).toMatchObject({p_id:REQUEST,p_ddt:ENTITY,p_righe:[{residuo_atteso:5,quantita:2,crea_articolo:false,accetta_eccedenza:false,stock_item_id:REQUEST}]});
    s.rows.staff_permissions[0].can_edit_warehouse=false;
    expect((await registra(args)).isError).toBe(true);
  });
  it("rifiuta eccedenze, anomalie, destinazioni non supportate, articoli di altri magazzini e utenti limitati",async()=>{
    for(const caso of ["eccedenza","danno","destinazione","matricola","unita","azienda","reso","magazzino"]){
      const s=arrivoProva();
      if(caso==="danno")s.rows.ddt_ricezione[0].has_damages=true;
      if(caso==="destinazione")s.rows.ddt_ricezione[0].destinazione="cantiere";
      if(caso==="matricola")s.rows.warehouse_stock[0].tracking_mode="serialized";
      if(caso==="unita")s.rows.warehouse_stock[0].unita_misura="kg";
      if(caso==="azienda")s.rows.purchase_order_items[0].company_id=ACTOR;
      if(caso==="reso")s.rows.ddt_consegne[0].tipo="reso";
      if(caso==="magazzino")s.rows.warehouse_stock[0].warehouse_id=COMPANY;
      const r=await s.call("anteprima_ingresso_ddt",{ddt_id:ENTITY,riga_id:ACTOR,quantita:caso==="eccedenza"?6:2});
      expect(r.body.result.isError).toBe(true);
    }
    for(const extra of [{only_my_warehouse:true},{only_assigned:true}]){
      const tools=await elenco(server({staff:{...accessoAcquisti,...extra}}));
      for(const nome of ["fabbisogno_acquisti_commessa","crea_bozza_ordine_materiali","anteprima_ingresso_ddt","conferma_ingresso_ddt"])expect(tools).not.toContain(nome);
    }
    const proponi=await elenco(server({staff:accessoAcquisti,livello:"proponi"}));
    expect(proponi).not.toContain("conferma_ingresso_ddt");
    expect(proponi).not.toContain("crea_bozza_ordine_materiali");
  });
  it("verifica residui, versioni e duplicati prima della registrazione",async()=>{
    const staff={can_view_orders:true,can_edit_orders:true,can_view_warehouse:true};
    const s=server({staff});
    s.rows.purchase_orders=[{id:ENTITY,company_id:COMPANY}];
    s.rows.purchase_order_items=[{id:ACTOR,purchase_order_id:ENTITY,company_id:COMPANY,quantity:8,quantity_received:3},
      {id:REQUEST,purchase_order_id:ENTITY,company_id:ACTOR,quantity:100,quantity_received:0}];
    const res=await s.call("dettaglio_ordine_acquisto",{ordine_id:ENTITY});
    expect(JSON.parse(res.body.result.content[0].text).righe).toMatchObject([{residuo:5}]);
    const r={riga_id:ACTOR,versione,quantita:3};
    const dati={ordine_id:ENTITY,versione,numero:"D1",data_prevista:"2026-12-16",righe:[r],...scrittura};
    expect((await s.call("registra_preavviso_ddt",{...dati,righe:[r,r]})).body.result.isError).toBe(true);
    expect((await s.call("registra_preavviso_ddt",{...dati,request_id:ACTOR})).body.result.isError).not.toBe(true);
    expect(s.calls.filter(c=>c.name==="mcp_preavviso_ddt")).toHaveLength(1);
    expect(await elenco(server({staff,livello:"proponi"}))).not.toContain("registra_preavviso_ddt");
    expect(await elenco(server({staff:{...staff,only_my_warehouse:true}}))).not.toContain("dettaglio_ordine_acquisto");
    expect(await elenco(server({staff:{...staff,can_view_orders:false}}))).not.toContain("registra_preavviso_ddt");
    expect(await elenco(server())).not.toContain("registra_preavviso_ddt");
  });
  it("limita l'apertura della pratica ai lotti della gara pilota",async()=>{
    const s=server({staff:{}});
    expect(await elenco(s)).not.toContain("fascicolo_gara");
    const cid="d2000000-0000-4000-a000-000000000002";
    s.rows.mcp_oauth_grants[0].company_id=cid;
    s.rows.staff_permissions[0].company_id=cid;
    s.rows.profiles=[{id:ACTOR,company_id:cid}];
    s.rows.gare_tenders=[{id:ENTITY,company_id:cid,kind:"gara_aperta"}];
    s.rows.gare_lots=[{id:ACTOR,tender_id:ENTITY,company_id:cid}];
    expect(await elenco(s)).toContain("fascicolo_gara");
    const dati={gara_id:ENTITY,lotti:[ACTOR],responsabile:"Demo",motivo:"Analisi",...scrittura};
    expect((await s.call("apri_pratica_gara",{...dati,lotti:[REQUEST]})).body.result.isError).toBe(true);
    expect((await s.call("apri_pratica_gara",{...dati,request_id:ACTOR})).body.result.isError).not.toBe(true);
    expect(s.calls.filter(c=>c.name==="gare_start_participation")).toHaveLength(1);
    s.rows.gare_participations=[{id:REQUEST,company_id:cid,tender_id:ENTITY}];
    const res=await s.call("fascicolo_gara",{gara_id:ENTITY});
    expect(JSON.parse(res.body.result.content[0].text).blocchi).toEqual(["Firma"]);
  });
  const social=()=>{
    const s=server({staff:{can_view_marketing:true,can_view_marketing_dashboard:true,can_edit_marketing:true}});
    s.rows.adminAzienda=[{id:ACTOR}];
    s.rows.social_posts=[{company_id:COMPANY,id:ENTITY,text:"Demo",platforms:["facebook"],updated_at:versione,status:"review",publish_attempts:0,content_type:"post"}];
    s.rows.social_accounts=[{company_id:COMPANY,platform_id:"facebook",page_id:"123",is_active:true}];
    return s;
  };
  it("mostra solo la presenza dei media del post senza trasmettere URL o file",async()=>{
    const s=social();
    Object.assign(s.rows.social_posts[0],{image_url:"https://media.example.test/privato",media:["foto-privata"],media_item_id:"id-privato"});
    const result=(await s.call("anteprima_post_social",{post_id:ENTITY})).body.result;
    expect(JSON.parse(result.content[0].text).allegati).toBe(true);
    expect(JSON.stringify(result)).not.toMatch(/media\.example|foto-privata|id-privato/);
  });
  const programma={post_id:ENTITY,versione,pagina_id:"123",quando:"2099-12-31T12:00:00+01:00",...scrittura};
  it("richiede invii abilitati, conferma e approvazione social",async()=>{
    const s=social();
    expect(await elenco(s)).not.toContain("programma_post_social");
    s.rows.mcp_oauth_grants[0].invii=true;
    s.rows.adminAzienda=[];
    expect(await elenco(s)).not.toContain("programma_post_social");
    s.rows.adminAzienda=[{id:ACTOR}];
    expect(await elenco(s)).toContain("programma_post_social");
    expect((await s.call("programma_post_social",{...programma,confirmed:false})).body.result.isError).toBe(true);
    expect((await s.call("programma_post_social",programma)).body.result.isError).toBe(true);
    expect(s.rows.social_posts[0].status).toBe("review");
    expect(s.calls.some(c=>c.name==="puo_approvare_post_social")).toBe(true);
  });
  it("programma solo il testo confermato sulla pagina attiva e permette di annullare",async()=>{
    for(const cambio of [{pagina_id:"999"},{versione:"2026-12-14T10:00:00Z"},{quando:"2099-12-31T12:00:00"},{}]){
      const s=social();
      s.rows.mcp_oauth_grants[0].invii=true;
      s.rows.approvatori=[{ok:true}];
      const res=await s.call("programma_post_social",{...programma,...cambio});
      if(Object.keys(cambio).length){
        expect(res.body.result.isError).toBe(true);
        expect(s.rows.social_posts[0].status).toBe("review");
      }else{
        expect(res.body.result.isError).not.toBe(true);
        expect(s.rows.social_posts[0]).toMatchObject({status:"scheduled",target_page_ids:{facebook:"123"},scheduled_at:"2099-12-31T11:00:00.000Z"});
        await s.call("annulla_programmazione_post",{post_id:ENTITY,versione,confirmed:true,request_id:ACTOR});
        expect(s.rows.social_posts[0].status).toBe("draft");
      }
    }
  });
  it("controlla l’area di destinazione degli strumenti condivisi",()=>{
    const attore={admin:false,ruolo:"company_staff",permessi:{can_view_marketing_contacts:true,can_edit_marketing_contacts:true}};
    expect(destinazioneNegata(attore,"assegna_responsabile",{tipo:"contatto"})).toBeNull();
    expect(destinazioneNegata(attore,"assegna_responsabile",{tipo:"opportunita"})).toBeTruthy();
    expect(destinazioneNegata(attore,"disegna_planimetria",{commessa:ENTITY})).toBeTruthy();
    expect(motivoNegato({...attore,permessi:{only_my_warehouse:true,can_view_warehouse:true}},"magazzino",false)).toBeTruthy();
    expect(motivoNegato({...attore,permessi:{only_assigned:true,can_view_preventivi:true}},"pdf_preventivo",false)).toBeTruthy();
  });
  it("non accoda operazioni che richiedono un token personale",async()=>{
    const s=server({livello:"proponi",staff:{can_view_preventivi:true,can_edit_preventivi:true,can_view_marketing_opportunities:true,can_edit_marketing_opportunities:true}});
    const nomi=await elenco(s);
    expect(nomi).toContain("crea_preventivo");
    expect(nomi).not.toContain("documento_fotovoltaico");
    expect(nomi).not.toContain("modifica_voci_preventivo");
  });
  it("passa gli ID del modello e del listino nella stessa RPC", async()=>{
    const s=server();
    await s.call("crea_preventivo",{...input,modello_id:ENTITY,voci:[{...input.voci[0],famiglia_id:ACTOR}]});
    expect(s.calls.find(c=>c.name==="mcp_bozza_con_modello")?.args).toMatchObject({p_modello:ENTITY,p_company_id:COMPANY,p_dati:{p_items:[{family_id:ACTOR}]}});
  });
  it("non crea un classico quando è richiesto il fotovoltaico",async()=>{
    // Chi ha il modulo Fotovoltaico (collegamento personale) viene mandato allo strumento giusto.
    const s=server({staff:{can_edit_preventivi:true,can_view_preventivi:true}});
    expect((await s.call("crea_preventivo",{...input,titolo:"Impianto fotovoltaico"})).body.result.isError).toBe(true);
    expect(s.calls.some(c=>c.name==="mcp_bozza_con_modello")).toBe(false);
  });
  it("senza lo strumento fotovoltaico il preventivo FV si fa a voci libere",async()=>{
    // Una chiave API non può usare crea_preventivo_fotovoltaico: il rimando era un vicolo cieco.
    const s=server();
    await s.call("crea_preventivo",{...input,titolo:"Impianto fotovoltaico"});
    expect(s.calls.some(c=>c.name==="mcp_bozza_con_modello")).toBe(true);
  });
});

describe("Clienti e render dall'assistente (18/12/2026)", () => {
  const A="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", B="bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const mario=(id:string)=>({id,company_id:COMPANY,first_name:"Mario",last_name:"Rossi",email:null as null,phone:null as null,is_business:false});
  const testo=(r:{body:{result:{content:{text:string}[]}}})=>r.body.result.content[0].text;
  it("trova il cliente in anagrafica e scarta chi non è un cliente",async()=>{
    const s=server();
    s.rows.profiles=[mario(A),mario(B)];
    s.rows.user_roles=[{user_id:A,role:"customer"}];
    const r=await s.call("cerca_clienti",{query:"Mario Rossi"});
    if(r.body.result.isError) throw new Error(testo(r));
    expect(r.body.result.isError).toBeFalsy();
    expect(testo(r)).toContain(A);
    expect(testo(r)).not.toContain(B);
  });
  it("con due clienti omonimi la commessa non parte: chiede quale",async()=>{
    const s=server();
    s.rows.profiles=[mario(A),mario(B)];
    s.rows.user_roles=[{user_id:A,role:"customer"},{user_id:B,role:"customer"}];
    s.rows.order_statuses=[{id:ENTITY,company_id:COMPANY,is_default:true}];
    const r=await s.call("crea_commessa",{descrizione:"Rifacimento bagno",cliente:"Mario Rossi",request_id:REQUEST});
    expect(r.body.result.isError).toBe(true);
    expect(testo(r)).toContain(A);
    expect(testo(r)).toContain(B);
    expect(s.calls.some(c=>c.name==="create_order_atomic")).toBe(false);
  });
  it("il render non parte da una chiave e non compare a chi non ha il permesso",async()=>{
    const chiave=server();
    const r=await chiave.call("genera_render",{foto:COMPANY+"/1_original.jpg",note:"pareti chiare",confirmed:true,request_id:REQUEST});
    expect(r.body.result.isError).toBe(true);
    expect(chiave.calls.some(c=>c.name==="upload")).toBe(false);
    const dipendente=server({staff:{can_edit_preventivi:true,can_view_preventivi:true}});
    const nomi=(await dipendente.post({jsonrpc:"2.0",id:1,method:"tools/list"})).body.result.tools.map((t:{name:string})=>t.name);
    expect(nomi).not.toContain("genera_render");
    expect(nomi).not.toContain("stato_render");
  });
  it("gli errori del database arrivano in italiano, senza nomi interni",()=>{
    const lib=readFileSync(resolve("supabase/functions/platform-mcp/lib.ts"),"utf8");
    expect(lib).toContain("export function erroreLeggibile");
    expect(readFileSync(resolve("supabase/functions/platform-mcp/index.ts"),"utf8")).toContain("friendly ? erroreLeggibile(message)");
  });
  it("il super admin lavora sull'azienda richiesta, non sulla propria",()=>{
    const fonte=readFileSync(resolve("supabase/functions/platform-mcp/aziendaTools.ts"),"utf8");
    expect(fonte).toContain('"x-azienda-scheda": ctx.aziendaScheda');
  });
});

describe("MCP protocol and schemas", () => {
  it.each([null, [], 4, "ping", {}, { jsonrpc: "9.9", id: 1, method: "ping" },
    { jsonrpc: "2.0", method: "ping" }, { jsonrpc: "2.0", id: {}, method: "ping" },
    { jsonrpc: "2.0", id: 1, method: "tools/call", params: [] }])("rejects malformed requests: %j", async value => {
    expect(validRpcMessage(value)).toBe(false);
    expect((await server().post(value)).status).toBe(400);
  });
  it("rejects invalid calendar dates, UUIDs, unexpected properties and array arguments", () => {
    expect(argumentError("2026-02-30", { type: "string", format: "date" })).toBeTruthy();
    expect(argumentError("2026-02-28", { type: "string", format: "date" })).toBeNull();
    expect(argumentError("not-an-id", { type: "string", format: "uuid" })).toBeTruthy();
    expect(argumentError({ injected: true }, { type: "object", additionalProperties: false })).toBeTruthy();
    expect(argumentError([], { type: "object" })).toBeTruthy();
  });
  it("fingerprints are stable across argument order, but sensitive to data changes", () => {
    expect(canonicalJson({ b: [2], a: 1 })).toBe(canonicalJson({ a: 1, b: [2] }));
    expect(canonicalJson({ a: 2 })).not.toBe(canonicalJson({ a: 1 }));
  });
  it("detects business errors without confusing valid false scalar results", () => {
    for (const value of [{ ok: false }, { success: false }, { error: "failure" }, { error: { message: "failure" } }]) expect(domainError(value)).toBeTruthy();
    expect(domainError(false)).toBeNull(); expect(domainError({ ok: true })).toBeNull();
  });
  it("validates issuer, subject, expiry and configured resource audience", () => {
    const claims = { sub: ACTOR, iss: "https://example.test/auth/v1", client_id: "ChatGPT", aud: "authenticated", exp: Date.now() / 1000 + 60 };
    const valid = (c: any, aud = "authenticated") => validOAuthClaims(c, ACTOR, claims.iss, aud);
    expect(valid(claims)).toBe(true);
    for (const change of [{ sub: ENTITY }, { iss: "https://evil.test" }, { exp: 0 }, { client_id: "" }, { aud: "other-service" }]) expect(valid({ ...claims, ...change })).toBe(false);
    expect(valid(claims, "https://example.test/mcp")).toBe(false);
    expect(valid({ ...claims, aud: ["https://example.test/mcp"] }, "https://example.test/mcp")).toBe(true);
  });
});

describe("MCP handler offline integration", () => {
  it("allows public discovery with OAuth metadata, but not unauthenticated invocation", async () => {
    const s = server();
    // Senza credenziali initialize chiede l'accesso: è dal 401 che Claude scopre dove registrarsi.
    const avvio = await s.post({ jsonrpc: "2.0", id: 1, method: "initialize" }, false);
    expect(avvio.status).toBe(401);
    expect(avvio.www).toContain('resource_metadata="https://example.test/functions/v1/platform-mcp/.well-known/oauth-protected-resource"');
    const listing = await s.post({ jsonrpc: "2.0", id: 2, method: "tools/list" }, false);
    expect(listing.body.result.tools).toHaveLength(221); // +2 clienti, +2 render, +3 preventivo (18/12/2026); +6 chat di assistenza + +4 ticket (P1-A), +10 automazioni (P1-B), +9 CRM avanzato (P1-C), +11 marketing e vendita (P1-D) — 11/12/2026
    for (const tool of listing.body.result.tools) expect(tool.securitySchemes).toEqual([{ type: "oauth2", scopes: [] }]);
    const unauth = await s.post({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "kpi_azienda" } }, false);
    expect(unauth.status).toBe(401);
    expect(unauth.body.result._meta["mcp/www_authenticate"]).toHaveLength(1);
    expect(s.calls).toHaveLength(0);
  });
  it("rechecks current actor permissions before any execution", async () => {
    const s = server({ authorized: false });
    expect((await s.call("kpi_azienda")).status).toBe(401);
    expect(s.calls.map(c => c.name)).toEqual(["mcp_authorize_principal"]);
  });
  it("does not execute scopes denied by the grant", async () => {
    const s = server({ scopes: ["quotes:read"] });
    expect((await s.call("crea_lead", { canale: "website_form", request_id: REQUEST })).body.result.isError).toBe(true);
    expect(s.calls.some(c => c.name === "silvio_tool_crea_lead_first_touch")).toBe(false);
  });
  it("maps RPC business failures to MCP isError and logs 422, not 200", async () => {
    const s = server({ rpcFailure: true });
    const result = await s.call("performance_mensile", { anno: 2026, mese: 10 });
    expect(result.body.result.isError).toBe(true);
    expect(result.body.result.content[0].text).toContain("Errore di dominio");
    expect(s.logs.map(l => l.status_code)).toEqual([422]);
  });
  it("rejects invalid arguments before reserving or calling SQL", async () => {
    const s = server();
    for (const args of [{ anno: 2026, mese: 99 }, { anno: 2026, mese: "10" }, [] as unknown[]]) expect((await s.call("performance_mensile", args)).body.result.isError).toBe(true);
    expect(s.calls.filter(c => c.name !== "mcp_authorize_principal")).toHaveLength(0);
  });
  it("reads stored quote probabilities without ever calling the mutating prediction RPC", async () => {
    const s = server();
    const result = await s.call("probabilita_chiusura", { preventivo_id: ENTITY });
    expect(result.body.result.isError).not.toBe(true);
    expect(s.calls.some(c => c.name === "silvio_tool_stima_probabilita_close_quote")).toBe(false);
    expect(s.queries.find(q => q.table === "quotes")?.filters).toEqual({ company_id: COMPANY, id: ENTITY });
  });
  it("blocks unconfirmed sends and unsupported channels", async () => {
    const s = server();
    const args = { destinatario_tipo: "cliente", destinatario_id: ENTITY, canale: "email", corpo: "Testo", request_id: REQUEST };
    for (const input of [args, { ...args, confirmed: false }, { ...args, confirmed: true, canale: "whatsapp" }]) expect((await s.call("invia_messaggio", input)).body.result.isError).toBe(true);
    expect(s.calls.filter(c => c.name !== "mcp_authorize_principal")).toHaveLength(0);
  });
  it("requires durable IDs for writes and fails closed when reservation is unavailable", async () => {
    expect((await server().call("crea_lead", { canale: "website_form" })).body.result.isError).toBe(true);
    const s = server({ reserveFailure: true });
    expect((await s.call("crea_lead", { canale: "website_form", request_id: REQUEST })).body.result.isError).toBe(true);
    expect(s.calls.some(c => c.name === "silvio_tool_crea_lead_first_touch")).toBe(false);
  });
  it("replays writes once, and rejects reusing the ID with different data", async () => {
    const s = server(); const args = { canale: "website_form", nome: "Test", request_id: REQUEST };
    const first = await s.call("crea_lead", args);
    expect((await s.call("crea_lead", args)).body.result).toEqual(first.body.result);
    expect(s.calls.filter(c => c.name === "silvio_tool_crea_lead_first_touch")).toHaveLength(1);
    expect((await s.call("crea_lead", { ...args, nome: "Different" })).body.result.isError).toBe(true);
  });
  it("does not retry a write after losing its completion receipt", async () => {
    const s = server({ completeFailure: true }); const args = { canale: "website_form", request_id: REQUEST };
    expect((await s.call("crea_lead", args)).body.result.isError).toBe(true);
    expect((await s.call("crea_lead", args)).body.result.isError).toBe(true);
    expect(s.calls.filter(c => c.name === "silvio_tool_crea_lead_first_touch")).toHaveLength(1);
  });
  it("follow-ups enqueue only the reviewed body, not legacy placeholder text", async () => {
    const s = server();
    const result = await s.call("invia_followup_preventivo", { cliente_id: ENTITY, preventivo_id: ENTITY,
      oggetto: "La sua proposta", corpo: "Gentile cliente, possiamo chiarire la proposta?", confirmed: true, request_id: REQUEST });
    expect(result.body.result.isError).not.toBe(true);
    expect(s.calls.some(c => c.name === "silvio_tool_invia_followup_preventivo")).toBe(false);
    expect(s.calls.find(c => c.name === "silvio_tool_componi_e_invia_messaggio")?.args.p_corpo).toBe("Gentile cliente, possiamo chiarire la proposta?");
  });
  it("blocks mismatched recipients, missing employees and foreign outbound IDs", async () => {
    const s = server({ documentEmail: "different@example.test" });
    expect((await s.call("invia_followup_preventivo", { cliente_id: ENTITY, preventivo_id: ENTITY,
      oggetto: "Oggetto", corpo: "Corpo", confirmed: true, request_id: REQUEST })).body.result.isError).toBe(true);
    expect(s.calls.some(c => c.name === "silvio_tool_componi_e_invia_messaggio")).toBe(false);
    const absent = server();
    expect((await absent.call("registra_assenza", { dipendente_id: ENTITY, data_inizio: "2026-10-08", data_fine: "2026-10-09", tipo: "ferie", request_id: REQUEST })).body.result.content[0].text).toContain("Dipendente non trovato");
    expect((await server().call("stato_invio", { outbound_id: REQUEST })).body.result.isError).toBe(true);
  });
});

describe("MCP area superadmin", () => {
  const lista = async (s: ReturnType<typeof server>) =>
    ((await s.post({ jsonrpc: "2.0", id: 9, method: "tools/list" })).body.result.tools as { name: string }[]).map(t => t.name);

  it("a company key, even with every scope, never sees or runs platform tools", async () => {
    const s = server({ scopes: ["*"], superAdmin: true, emailAmmessa: true });
    expect(await lista(s)).not.toContain("statistiche_piattaforma");
    expect((await s.call("statistiche_piattaforma")).body.result.isError).toBe(true);
    expect(s.calls.some(c => c.name === "mcp_superadmin_chiama")).toBe(false);
  });
  it("a platform connection of the allowlisted super admin reads as that user", async () => {
    const s = server({ companyId: null, scopes: ["*"], superAdmin: true, emailAmmessa: true });
    expect(await lista(s)).toEqual(expect.arrayContaining(["statistiche_piattaforma", "crea_azienda", "regala_piano"]));
    const res = await s.call("aziende_piattaforma");
    expect(res.body.result.isError).toBeUndefined();
    expect(s.calls.find(c => c.name === "mcp_superadmin_chiama")?.args).toMatchObject({ p_actor: ACTOR, p_cosa: "home_aziende" });
    // Primo uso del collegamento all'area superadmin: avviso al titolare.
    expect(s.calls.find(c => c.name === "avvisaSuperAdmin")?.args).toMatchObject({ tipo: "sicurezza_assistente_ai", url: "/admin/impostazioni/integrazioni" });
  });
  it("refuses platform tools when the e-mail is not allowlisted or the role is gone", async () => {
    for (const s of [server({ companyId: null, scopes: ["*"], superAdmin: true, emailAmmessa: false }),
      server({ companyId: null, scopes: ["*"], superAdmin: false, emailAmmessa: true })]) {
      const res = await s.call("statistiche_piattaforma");
      expect(res.body.result.isError).toBe(true);
      expect(s.calls.some(c => c.name === "mcp_superadmin_chiama")).toBe(false);
    }
  });
  it("platform changes require an explicit confirmation and count as sensitive", async () => {
    const s = server({ companyId: null, scopes: ["*"], superAdmin: true, emailAmmessa: true });
    const senza = await s.call("proroga_prova", { company: "Demo fittizia", giorni: 7, request_id: REQUEST });
    expect(senza.body.result.isError).toBe(true);
    expect(s.calls.some(c => c.name === "mcp_superadmin_chiama")).toBe(false);
    await s.call("proroga_prova", { company: "Demo fittizia", giorni: 7, request_id: REQUEST, confirmed: true });
    expect(s.calls.find(c => c.name === "mcp_reserve_tool_call")?.args.p_sensitive).toBe(true);
  });
});

describe("MCP permessi dell'utente che collega", () => {
  const dipendente = (permessi: Record<string, unknown> | null, ruolo = "company_staff") => ({ admin: false, ruolo, permessi });

  it("ogni strumento delle aziende ha la sua regola (niente scoperti)", async () => {
    const s = server({ scopes: ["*"] });
    const nomi = ((await s.post({ jsonrpc: "2.0", id: 1, method: "tools/list" })).body.result.tools as { name: string }[]).map(t => t.name);
    // Quelli riservati agli amministratori sono elencati a parte e per un dipendente restano chiusi.
    expect(nomi.filter(n => !SOLO_AMMINISTRATORI.includes(n) && !(n in REGOLE_STRUMENTI))).toEqual([]);
    for (const n of SOLO_AMMINISTRATORI) expect(motivoNegato({ admin: false, ruolo: "company_staff", permessi: { can_view_orders: true } }, n, false)).toMatch(/amministratori/);
  });
  it("l'amministratore può tutto, il dipendente senza riga permessi niente", () => {
    expect(motivoNegato({ admin: true, ruolo: "company_admin", permessi: null }, "cashflow", false)).toBeNull();
    expect(motivoNegato(dipendente(null), "cerca_commesse", false)).toMatch(/Nessun permesso/);
    expect(motivoNegato(undefined, "cerca_commesse", false)).not.toBeNull();
  });
  it("serve il permesso dell'area; gli importi seguono l'app", () => {
    expect(motivoNegato(dipendente({ can_view_orders: true }), "cerca_commesse", false)).toBeNull();
    expect(motivoNegato(dipendente({ can_view_orders: false }), "cerca_commesse", false)).toMatch(/permesso/);
    expect(motivoNegato(dipendente({ can_view_orders: true }), "pagamenti_in_ritardo", false)).toBeNull();
    expect(motivoNegato(dipendente({ can_view_orders: true, can_view_order_amounts: false }), "pagamenti_in_ritardo", false)).toMatch(/importi/);
    expect(motivoNegato(dipendente({ can_edit_settings_pricing: true }), "carica_voce_listino", true)).toMatch(/costi/i);
  });
  it("operaio, sola lettura e solo assegnati: niente scritture né dati di tutta l'azienda", () => {
    const operaio = dipendente({ can_view_orders: true, can_edit_orders: true, can_view_calendar: true }, "employee");
    expect(motivoNegato(operaio, "crea_commessa", true)).toMatch(/sola lettura/);
    expect(motivoNegato(operaio, "cerca_commesse", false)).toMatch(/assegnato/);
    expect(motivoNegato(operaio, "commesse_generali", false)).toBeNull(); // filtra già per utente
    expect(motivoNegato(dipendente({ can_edit_orders: true, sola_lettura: true }), "crea_commessa", true)).toMatch(/sola lettura/);
    expect(motivoNegato(dipendente({ can_view_orders: true, only_assigned: true }), "cerca_commesse", false)).toMatch(/assegnato/);
  });
  it("clienti, worker e strumenti non elencati restano chiusi", () => {
    expect(motivoNegato(dipendente({ can_view_orders: true }, "customer"), "commesse_generali", false)).toMatch(/ruolo/);
    expect(motivoNegato(dipendente({ can_view_orders: true }), "strumento_nuovo", false)).toMatch(/amministratori/);
  });
});

describe("MCP strumenti col token dell'utente", () => {
  it("con una chiave API (senza accesso dell'utente) si rifiutano senza toccare niente", async () => {
    const s = server({ scopes: ["*"] });
    const res = await s.call("modifica_contatto", { contatto_id: ENTITY, nome: "Mario", request_id: REQUEST });
    expect(res.body.result.content[0].text).toMatch(/solo collegando l'assistente con l'accesso/);
  });
  it("le fatture restano agli amministratori; un'emissione chiede conferma", async () => {
    expect(motivoNegato({ admin: false, ruolo: "company_staff", permessi: { can_view_billing: true, can_manage_payments: true } }, "crea_bozza_fattura", true)).toMatch(/amministratori/);
    const s = server({ scopes: ["*"] });
    const tools = (await s.post({ jsonrpc: "2.0", id: 1, method: "tools/list" })).body.result.tools as { name: string; inputSchema: { required: string[] } }[];
    expect(tools.find(t => t.name === "emetti_fattura")?.inputSchema.required).toContain("confirmed");
    expect(tools.find(t => t.name === "invia_whatsapp")?.inputSchema.required).toContain("confirmed");
  });
});

describe("MCP file dalla chat", () => {
  it("ChatGPT riceve il file dichiarato in openai/fileParams; indirizzi non di OpenAI rifiutati", async () => {
    const s = server({ scopes: ["*"] });
    const tools = (await s.post({ jsonrpc: "2.0", id: 1, method: "tools/list" })).body.result.tools as { name: string; _meta: Record<string, unknown> }[];
    expect(tools.find(t => t.name === "carica_file_dalla_chat")?._meta["openai/fileParams"]).toEqual(["file"]);
    const res = await s.call("carica_file_dalla_chat", { tipo: "planimetria", request_id: REQUEST,
      file: { download_url: "https://evil.example/pianta.pdf", file_name: "pianta.pdf" } });
    expect(res.body.result.content[0].text).toMatch(/non ammesso/);
  });
});

describe("connector connection labels", () => {
  it("does not assign unknown clients or arbitrary API keys to Claude", () => {
    expect(assistenteDelClient("Unknown MCP")).toBeNull();
    expect(assistenteDelClient("Anthropic Claude")).toBe("claude");
    expect(assistenteDelClient("ChatGPT")).toBe("chatgpt");
    expect(statoCollegamentoAi("claude", [], [{ name: "ERP export", is_active: true, expires_at: null }]).status).toBe("disconnected");
  });
  it("shows configuration as unverified until a successful OAuth tool call", () => {
    const grant: { client_name: string; last_used_at: string | null } = { client_name: "ChatGPT", last_used_at: null };
    expect(statoCollegamentoAi("chatgpt", [grant], []).status).toBe("warning");
    expect(statoCollegamentoAi("chatgpt", [{ ...grant, last_used_at: new Date().toISOString() }], []).status).toBe("connected");
    expect(statoCollegamentoAi("chatgpt", [{ ...grant, last_used_at: "2000-01-01" }], []).status).toBe("warning");
  });
  it("counts a used Claude key as a working connection and names a never-used one", () => {
    const chiave = { name: "Assistente AI (operativo)", is_active: true, expires_at: null as string | null, last_used_at: null as string | null };
    const mai = statoCollegamentoAi("claude", [], [chiave]);
    expect(mai.status).toBe("warning");
    expect(mai.detail).toContain("Chiave mai usata");
    expect(statoCollegamentoAi("claude", [], [{ ...chiave, last_used_at: new Date().toISOString() }]).status).toBe("connected");
    // Le chiavi non contano per ChatGPT, che non sa usarle.
    expect(statoCollegamentoAi("chatgpt", [], [{ ...chiave, last_used_at: new Date().toISOString() }]).status).toBe("disconnected");
  });
  it("records the application grant after OAuth success and before browser redirect", () => {
    const page = readFileSync(resolve("src/pages/oauth/OAuthConsent.tsx"), "utf8");
    const approve = page.slice(page.indexOf("const approva ="), page.indexOf("const rifiuta ="));
    expect(approve).toContain("skipBrowserRedirect: true");
    expect(approve.indexOf("approveAuthorization")).toBeLessThan(approve.indexOf("mcp_oauth_upsert_grant"));
    expect(approve.indexOf("mcp_oauth_upsert_grant")).toBeLessThan(approve.indexOf("window.location.href"));
  });
});
