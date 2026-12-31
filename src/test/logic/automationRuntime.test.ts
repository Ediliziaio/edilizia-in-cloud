import { MODELLI_IMPRESA } from "@/lib/automations/modelliImpresa";
import { resolveTriggerEvent } from "../../../supabase/functions/_shared/automationTriggerEvent";
import { prepareOperationsApproval, claimOperationsApproval, finishOperationsApproval, assertOperationsApproval } from "../../../supabase/functions/_shared/operationsApprovals";
import { operationsTriggerDecision, checkOperationsExecution, readOperationsPolicy } from "../../../supabase/functions/_shared/operationsAutomationPolicy";
import {createCommercialScopedDatabase,commercialDatabaseMode} from "../../../supabase/functions/_shared/commercialScopedDatabase";
import {costruisciVariabiliCommessa,scegliFatturaDaAllegare} from "../../../supabase/functions/_shared/variabiliCommessa";
// Extract real worker functions without starting Deno. Every query uses memory;
// all network access is forbidden unless a test installs an explicit response stub.
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import vm from "node:vm";
import { webcrypto } from "node:crypto";
import ts from "typescript";
import { evaluateAutomationFilters, matchesAutomationTriggerConfig } from "../../../supabase/functions/_shared/automationFilters";
import { chiusuraAttivita } from "../../../supabase/functions/_shared/chiusuraAttivita";
import { azioneVersoIlContatto, eLeadDiProva } from "../../../supabase/functions/_shared/leadDiProva";
import { resolveAutomationRecord, automationEntityType, loadAutomationCustomFields, automationEventEntity, automationEventPayload } from "../../../supabase/functions/_shared/automationContext";
import { minutiAllApertura } from "../../../supabase/functions/_shared/finestraFlusso";
import { calendarioDelGiorno, giornoAmmesso, leggiPeriodi, leggiSettimane } from "../../../supabase/functions/_shared/attesaCalendario";
import { numeroWhatsApp,senzaSpazioPrimaDellaVirgola } from "../../../supabase/functions/_shared/sequenzaContatto";
import { romaVersoUtc } from "../../../supabase/functions/_shared/appuntamentiPubblici";
import { pickOpenWaNumber } from "../../../supabase/functions/_shared/openwaPickNumber";
import { automationEmailDelayMs } from "../../../supabase/functions/_shared/automationEmail";
import { canaleDelFreno, LIMITE_AL_MINUTO, riprovaDopoFreno } from "../../../supabase/functions/_shared/frenoInvii";
// Le protezioni vere (piano, importazioni, catene, tetto per persona, consenso): mai sostituite da finte.
import * as protezioniMotore from "../../../supabase/functions/_shared/automationGuards";
import * as conteggiMotore from "../../../supabase/functions/_shared/automationConteggi";
import { actionConfigErrors, conditionConfigErrors, delayConfigErrors } from "../../../supabase/functions/_shared/automationValidation";
import { automationWebhookUrl } from "../../../supabase/functions/_shared/automationWebhook";
import { automationNextContext } from "../../../supabase/functions/_shared/automationNextContext";
import { nomeOpportunitaPulito } from "../../../supabase/functions/_shared/creaAggiornaOpportunita";
import { PLATFORM_ADMIN_COMPANY_ID, PLATFORM_ACTION_IDS, COMPANY_ONLY_ACTION_IDS, PLATFORM_EVENTS, isPlatformCompany } from "../../../supabase/functions/_shared/platformAutomation";
import { escapeEmailValue, emailContentEmpty } from "../../../supabase/functions/_shared/automationEmail";
import { readAutomationCustomField, resolveAutomationCustomConfig, writeAutomationCustomField } from "../../../supabase/functions/_shared/automationCustomFields";
import { AUTOMATION_NATIVE_FIELDS,automationNativeField,customFieldId } from "../../../supabase/functions/_shared/automationFieldContract";
import { platformSubscriptionPlan } from "../../../supabase/functions/_shared/platformSubscriptionPlan";
import { confrontoConOggi, eOperatoreData } from "../../../supabase/functions/_shared/condizioniData";
import { matchesCompanyWhatsappWait } from "../../../supabase/functions/_shared/automationWhatsappWait";
import { prendiInCarico } from "../../../supabase/functions/_shared/presaInCarico";
import { commercialWorkflowTransition } from "../../../supabase/functions/_shared/commercialWorkflowTransitions";
import * as promemoriaPuntuale from "../../../supabase/functions/_shared/promemoriaPuntuale";
import { parseOraMinuti } from "../../../supabase/functions/_shared/openwaFinestraInvio";
import { authorizeAutomationTrigger } from "../../../supabase/functions/_shared/automationTriggerAccess";

const engine = fs.readFileSync("supabase/functions/process-automation/index.ts", "utf8");
// Load the real opt-in bridge in the same isolated VM; never stub its tenant guard.
const solariaCompat = fs.readFileSync("supabase/functions/_shared/solariaCompat.mjs", "utf8").replace(/^export /gm, "");
const scheduler = fs.readFileSync("supabase/functions/check-scheduled-triggers/index.ts", "utf8");
function load(name: string, globals: Record<string, any> = {}, source = engine): any {
  const ast = ts.createSourceFile("worker.ts", source, ts.ScriptTarget.Latest, true);
  const fn = ast.statements.find(n => ts.isFunctionDeclaration(n) && n.name?.text === name)!;
  if (!fn) throw new Error(`Missing worker function ${name}`);
  const code = ts.transpileModule(fn.getText(ast), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
  const loaded = vm.runInNewContext(`${solariaCompat}\n${code}; ${name}`, {
    resolveTriggerEvent,
    // Authorized legacy fixtures exercise action behavior; SQL integration tests
    // separately execute real resource decisions and revocation without stubs.
    createCommercialScopedDatabase:async(db:any)=>db,
    commercialDatabaseMode:async()=>({restricted:false}),commercialWorkflowTransition,
    commercialRenderFence:async()=>({legacy_fixture:true}),assertCommercialRenderFence:async()=>{},
    commercialFlowPayload:async(_db:any,_company:any,_flow:any,_scope:any,payload:any)=>payload,
    commercialActionAllowed:async()=>true,commercialRecipientAllowed:async()=>true,
    // Historical fixtures exercise legacy flows without OS policy. New governed tests below use the real fresh-read guard.
    operationsTriggerDecision, readOperationsPolicy, prepareOperationsApproval, claimOperationsApproval, finishOperationsApproval, assertOperationsApproval, checkOperationsExecution:async()=>({allowed:true,governed:false,reason:""}),
    commercialQueueGuard:async()=>({allowed:true,scope:null as null}),resolveCommercialEventScope:async()=>null as null,
    commercialCandidateFlows:async(_db:any,_company:any,ids:string[])=>new Set(ids),
    sameCommercialScope:(a:any,b:any)=>JSON.stringify(a)===JSON.stringify(b),
    filterCommercialEvidence:async(_db:any,_company:any,_queue:any,_table:any,rows:any)=>rows,
    exports: {}, console: { log() {}, warn() {}, error() {} }, Date, Set, Map, Number, String, Response, TextEncoder,
    crypto: webcrypto, fetch: () => { throw new Error("NETWORK FORBIDDEN IN TEST"); },
    UUID_RE: /^[0-9a-f-]{36}$/i, PLATFORM_ACTION_IDS: new Set(), COMPANY_ONLY_ACTION_IDS: new Set(),
    PLATFORM_TRIGGER_EVENT_MAP: {}, isPlatformCompany: () => false, isPlatformEvent: () => false,
    jsonResponse: (body: any, status = 200) => ({ body, status }), completeExecutionRun: async () => {},
    fusoDelFlusso: (s: string) => s || "Europe/Rome", matchesAutomationTriggerConfig, evaluateAutomationFilters,
    resolveAutomationRecord, automationEntityType, loadAutomationCustomFields, automationEventEntity, automationEventPayload,
    azioneVersoIlContatto, eLeadDiProva, chiusuraAttivita,
    readAutomationCustomField,resolveAutomationCustomConfig,writeAutomationCustomField,AUTOMATION_NATIVE_FIELDS,automationNativeField,customFieldId,
    actionConfigErrors, conditionConfigErrors, delayConfigErrors,
    automationWebhookUrl,
    automationNextContext,senzaSpazioPrimaDellaVirgola,
    matchesCompanyWhatsappWait,
    nomeOpportunitaPulito,
    ...promemoriaPuntuale, parseOraMinuti,
    fasciaWhatsAppLocale: (...args: any[]) => load("fasciaWhatsAppLocale", globals)(...args),
    fasciaDopoAttesa: (...args: any[]) => load("fasciaDopoAttesa", globals)(...args),
    attesaPromemoria: (...args: any[]) => load("attesaPromemoria", globals)(...args),
    romeNowParts: (...args: any[]) => load("romeNowParts", { Intl, parseInt })(...args),
    completeEnrollmentIfIdle: (...args: any[]) => load("completeEnrollmentIfIdle")(...args),
    markQueueItem: (...args: any[]) => load("markQueueItem")(...args),
    pauseCommercialEmailReview:(...args:any[])=>load("pauseCommercialEmailReview")(...args),
    failWaitingTransition: (...args: any[]) => load("failWaitingTransition")(...args),
    canaleDelFreno, LIMITE_AL_MINUTO, riprovaDopoFreno, confrontoConOggi, eOperatoreData, ...protezioniMotore, ...conteggiMotore, ...globals,
  });
  if(name==="executeAction") return (...args:any[])=>{args[4]??={};args[4].id??="authorized-legacy-queue";return loaded(...args)};
  return loaded;
}
type Call = { table: string; steps: any[][] };
function db(resolver: (q: Call) => any = () => ({ data: [], error: null })) {
  const calls: Call[] = [];
  return { calls, async rpc(table: string, args: Record<string, unknown>) {
    if(table==="commercial_automation_trigger_candidates") {
      calls.push({table,steps:[["rpc",args]]});
      return resolver({table:"automation_trigger_events",steps:[["select","*"],["eq","processed",false],["order","created_at",{ascending:true}],["limit",args.p_limit]]});
    }
    if(["commercial_automation_trigger_claim","commercial_automation_trigger_renew","commercial_automation_trigger_finish","commercial_automation_trigger_retry"].includes(table)) {
      calls.push({table,steps:[["rpc",args]]});
      return {data:true,error:null};
    }
    if(table==="commercial_automation_event_wait_candidates") {
      calls.push({table,steps:[["rpc",args]]});
      return resolver({table:"automation_queue",steps:[["select","*"],["eq","entity_id",args.p_entity],["eq","company_id",args.p_company],["eq","status","waiting"],["limit",args.p_limit]]});
    }
    if(table==="commercial_automation_wait_candidates") {
      calls.push({table,steps:[["rpc",args]]});
      return resolver({table:"automation_queue",steps:[["select","*"],["eq","status","waiting"],...(args.p_timeout?[["lte","execute_at",new Date().toISOString()]]:[]),["limit",args.p_limit]]});
    }
    if(table==="commercial_automation_record") {
      const tables:Record<string,string>={contact:"marketing_contacts",opportunity:"marketing_opportunities",appointment:"appointments",quote:"quotes",order:"orders",invoice:"invoices",task:"tasks"};
      return resolver({table:tables[String(args.p_type)],steps:[["select","*"],["eq","id",args.p_id],["eq","company_id",args.p_company_id],["is","deleted_at",null]]});
    }
    const call = { table, steps: [["rpc", args]] };
    calls.push(call);
    return resolver(call);
  }, from(table: string) {
    const call = { table, steps: [] as any[][] };
    const chain: any = new Proxy({}, { get(_, method) {
      if (method === "then") return (ok: any, bad: any) => { calls.push(call); return Promise.resolve(resolver(call)).then(ok, bad); };
      return (...args: any[]) => { call.steps.push([method, ...args]); return chain; };
    } });
    return chain;
  } };
}
const eq = (q: Call, key: string) => q.steps.find(s => s[0] === "eq" && s[1] === key)?.[2];
const has = (q: Call, method: string) => q.steps.some(s => s[0] === method);
function loadSchedulerHandler(mock: ReturnType<typeof db>, globals: Record<string, any> = {}): any {
  const ast = ts.createSourceFile("scheduler.ts", scheduler, ts.ScriptTarget.Latest, true);
  const statement = ast.statements.find(n => ts.isExpressionStatement(n) && ts.isCallExpression(n.expression) && n.expression.expression.getText(ast) === "serveConMetricheRapida") as ts.ExpressionStatement;
  const handlerText = (statement.expression as ts.CallExpression).arguments[1].getText(ast);
  const code = ts.transpileModule(`const handler = ${handlerText};`, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
  return vm.runInNewContext(`${code};handler`, {
    Date, crypto: webcrypto, TextEncoder, console: { error() {}, log() {}, warn() {} }, createClient: () => mock,
    Deno: { env: { get: () => "test" } }, verifyCronOrAuth: async () => {}, resolveTriggerEvent, SCHEDULED_EVENT_MAP: {},
    integerSetting: load("integerSetting", {}, scheduler), scheduledRomeDate: load("scheduledRomeDate", {}, scheduler),
    romaVersoUtc: () => new Date(Date.now() + 30 * 60000), emitEventOnce: async () => true,
    jsonResponse: (body: any) => body, errorResponse: (message: string) => { throw new Error(message); },
    fetch: () => { throw new Error("NETWORK FORBIDDEN IN TEST"); }, ...globals,
  });
}
const id = "00000000-0000-4000-a000-000000000001";
const chosen = "00000000-0000-4000-a000-000000000002";
const action = load("executeAction");
const base = { source_event_id:"event", _triggerLeaseToken:"token", trigger_event: "contact_created", company_id: "company", entity_id: id, entity_type: "contact", payload: {} };
function triggerDb(configs: any[], existing: any[] = [], connections: any[] = []) {
  const mock = db(q => {
    if (q.table === "automation_flows") return { data: [{ id: "flow", version: 1 }], error: null };
    if (q.table === "automation_nodes") return { data: configs.map((config_json, i) => ({ id: `trigger${i}`, flow_id: "flow", config_json })), error: null };
    if (q.table === "automation_connections") return { data: connections, error: null };
    if (q.table === "automation_enrollments") return { data: has(q, "insert") ? { id: "enrollment" } : existing, error: null };
    return { data: [], error: null };
  });
  const rpc = mock.rpc.bind(mock);
  const receipts: any[] = [];
  mock.rpc = async (name:string, args:any) => {
    if(name !== "commercial_automation_trigger_enroll") return rpc(name,args);
    receipts.push(args.p_input);
    return { data: { enrolled: !existing.some(e => ["active","waiting","paused"].includes(e.status)), enrollment_id:"enrollment" }, error:null as null };
  };
  return Object.assign(mock,{receipts});
}
describe("automation runtime regressions (isolated)", () => {
  it.each(["issued","paid","sent_to_sdi",""])("generic field updates cannot alter a non-draft invoice: %s", async status=>{
    const mock=db(q=>({data:q.table==="invoices"?{id,status}:[],error:null as null}));
    const result=await action(mock,{item_id:"aggiorna_campo",tabella:"invoices",campo:"notes",valore:"new"},id,"company",{entity_type:"invoice"});
    expect(result.success).toBe(false);expect(mock.calls.some(q=>has(q,"update"))).toBe(false);
  });
  it("event triggers cannot enroll soft-deleted flows", async () => {
    const mock = triggerDb([{ item_id: "contatto_creato" }]);
    await load("handleTrigger")(mock, base);
    const flowQuery = mock.calls.find(q => q.table === "automation_flows")!;
    expect(flowQuery.steps).toContainEqual(["is", "deleted_at", null]);
    expect(flowQuery.steps).toContainEqual(["eq", "status", "published"]);
  });
  it("both cron workers use the shared fast-response wrapper without bypassing authorization", () => {
    expect(engine).toContain('serveConMetricheRapida("process-automation"');
    expect(scheduler).toContain('serveConMetricheRapida("check-scheduled-triggers"');
    expect(engine).toContain("requireInternalSecret(req, corsH)");
    expect(scheduler).toContain("await verifyCronOrAuth(req)");
  });
  it.each([false, true])("opportunity creation resolves the real contact and respects multiple-pipeline setting: %s", async multiple => {
    const mock = db(q => {
      if (has(q, "insert")) return { data: { id: "new-opportunity" } };
      if (q.table === "marketing_contacts") return { data: { id: chosen, first_name: "Cliente" } };
      if (q.table === "marketing_opportunities") return { data: eq(q, "pipeline_id") ? null : { id, contact_id: chosen, pipeline_id: "another-pipeline" } };
      if (q.table === "automation_flows") return { data: { allow_multiple_opportunities: multiple } };
      if (q.table === "marketing_pipelines") return { data: { id } };
      return { data: null };
    });
    const result = await load("executeAction", { resolveContactText: async (_db: any, value: string) => value })(mock,
      { item_id: "crea_opportunita", nome: "Nuova richiesta", valore: "12,50", pipeline_id: id }, id, "company",
      { flow_id: "flow", entity_type: "opportunity" });
    expect(result.success).toBe(true);
    const inserted = mock.calls.find(q => q.table === "marketing_opportunities" && has(q, "insert"));
    if (multiple) {
      expect(inserted?.steps.find(s => s[0] === "insert")?.[1]).toMatchObject({ contact_id: chosen, value: 12.5 });
    } else {
      expect(result.output.skipped).toBe(true);
      expect(inserted).toBeUndefined();
    }
    expect(mock.calls.filter(q => q.table === "marketing_opportunities" && has(q, "update"))).toHaveLength(0);
  });
  it.each(["missing-contact", "missing-pipeline", "invalid-value", "missing-stage"])("opportunity creation fails before writes: %s", async failure => {
    const mock = db(q => ({ data: q.table === "marketing_contacts" ? (failure === "missing-contact" ? null : { id }) : q.table === "marketing_pipelines" && failure !== "missing-pipeline" ? { id } : null }));
    const result = await load("executeAction", { resolveContactText: async (_db: any, value: string) => value })(mock,
      { item_id: "crea_opportunita", nome: "Nuova richiesta", valore: failure === "invalid-value" ? "abc" : 10, pipeline_id: id, ...(failure === "missing-stage" ? { stage_id: chosen } : {}) }, id, "company", {});
    expect(result.success).toBe(false);
    expect(mock.calls.some(q => has(q, "insert") || has(q, "update"))).toBe(false);
    if (failure === "missing-stage") expect(mock.calls.some(q => q.table === "marketing_pipeline_stages" && eq(q, "pipeline_id") === id)).toBe(true);
  });
  it.each(["crea_bozza_ordine", "crea_cantiere", "crea_fattura"])("dynamic money values never silently create zero-value %s", async item_id => {
    const mock = db(q => ({ data: has(q, "insert") ? { id: chosen } : { id, first_name: "Cliente" } }));
    const missing = await action(mock, { item_id, importo: "{{importo}}" }, id, "company", { context_json: { payload: {} } });
    expect(missing.success).toBe(false);
    expect(mock.calls.some(q => has(q, "insert"))).toBe(false);
    const valid = await action(mock, { item_id, importo: "{{importo}}" }, id, "company", { context_json: { payload: { importo: "12,50" } } });
    expect(valid.success).toBe(true);
    const inserted = mock.calls.find(q => has(q, "insert"))!.steps.find(s => s[0] === "insert")![1];
    expect(inserted.total_amount ?? inserted.total).toBe(12.5);
    if (item_id === "crea_fattura") expect(inserted.client_id).toBe(id);
  });
  it("unknown nodes fail visibly instead of pretending to have executed", async () => {
    expect((await load("executeNode")(db(), { node_type: "typo_action", config_json: {} }, {})).success).toBe(false);
  });
  it.each([false, true])("webhook refuses redirects and clears its timeout even on failure: %s", async fail => {
    let cleared = 0;
    let requested: any;
    const result = await load("executeAction", {
      AbortController,
      setTimeout: () => 42,
      clearTimeout: (id: number) => { expect(id).toBe(42); cleared++; },
      fetch: async (_url: string, options: any) => {
        requested = options;
        if (fail) throw new Error("provider unavailable");
        return new Response("ok");
      },
    })(db(), { item_id: "chiama_webhook", url: "https://example.com" }, id, "company", {});
    expect(result.success).toBe(!fail);
    expect(requested.redirect).toBe("error");
    expect(cleared).toBe(1);
  });
  describe.each(["resolveWaitingEnrollments", "processWaitingTimeouts"])("%s transition safety", name => {
    it.each([false,true])("delegates the complete transition atomically without client writes, RPC failure=%s",async failed=>{
      const item={id:"queue",flow_id:"flow",enrollment_id:"enrollment",company_id:"company",entity_id:id,current_node_id:"next",context_json:{waiting_for:"contact_updated",wait_node_id:"wait"}};
      const mock=db(q=>q.table==="automation_queue"?{data:[item]}:q.table==="automation_enrollments"?{data:{status:"waiting"}}:q.table==="commercial_automation_resolve_wait"?failed?{error:Error("transaction rolled back")}: {data:{resolved:true,queued:1}}:{data:[]});
      const attempt=load(name,{canResumeAutomationEnrollment:load("canResumeAutomationEnrollment"),prendiInCarico:async()=>{throw Error("Nontransactional claim forbidden");}})(mock,{id:"persisted-event",entity_id:id,company_id:"company",trigger_event:"contact_updated"});
      if(failed)await expect(attempt).rejects.toThrow("transaction rolled back");else await attempt;
      expect(mock.calls.find(q=>q.table==="commercial_automation_resolve_wait")?.steps[0][1]).toEqual({p_company:"company",p_wait:"queue",p_event:name==="resolveWaitingEnrollments"?"persisted-event":null,p_timeout:name==="processWaitingTimeouts"});
      expect(mock.calls.some(q=>has(q,"insert")||has(q,"update"))).toBe(false);
    });
  });
  describe.each(["resolveWaitingEnrollments", "processWaitingTimeouts"])("%s respects enrollment state", name => {
    it.each(["active","waiting","paused","removed","canceled","completed","failed",null,"read-error"])("resumes only active/waiting, status=%s",async status=>{
      const item={id:"queue",flow_id:"flow",enrollment_id:"enrollment",company_id:"company",entity_id:id,current_node_id:"next",context_json:{waiting_for:"contact_updated",wait_node_id:"wait"}};
      const mock=db(q=>q.table==="automation_queue"?{data:[item]}:q.table==="automation_enrollments"?status==="read-error"?{error:Error("database unavailable")}:{data:status?{status}:null}:q.table==="commercial_automation_resolve_wait"?{data:{resolved:true}}:{data:[]});
      const attempt=load(name,{canResumeAutomationEnrollment:load("canResumeAutomationEnrollment")})(mock,{id:"persisted-event",entity_id:id,company_id:"company",trigger_event:"contact_updated"});
      if(status==="read-error")await expect(attempt).rejects.toThrow("database unavailable");else await attempt;
      expect(mock.calls.filter(q=>q.table==="commercial_automation_resolve_wait")).toHaveLength(status==="active"||status==="waiting"?1:0);
      expect(mock.calls.some(q=>has(q,"insert")||has(q,"update"))).toBe(false);
    });
    it("does not write or retry if the transaction reports that pause/removal won",async()=>{
      const mock=db(q=>q.table==="automation_queue"?{data:[{id:"queue",flow_id:"flow",enrollment_id:"enrollment",company_id:"company",entity_id:id,context_json:{waiting_for:"contact_updated",wait_node_id:"wait"}}]}:q.table==="automation_enrollments"?{data:{status:"waiting"}}:q.table==="commercial_automation_resolve_wait"?{data:{resolved:false}}:{data:[]});
      await load(name,{canResumeAutomationEnrollment:load("canResumeAutomationEnrollment")})(mock,{id:"persisted-event",entity_id:id,company_id:"company",trigger_event:"contact_updated"});
      expect(mock.calls.filter(q=>q.table==="commercial_automation_resolve_wait")).toHaveLength(1);expect(mock.calls.some(q=>has(q,"insert")||has(q,"update"))).toBe(false);
    });
  });
  it("i passi in pausa hanno una corsia a parte e non tolgono posti a quelli da eseguire", async () => {
    const mock = db(q => ({ data: q.table === "automation_queue" && has(q, "or") ? Array.from({ length: 45 }, (_, i) => ({ id: `vero-${i}`, flow_id: "flow", enrollment_id: "e", company_id: "company", context_json: {} })) : [] }));
    await load("processQueue")(mock);
    const letture = mock.calls.filter(q => q.table === "automation_queue" && has(q, "select"));
    expect(letture[0].steps).toContainEqual(["or", "last_error.is.null,last_error.not.like.*in pausa*"]);
    expect(letture[0].steps).toContainEqual(["limit", 50]);
    expect(letture[1].steps).toContainEqual(["like", "last_error", "%in pausa%"]);
    expect(letture[1].steps).toContainEqual(["limit", 10]);
  });
  it.each(["paused", "removed", "canceled", "completed", "failed", null, "read-error"])("does not execute a queued action when enrollment is %s", async status => {
    const item = { id: "queue", current_node_id: "node", flow_id: "flow", enrollment_id: "enrollment", entity_id: id, entity_type: "contact", company_id: "company", context_json: {} };
    const mock = db(q => {
      if (has(q, "update")) return { data: [{ id: "queue" }] };
      if (q.table === "automation_queue") return { data: [item] };
      if (q.table === "automation_flows") return { data: [{ id: "flow", status: "published" }] };
      if (q.table === "automation_enrollments") return status === "read-error" ? { error: { message: "database unavailable" } } : { data: status ? { status } : null };
      throw new Error(`Unexpected query: ${q.table}`);
    });
    let claimed = false; let executed = false;
    await load("processQueue", { prendiInCarico: async () => { claimed = true; return { presa: true }; }, executeNode: async () => { executed = true; return { success: true }; } })(mock);
    expect(claimed).toBe(false); expect(executed).toBe(false);
    const stateRead = mock.calls.find(q => q.table === "automation_enrollments")!;
    expect(eq(stateRead, "company_id")).toBe("company"); expect(eq(stateRead, "flow_id")).toBe("flow");
    const writes = mock.calls.filter(q => has(q, "update"));
    if (status === "read-error") expect(writes).toHaveLength(0);
    else {
      expect(writes).toHaveLength(1);
      const update = writes[0].steps.find(s => s[0] === "update")![1];
      expect(eq(writes[0], "status")).toBe("pending");
      if (status === "paused") { expect(update.status).toBeUndefined(); expect(new Date(update.execute_at).getTime()).toBeGreaterThan(Date.now()); }
      else expect(update.status).toBe("cancelled");
    }
  });
  it.each([false, true])("stop only on won pipeline ignores replies and stops only after a win: %s", async won => {
    const item = { id: "queue", current_node_id: "node", flow_id: "flow", enrollment_id: "enrollment", entity_id: id, entity_type: "contact", company_id: "company", context_json: {} };
    const mock = db(q => {
      if (has(q,"update") || has(q,"insert")) return { data: [{id:"updated"}] };
      if (q.table === "automation_queue") return { data: [item] };
      if (q.table === "automation_flows") return { data: has(q,"in") ? [{ id:"flow",status:"published" }] : {stop_on_reply:false,stop_on_won_pipeline_id:"won-pipeline"} };
      if (q.table === "automation_enrollments") return { data: {status:"active",created_at:"2026-09-01"} };
      if (q.table === "marketing_contacts") return { data: {id,email:"test@example.invalid"} };
      if (q.table === "marketing_opportunities") return { data: won ? {id:chosen} : null };
      if (["email_inbox","openwa_messages","whatsapp_messages","marketing_opportunity_stage_history"].includes(q.table)) throw new Error("Replies must not be checked when stop_on_reply is false");
      if (q.table === "automation_nodes") return { data: {id:"node",node_type:"action",config_json:{item_id:"crea_task"}} };
      return {data:null as null};
    });
    let executed=0;
    await load("processQueue", { OPENWA_PLATFORM_COMPANY_ID:"platform",prendiInCarico:async()=>({presa:true}),dentroLaFinestra:(date:Date)=>date,executeNode:async()=>{executed++;return {success:true};},markQueueItem:async()=>{},queueNextNodes:async()=>{} })(mock);
    expect(executed).toBe(won ? 0 : 1);
    expect(mock.calls.some(q=>["email_inbox","openwa_messages","whatsapp_messages","marketing_opportunity_stage_history"].includes(q.table))).toBe(false);
    expect(eq(mock.calls.find(q=>q.table==="marketing_opportunities")!,"pipeline_id")).toBe("won-pipeline");
    expect(mock.calls.some(q=>q.table==="automation_queue" && q.steps.some(s=>s[0]==="update" && s[1].status==="cancelled"))).toBe(won);
  });
  it.each([false, true])("email delay is applied once per queue entry, resumed=%s", async resumed => {
    const item = { id: "queue", current_node_id: "email", flow_id: "flow", enrollment_id: "enrollment", entity_id: id, entity_type: "contact", company_id: "company", context_json: resumed ? { _email_delay_queue_id: "queue" } : {} };
    const mock = db(q => {
      if (has(q,"update") || has(q,"insert")) return { data: [{id:"updated"}] };
      if (q.table === "automation_queue") return { data: [item] };
      if (q.table === "automation_flows") return { data: has(q,"in") ? [{ id:"flow",status:"published" }] : {} };
      if (q.table === "automation_enrollments") return { data: { status: "active" } };
      if (q.table === "automation_nodes") return { data: { id:"email",node_type:"action",config_json:{item_id:"invia_email",ritardo_valore:2,ritardo_unita:"ore"} } };
      return {data:null as null};
    });
    let executed=0;
    await load("processQueue", { automationEmailDelayMs, prendiInCarico:async()=>({presa:true}), dentroLaFinestra:(date:Date)=>date, executeNode:async()=>{executed++;return {success:true};},markQueueItem:async()=>{},queueNextNodes:async()=>{} })(mock);
    expect(executed).toBe(resumed ? 1 : 0);
    const delay = mock.calls.filter(q=>q.table==="automation_queue" && has(q,"update")).map(q=>q.steps.find(s=>s[0]==="update")![1]).find(v=>v.context_json?._email_delay_queue_id);
    if (!resumed) expect(new Date(delay.execute_at).getTime()-Date.now()).toBeGreaterThan(7_100_000);
    else expect(delay).toBeUndefined();
  });
  it.each([true, false, "unavailable"])("the send throttle is consulted before dispatch: %s", async slot => {
    const item = { id: "queue", current_node_id: "email", flow_id: "flow", enrollment_id: "enrollment", entity_id: id, entity_type: "contact", company_id: "company", context_json: {} };
    const mock = db(q => {
      if (q.table === "freno_invii_prenota") return slot === "unavailable"
        ? { data:null as null, error: { message: "temporarily unavailable" } }
        : { data: slot, error: null };
      if (has(q, "update") || has(q, "insert")) return { data: [{ id: "updated" }] };
      if (q.table === "automation_queue") return { data: [item] };
      if (q.table === "automation_flows") return { data: has(q, "in") ? [{ id: "flow", status: "published" }] : {} };
      if (q.table === "automation_enrollments") return { data: { status: "active" } };
      if (q.table === "automation_nodes") return { data: { id: "email", node_type: "action", config_json: { item_id: "invia_email" } } };
      return { data: null };
    });
    let executed = 0;
    await load("processQueue", { automationEmailDelayMs, prendiInCarico: async () => ({ presa: true }),
      dentroLaFinestra: (date: Date) => date, executeNode: async () => { executed++; return { success: true }; },
      markQueueItem: async () => {}, queueNextNodes: async () => {} })(mock);
    expect(mock.calls.find(q => q.table === "freno_invii_prenota")?.steps).toEqual([
      ["rpc", { p_company_id: "company", p_canale: "email", p_limite: LIMITE_AL_MINUTO.email }],
    ]);
    expect(executed).toBe(slot === false ? 0 : 1);
    if (slot === false) {
      const deferred = mock.calls.filter(q => q.table === "automation_queue")
        .flatMap(q => q.steps.filter(s => s[0] === "update").map(s => s[1]))
        .find(update => update.status === "pending");
      expect(new Date(deferred.execute_at).getTime()).toBeGreaterThan(Date.now() + 59_000);
      expect(deferred).not.toHaveProperty("context_json");
    }
  });
  it("WhatsApp selection preserves session metadata and the original record", () => {
    const number = { id, stato: "connected", tags: [] as string[], daily_cap: 10, daily_sent: 0, daily_sent_date: null as string | null, session_id: "mock-session", numero: "+393331234567" };
    const selected = pickOpenWaNumber([number], [], "2026-09-30");
    expect(selected).toBe(number);
    expect(selected?.session_id).toBe("mock-session");
  });
  it.each(["unknown", "constructor", "toString", "__proto__"])("email template rejects unregistered/inherited key %s", async templateName => {
    const render = load("renderEmailTemplate", { TEMPLATE_REGISTRY: { welcome: () => ({}) }, SYSTEM_EMAIL_CONTENT: {}, AVAILABLE_TEMPLATES: ["welcome"] }, fs.readFileSync("supabase/functions/_shared/renderTemplate.ts", "utf8"));
    await expect(render({ templateName, companyId: "company", props: {}, adminClient: {} })).rejects.toThrow("Unknown template");
  });
  it.each([0, "0", undefined, ""])("task deadline preserves zero without inventing a missing deadline (%s)", async scadenza_giorni => {
    const mock = db();
    const execute = load("executeAction", { resolveTaskAssignee: async (): Promise<null> =>null as null, collegamentiDelFlusso: load("collegamentiDelFlusso") });
    expect((await execute(mock, { item_id: "crea_task", scadenza_giorni }, id, "company", {})).success).toBe(true);
    const row = mock.calls.find(q=>q.table === "tasks")!.steps.find(s=>s[0] === "insert")![1];
    expect(row.due_date).toBe(scadenza_giorni === 0 || scadenza_giorni === "0" ? new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Rome" }) : null);
  });
  it.each(["crea_task", "aggiorna_task", "crea_fattura"])("invalid deadline cannot silently become today/default for %s", async item_id => {
    const mock = db();
    expect((await action(mock, { item_id, task_id: chosen, scadenza_giorni: "not-a-number" }, id, "company", {})).success).toBe(false);
    expect(mock.calls.some(q=>has(q,"insert") || has(q,"update"))).toBe(false);
  });
  it("zero days means invoice due today, not in thirty days", async () => {
    const mock = db(() => ({ data: { id, first_name: "Test" } }));
    expect((await action(mock, { item_id: "crea_fattura", scadenza_giorni: 0 }, id, "company", {})).success).toBe(true);
    const row = mock.calls.find(q=>q.table === "invoices")!.steps.find(s=>s[0] === "insert")![1];
    expect(row.due_date).toBe(new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Rome" }));
  });
  it("zero-hour appointment delay waits until the appointment itself", async () => {
    const mock = db(() => ({ data: { appointment_date: "2060-09-30", appointment_time: "11:00" } }));
    const result = await load("executeDelay", { romaVersoUtc })( { delay_tipo: "prima_appuntamento", delay_ore: 0 }, mock, id, "company");
    expect(result.success).toBe(true);
    expect(Math.abs(new Date(result.output.execute_at).getTime() - romaVersoUtc("2060-09-30","11:00").getTime())).toBeLessThan(100);
  });
  it("appointment delay follows the appointment that started the flow, not the contact's earliest", async () => {
    const evento = "11111111-2222-4333-8444-555555555555";
    const mock = db(q => eq(q, "id") === evento
      ? { data: { appointment_date: "2060-10-05", appointment_time: "15:00", status: "confermato" } }
      : { data: { appointment_date: "2060-10-01", appointment_time: "09:00" } });
    const result = await load("executeDelay", { romaVersoUtc })({ delay_tipo: "prima_appuntamento", delay_ore: 3 }, mock, id, "company", { context_json: { payload: { appointment_id: evento } } });
    expect(result.output.ancorata_a).toBe("appuntamento_evento");
    expect(Math.abs(new Date(result.output.execute_at).getTime() - (romaVersoUtc("2060-10-05", "15:00").getTime() - 3 * 3_600_000))).toBeLessThan(100);
    expect(mock.calls.filter(q => q.table === "appointments")).toHaveLength(1);
  });
  it.each([["annullato", "2060-10-05"], ["confermato", "2001-01-01"]])("a %s / past triggering appointment does not wait for another one", async (status, data) => {
    const evento = "11111111-2222-4333-8444-555555555555";
    const mock = db(q => eq(q, "id") === evento
      ? { data: { appointment_date: data, appointment_time: "15:00", status } }
      : { data: { appointment_date: "2060-10-01", appointment_time: "09:00" } });
    const result = await load("executeDelay", { romaVersoUtc })({ delay_tipo: "prima_appuntamento", delay_ore: 1 }, mock, id, "company", { context_json: { payload: { appointment_id: evento } } });
    expect(result.success).toBe(true);
    expect(result.delayMs).toBe(0);
    expect(result.output.ancorata_a).toMatch(/appuntamento_(annullato|passato)/);
  });
  describe("promemoria di un appuntamento che dicono il vero (Solaria, 29/12/2026)", () => {
    const evento = "11111111-2222-4333-8444-555555555555";
    const TESTO = "Buongiorno, le ricordiamo la videocall di domani alle {{appuntamento.ora}}.";
    const fermo = (iso: string) => class extends Date {
      constructor(...a: any[]) { if (a.length) super(...(a as [any])); else super(iso); }
      static now() { return Date.parse(iso); }
    };
    const item = (extra = {}) => ({ id: "coda", flow_id: "flusso", current_node_id: "attesa", context_json: { payload: { appointment_id: evento } }, ...extra });
    const attesa = async (adesso: string, ora: string, ore: number, tipo = "invia_whatsapp_locale_azienda") => {
      const mock = db(q => q.table === "appointments" ? { data: { appointment_date: "2026-12-29", appointment_time: ora, status: "confermato" } }
        : q.table === "automation_connections" ? { data: [{ to_node_id: "wa" }] }
        : { data: [{ id: "wa", node_type: "action", config_json: { item_id: tipo, finestra_inizio: "08:00", finestra_fine: "20:00" } }] });
      return (await load("executeDelay", { Date: fermo(adesso), romaVersoUtc })({ delay_tipo: "prima_appuntamento", delay_ore: ore }, mock, id, "company", item())).output.execute_at;
    };
    it("24 ore prima delle 22: parte la sera prima alle 19:30, non il mattino dopo", async () => {
      expect(await attesa("2026-12-28T16:31:00Z", "22:00", 24)).toBe("2026-12-28T18:30:00.000Z");
    });
    it("due ore prima delle 22 parte entro la fascia; in orario, e per gli altri canali, non cambia niente", async () => {
      expect(await attesa("2026-12-29T09:00:00Z", "22:00", 2)).toBe("2026-12-29T18:30:00.000Z");
      expect(await attesa("2026-12-28T09:00:00Z", "15:00", 24)).toBe("2026-12-28T14:00:00.000Z");
      expect(await attesa("2026-12-28T16:31:00Z", "22:00", 24, "invia_whatsapp")).toBe("2026-12-28T21:00:00.000Z");
    });
    const invia = async (adesso: string, app: Record<string, unknown> | null, messaggio = TESTO, inCoda: string | null = null, item_id = "invia_whatsapp_locale_azienda") => {
      const enqueue = vi.fn(async (_db: unknown, _input: { text: string }) => ({ id: "job", status: "queued" }));
      const whatsapp = vi.fn(async () => ({ success: true, output: { partito: true } }));
      const mock = db(q => q.table === "appointments" ? { data: app }
        : q.table === "company_openwa_jobs" ? { data: inCoda ? { body: inCoda } : null }
        : { data: { id, phone: "+390000000", created_by: id, status: "published", deleted_at: null } });
      const esito = await load("executeAction", { Date: fermo(adesso), romaVersoUtc, enqueueCompanyOpenWa: enqueue, executeSendWhatsApp: whatsapp, resolveContactText: async (_d: any, s: string) => s })(
        mock, { item_id, sessione_locale: id, finalita: "transactional", messaggio }, id, "company", item());
      return { esito, testo: enqueue.mock.calls[0]?.[1]?.text, meta: whatsapp.mock.calls.length };
    };
    const app = (d = "2026-12-29", o = "22:00:00", status = "confermato") => ({ appointment_date: d, appointment_time: o, status });
    it("il caso visto: alle 8:07 del giorno stesso dice «di oggi»", async () => {
      expect((await invia("2026-12-29T07:07:00Z", app())).testo).toBe("Buongiorno, le ricordiamo la videocall di oggi alle {{appuntamento.ora}}.");
    });
    it("la sera prima resta «di domani»; spostato, dice la data", async () => {
      expect((await invia("2026-12-28T18:30:00Z", app())).testo).toBe(TESTO);
      expect((await invia("2026-12-28T18:30:00Z", app("2027-01-07"))).testo).toContain("videocall del 7 gennaio alle");
    });
    it("fuori fascia aspetta la riapertura senza scrivere il testo", async () => {
      const r = await invia("2026-12-28T21:00:00Z", app());
      expect(r.esito).toMatchObject({ success: false, defer: true, deferMinutes: 601 });
      expect(r.testo).toBeUndefined();
    });
    it.each([
      ["annullato", "2026-12-28T16:08:00Z", app("2027-01-12", "17:10:00", "annullato")],
      ["già passato", "2026-12-28T16:32:00Z", app("2026-12-28", "14:30:00")],
      ["prima della riapertura", "2026-12-29T19:00:00Z", app()],
      ["eliminato", "2026-12-28T16:08:00Z", null],
    ])("appuntamento %s: niente promemoria, il flusso prosegue", async (_c, adesso, a) => {
      const r = await invia(adesso, a);
      expect(r.esito).toMatchObject({ success: true, output: { skipped: true } });
      expect(r.testo).toBeUndefined();
    });
    it("«tra due ore» resta se è vero, altrimenti dice l'ora", async () => {
      const t = "Buongiorno, tra due ore ci vediamo: {{appuntamento.luogo}}";
      expect((await invia("2026-12-29T13:00:00Z", app("2026-12-29", "16:00:00"), t)).testo).toBe(t);
      expect((await invia("2026-12-29T18:30:00Z", app(), t)).testo).toBe("Buongiorno, oggi alle 22:00 ci vediamo: {{appuntamento.luogo}}");
    });
    it("già in coda: si ripresenta con lo stesso testo", async () => {
      expect((await invia("2026-12-29T07:07:00Z", app(), TESTO, "testo già in coda")).testo).toBe("testo già in coda");
    });
    it("modello Meta: non si riscrive, si ferma se «domani» è falso", async () => {
      expect((await invia("2026-12-29T07:07:00Z", app(), TESTO, null, "invia_whatsapp")).meta).toBe(0);
      expect((await invia("2026-12-28T18:30:00Z", app(), TESTO, null, "invia_whatsapp")).meta).toBe(1);
    });
    it("conferme e messaggi senza parole che scadono partono come prima", async () => {
      expect((await invia("2026-12-28T21:00:00Z", app("2026-12-20"), "Confermiamo il {{appuntamento.data}}")).testo).toContain("Confermiamo");
    });
  });
  it("appointment read failure cannot bypass its delay", async () => {
    const mock = db(() => ({ error: { message: "temporary database failure" } }));
    const result = await load("executeDelay", { romaVersoUtc })({ delay_tipo: "prima_appuntamento" }, mock, id, "company");
    expect(result.success).toBe(false);
    expect(result.isDelay).toBeUndefined();
  });
  it.each(["allowed", "optout", "ambiguous", "missing"])("WhatsApp explicit recipient is scoped and consent checked (%s)", async scenario => {
    const requests: any[] = [];
    const recipient = { id: chosen, optout_whatsapp: scenario === "optout" };
    const mock = db(q => {
      if (q.table === "marketing_contacts") return { data: has(q,"in") ? scenario === "ambiguous" ? [recipient, { id: "other" }] : scenario === "missing" ? [] : [recipient] : { id, phone: "+393331234567" } };
      if (q.table === "whatsapp_messages") return { data: { id: "persisted-message", created_at: "2026-12-01T10:00:00Z", wa_number_id: chosen } };
      return { data: [] };
    });
    const send = load("executeSendWhatsApp", {
      numeroWhatsApp, resolveContactText: async (_db: any, text: string) => text,
      Deno: { env: { get: () => "test-only" } },
      fetch: async (_url: string, init: any) => { requests.push(JSON.parse(init.body)); return { ok: true, json: async () => ({ success: true, meta_message_id: "mock-message" }) }; },
    });
    const result = await send(mock, { whatsapp_to: "+393339876543", whatsapp_body: "Test", modello_whatsapp_numero: "test-number" }, id, "company", {});
    expect(result.success).toBe(scenario === "allowed");
    const lookup = mock.calls.find(q=>has(q,"in"))!;
    expect(eq(lookup,"company_id")).toBe("company");
    expect(lookup.steps).toContainEqual(["is","deleted_at",null]);
    if (scenario === "allowed") {
      expect(requests).toHaveLength(1);
      expect(requests[0]).toMatchObject({ contact_id: chosen, to: "393339876543" });
      expect(mock.calls.find(q=>q.table === "marketing_contact_activities")!.steps.find(s=>s[0] === "insert")![1].contact_id).toBe(chosen);
    } else {
      expect(requests).toHaveLength(0);
      expect(mock.calls.some(q=>has(q,"insert"))).toBe(false);
    }
  });
  it.each([true, false])("reply check stops safely, including database failure (%s)", async replied => {
    const item = { id: "queue", flow_id: "flow", enrollment_id: "enrollment", entity_id: id, entity_type: "contact", company_id: "company", context_json: {} };
    const mock = db(q => {
      if (has(q,"update")) return { data: [{ id: "updated" }] };
      if (q.table === "automation_queue") return { data: [item] };
      if (q.table === "automation_flows") return { data: has(q,"in") ? [{ id: "flow", status: "published" }] : { stop_on_reply: true } };
      if (q.table === "automation_enrollments") return { data: { status: "active", created_at: "2026-09-01" } };
      if (q.table === "marketing_contacts") return { data: { id, email: "test@example.invalid" } };
      if (q.table === "commercial_automation_whatsapp_reply") return replied ? { data: true } : { error: new Error("temporary read failure") };
      return { data: null };
    });
    await load("processQueue", { OPENWA_PLATFORM_COMPANY_ID: "platform", executeNode: () => { throw new Error("Must not execute any action"); } })(mock);
    const updates = mock.calls.filter(q => q.table === "automation_queue" && has(q,"update")).map(q=>q.steps.find(s=>s[0]==="update")![1]);
    expect(updates.length).toBeGreaterThan(0);
    if (replied) expect(updates.every(u=>u.status === "cancelled")).toBe(true);
    else expect(updates[0].last_error).toContain("riprovo prima di inviare");
  });
  it("explicit opportunity variable does not silently update every opportunity", async () => {
    const mock = db(q => ({ data: q.table === "marketing_pipeline_stages" ? { pipeline_id: "pipeline" } : [{ id: chosen }] }));
    const result = await action(mock, { item_id: "sposta_opportunita", stage_id: id, opportunita_id: "{{opportunita.id}}" }, id, "company", { context_json: { payload: { opportunity_id: chosen } } });
    expect(result.success).toBe(true);
    expect(eq(mock.calls.find(q=>has(q,"update"))!,"id")).toBe(chosen);
  });
  it("unresolved qualified ID cannot fall back to the contact ID", async () => {
    const mock = db(q=>({ data: q.table === "marketing_pipeline_stages" ? {pipeline_id:"pipeline"} : [] }));
    const result = await action(mock, { item_id: "sposta_opportunita", stage_id: id, opportunita_id: "{{opportunita.id}}" }, id, "company", { context_json: { payload: { id } } });
    expect(result.success).toBe(false); expect(mock.calls.some(q=>has(q,"update"))).toBe(false);
  });
  it.each([
    ["2026-03-27T20:00:00Z", "2026-03-30T07:00:00.000Z"],
    ["2026-10-23T20:00:00Z", "2026-10-26T08:00:00.000Z"],
    ["2026-09-30T08:00:00Z", "2026-09-30T08:00:00.000Z"],
  ])("time window across daylight saving: %s", (at, expected) => {
    const next = load("dentroLaFinestra", { minutiAllApertura, minutiDelGiorno: load("minutiDelGiorno"), giornoDellaSettimana: load("giornoDellaSettimana"), orarioInMinuti: load("orarioInMinuti") });
    expect(next(new Date(at), { time_window_active: true, timezone: "Europe/Rome", time_window_from: "09:00", time_window_to: "17:00", time_window_sabato: "chiuso", time_window_domenica: "chiuso" }).toISOString()).toBe(expected);
  });
  it("calendar conditions execute without reading a contact record", async () => {
    const mock = db(); const condition = load("executeCondition", { calendarioDelGiorno, romeGiorno: () => ({ anno: 2026, mese: 10, giorno: 6, giornoSettimana: 2 }) });
    expect((await condition(mock, { variabile: "{{calendario.mese}}", operatore: "uguale", valore: 10 }, id, "company")).branch).toBe("yes");
    expect(mock.calls).toHaveLength(0);
  });
  it.each(["opportunity", "contact"])("direct %s record lookup excludes trash", async type => {
    const mock = db(() => ({ data: null }));
    await resolveAutomationRecord(mock, type, id, "company", { entity_type: type });
    expect(mock.calls[0].steps).toContainEqual(["is", "deleted_at", null]);
  });
  it("event fields come from the opportunity, not its enrollment contact", async () => {
    const mock = db(() => ({ data: { id: chosen, assigned_to: "opportunity-owner", tags: ["opportunity-tag"], value: 100 } }));
    const payload = await automationEventPayload(mock, "opportunity_created", "contact", id, "company", { opportunity_id: chosen, value: 50 });
    expect(payload).toMatchObject({ id, assigned_to: "opportunity-owner", tags: ["opportunity-tag"], value: 50 });
    expect(mock.calls[0].table).toBe("marketing_opportunities");
  });
  it("selects a second matching trigger instead of stopping at first rejection", async () => {
    const mock = triggerDb(["facebook", "google"].map(source => ({ item_id: "contatto_creato", fonte_filtro: source })));
    expect((await load("handleTrigger")(mock, { ...base, payload: { source: "google" } })).body.enrolled).toBe(1);
  });
  it.each(["waiting", "paused"])("%s enrollment blocks another enrollment", async status => {
    const mock = triggerDb([{ item_id: "contatto_creato" }], [{ flow_id: "flow", status }]);
    expect((await load("handleTrigger")(mock, base)).body.enrolled).toBe(0);
    expect(mock.calls.some(q => has(q, "insert"))).toBe(false);
  });
  it("scoped scheduler event cannot start another flow", async () => {
    const mock = triggerDb([{ item_id: "contatto_creato" }]);
    expect((await load("handleTrigger")(mock, { ...base, payload: { _automation_flow_id: "other" } })).body.enrolled).toBe(0);
  });
  it("scoped event cannot start a different trigger of the same flow", async () => {
    const mock = triggerDb([{ item_id: "contatto_creato" }]);
    expect((await load("handleTrigger")(mock, { ...base, payload: { _automation_trigger_id: "other" } })).body.enrolled).toBe(0);
  });
  it("old browser test request is rejected without any database access", async () => {
    const mock = db();
    expect((await load("handleTrigger")(mock, { ...base, payload: { dry_run: true } })).status).toBe(400);
    expect(mock.calls).toHaveLength(0);
  });
  it("batch read failure does not pretend no flow matched", async () => {
    const mock = db(q => q.table === "automation_flows" ? { data: [{ id: "flow", version: 1 }] } : { error: new Error("database unavailable") });
    await expect(load("handleTrigger")(mock, base)).rejects.toThrow("database unavailable");
  });
  it("preserves the event payload when queueing the first action", async () => {
    const mock = triggerDb([{ item_id: "contatto_creato" }], [], [{ flow_id: "flow", from_node_id: "trigger0", to_node_id: "action" }]);
    await load("handleTrigger")(mock, { ...base, payload: { source: "google", appointment_id: chosen } });
    expect(mock.receipts[0].payload).toMatchObject({source:"google",appointment_id:chosen});
  });
  it("rejects a matching event without a lease before any enrollment write", async () => {
    const mock = triggerDb([{item_id:"contatto_creato"}]);
    await expect(load("handleTrigger")(mock, {...base,_triggerLeaseToken:null})).rejects.toThrow("presa in carico");
    expect(mock.receipts).toHaveLength(0);
    expect(mock.calls.some(q=>has(q,"insert"))).toBe(false);
  });
  it.each([10, 101])("goal evaluates the configured score (%s), not unconditional success", async score => {
    const condition = load("executeCondition");
    const execute = load("executeNode", { executeCondition: condition });
    const result = await execute(db(() => ({ data: { id, score } })), { node_type: "goal", config_json: { variabile: "{{contatto.score}}", operatore: "maggiore", valore: 100 } }, { entity_id: id, company_id: "company" });
    expect(result.output.reached).toBe(score > 100);
  });
  it("processes waiting timeouts even when there are no incoming events", async () => {
    let n = 0; await load("processTriggerEvents", { processWaitingTimeouts: async () => { n++; } })(db()); expect(n).toBe(1);
  });
  it.each(["aggiungi_tag", "assegna_agente", "aggiorna_punteggio", "crea_bozza_ordine", "invia_email", "chiama_webhook"])("dry run never writes or sends for %s", async item_id => {
    const mock = db(); const result = await action(mock, { item_id }, id, "company", { context_json: { payload: { dry_run: true } } });
    expect(result.output.simulated).toBe(true); expect(mock.calls).toHaveLength(0);
  });
  it("uses the explicitly selected task", async () => {
    const mock = db(() => ({ data: [{ id: chosen }] }));
    const result = await action(mock, { item_id: "aggiorna_task", task_id: chosen, stato: "completata" }, id, "company", {});
    expect(result.success).toBe(true); expect(eq(mock.calls.find(q => has(q, "update"))!, "id")).toBe(chosen);
    // Chiusa davvero: insieme allo stato c'è la data, altrimenti manca dai conteggi delle finite.
    expect(mock.calls.find(q => has(q, "update"))!.steps.find(p => p[0] === "update")![1]).toEqual({ status: "completata", completed_at: expect.stringMatching(/^\d{4}-/) });
  });
  it("updates opportunity assignee rather than the contact", async () => {
    const mock = db(q => ({ data: has(q, "update") ? [{ id: chosen }] : { id: q.table === "marketing_contacts" ? id : chosen } }));
    const result = await action(mock, { item_id: "assegna_agente", entity_type: "opportunities", agente_id: "worker" }, id, "company", { context_json: { payload: { opportunity_id: chosen } } });
    expect(result.success).toBe(true); const update = mock.calls.find(q => has(q, "update"))!;
    expect(update.table).toBe("marketing_opportunities"); expect(eq(update,"id")).toBe(chosen);
  });
  it("does not report success after score read error", async () => {
    const result = await action(db(() => ({ data:null as null, error: { message: "read failed" } })), { item_id: "aggiorna_punteggio", score_value: 10 }, id, "company", {});
    expect(result.success).toBe(false); expect(result.error).toBe("read failed");
  });
  it("does not report success when zero records are changed", async () => {
    const result = await action(db(), { item_id: "aggiorna_campo", campo: "description", tabella: "orders", valore: 0 }, id, "company", {});
    expect(result.success).toBe(false);
  });
  it("zero days creates today's appointment", async () => {
    const mock = db(() => ({ data: { id: chosen } }));
    await action(mock, { item_id: "crea_appuntamento", giorni_da_oggi: 0 }, id, "company", {});
    const row = mock.calls.find(q => has(q, "insert"))!.steps.find(s => s[0] === "insert")![1];
    expect(row.appointment_date).toBe(new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Rome" }));
  });
  it("uses the configured customer when creating an order", async () => {
    const mock = db(q => ({ data: q.table === "marketing_contacts" ? { id: eq(q,"id"), customer_profile_id: "selected-profile", first_name: "Selected" } : { id: "order" } }));
    expect((await action(mock, { item_id: "crea_bozza_ordine", cliente_id: chosen }, id, "company", {})).success).toBe(true);
    expect(eq(mock.calls[0], "id")).toBe(chosen);
    expect(mock.calls.find(q => q.table === "orders")!.steps.find(s => s[0] === "insert")![1].customer_id).toBe("selected-profile");
  });
  it("la bozza d'ordine nasce con stato, autore, IVA e rata con l'IVA", async () => {
    const mock = db(q => ({ data: q.table === "marketing_contacts" ? { id: eq(q,"id"), customer_profile_id: "selected-profile", first_name: "Selected" }
      : q.table === "order_statuses" ? { id: "stato-1" }
      : q.table === "automation_flows" ? { created_by: "autore-1" }
      : { id: "ordine-1" } }));
    expect((await action(mock, { item_id: "crea_bozza_ordine", cliente_id: chosen, importo: 1000, iva: 10 }, id, "company", {})).success).toBe(true);
    expect(mock.calls.find(q => q.table === "orders")!.steps.find(s => s[0] === "insert")![1]).toMatchObject({ current_status_id: "stato-1", created_by: "autore-1", vat_rate: 10, total_amount: 1000 });
    expect(mock.calls.find(q => q.table === "order_installments")!.steps.find(s => s[0] === "insert")![1]).toMatchObject({ order_id: "ordine-1", type: "balance", amount: 1100 });
  });
  it("cross-tenant source never falls back to another contact", async () => {
    const mock = db(() => ({ data: null }));
    expect(await resolveAutomationRecord(mock, "contact", id, "company", { entity_type: "invoice" })).toBeNull();
    expect(mock.calls).toHaveLength(1); expect(eq(mock.calls[0], "company_id")).toBe("company");
  });
  it("opportunity-linked condition uses the event record, not latest unrelated opportunity", async () => {
    const mock = db(q => ({ data: { id: eq(q,"id"), status: "won" } }));
    const result = await load("executeCondition")(mock, { variabile: "{{opportunita.status}}", operatore: "uguale", valore: "won" }, id, "company", { context_json: { payload: { opportunity_id: chosen } } });
    expect(result.branch).toBe("yes"); expect(eq(mock.calls.at(-1)!,"id")).toBe(chosen);
  });
  it("scheduled occurrence key includes flow, trigger and date", async () => {
    const mock = db(); const emit = load("emitEventOnce", {}, scheduler);
    const emitFor = (flow: string, occurrence: string) => emit(mock, "company", "birthday_reminder", id, "contact", { _automation_flow_id: flow, _automation_trigger_id: "trigger", _automation_occurrence: occurrence });
    await emitFor("a","2026"); await emitFor("a","2026"); await emitFor("b","2026"); await emitFor("a","2027");
    const keys = mock.calls.map(q => q.steps.find(s => s[0] === "insert")![1].dedup_key);
    expect(keys[0]).toBe(keys[1]); expect(new Set(keys).size).toBe(3);
  });
  it("scheduler unique conflict is a dedup, other errors are propagated", async () => {
    const emit = load("emitEventOnce", {}, scheduler);
    expect(await emit(db(() => ({ error: { code: "23505" } })), "c", "e", id, "contact", {})).toBe(false);
    await expect(emit(db(() => ({ error: new Error("db offline") })), "c", "e", id, "contact", {})).rejects.toThrow("db offline");
  });
  it("global scheduler rejects a normal user token", async () => {
    const verify = load("verifyCronOrAuth", {
      Deno: { env: { get: (k: string) => ({ SUPABASE_URL: "https://invalid.example", SUPABASE_ANON_KEY: "test" } as any)[k] } },
      secureHeaders: {}, getCorsHeaders: () => ({}), requireInternalSecret: () => { throw new Error("Internal authorization required"); },
    }, scheduler);
    await expect(verify(new Request("https://invalid.example", { headers: { Authorization: "Bearer user-token" } }))).rejects.toThrow("Internal authorization required");
  });
});

it('lets a valid trigger progress after a full batch of permanently failing older events',async()=>{
 const events=Array.from({length:101},(_,i)=>({id:String(i),company_id:'company',entity_id:'contact',entity_type:'contact',trigger_event:'contact_created',payload:{},processed:false,retry_at:0}));
 let handled=0;
 const mock=db(q=>{
  if(q.table!=='automation_trigger_events')return {data:[],error:null as null};
  if(has(q,'update')){const event=events.find(e=>e.id===eq(q,'id'))!;event.processed=false;return {data:[event],error:null as null};}
  return {data:events.filter(e=>!e.processed&&e.retry_at<=Date.now()).slice(0,100),error:null as null};
 });
 const originalRpc=mock.rpc.bind(mock);mock.rpc=async(name:string,args:Record<string,unknown>)=>{
  if(name==='commercial_automation_trigger_claim'){const event=events.find(e=>e.id===args.p_event)!;if(event.processed)return {data:false,error:null as null};event.processed=true;return {data:true,error:null as null};}
  if(name==='commercial_automation_trigger_retry'){const event=events.find(e=>e.id===args.p_event)!;event.processed=false;event.retry_at=Date.now()+120000;return {data:true,error:null as null};}
  return originalRpc(name,args);
 };
 const run=load('processTriggerEvents',{CommercialScopeDenied:class extends Error{},processWaitingTimeouts:async()=>{},resolveWaitingEnrollments:async()=>{},prendiInCarico:async(_db:unknown,_table:string,eventId:string)=>{const event=events.find(e=>e.id===eventId)!;if(event.processed)return {presa:false};event.processed=true;return {presa:true};},handleTrigger:async(_db:unknown,event:{source_event_id:string})=>{if(event.source_event_id!=='100')throw Error('Persistent malformed trigger');handled++;}});
 await run(mock);await run(mock);
 expect(handled).toBe(1);expect(events[100].processed).toBe(true);expect(events.slice(0,100).every(e=>!e.processed&&e.retry_at>Date.now())).toBe(true);
});

describe("automation audit regressions", () => {
  const item = { id: "queue", enrollment_id: "enrollment", flow_id: "flow", company_id: "company", entity_id: id, entity_type: "contact", context_json: { payload: {} } };
  it("worker and scheduler parse without syntax errors", () => {
    for (const source of [engine, scheduler]) expect((ts.createSourceFile("worker.ts", source, ts.ScriptTarget.Latest, true) as any).parseDiagnostics).toEqual([]);
  });
  it.each([
    ["order_overdue", "orders"], ["task_overdue", "tasks"], ["invoice_overdue", "invoices"],
    ["quote_expiring", "quotes"], ["quote_unanswered", "quotes"], ["manutenzione_scheduled", "piani_manutenzione"],
    ["contratto_manut_expiring", "contratti_manutenzione"], ["order_work_completed", "orders"],
    ["ticket_unanswered", "tickets"], ["contract_expiring", "hr_profili"], ["site_overdue", "orders"],
  ])("%s reports a %s query failure and continues other flows", async (trigger, table) => {
    const mock = db(q => {
      if (q.table === "automation_flows") return { data: [{ id: "bad", company_id: "company" }, { id: "good", company_id: "company" }] };
      if (q.table === "automation_nodes") return { data: [{ id: eq(q, "flow_id"), config_json: { trigger_event: eq(q, "flow_id") === "bad" ? trigger : "appointment_reminder", minutes_before: 60 } }] };
      if (q.table === table) return { data:null as null, error: { message: "database unavailable" } };
      if (q.table === "appointments" && q.steps.some(s => s[0] === "select" && String(s[1]).includes("calendar_id"))) return { data: [{ id: chosen, contact_id: id, appointment_date: "2030-01-01", appointment_time: "10:00" }] };
      return { data: [] };
    });
    const response = await loadSchedulerHandler(mock)(new Request("https://invalid.example", { method: "POST", body: "{}" }));
    expect(response.results.failed_triggers).toBe(1);
    expect(response.results.appointment_reminder).toBe(1);
  });
  it.each([
    ["2026-10-09T22:30:00Z", 0, "2026-10-10"],
    ["2026-03-28T23:30:00Z", 1, "2026-03-30"],
    ["2026-10-24T22:30:00Z", 1, "2026-10-26"],
    ["2026-10-09T22:30:00Z", -1, "2026-10-09"],
  ])("scheduled date-only cutoffs use Rome calendar days (%s, %s)", (at, offset, expected) => {
    expect(load("scheduledRomeDate", {}, scheduler)(offset, new Date(at))).toBe(expected);
  });
  it.each(["graph-read", "empty-graph", "enrollment", "run", "queue", "flow-read", "foreign-flow"])("direct cron/manual start cannot report success after %s failure", async failure => {
    const mock = db(q => {
      if (q.table === "automation_flows") return failure === "flow-read" ? { error: new Error("offline") } : { data: failure === "foreign-flow" ? null : { version: 3, status: "published" } };
      if (q.table === "automation_connections") return failure === "graph-read" ? { error: new Error("offline") } : { data: failure === "empty-graph" ? [] : [{ to_node_id: "next" }] };
      if (has(q, "update")) return { data: [] };
      if (q.table === "automation_enrollments") return failure === "enrollment" ? { error: new Error("offline") } : { data: { id: "enrollment" } };
      if ((q.table === "flow_execution_runs" && failure === "run") || (q.table === "automation_queue" && failure === "queue")) return { error: new Error("offline") };
      return { data: [] };
    });
    await expect(load("enrollFlowDirect", {}, scheduler)(mock, "flow", "company", "trigger", id, "contact", {})).rejects.toBeTruthy();
    if (["graph-read", "empty-graph", "flow-read", "foreign-flow"].includes(failure)) expect(mock.calls.some(q => has(q, "insert"))).toBe(false);
    if (["run", "queue"].includes(failure)) {
      const closed = mock.calls.find(q => q.table === "flow_execution_runs" && has(q, "update"))!;
      expect(closed.steps.find(s => s[0] === "update")![1]).toHaveProperty("ended_at");
      expect(closed.steps.find(s => s[0] === "update")![1]).not.toHaveProperty("completed_at");
      expect(mock.calls.some(q => q.table === "automation_enrollments" && has(q, "update"))).toBe(true);
    }
  });
  it("direct start registers the run before atomically queuing all initial branches", async () => {
    const mock = db(q => ({ data: q.table === "automation_flows" ? { version: 3, status: "published" } : q.table === "automation_connections" ? [{ to_node_id: "one" }, { to_node_id: "two" }] : q.table === "automation_enrollments" ? { id: "enrollment" } : [] }));
    expect(await load("enrollFlowDirect", {}, scheduler)(mock, "flow", "company", "trigger", id, "contact", { title: "Test" })).toBe("enrollment");
    const queued = mock.calls.filter(q => q.table === "automation_queue" && has(q, "insert"));
    expect(queued).toHaveLength(1);
    expect(queued[0].steps.find(s => s[0] === "insert")![1]).toHaveLength(2);
    expect(mock.calls.findIndex(q => q.table === "flow_execution_runs")).toBeLessThan(mock.calls.indexOf(queued[0]));
    expect(eq(mock.calls[0], "company_id")).toBe("company");
  });
  it("manual variables identify the authenticated starter, never a user supplied by the payload", async () => {
    const mock = db(q => ({ data: q.table === "automation_flows" ? { id: "flow", status: "published" } : [{ id: "trigger", node_type: "trigger" }] }));
    let passedPayload: any;
    let checkedCompany: any;
    const manual = load("handleManualRun", {
      getCorsHeaders: () => ({}), Deno: { env: { get: () => "internal-secret" } },
      requireAuth: async () => ({ userId: id, supabaseAdmin: mock }),
      requireCompanyAccess: async (_db: any, user: string, company: string) => { checkedCompany = [user, company]; },
      enrollFlowDirect: async (...args: any[]) => { passedPayload = args[6]; return "enrollment"; },
    }, scheduler);
    const response = await manual(new Request("https://invalid.example", { headers: { Authorization: "Bearer fake-unit-test" } }), mock,
      { flow_id: "flow", company_id: "company", entity_id: chosen, payload: { avviato_da: "spoofed", timestamp: "fake", title: "Test" } });
    expect(response.body.enrollment_id).toBe("enrollment");
    expect(checkedCompany).toEqual([id, "company"]);
    expect(passedPayload).toMatchObject({ avviato_da: id, title: "Test", manual: true });
    expect(new Date(passedPayload.timestamp).getTime()).toBeGreaterThan(Date.now() - 10000);
  });
  it("a malformed scheduled reminder does not abort the next flow", async () => {
    const mock = db(q => {
      if (q.table === "automation_flows") return { data: [{ id: "bad", company_id: "company" }, { id: "good", company_id: "company" }] };
      if (q.table === "automation_nodes") return { data: [{ id: eq(q, "flow_id"), config_json: { trigger_event: "appointment_reminder", minutes_before: eq(q, "flow_id") === "bad" ? -1 : 60 } }] };
      if (q.table === "appointments") return { data: [{ id: chosen, contact_id: id, appointment_date: "2030-01-01", appointment_time: "10:00" }] };
      throw new Error("Unexpected scheduler query " + q.table);
    });
    const ast = ts.createSourceFile("scheduler.ts", scheduler, ts.ScriptTarget.Latest, true);
    const statement = ast.statements.find(n => ts.isExpressionStatement(n) && ts.isCallExpression(n.expression) && n.expression.expression.getText(ast) === "serveConMetricheRapida") as ts.ExpressionStatement;
    const handlerText = (statement.expression as ts.CallExpression).arguments[1].getText(ast);
    const code = ts.transpileModule(`const handler = ${handlerText};`, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
    let emitted = 0;
    const handler = vm.runInNewContext(`${code};handler`, { Date, console: { error() {} }, createClient: () => mock,
      Deno: { env: { get: () => "test" } }, verifyCronOrAuth: async () => {}, resolveTriggerEvent, SCHEDULED_EVENT_MAP: {},
      romaVersoUtc: () => new Date(Date.now() + 30 * 60000), emitEventOnce: async () => { emitted++; return true; },
      jsonResponse: (body: any) => body, errorResponse: (message: string) => { throw new Error(message); },
    });
    const response = await handler(new Request("https://invalid.example", { method: "POST", body: JSON.stringify({ mode: "appointment_triggers_only" }) }));
    expect(response.results.failed_triggers).toBe(1);
    expect(response.results.appointment_reminder).toBe(1);
    expect(emitted).toBe(1);
  });
  it.each(["pending", "processing", "waiting"])("does not close an enrollment while another step is %s", async status => {
    const mock = db(q => ({ data: q.table === "automation_queue" ? [{ id: "sibling", status }] : [] }));
    await load("completeEnrollmentIfIdle")(mock, item);
    expect(mock.calls.some(q => has(q, "update"))).toBe(false);
    expect(eq(mock.calls[0], "company_id")).toBe("company");
    expect(eq(mock.calls[0], "flow_id")).toBe("flow");
  });
  it("closes only an active/waiting enrollment after the last branch", async () => {
    let runsClosed = 0;
    const mock = db(q => ({ data: q.table === "automation_queue" ? [] : [{ id: "enrollment" }] }));
    await load("completeEnrollmentIfIdle", { completeExecutionRun: async () => { runsClosed++; } })(mock, item);
    expect(runsClosed).toBe(1);
    const write = mock.calls.find(q => has(q, "update"))!;
    expect(write.steps).toContainEqual(["in", "status", ["active", "waiting"]]);
  });
  it("pause/removal winning the final update is preserved", async () => {
    let runsClosed = 0;
    await load("completeEnrollmentIfIdle", { completeExecutionRun: async () => { runsClosed++; } })(db(), item);
    expect(runsClosed).toBe(0);
  });
  it("a queue read failure cannot be interpreted as an empty queue", async () => {
    const mock = db(() => ({ error: new Error("offline") }));
    await expect(load("completeEnrollmentIfIdle")(mock, item)).rejects.toThrow("offline");
    expect(mock.calls.some(q => has(q, "update"))).toBe(false);
  });
  it("a leaf cannot directly terminate an enrollment", async () => {
    const mock = db();
    await load("queueNextNodes")(mock, item, { id: "leaf", node_type: "action" }, { success: true });
    expect(mock.calls.some(q => q.table === "automation_enrollments")).toBe(false);
  });
  it("drip queues every repeat and propagates insertion errors", async () => {
    const resolver = (q: Call): any => ({ data: q.table === "automation_connections" ? [{ to_node_id: "leaf" }] : [], error: null });
    const mock = db(resolver);
    await load("queueNextNodes")(mock, item, { id: "drip", node_type: "action" }, { isDrip: true, dripCount: 3, dripIntervalMs: 60000 });
    expect(mock.calls.filter(q => has(q, "insert"))).toHaveLength(3);
    const failed = db(q => has(q, "insert") ? { error: new Error("insert failed") } : resolver(q));
    await expect(load("queueNextNodes")(failed, item, { id: "drip" }, { isDrip: true, dripCount: 3 })).rejects.toThrow("insert failed");
  });
  it.each([
    ["2026-10-24T12:00:00Z", "2026-10-25T08:00:00.000Z"],
    ["2026-03-28T12:00:00Z", "2026-03-29T07:00:00.000Z"],
  ])("until 09:00 uses local clock through DST from %s", async (now, expected) => {
    class FixedDate extends Date { constructor(value?: any) { super(value ?? now); } static now() { return new Date(now).getTime(); } }
    const execute = load("executeDelay", { Date: FixedDate, romaVersoUtc, leggiSettimane, leggiPeriodi, giornoAmmesso });
    const result = await execute({ delay_tipo: "fino_a", delay_orario: "09:00", delay_giorni_settimana: [0, 1, 2, 3, 4, 5, 6] });
    expect(result.success).toBe(true);
    expect(result.output.execute_at).toBe(expected);
  });
  it("ends-with from the condition editor executes correctly", async () => {
    const mock = db(() => ({ data: { id, email: "mario@azienda.it" } }));
    const result = await load("executeCondition")(mock, { condizioni: [{ campo: "contatto.email", operatore: "finisce_con", valore: "@azienda.it" }] }, id, "company", item);
    expect(result.branch).toBe("yes");
  });
  it("an empty condition fails instead of silently taking the no branch", async () => {
    expect((await load("executeCondition")(db(), {}, id, "company", item)).success).toBe(false);
  });
  it("payment context follows stored invoice FK to the actual customer", async () => {
    const mock = db(q => ({ data: q.table === "invoice_payments" ? { id, invoice_id: "invoice" } : q.table === "invoices" ? { id: "invoice", client_id: chosen } : { id: chosen, email: "customer@example.it" } }));
    const queue = { entity_type: "payment", context_json: { payload: { fattura_id: "untrusted" } } };
    expect((await resolveAutomationRecord(mock, "contact", id, "company", queue)).id).toBe(chosen);
    expect(eq(mock.calls.find(q => q.table === "invoices")!, "id")).toBe("invoice");
    expect(mock.calls.every(q => eq(q, "company_id") === "company")).toBe(true);
  });
  it("a missing/cross-tenant payment cannot borrow a customer from the payload", async () => {
    expect(await resolveAutomationRecord(db(() => ({ data: null })), "contact", id, "company", { entity_type: "payment", context_json: { payload: { contact_id: chosen, fattura_id: chosen } } })).toBeNull();
  });
  it("fixed appointments resolve variables and reserve through the selected calendar", async () => {
    const mock=db(q=>({data:q.table==="marketing_contacts"?{id,first_name:"Mario"}:q.table==="marketing_calendars"?{id:chosen,is_active:true}:{id:"appointment"}}));
    let booking:any;
    const execute=load("executeAction",{prenotaSuCalendario:async(_db:any,args:any)=>{booking=args;return{ok:true,appointmentId:chosen};}});
    const result=await execute(mock,{item_id:"crea_appuntamento",titolo:"Chiama {{contatto.full_name}}",contact_id:"{{contatto.id}}",calendario_id:chosen,giorni_da_oggi:0},id,"company",{...item,context_json:{payload:{"contatto.full_name":"Mario Rossi"}}});
    expect(result.success).toBe(true);expect(booking).toMatchObject({titolo:"Chiama Mario Rossi",contactId:id,calendarId:chosen,companyId:"company"});expect(mock.calls.some(q=>q.table==="appointments"&&has(q,"insert"))).toBe(false);
  });
  it.each([null, { id: chosen, is_active: false }])("refuses unavailable calendars: %j", async calendar => {
    const mock = db(q => ({ data: q.table === "marketing_contacts" ? { id } : calendar }));
    expect((await action(mock, { item_id: "crea_appuntamento", calendario_id: chosen }, id, "company", item)).success).toBe(false);
    expect(mock.calls.some(q => has(q, "insert"))).toBe(false);
  });
  it("AI honors the selected agent and carries the trigger context to email", async () => {
    let router: any; let dispatched: any;
    const mock = db(q => ({ data: q.table === "marketing_contacts" ? { id, first_name: "Mario", email: "mario@example.it" } : { id: chosen, system_prompt: "Sei il consulente serramenti." } }));
    const worker = load("executeAction", {
      aiRouterComplete: async (params: any) => { router = params; return { content: "SUBJECT: Prova\nBODY: Testo" }; },
      resolveContactText: async (_db: any, text: string) => text,
      executeSendEmail: async (...args: any[]) => { dispatched = args; return { success: true }; },
      queueSafeId: () => "test", Deno: { env: { get: () => "https://invalid.example" } },
    });
    expect((await worker(mock, { item_id: "esegui_agente_ai", agent_id: chosen }, id, "company", item)).success).toBe(true);
    expect(router.messages[0].content).toContain("Sei il consulente serramenti.");
    expect(dispatched[4]).toBe(item);
    expect(eq(mock.calls.find(q => q.table === "ai_agents")!, "company_id")).toBe("company");
  });
  // 10/11/2026: gli agenti creati dalla pagina Agenti AI stanno in
  // `ai_agents_v2`, non in `ai_agents` (vuota su tutta la piattaforma). Qui si
  // guardava solo la vecchia: su Il Bagno Group il nodo «Bot AI prenotazione —
  // Giusy» rispondeva «Agente AI non trovato per questa azienda».
  it("AI finds an agent that only exists in ai_agents_v2", async () => {
    let router: any;
    const mock = db(q => ({
      data: q.table === "marketing_contacts" ? { id, first_name: "Mario", email: "mario@example.it" }
        : q.table === "ai_agents_v2" ? { id: chosen, system_prompt: "Sei Giusy del bagno." }
        :null as null,
    }));
    const worker = load("executeAction", {
      aiRouterComplete: async (params: any) => { router = params; return { content: "SUBJECT: Prova\nBODY: Testo" }; },
      resolveContactText: async (_db: any, text: string) => text,
      executeSendEmail: async () => ({ success: true }),
      queueSafeId: () => "test", Deno: { env: { get: () => "https://invalid.example" } },
    });
    expect((await worker(mock, { item_id: "esegui_agente_ai", agent_id: chosen }, id, "company", item)).success).toBe(true);
    expect(router.messages[0].content).toContain("Sei Giusy del bagno.");
    expect(eq(mock.calls.find(q => q.table === "ai_agents_v2")!, "company_id")).toBe("company");
  });
  it("AI cannot invoke a missing/foreign agent or bypass SMS opt-out", async () => {
    let calls = 0;
    const worker = load("executeAction", {
      aiRouterComplete: async () => { calls++; return { content: "Testo" }; }, resolveContactText: async (_db: any, text: string) => text,
      queueSafeId: () => "test", Deno: { env: { get: () => "https://invalid.example" } },
      executeAction: (...args: any[]) => action(...args),
    });
    const foreign = db(q => ({ data: q.table === "marketing_contacts" ? { id } : null }));
    expect((await worker(foreign, { item_id: "esegui_agente_ai", agent_id: chosen }, id, "company", item)).success).toBe(false);
    expect(calls).toBe(0);
    const optedOut = db(() => ({ data: { id, phone: "+393331234567", optout_sms: true } }));
    const result = await worker(optedOut, { item_id: "esegui_agente_ai", ai_channel: "sms" }, id, "company", item);
    expect(result.success).toBe(false);
    expect(result.error).toContain("opted out");
  });
});

describe("superadmin actions: real handlers with isolated providers", () => {
  const actorId = "00000000-0000-4000-a000-000000000003";
  const queue = { id: "queue-1", flow_id: "flow", entity_type: "company", context_json: { payload: { "azienda.id": id, "azienda.email": "admin@example.it" } } };
  const globals = {
    PLATFORM_ADMIN_COMPANY_ID, PLATFORM_ACTION_IDS, COMPANY_ONLY_ACTION_IDS, PLATFORM_EVENTS, isPlatformCompany,
    flowAuthorIsAllowedSuperAdmin: async () => true,
    resolveUserEmail: async () => "admin@example.it",
    escapeEmailValue, generateTempPassword: () => "test-password-never-sent",
    swallow: async (p: Promise<unknown>) => { try { await p; } catch { /* Optional test side effects deliberately ignore rejected promises. */ } },
    emitPlatformEvent: async () => true,
    creaFasiCommessa: async () => ({ fasi: 4 }),
    platformCompanyAdmin: async () => ({ userId: actorId, email: "admin@example.it" }),
    platformSubscriptionPlan,
    emailContentEmpty,
    brandEmailBody: async (_s: unknown, _c: unknown, body: string) => ({ html: body, text: body }),
    sendEmailUnified: async () => ({ ok: true }),
  };
  const platformDb = (resolver?: (q: Call) => any) => db(q => {
    if (q.table === "companies" && !has(q, "insert")) return { data: { id, email: "admin@example.it" }, error: null };
    if (q.table === "automation_flows") return { data: { created_by: actorId }, error: null };
    return resolver?.(q) ?? { data: { id: chosen }, error: null };
  });
  const run = (mock: any, cfg: Record<string, any>, overrides = {}, item = queue) => load("executeAction", { ...globals, ...overrides })(mock, cfg, id, PLATFORM_ADMIN_COMPANY_ID, item);
  it("never treats a CRM contact ID as an existing target company", async () => {
    const mock = platformDb();
    const result = await run(mock, { item_id: "aggiungi_nota_azienda", testo: "Note" }, {}, { ...queue, entity_type: "contact", context_json: { payload: {} } } as any);
    expect(result.success).toBe(false);
    expect(mock.calls.some(q => has(q, "insert"))).toBe(false);
  });
  it("rejects company actions in the platform area and vice versa", async () => {
    const fn = load("executeAction", globals);
    expect((await fn(db(), { item_id: "crea_cantiere" }, id, PLATFORM_ADMIN_COMPANY_ID, queue)).success).toBe(false);
    expect((await fn(db(), { item_id: "crea_account_azienda" }, id, id, queue)).success).toBe(false);
    expect((await fn(db(), { item_id: "invia_whatsapp_locale" }, id, id, queue)).success).toBe(false);
  });
  it("local WhatsApp cannot read a foreign or trashed contact", async () => {
    const mock = db(() => ({ data:null as null, error: { message: "not found" } }));
    const wa = load("executeSendWhatsAppLocale", { OPENWA_PLATFORM_COMPANY_ID: PLATFORM_ADMIN_COMPANY_ID });
    expect((await wa(mock, {}, id, PLATFORM_ADMIN_COMPANY_ID)).success).toBe(false);
    expect(eq(mock.calls[0], "company_id")).toBe(PLATFORM_ADMIN_COMPANY_ID);
    expect(mock.calls[0].steps).toContainEqual(["is", "deleted_at", null]);
  });
  it("requires the current role as well as the email allowlist and platform-owned flow", async () => {
    const guard = load("flowAuthorIsAllowedSuperAdmin", { PLATFORM_ADMIN_COMPANY_ID, resolveUserEmail: async () => "allowed@example.it", isSuperAdminEmailAllowed: () => true });
    const missingRole = db(q => ({ data: q.table === "automation_flows" ? { created_by: actorId } :null as null, error: null }));
    expect(await guard(missingRole, "flow")).toBe(false);
    expect(eq(missingRole.calls[0], "company_id")).toBe(PLATFORM_ADMIN_COMPANY_ID);
    const allowed = db(q => ({ data: q.table === "automation_flows" ? { created_by: actorId } : { user_id: actorId }, error: null }));
    expect(await guard(allowed, "flow")).toBe(true);
    const forbidden = load("flowAuthorIsAllowedSuperAdmin", { PLATFORM_ADMIN_COMPANY_ID, resolveUserEmail: async () => "forbidden@example.it", isSuperAdminEmailAllowed: () => false });
    expect(await forbidden(allowed, "flow")).toBe(false);
  });
  it("emails use platform branding/sender, do not charge tenant credits, and surface provider failure", async () => {
    let args: any, brandingId: any;
    const result = await run(platformDb(), { item_id: "invia_email_admin_azienda", oggetto: "Prova", corpo: "Ciao" }, {
      brandEmailBody: async (_s: unknown, company: string, body: string) => { brandingId = company; return { html: body, text: body }; },
      sendEmailUnified: async (input: any) => { args = input; return { ok: false, status: 503 }; },
    });
    expect(result.success).toBe(false); expect(brandingId).toBe(PLATFORM_ADMIN_COMPANY_ID);
    expect(args).toMatchObject({ companyId: id, platformSender: true, skipCredits: true });
  });
  it("email team notifications actually send emails; no in-app insert is substituted", async () => {
    const mock = platformDb(q => q.table === "user_roles" ? { data: [{ user_id: actorId }], error: null } : undefined);
    let sent = 0;
    const result = await run(mock, { item_id: "invia_notifica_team_admin", canale: "email", messaggio: "Prova" }, { sendEmailUnified: async () => { sent++; return { ok: true }; } });
    expect(result.success).toBe(true); expect(sent).toBe(1);
    expect(mock.calls.some(q => q.table === "notifications" && has(q, "insert"))).toBe(false);
  });
  it("failed team notifications or role reads cannot report green success", async () => {
    const mock = platformDb(q => q.table === "user_roles" ? { data: [{ user_id: actorId }], error: null } : undefined);
    expect((await run(mock, { item_id: "invia_notifica_team_admin", canale: "email" }, { sendEmailUnified: async () => ({ ok: false }) })).success).toBe(false);
    const broken = platformDb(q => q.table === "user_roles" ? { data:null as null, error: { message: "read failed" } } : undefined);
    expect((await run(broken, { item_id: "invia_notifica_team_admin" })).success).toBe(false);
  });
  it("CS tasks and notes record the actual flow author", async () => {
    for (const cfg of [{ item_id: "crea_cs_task", titolo: "Follow up", scadenza_giorni: 0 }, { item_id: "aggiungi_nota_azienda", testo: "Nota" }]) {
      const mock = platformDb();
      expect((await run(mock, cfg)).success).toBe(true);
      const insert = mock.calls.find(q => has(q, "insert"))!;
      const row = insert.steps.find(s => s[0] === "insert")![1];
      expect(row.created_by ?? row.author_id).toBe(actorId);
    }
  });
  it("a missing provisioning plan fails before an auth user is created", async () => {
    let created = false;
    const mock: any = platformDb(q => q.table === "subscription_plans" ? { data:null as null, error: null } : undefined);
    mock.auth = { admin: { createUser: async () => { created = true; } } };
    expect((await run(mock, { item_id: "crea_account_azienda", piano: "missing", email: "new@example.it" })).success).toBe(false);
    expect(created).toBe(false);
  });
  const provisioning = (roleFails = false) => {
    const mock: any = db(q => {
      if (q.table === "subscription_plans") return { data: { id: chosen, trial_days: 14 }, error: null };
      if (q.table === "user_roles" && roleFails) return { data:null as null, error: { message: "role failed" } };
      return { data: { id: chosen }, error: null };
    });
    let deleted = 0;
    mock.auth = { admin: { createUser: async (): Promise<{ data: { user: { id: string } }; error: null }> => ({ data: { user: { id: actorId } }, error: null }), deleteUser: async () => { deleted++; return {}; }, generateLink: async (): Promise<{ data: { properties: { action_link: string } }; error: null }> => ({ data: { properties: { action_link: "https://example.test/one-use-link" } }, error: null }) } };
    return { mock, deleted: () => deleted };
  };
  it.each([0, "0"])("preserves explicit zero trial even when the plan defaults to 14 days: %s", async trial => {
    const { mock } = provisioning();
    const result = await run(mock, { item_id: "crea_account_azienda", piano: "pro", email: "new@example.it", trial_giorni: trial, invia_credenziali: "no" });
    expect(result.success).toBe(true);
    const companyInsert = mock.calls.find((q: Call) => q.table === "companies" && has(q, "insert"));
    const row = companyInsert.steps.find((s: any[]) => s[0] === "insert")[1];
    expect(row.status).toBe("active"); expect(row.trial_ends_at).toBeNull();
  });
  it("role failure is rolled back and never emits a successful new-company event", async () => {
    const { mock, deleted } = provisioning(true); let events = 0;
    const result = await run(mock, { item_id: "crea_account_azienda", piano: "pro", email: "new@example.it" }, { emitPlatformEvent: async () => { events++; return true; } });
    expect(result.success).toBe(false); expect(deleted()).toBe(1); expect(events).toBe(0);
  });
  it("access email includes a personal recovery link, not the generated password", async () => {
    const { mock } = provisioning(); let email: any;
    const result = await run(mock, { item_id: "crea_account_azienda", piano: "pro", email: "new@example.it", nome: "<script>x</script>" }, { sendEmailUnified: async (args: any) => { email = args; return { ok: true }; } });
    expect(result.success).toBe(true); expect(email.html).toContain("one-use-link");
    expect(email.html).not.toContain("test-password-never-sent"); expect(email.html).not.toContain("<script>");
    expect(email).toMatchObject({ platformSender: true, skipCredits: true });
  });
  it("provisioning delivery failures report the created account for recovery without falsely succeeding", async () => {
    const { mock } = provisioning();
    const result = await run(mock, { item_id: "crea_account_azienda", piano: "pro", email: "new@example.it" }, { sendEmailUnified: async () => ({ ok: false }) });
    expect(result.success).toBe(false); expect(result.output["nuovo_account.id"]).toBe(chosen);
  });
  it("invoice retries reuse the same charge, honor a zero-day deadline and never overwrite paid records", async () => {
    let invoice: any = null;
    const mock = platformDb(q => {
      if (q.table === "subscription_invoices") {
        if (has(q, "insert")) { invoice = { ...q.steps.find(s => s[0] === "insert")![1], id: chosen }; return { data: invoice, error: null }; }
        return { data: invoice, error: null };
      }
    });
    const cfg = { item_id: "invia_fattura", importo: 12, scadenza_giorni: 0, invia_email: "no" };
    expect((await run(mock, cfg)).success).toBe(true); expect((await run(mock, cfg)).success).toBe(true);
    expect(invoice.period_end).toBe(invoice.period_start);
    expect(invoice.stripe_invoice_id).toBe("manual_automation_queue-1");
    expect(mock.calls.filter(q => q.table === "subscription_invoices" && has(q, "insert"))).toHaveLength(1);
    expect(mock.calls.some(q => has(q, "update"))).toBe(false);
  });
  it("invoice email failure is not swallowed and the email does not pretend to be a fiscal invoice", async () => {
    let email: any;
    const result = await run(platformDb(q => q.table === "subscription_invoices" ? { data: has(q, "insert") ? { id: chosen } :null as null, error: null } : undefined),
      { item_id: "invia_fattura", importo: 12, descrizione: "<script>x</script>" },
      { sendEmailUnified: async (input: any) => { email = input; return { ok: false }; } });
    expect(result.success).toBe(false); expect(email.html).toContain("non è una fattura fiscale");
    expect(email.html).not.toContain("<script>");
  });
  it("onboarding respects a selected real template and updates CS on the existing default path", async () => {
    const mock = platformDb(q => {
      if (q.table === "onboarding_templates") return { data: { id: chosen }, error: null };
      if (q.table === "company_onboarding") return { data: has(q, "update") ? null : { id: "onboarding", template_id: chosen, status: "in_progress" }, error: null };
      if (q.table === "user_roles") return { data: { user_id: actorId }, error: null };
    });
    const result = await run(mock, { item_id: "attiva_onboarding", sequenza: chosen, assegna_cs: actorId });
    expect(result.success).toBe(true);
    expect(eq(mock.calls.find(q => q.table === "onboarding_templates")!, "id")).toBe(chosen);
    expect(mock.calls.find(q => q.table === "company_onboarding" && has(q, "update"))?.steps.find(s => s[0] === "update")?.[1]).toEqual({ assigned_cs: actorId });
    expect(mock.calls.some(q => q.table === "company_onboarding" && has(q, "insert"))).toBe(false);
  });
  it("onboarding never replaces a different existing template or clears its progress", async () => {
    const mock = platformDb(q => q.table === "onboarding_templates" ? { data: { id: chosen }, error: null } : q.table === "company_onboarding" ? { data: { id: "onboarding", template_id: id, status: "in_progress" }, error: null } : undefined);
    expect((await run(mock, { item_id: "attiva_onboarding", sequenza: chosen })).success).toBe(false);
    expect(mock.calls.some(q => has(q, "update") || has(q, "delete"))).toBe(false);
  });
  it("new onboarding exposes its persisted ID to later nodes", async () => {
    const mock = platformDb(q => q.table === "onboarding_templates" ? { data: { id: chosen } } : q.table === "company_onboarding" ? { data: has(q, "insert") ? { id: chosen } : null } : undefined);
    expect(await run(mock, { item_id: "attiva_onboarding", sequenza: chosen })).toMatchObject({ success: true, output: { "onboarding.id": chosen } });
  });
  it.each(["crea_cs_task", "invia_fattura", "attiva_onboarding"])("a write without a persisted ID cannot appear successful: %s", item_id => {
    const mock = platformDb(q => has(q, "insert") ? { data:null as null, error: null } : q.table === "onboarding_templates" ? { data: { id: chosen } } : { data: null });
    return run(mock, { item_id, titolo: "Prova", importo: 12, invia_email: "no", sequenza: chosen }).then((result: any) => expect(result.success).toBe(false));
  });
  it("paid charges succeed without reading an email or sending another notice", async () => {
    const mock = platformDb(q => q.table === "subscription_invoices" ? { data: { id: chosen, company_id: id, amount_due: 1200, status: "paid" } } : undefined);
    let sent = 0;
    const result = await run(mock, { item_id: "invia_fattura", importo: 12 }, { sendEmailUnified: async () => { sent++; return { ok: true }; } });
    expect(result).toMatchObject({ success: true, output: { already_paid: true } });
    expect(sent).toBe(0);
    expect(mock.calls.filter(q => q.table === "companies")).toHaveLength(1); // target existence only
  });
  it("automatic plan changes use the shared Stripe/audit implementation and propagate its failures", async () => {
    const mock = platformDb(q => q.table === "subscription_plans" ? { data: { id: chosen, slug: "pro" }, error: null } : undefined);
    let args: any;
    const result = await run(mock, { item_id: "cambia_piano_azienda", nuovo_piano: "pro" }, { changeCompanyPlan: async (...input: any[]) => { args = input; return new Response(JSON.stringify({ error: "Stripe unavailable" }), { status: 502 }); } });
    expect(result.success).toBe(false); expect(result.error).toContain("Stripe");
    expect(args.slice(1)).toEqual([actorId, { company_id: id, new_plan_id: chosen }]);
    expect(mock.calls.some(q => q.table === "companies" && has(q, "update"))).toBe(false);
  });
});

describe("Solaria bridge is wired into the real worker", () => {
  const company = "3f52a5ed-0b4f-4f8f-8b92-a13f3361e474";
  const flowId = "10000000-0000-4000-8000-000000000002";
  const queue = { id, flow_id: flowId, current_node_id: chosen, entity_type: "contact", context_json: { payload: { message: "Sì, mi interessa" } } };
  const migration = { migration_source_node_id: "source-node" };
  it("executes a migrated note through executeAction rather than the unknown-action fallback", async () => {
    const mock = db(q => ({ data: q.table === "automation_flows" ? { id: flowId, company_id: company, created_by: chosen } :null as null, error: null }));
    const execute = load("executeAction", { resolveAutomationRecord: async () => ({ id, company_id: company }), resolveContactText: async (_db: unknown, text: string) => text });
    const result = await execute(mock, { ...migration, item_id: "squadd_add_notes", migration_note_text: "Nota di collaudo" }, id, company, queue);
    expect(result).toMatchObject({ success: true, output: { action: "add_contact_note", note_id: id } });
    expect(mock.calls.find(q => q.table === "marketing_contact_notes" && has(q, "insert"))?.steps.find(s => s[0] === "insert")?.[1])
      .toMatchObject({ company_id: company, contact_id: id, content: "Nota di collaudo", automatica: true });
  });
  it("evaluates the actual reply event without loading an unrelated record", async () => {
    const condition = load("executeCondition", { resolveAutomationRecord: async () => { throw new Error("Unrelated record requested"); } });
    const result = await condition(db(), { ...migration, condizioni: [{ campo: "trigger.message", operatore: "contiene", valore: "interessa" }] }, id, company, queue);
    expect(result).toMatchObject({ success: true, branch: "yes" });
  });
  it("keeps the migrated twelve-hour timeout in the actual wait action", async () => {
    const result = await action(db(), { ...migration, item_id: "wait_for_event", await_event: "whatsapp_received", timeout_days: 1,
      migration_timeout_override_hours: 12, migration_timeout_hours: 12, delay_unita: "ore", delay_durata: 12 }, id, company, queue);
    expect(result).toMatchObject({ success: true, isWaiting: true, timeoutDays: 0.5 });
  });
  it("saves the migrated calendar date through the atomic custom-field contract", async () => {
    const mock = db(q => {
      if (q.table === "automation_flows") return { data: { id: flowId, created_by: chosen }, error: null };
      if (q.table === "marketing_custom_fields") return { data: { id: chosen, company_id: company, object_type: "contact", field_type: "date", deleted_at: null }, error: null };
      if (q.table === "marketing_contact_field_values") return { data: has(q, "upsert") ? q.steps.find(s => s[0] === "upsert")![1] :null as null, error: null };
      if(q.table === "automation_write_custom_field")return {data:chosen,error:null as null};
      throw new Error("Unexpected database access: " + q.table);
    });
    const execute = load("executeAction", { resolveAutomationRecord: async () => ({ id, company_id: company }) });
    const result = await execute(mock, { ...migration, item_id: "aggiorna_campo", migration_value: "Data attuale", campo: "custom_field." + chosen }, id, company, queue);
    expect(result).toMatchObject({ success: true, output: { field_id: chosen, entity_id: id } });
    expect(result.output.value).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(mock.calls.find(q => q.table === "automation_write_custom_field")?.steps[0][1]).toMatchObject({p_company:company,p_entity_id:id,p_field_id:chosen,p_flow_path:[flowId]});
    expect(mock.calls.find(q => q.table === "marketing_custom_fields")?.steps).toContainEqual(["eq", "company_id", company]);
  });

});

describe("authenticated incoming webhook routing",()=>{
 it("restricts an inbox event to its configured company and destination flow",async()=>{
  const mock=db();await load("handleTrigger")(mock,{trigger_event:"webhook_received",company_id:id,entity_id:chosen,entity_type:"contact",payload:{_webhook_flow_id:chosen}});
  expect(mock.calls.find(q=>q.table==="automation_flows")?.steps).toContainEqual(["eq","company_id",id]);
  expect(mock.calls.find(q=>q.table==="automation_flows")?.steps).toContainEqual(["eq","id",chosen]);
 });
 it("does not broadcast an incoming webhook without a destination",async()=>{
  const mock=db();const result=await load("handleTrigger")(mock,{trigger_event:"webhook_received",company_id:id,entity_id:chosen,payload:{}});expect(result.status).toBe(400);expect(mock.calls).toHaveLength(0);
 });
 it("matches only the selected endpoint",()=>{expect(matchesAutomationTriggerConfig({webhook_endpoint_id:id},{webhook_endpoint_id:chosen})).toBe(false);expect(matchesAutomationTriggerConfig({webhook_endpoint_id:id},{webhook_endpoint_id:id})).toBe(true);});
});


describe.each([
  ["Locale", "company_whatsapp_locale_message_received", "openwa"],
  ["Meta", "company_whatsapp_meta_message_received", "meta"],
])("existing provider-specific %s waits retain their legacy transitions", (_label, canonical, provider) => {
  const start = "2026-12-01T10:00:00.000Z";
  function waiting(eventPatch: Record<string, unknown> = {}, payloadPatch: Record<string, unknown> = {}) {
    const item = { id: "queue", flow_id: "flow", enrollment_id: "enrollment", company_id: "company", entity_id: id, current_node_id: "next", context_json: { waiting_for: canonical, await_event: canonical, await_session_id: chosen, wait_started_at: start, wait_node_id: "wait" } };
    const mock = db(q => {
      if(q.table==="commercial_automation_resolve_wait")return {data:{resolved:true},error:null as null};
      if (has(q, "insert")) return { data: [{ id: "successor" }], error: null as null };
      if (has(q, "update")) return { data: [{ id: "updated" }], error: null as null };
      if (q.table === "automation_queue") return { data: eq(q,"status") === "waiting" ? [item] : [{ id: "successor" }], error: null as null };
      if (q.table === "automation_enrollments") return { data: { status: "waiting" }, error: null as null };
      if (q.table === "automation_connections") return { data: [{ from_node_id: "wait", to_node_id: "next", label: "event" }], error: null as null };
      throw new Error(`Unexpected waiting query ${q.table}`);
    });
    const event = { id:"persisted-event", entity_id: id, company_id: "company", trigger_event: canonical, created_at: "2026-12-01T10:00:01.000Z", ...eventPatch, payload: { provider, ...(provider === "openwa" ? { session_id: chosen } : { wa_number_id: chosen }), ...payloadPatch } };
    const run = () => load("resolveWaitingEnrollments", { canResumeAutomationEnrollment: load("canResumeAutomationEnrollment"), prendiInCarico })(mock, event);
    return { mock, run };
  }
  it.each([
    ["matching reply", {}, {}, true],
    ["reply exactly at lower time bound", { created_at: start }, {}, true],
    ["wrong provider", {}, { provider: "other" }, false],
    ["wrong session/number", {}, { session_id: id, wa_number_id: id }, false],
    ["reply predating this wait", { created_at: "2026-12-01T09:59:59.999Z" }, {}, false],
    ["missing event time", { created_at: undefined }, {}, false],
    ["invalid event time", { created_at: "invalid" }, {}, false],
    ["legacy event", { trigger_event: "whatsapp_message_received" }, {}, false],
    ["redacted source", {}, { redacted: true }, false],
    ["STOP before this wait", { created_at: "2026-12-01T09:00:00.000Z" }, { optout: true }, false],
  ])("%s uses the real matching helper before any claim or successor", async (_scenario, eventPatch, payloadPatch, matches) => {
    const { mock, run } = waiting(eventPatch as Record<string, unknown>, payloadPatch as Record<string, unknown>);
    await run();
    expect(mock.calls[0].steps[0][1].p_company).toBe("company");
    expect(mock.calls[0].steps[0][1].p_entity).toBe(id);
    expect(mock.calls.filter(q => q.table === "commercial_automation_resolve_wait")).toHaveLength(matches ? 1 : 0);
    expect(mock.calls.some(q => has(q,"insert") || has(q,"update"))).toBe(false);
    if (!matches) expect(mock.calls.some(q => has(q,"update"))).toBe(false);
  });
  it("a current scoped STOP cancels early without claiming or loading the event branch", async () => {
    const { mock, run } = waiting({}, { optout: true });
    await run();
    expect(mock.calls.some(q => q.table === "automation_connections")).toBe(false);
    expect(mock.calls.some(q => has(q,"insert"))).toBe(false);
    expect(mock.calls.some(q => q.steps.some(s => s[0] === "update" && s[1].status === "processing"))).toBe(false);
    expect(mock.calls.find(q=>q.table==="commercial_automation_resolve_wait")?.steps[0][1]).toMatchObject({p_company:"company",p_wait:"queue",p_event:"persisted-event",p_timeout:false});
    expect(mock.calls.some(q=>has(q,"insert")||has(q,"update"))).toBe(false);
  });
});


describe.each(["company_whatsapp_locale_message_received", "company_whatsapp_meta_message_received"])("atomic %s waits", canonical => {
  it("delegates reply, cancellation and timeout races to the persisted transactional RPC", async () => {
    const item = { id: "waiting", company_id: "company", entity_id: id, context_json: { waiting_for: canonical, whatsapp_wait_source_id: "source" } };
    const mock = db(q => q.table === "automation_queue" ? { data: [item] } : q.table === "commercial_automation_whatsapp_wait" ? { data: { resolved: true, branch: "event" } } : { data: [] });
    await load("resolveWaitingEnrollments")(mock, { company_id: "company", entity_id: id, trigger_event: canonical });
    expect(mock.calls.find(q => q.table === "commercial_automation_whatsapp_wait")?.steps[0][1]).toEqual({ p_company_id: "company", p_wait_id: "waiting", p_timeout: false });
    expect(mock.calls.some(q => has(q,"insert") || has(q,"update"))).toBe(false);
  });
  it("does not fall back to nontransactional writes if authorization fails", async () => {
    const mock = db(q => q.table === "automation_queue" ? { data: [{ id: "waiting", company_id: "company", context_json: { waiting_for: canonical, whatsapp_wait_source_id: "source" } }] } : { error: new Error("revoked") });
    await expect(load("resolveWaitingEnrollments")(mock, { company_id: "company", entity_id: id, trigger_event: canonical })).rejects.toThrow("revoked");
    expect(mock.calls.some(q => has(q,"insert") || has(q,"update"))).toBe(false);
  });
});

describe("restricted commercial workflow transitions use atomic queue-bound RPCs",()=>{
 const company="10000000-0000-4000-a000-000000000001",opp="10000000-0000-4000-a000-000000000002",stage="10000000-0000-4000-a000-000000000003",flow="10000000-0000-4000-a000-000000000004";
 const restricted=()=>load("executeAction",{commercialDatabaseMode:async()=>({restricted:true})});
 for (const restrictedMode of [false, true]) it.each([['iscrivi_in_automazione','commercial_automation_start_flow'],['rimuovi_da_automazione','commercial_automation_stop_flow'],['remove_from_automation','commercial_automation_stop_flow']])(`%s never uses generic enrollment CRUD (restricted=${restrictedMode})`,async(action_type,rpc)=>{
  const mock=db(()=>({data:{step_avviati:1,iscrizioni_rimosse:1},error:null as null}));const queue={id:'source-queue',flow_id:'source-flow',entity_type:'opportunity',context_json:{payload:{}}};
  const result=await load('executeAction',{commercialDatabaseMode:async()=>({restricted:restrictedMode})})(mock,{action_type,flow_id:flow,target_flow_id:flow},opp,company,queue);
  expect(result.success).toBe(true);expect(mock.calls.map(q=>q.table)).toEqual([rpc]);expect(mock.calls[0].steps[0][1]).toMatchObject({p_company_id:company,p_queue_id:'source-queue',p_target_flow_id:flow});
 });
 it('updates the live context with the atomic MOVE result before the next node persists it',async()=>{
  const context={payload:{opportunity_id:opp,pipeline_id:'destination'},_commercial_scope:{pipeline_id:'destination',opportunity_id:opp},source_event_id:'transition-event'};
  const mock=db(()=>({data:{opportunity_id:opp,scope:context._commercial_scope,context_json:context},error:null as null}));const queue:any={id:'source-queue',entity_type:'opportunity',context_json:{payload:{old_private_value:900},_commercial_scope:{pipeline_id:'source'}}};
  const result=await restricted()(mock,{action_type:'move_opportunity',target_stage_id:stage},opp,company,queue);
  expect(result.success).toBe(true);expect(mock.calls.map(q=>q.table)).toEqual(['commercial_automation_move_opportunity']);expect(queue.context_json).toBe(context);expect(queue.commercial_pipeline_id).toBe('destination');expect(queue.context_json.payload).not.toHaveProperty('old_private_value');
 });
 it('does not bulk-select contact opportunities when restricted MOVE has no explicit source',async()=>{
  const mock=db();const result=await restricted()(mock,{action_type:'move_opportunity',target_stage_id:stage},opp,company,{id:'source-queue',entity_type:'contact',context_json:{payload:{}}});expect(result.success).toBe(false);expect(mock.calls).toEqual([]);
 });
 it('fails closed without falling back to legacy CRUD when the transition is revoked',async()=>{
  const mock=db(()=>({data:null as null,error:{code:'42501'}}));await expect(restricted()(mock,{action_type:'iscrivi_in_automazione',flow_id:flow},opp,company,{id:'source-queue',context_json:{payload:{}}})).rejects.toThrow('Transizione automazione negata');expect(mock.calls.map(q=>q.table)).toEqual(['commercial_automation_start_flow']);
 });
});
it('loads order email context through the real restricted adapter with flat files and only their folder IDs',async()=>{
 const company='10000000-0000-4000-a000-000000000001',order='10000000-0000-4000-a000-000000000002',folder='10000000-0000-4000-a000-000000000003';
 const native=db(q=>({data:q.table==='order_document_folders'?[{id:folder,nome:'Fatture e pagamenti'}]:q.table==='companies'?{name:'Isolated'}:null as null,error:null as null}));const raw:any={...native,rpc:async(name:string,args:any)=>{
  if(name==='commercial_automation_database_mode')return{data:{restricted:true,tables:['orders','order_attachments'],flow_id:'flow',scope:null as null},error:null as null};
  if(name==='commercial_automation_database'){expect(args.p_query.select).not.toContain('(');return{data:{data:args.p_table==='orders'?{id:order,company_id:company,client_name:'Client',client_email:'client@example.invalid'}:[{id:'attachment',folder_id:folder,file_name:'Fattura.pdf',file_url:'orders/'+order+'/invoice.pdf',file_type:'application/pdf'}],error:null as null},error:null as null};}throw new Error('Unexpected RPC');
 }};const scoped=await createCommercialScopedDatabase(raw,{companyId:company,queueId:'queue'});
 const context=await load('caricaContestoCommessa',{costruisciVariabiliCommessa,scegliFatturaDaAllegare})(scoped,order,company);
 expect(context.contatto.email).toBe('client@example.invalid');expect(context.fattura?.file_url).toBe('orders/'+order+'/invoice.pdf');const query=native.calls.find(q=>q.table==='order_document_folders')!;expect(eq(query,'company_id')).toBe(company);expect(query.steps.find(s=>s[0]==='in')).toEqual(['in','id',[folder]]);
});
it('does not initiate unadapted voice calls in restricted server mode',async()=>{let attempted=false;const result=await load('executeAction',{commercialDatabaseMode:async()=>({restricted:true}),fetch:async()=>{attempted=true;throw new Error('forbidden');}})(db(),{action_type:'call_with_ai_agent',ai_agent_id:'10000000-0000-4000-a000-000000000005'},'entity','company',{id:'queue',context_json:{payload:{}}});expect(result.success).toBe(false);expect(attempted).toBe(false);});
describe('queue-bound OAuth outbox retries through the real adapter',()=>{
 const company='10000000-0000-4000-a000-000000000001',queue='10000000-0000-4000-a000-000000000002',mailbox='10000000-0000-4000-a000-000000000003';
 async function fixture(initialStatus='queued',unknown=false,providerUnknown=false){let row:any=null;let created=0,attempted=0;const calls:any[]=[];const native=db(q=>({data:q.table==='email_oauth_connections'?{id:mailbox,company_id:company,user_id:'actual-owner',email_address:'mailbox@example.invalid',status:'active'}:null,error:null as null}));
  const raw={...native,rpc:async(name:string,args:any)=>{calls.push({name,args});if(name==='commercial_automation_database_mode')return{data:{restricted:true,tables:['email_outbox'],flow_id:'flow',scope:null as null},error:null as null};if(name==='commercial_automation_email_outbox'){if(!row){created++;row={id:'stable-outbox',status:initialStatus,commercial_delivery_unknown:unknown};}return{data:{...row},error:null as null};}throw new Error('Unexpected raw RPC');}};
  const scoped=await createCommercialScopedDatabase(raw,{companyId:company,queueId:queue});const fn=load('inviaDaCasellaAzienda',{commercialDatabaseMode,logEmailDelivery:async()=>{},Deno:{env:{get:()=> 'isolated-local'}},fetch:async(_url:string,options:any)=>{attempted++;expect(JSON.parse(options.body)).toEqual({outbox_id:'stable-outbox'});row.status=providerUnknown?'sending':'sent';row.commercial_delivery_unknown=providerUnknown;return{ok:!providerUnknown,status:providerUnknown?500:200,json:async()=>({ok:!providerUnknown,commercial_delivery_unknown:providerUnknown})};}});
  return{run:()=>fn(scoped,{casellaId:mailbox,companyId:company,toAddress:'actual@example.invalid',subject:'Captured',html:'Private body',cc:[],fattura:null,orderId:null,commercialQueueId:'forged-queue',commercialRenderFence:{captured:true}}),calls,native,counts:()=>({created,attempted}),row:()=>row};
 }
 it('reuses one outbox for two queue retries after the provider accepted and never sends it twice',async()=>{const f=await fixture();expect((await f.run()).success).toBe(true);expect((await f.run()).output.alreadySent).toBe(true);expect((await f.run()).output.alreadySent).toBe(true);expect(f.counts()).toEqual({created:1,attempted:1});const rpc=f.calls.filter(c=>c.name==='commercial_automation_email_outbox');expect(rpc).toHaveLength(3);for(const call of rpc){expect(call.args.p_queue_id).toBe(queue);expect(call.args.p_input).not.toHaveProperty('user_id');expect(call.args.p_input).not.toHaveProperty('company_id');expect(call.args.p_input.commercial_render_fence).toEqual({captured:true});}expect(f.native.calls.some(c=>c.table==='email_outbox')).toBe(false);});
 it.each([['sending',false],['unknown',true],['failed',true]])('holds %s delivery instead of creating or sending another row',async(status,unknown)=>{const f=await fixture(String(status),Boolean(unknown));const first=await f.run(),retry=await f.run();expect(first.success).toBe(false);expect(retry.output.requires_review).toBe(true);expect(f.counts()).toEqual({created:1,attempted:0});});
 it('holds the very first uncertain provider response and does not send again on retry',async()=>{const f=await fixture('queued',false,true);expect((await f.run()).manualReviewRequired).toBe(true);expect((await f.run()).manualReviewRequired).toBe(true);expect(f.counts()).toEqual({created:1,attempted:1});});
 it('reuses an explicitly confirmed failed draft without minting another outbox',async()=>{const f=await fixture('failed',false);expect((await f.run()).success).toBe(true);expect((await f.run()).output.alreadySent).toBe(true);expect(f.counts()).toEqual({created:1,attempted:1});});
});
it('pauses an uncertain email before continue-on-failure and retries without advancing or consuming attempts',async()=>{
 const item={id:'queue',current_node_id:'node',flow_id:'flow',enrollment_id:'enrollment',entity_id:'entity',entity_type:'contact',company_id:'company',attempts:0,max_attempts:3,context_json:{}};
 const mock=db(q=>{if(has(q,'update')||has(q,'insert'))return{data:[{id:'updated'}],error:null as null};if(q.table==='automation_queue')return{data:[item]};if(q.table==='automation_flows')return{data:has(q,'in')?[{id:'flow',status:'published'}]:{}};if(q.table==='automation_enrollments')return{data:{status:'active'}};if(q.table==='automation_nodes')return{data:{id:'node',node_type:'action',config_json:{item_id:'crea_task',continua_se_fallisce:true}}};return{data:null as null};});let advanced=0;
 await load('processQueue',{OPENWA_PLATFORM_COMPANY_ID:'platform',prendiInCarico:async()=>({presa:true}),dentroLaFinestra:(date:Date)=>date,executeNode:async()=>({success:false,manualReviewRequired:true,error:'Delivery unknown',output:{held:true}}),queueNextNodes:async()=>{advanced++;},markQueueItem:async()=>{throw new Error('Must not mark failed/completed automatically');}})(mock);
 expect(advanced).toBe(0);const enrollment=mock.calls.find(q=>q.table==='automation_enrollments'&&has(q,'update'))!;expect(enrollment.steps.find(s=>s[0]==='update')[1].status).toBe('paused');const pending=mock.calls.find(q=>q.table==='automation_queue'&&q.steps.some(s=>s[0]==='update'&&s[1].status==='pending'))!;expect(eq(pending,'status')).toBe('processing');const update=pending.steps.find(s=>s[0]==='update')[1];expect(update).not.toHaveProperty('attempts');expect(new Date(update.execute_at).getTime()).toBeGreaterThan(Date.now());
});
it('holds an uncertain SMS provider outcome instead of advancing the automation',async()=>{const mock=db(q=>({data:q.table==='marketing_contacts'?{id,phone:'+393331234567',optout_sms:false}:[],error:null as null}));const result=await load('executeAction',{resolveContactText:async(_db:any,text:string)=>text,Deno:{env:{get:()=> 'isolated-local'}},fetch:async()=>({ok:false,status:409,json:async()=>({commercial_delivery_unknown:true,error:'Delivery unknown'})})})(mock,{action_type:'send_sms',sms_body:'Private SMS'},id,'company',{id:'queue',context_json:{payload:{}}});expect(result.manualReviewRequired).toBe(true);expect(result.success).toBe(false);});
it('holds an uncertain Meta operation receipt instead of advancing or silently retrying',async()=>{const mock=db(q=>({data:q.table==='marketing_contacts'?(has(q,'in')?[{id:chosen,optout_whatsapp:false}]:{id,phone:'+393331234567'}):[],error:null as null}));const send=load('executeSendWhatsApp',{numeroWhatsApp,resolveContactText:async(_db:any,text:string)=>text,Deno:{env:{get:()=> 'isolated-local'}},fetch:async()=>({ok:false,status:409,json:async()=>({success:false,code:'operation_unknown'})})});const result=await send(mock,{whatsapp_to:'+393339876543',whatsapp_body:'Private Meta',modello_whatsapp_numero:'number'},id,'company',{id:'queue',context_json:{payload:{}}});expect(result.manualReviewRequired).toBe(true);expect(result.success).toBe(false);});
it('holds a Meta timeout instead of advancing or silently retrying',async()=>{const mock=db(q=>({data:q.table==='marketing_contacts'?(has(q,'in')?[{id:chosen,optout_whatsapp:false}]:{id,phone:'+393331234567'}):[],error:null as null}));const send=load('executeSendWhatsApp',{numeroWhatsApp,resolveContactText:async(_db:any,text:string)=>text,Deno:{env:{get:()=> 'isolated-local'}},fetch:async()=>{throw new Error("timeout")}});const result=await send(mock,{whatsapp_to:'+393339876543',whatsapp_body:'Private Meta',modello_whatsapp_numero:'number'},id,'company',{id:'queue',context_json:{payload:{}}});expect(result.manualReviewRequired).toBe(true);expect(result.success).toBe(false);});
it.each(['email','sms'])('does not send an unadapted external staff %s notification in restricted mode',async(tipo)=>{let providerCalls=0;const mock=db(q=>({data:q.table==='marketing_contacts'?{id,first_name:'Private'}:q.table==='profiles'?[{id:chosen,email:'staff@example.invalid',phone:'+393331234567'}]:[],error:null as null}));const result=await load('executeAction',{commercialDatabaseMode:async()=>({restricted:true}),resolveContactText:async(_db:any,text:string)=>text,loadProviderSettings:async()=>{providerCalls++;throw new Error('Must not contact provider');},fetch:async()=>{providerCalls++;throw new Error('Must not contact provider');}})(mock,{action_type:'internal_notification',tipo,messaggio:'Private staff message',destinatari_utenti:[chosen]},id,'company',{id:'queue',context_json:{payload:{}}});expect(result.success).toBe(false);expect(result.error).toContain('canale commerciale compatibile');expect(providerCalls).toBe(0);});
it.each(["send_sms", "send_email", "send_whatsapp", "call_with_ai_agent"])("%s non raggiunge mai il contatto di un lead di prova", async (azione) => {
  const inviato = vi.fn(async () => { throw new Error("nessun messaggio deve partire"); });
  const esito = await load("executeAction", {
    resolveAutomationRecord: async () => ({ id: chosen, phone: "+393330000000", email: "mario.test@example.com", meta_lead_id: "test_1_abc" }),
    resolveContactText: async (_db: unknown, testo: string) => testo, fetch: inviato,
    executeSendEmail: inviato, executeSendWhatsApp: inviato,
  })(db(() => ({ data: null })), { action_type: azione, sms_body: "Ciao", message: "Ciao" }, id, "company", { id, entity_type: "contact" });
  expect(inviato).not.toHaveBeenCalled();
  expect(JSON.stringify(esito)).toContain("lead di prova");
});
it('passes the resolved contact for an opportunity-triggered SMS, preserving the actual source queue',async()=>{let request:any;const result=await load('executeAction',{resolveAutomationRecord:async()=>({id:chosen,phone:'+393331234567',optout_sms:false}),resolveContactText:async(_db:any,text:string)=>text,Deno:{env:{get:()=> 'isolated-local'}},fetch:async(_url:string,options:any)=>{request=JSON.parse(options.body);return{ok:true,json:async()=>({success:true,message_id:'provider-receipt'})};}})(db(),{action_type:'send_sms',sms_body:'Private source SMS'},id,'company',{id:'actual-queue',entity_type:'opportunity',context_json:{payload:{}}});expect(result.success).toBe(true);expect(request.commercialQueueId).toBe('actual-queue');expect(request.payload.contact_id).toBe(chosen);expect(request.payload.contact_id).not.toBe(id);});
describe('standalone and sender-bound Meta wait compatibility',()=>{
 it('keeps standalone Meta as a future wildcard wait without a send receipt',async()=>{
  const mock=db(q=>q.table==='automation_connections'?{data:[{from_node_id:'wait',to_node_id:'after',label:'event'}]}:{data:[]});
  const queue={id:'wait-source',company_id:'company',flow_id:'flow',enrollment_id:'enrollment',entity_id:id,entity_type:'contact',context_json:{payload:{}}};
  const start=Date.now();const result=await action(mock,{item_id:'wait_for_event',await_event:'company_whatsapp_meta_message_received',timeout_days:7},id,'company',queue);
  expect(result).toMatchObject({success:true,isWaiting:true,output:{await_session_id:null,sent_message_id:null,provider_wait_bound:false}});
  expect(Date.parse(result.output.wait_started_at)).toBeGreaterThanOrEqual(start);
  await load('queueNextNodes')(mock,queue,{id:'wait',node_type:'action'},result);
  expect(mock.calls.some(q=>q.table==='commercial_automation_begin_whatsapp_wait')).toBe(false);
  const inserted=mock.calls.find(q=>q.table==='automation_queue'&&has(q,'insert'))?.steps.find(s=>s[0]==='insert')?.[1];
  expect(inserted).toMatchObject({status:'waiting',context_json:{await_session_id:null,waiting_for:'company_whatsapp_meta_message_received'}});
  expect(inserted.context_json.whatsapp_wait_source_id).toBeUndefined();
 });
 it('uses the atomic path for Meta when its sender comes from the actual receipt',async()=>{
  const queue={id:'wait-source',company_id:'company',flow_id:'flow',enrollment_id:'enrollment',entity_id:id,entity_type:'contact',context_json:{payload:{},whatsapp_last_send:{provider:'meta',message_id:chosen,session_id:id,sent_at:'2026-12-01T10:00:00Z'}}};
  const mock=db(()=>({data:{registered:true}}));const result=await action(mock,{item_id:'wait_for_event',await_event:'company_whatsapp_meta_message_received',timeout_days:7},id,'company',queue);
  expect(result).toMatchObject({success:true,isWaiting:true,output:{await_session_id:id,sent_message_id:chosen,provider_wait_bound:true,wait_started_at:'2026-12-01T10:00:00Z'}});
  await load('queueNextNodes')(mock,queue,{id:'wait',node_type:'action'},result);
  expect(mock.calls.find(q=>q.table==='commercial_automation_begin_whatsapp_wait')?.steps[0][1].p_wait.await_session_id).toBe(id);
  expect(mock.calls.some(q=>has(q,'insert')||has(q,'update'))).toBe(false);
 });
});
it('keeps the real legacy Meta sender receipt for the next sender-bound wait',async()=>{
 const graph='10000000000001',at='2026-12-01T10:00:00Z';
 const mock=db(q=>({data:q.table==='marketing_contacts'?{id,phone:'393331234567'}:q.table==='whatsapp_messages'?{id:chosen,created_at:at,wa_number_id:null,from_phone:graph}:[]}));
 const send=load('executeSendWhatsApp',{numeroWhatsApp,numeroWhatsAppPredefinito:async():Promise<null>=>null,resolveContactText:async(_db:unknown,text:string)=>text,Deno:{env:{get:()=> 'isolated-local'}},fetch:async()=>({ok:true,status:200,json:async()=>({success:true,meta_message_id:'wamid.synthetic-legacy'})})});
 const sent=await send(mock,{whatsapp_body:'Synthetic'},id,'company',{id:'source',context_json:{payload:{}}});expect(sent.success).toBe(true);
 const context=automationNextContext({payload:{}},sent.output);
 expect(context.whatsapp_last_send).toMatchObject({provider:'meta',message_id:chosen,session_id:null,sender_graph_id:graph,sent_at:at});
 const result=await action(mock,{item_id:'wait_for_event',await_event:'company_whatsapp_meta_message_received',timeout_days:7},id,'company',{id:'wait',context_json:context});
 expect(result).toMatchObject({success:true,isWaiting:true,output:{provider_wait_bound:true,await_session_id:null,await_sender_graph_id:graph,sent_message_id:chosen}});
});

it.each([true,false])('worker uses eligibility-before-limit selection for timeout=%s',async timeout=>{
 const mock=db();
 if(timeout)await load('processWaitingTimeouts')(mock);
 else await load('processTriggerEvents',{processWaitingTimeouts:async()=>{}})(mock);
 expect(mock.calls.find(q=>q.table==='commercial_automation_wait_candidates')?.steps[0][1]).toEqual({p_timeout:timeout,p_limit:timeout?50:100});
});

it.each([1,125])('delivers an event to all %s live generic waits behind unrelated paused waits',async count=>{
 const rowId=(n:number)=>`94000000-0000-4000-a000-${String(n).padStart(12,'0')}`;
 const live=Array.from({length:count},(_,n)=>({id:rowId(1000+n),flow_id:'flow',enrollment_id:rowId(2000+n),company_id:'company',entity_id:id,current_node_id:'wait',context_json:{waiting_for:'contact_updated',wait_node_id:'wait'}}));
 const unrelated=Array.from({length:60},(_,n)=>({...live[0],id:rowId(n+1),context_json:{waiting_for:'other_event',wait_node_id:'wait'}}));
 const resolved:string[]=[];
 const mock=db(q=>q.table==='automation_queue'?{data:[...unrelated,...live].slice(0,50)}:q.table==='automation_enrollments'?{data:[{id:'resumed'}]}:{data:[]});
 const originalRpc=mock.rpc.bind(mock);
 mock.rpc=async(name:string,args:Record<string,unknown>)=>{if(name==='commercial_automation_resolve_wait'){resolved.push(String(args.p_wait));return{data:{resolved:true},error:null};}return name==='commercial_automation_event_wait_candidates'?{data:live.filter(row=>!args.p_after||row.id>String(args.p_after)).slice(0,Number(args.p_limit)),error:null}:originalRpc(name,args);};
 await load('resolveWaitingEnrollments',{
  canResumeAutomationEnrollment:async()=>true,prendiInCarico:async(_db:unknown,_table:string,queueId:string)=>{resolved.push(queueId);return{presa:true};},
  markQueueItem:async()=>{},completeEnrollmentIfIdle:async()=>{},
 })(mock,{entity_id:id,company_id:'company',trigger_event:'contact_updated'});
 expect(resolved).toEqual(live.map(row=>row.id));
});

it.each(['success','lost','error','quarantine'])('uses fenced trigger leases and finalizes only after all event work: %s',async mode=>{
 class ScopeDenied extends Error{}
 const event={id:'event',company_id:'company',entity_id:id,entity_type:'contact',trigger_event:'contact_created',payload:{},processed:false};
 const steps:string[]=[];const calls:{name:string;args:Record<string,unknown>}[]=[];let token:unknown;let lease=false;let deferred=false;
 const mock={async rpc(name:string,args:Record<string,unknown>){calls.push({name,args});
  if(name==='commercial_automation_wait_candidates')return {data:[],error:null as null};
    if(name==='commercial_automation_trigger_is_direct')return {data:false,error:null as null};
  if(name==='commercial_automation_trigger_candidates')return {data:event.processed||deferred?[]:[event],error:null as null};
  if(name==='commercial_automation_trigger_claim'){token=args.p_token;lease=true;event.processed=true;steps.push('claim');return {data:true,error:null as null};}
  expect(args.p_token).toBe(token);
  if(name==='commercial_automation_trigger_renew'){steps.push('renew');if(mode==='lost'){lease=false;return {data:false,error:null as null};}return {data:lease,error:null as null};}
  if(name==='commercial_automation_trigger_finish'){steps.push('finish');expect(steps).toContain(mode==='quarantine'?'waits':'trigger');lease=false;return {data:true,error:null as null};}
  if(name==='commercial_automation_trigger_retry'){steps.push('retry');if(lease){event.processed=true;lease=false;deferred=true;}return {data:deferred,error:null as null};}
  throw Error('Unexpected RPC '+name);
 }};
 const worker=load('processTriggerEvents',{CommercialScopeDenied:ScopeDenied,processWaitingTimeouts:async()=>{},resolveWaitingEnrollments:async(_db:unknown,_event:unknown,guard:()=>Promise<void>)=>{await guard();steps.push('waits');if(mode==='quarantine')throw new ScopeDenied();},handleTrigger:async(_db:unknown,body:any)=>{await body._triggerLeaseGuard();expect(body._triggerLeaseToken).toBe(token);steps.push('trigger');if(mode==='error')throw Error('Temporary error');}});
 await worker(mock);await worker(mock);
 if(mode==='success'){expect(steps.at(-1)).toBe('finish');expect(event.processed).toBe(true);expect(steps.filter(s=>s==='trigger')).toHaveLength(1);}
 if(mode==='error'){expect(steps.at(-1)).toBe('retry');expect(event.processed).toBe(true);expect(deferred).toBe(true);}
 if(mode==='lost'){expect(steps).not.toContain('trigger');expect(steps).not.toContain('finish');expect(event.processed).toBe(true);}
 if(mode==='quarantine'){expect(steps.at(-1)).toBe('finish');expect(steps).not.toContain('trigger');expect(event.processed).toBe(true);}
 expect(calls.some(c=>c.name==='commercial_automation_trigger_retry')).toBe(['error','lost'].includes(mode));
});
it('delegates persisted trigger enrollment and first nodes to its lease-bound atomic RPC',async()=>{
 const mock=triggerDb([{item_id:'contatto_creato'}]);const rpc=mock.rpc.bind(mock);let captured:any;let renewals=0;
 mock.rpc=async(name:string,args:Record<string,unknown>)=>{if(name==='commercial_automation_trigger_enroll'){captured=args;return {data:{enrolled:true,enrollment_id:'atomic-enrollment'},error:null as null};}return rpc(name,args);};
 const result=await load('handleTrigger')(mock,{...base,source_event_id:'source-event',_triggerLeaseToken:'lease-token',_triggerLeaseGuard:async()=>{renewals++;}});
 expect(result.body.enrolled).toBe(1);expect(captured).toMatchObject({p_company:'company',p_event:'source-event',p_token:'lease-token',p_flow:'flow',p_input:{flow_version:1,trigger_node:'trigger0',scope:null}});
 expect(renewals).toBeGreaterThan(0);expect(mock.calls.some(q=>has(q,'insert'))).toBe(false);
});

it('delegates a matching revoked generic wait for terminal cancellation without client writes',async()=>{
 const item={id:'wait',company_id:'company',flow_id:'flow',enrollment_id:'enrollment',entity_id:id,context_json:{waiting_for:'contact_updated',wait_node_id:'parent'}};
 const mock=db(q=>q.table==='automation_queue'?{data:[item]}:q.table==='commercial_automation_resolve_wait'?{data:{resolved:true,branch:'revoked',queued:0}}:{data:[]});
 await load('resolveWaitingEnrollments',{commercialQueueGuard:async()=>({allowed:false,scope:null as null}),resolveCommercialEventScope:async()=>({pipeline_id:chosen,calendar_id:null as null,opportunity_id:null as null}),canResumeAutomationEnrollment:async()=>true})(mock,{id:'event',company_id:'company',entity_id:id,trigger_event:'contact_updated'});
 expect(mock.calls.find(q=>q.table==='commercial_automation_resolve_wait')?.steps[0][1]).toMatchObject({p_company:'company',p_wait:'wait',p_event:'event',p_timeout:false});expect(mock.calls.some(q=>has(q,'insert')||has(q,'update'))).toBe(false);
});

function directHttpFixture(mode:'success'|'queue-failure'|'cached'='success',internal=false){
 const flow=chosen,contact='00000000-0000-4000-a000-000000000003',company='00000000-0000-4000-a000-000000000004',eventId='00000000-0000-4000-a000-000000000005';
 const registered:any[]=[];const enrollments:any[]=[];
 const mock=db(q=>{
  if(['utente_bloccato','utente_sola_lettura'].includes(q.table))return {data:false,error:null as null};
  if(q.table==='has_permission_for_company')return {data:true,error:null as null};
  if(q.table==='automation_flows')return {data:has(q,'maybeSingle')?{id:flow}:[{id:flow,version:1,config_json:{}}],error:null as null};
  if(q.table==='marketing_contacts')return {data:{id:contact,first_name:'Verified',last_name:'Person',email:'verified@example.invalid',phone:'393330000000'},error:null as null};
  if(q.table==='automation_nodes')return {data:[{id:'00000000-0000-4000-a000-000000000007',flow_id:flow,config_json:{trigger_event:'contact_created'}}],error:null as null};
  return {data:[],error:null as null};
 });
 const rpc=mock.rpc.bind(mock);mock.rpc=async(name:string,args:Record<string,unknown>)=>{
  if(name==='commercial_automation_register_trigger'){
   registered.push(args);const input=args.p_input as any;
   return {data:mode==='cached'?{result:{completed:true,enrolled:1,enrollment_id:'original',enrollment_ids:['original']}}:{claimed:true,result:null,event:{id:eventId,company_id:company,entity_id:contact,entity_type:'contact',trigger_event:'contact_created',payload:{...input.payload,...(input.manual_flow_id?{_automation_flow_id:input.manual_flow_id}:{}),avviato_da:args.p_actor}}},error:null as null};
  }
  if(name==='commercial_automation_trigger_enroll'){enrollments.push(args);return mode==='queue-failure'?{data:null as null,error:new Error('initial queue insert failed')}:{data:{enrolled:true,enrollment_id:'original'},error:null as null};}
  return rpc(name,args);
 };
 class ScopeDenied extends Error{}
 const globals={CommercialScopeDenied:ScopeDenied,jsonResponse:(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json'}})};
 const trigger=load('handleTrigger',globals);const direct=load('handleDirectTrigger',{...globals,handleTrigger:trigger});
 const ast=ts.createSourceFile('worker.ts',engine,ts.ScriptTarget.Latest,true);
 const statement=ast.statements.find(n=>ts.isExpressionStatement(n)&&ts.isCallExpression(n.expression)&&n.expression.expression.getText(ast)==='serveConMetricheRapida') as ts.ExpressionStatement;
 const callback=(statement.expression as ts.CallExpression).arguments[1].getText(ast);
 const code=ts.transpileModule(`const handler=${callback};`,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.None}}).outputText;
 const handler=vm.runInNewContext(`${code};handler`,{Response,console:{error(){}},getCorsHeaders:()=>({}),Deno:{env:{get:()=> 'isolated-local'}},createClient:()=>mock,isInternalRequest:()=>internal,requireAuth:async()=>({userId:id,supabaseAdmin:mock}),requireCompanyAccess:async()=>{},authorizeAutomationTrigger,handleTrigger:trigger,handleDirectTrigger:direct});
 const body={action:'trigger',company_id:company,flow_id:flow,entity_id:contact,entity_type:'contact',trigger_event:'contact_created',request_key:'00000000-0000-4000-a000-000000000006',payload:{avviato_da:'forged',first_name:'Untrusted'},actor_id:'forged',manual_flow_id:'forged',source_event_id:'forged',_triggerLeaseToken:'forged'};
 const call=(extra:Record<string,unknown>={})=>handler(new Request('https://fixture.invalid',{method:'POST',headers:{Authorization:'Bearer synthetic'},body:JSON.stringify({...body,...extra})})) as Promise<Response>;
 return {call,mock,registered,enrollments,flow,contact,company};
}
it('the authorized manual HTTP route reports failure when its atomic initial queue cannot be persisted',async()=>{
 const fixture=directHttpFixture('queue-failure');const response=await fixture.call();expect(response.status).toBe(500);expect((await response.json()).error).toContain('initial queue insert failed');
 expect(fixture.registered).toHaveLength(1);expect(fixture.enrollments).toHaveLength(1);expect(fixture.mock.calls.some(q=>has(q,'insert'))).toBe(false);
});
it('the manual HTTP route registers the authenticated starter and authorized target, ignoring caller identities and business payload',async()=>{
 const fixture=directHttpFixture();const response=await fixture.call();expect(response.status).toBe(200);expect(await response.json()).toMatchObject({completed:true,enrolled:1,enrollment_id:'original'});
 expect(fixture.registered[0]).toMatchObject({p_actor:id,p_company:fixture.company,p_input:{manual_flow_id:fixture.flow,entity_id:fixture.contact,payload:{first_name:'Verified'}}});
 expect(fixture.registered[0].p_input.payload).not.toHaveProperty('avviato_da');expect(fixture.enrollments[0].p_flow).toBe(fixture.flow);expect(fixture.enrollments[0].p_token).toBe(fixture.registered[0].p_token);
});
it.each([{test_mode:true},{payload:{dry_run:true}}])('the manual HTTP preview is rejected before durable registration: %s',async extra=>{
 const fixture=directHttpFixture();const response=await fixture.call(extra);expect(response.status).toBe(400);expect(fixture.registered).toHaveLength(0);expect(fixture.enrollments).toHaveLength(0);
});
it('old manual browser requests without an operation key cannot create an uncertain duplicate',async()=>{
 const fixture=directHttpFixture();expect((await fixture.call({request_key:null})).status).toBe(400);expect(fixture.registered).toHaveLength(0);
});
it('a lost manual HTTP receipt is acknowledged from the original durable outcome without creating more work',async()=>{
 const fixture=directHttpFixture('cached');const response=await fixture.call();expect(response.status).toBe(200);expect(await response.json()).toMatchObject({enrolled:1,enrollment_id:'original',enrollment_ids:['original']});expect(fixture.enrollments).toHaveLength(0);
});
it('trusted internal direct triggers without a browser operation key remain supported with a server-generated key',async()=>{
 const fixture=directHttpFixture('success',true);const response=await fixture.call({request_key:undefined,manual_flow_id:undefined,payload:{}});expect(response.status).toBe(200);expect(fixture.registered[0].p_actor).toBeNull();expect(fixture.registered[0].p_key).toMatch(/^[a-f0-9-]{36}$/i);
});
it('background recovery of a registered direct request preserves its target and does not wake unrelated event waits',async()=>{
 let waiting=0,handled=0;const company='company',flow='target-flow';
 const event={id:'event',company_id:company,entity_id:id,entity_type:'contact',trigger_event:'contact_created',payload:{_automation_flow_id:flow}};
 const mock={async rpc(name:string,args:Record<string,unknown>){if(name==='commercial_automation_wait_candidates')return {data:[],error:null as null};if(name==='commercial_automation_trigger_candidates')return {data:[event],error:null as null};if(name==='commercial_automation_trigger_is_direct')return {data:true,error:null as null};expect(args.p_event).toBe(event.id);return {data:true,error:null as null};}};
 await load('processTriggerEvents',{processWaitingTimeouts:async()=>{},resolveWaitingEnrollments:async()=>{waiting++;},handleTrigger:async(_db:unknown,body:any)=>{handled++;expect(body.payload._automation_flow_id).toBe(flow);expect(body.source_event_id).toBe(event.id);}})(mock);
 expect(waiting).toBe(0);expect(handled).toBe(1);
});

it.each(["off", "simulation", "approval", "stale", "locale", "automatic", "throttle_error", "throttle_invalid", "approval_granted", "approval_claim_lost"])("governed worker checks persisted policy before effects and ignores continue-on-error: %s", async mode => {
  const policy={schema_version:1,mode:mode.startsWith("approval_")?"approval":["stale","locale","throttle_error","throttle_invalid"].includes(mode)?"automatic":mode,channel:"whatsapp_meta",allowed_actions:["crea_task","invia_whatsapp"]};
  const item={id:"queue",current_node_id:"task",flow_id:"flow",enrollment_id:"enrollment",entity_id:id,entity_type:"contact",company_id:"company",context_json:{payload:{operations_policy:{mode:"automatic"}}}};
  const mock=db(q=>{
    if(q.table==="operations_approval_prepare")return {data:{state:mode.startsWith("approval_")?"approved":"pending",proposal_id:id,hash:"hash"}};
    if(q.table==="operations_approval_claim")return {data:{claimed:mode!=="approval_claim_lost",snapshot:{source:{id},node_config:{item_id:"crea_task",titolo:"Frozen"}}}};
    if(q.table==="operations_approval_finish")return {data:true};
    if(q.table==="freno_invii_prenota")return {data:null,error:mode==="throttle_error"?new Error("quota offline"):null};
    if(has(q,"update")||has(q,"insert"))return {data:[{id:"updated"}]};
    if(q.table==="automation_queue")return {data:[item]};
    if(q.table==="automation_flows")return {data:has(q,"in")?[{id:"flow",status:"published"}]:{status:"published",version:2,config_json:{operations_policy:policy}}};
    if(q.table==="automation_enrollments")return {data:{status:"active",flow_version:mode==="stale"?1:2}};
    if(q.table==="automation_nodes")return {data:{id:"task",node_type:"action",config_json:{item_id:mode==="locale"?"invia_whatsapp_locale_azienda":mode.startsWith("throttle_")?"invia_whatsapp":"crea_task",continua_se_fallisce:true}}};
    return {data:null};
  });
  let effects=0,next=0;
  await load("processQueue",{checkOperationsExecution,prendiInCarico:async()=>({presa:true}),dentroLaFinestra:(date:Date)=>date,
    executeNode:async()=>{effects++;return {success:true};},markQueueItem:async()=>{},queueNextNodes:async()=>{next++;}})(mock);
  expect(effects).toBe(["automatic","approval_granted"].includes(mode)?1:0);
  expect(next).toBe(["automatic","approval_granted"].includes(mode)?1:0);
  const pauses=mock.calls.filter(q=>q.table==="automation_enrollments"&&has(q,"update")).map(q=>q.steps.find(s=>s[0]==="update")![1]);
  if(!["automatic","approval","approval_granted","approval_claim_lost"].includes(mode)&&!mode.startsWith("throttle_"))expect(pauses).toContainEqual(expect.objectContaining({status:"paused"}));
  if(mode.startsWith("throttle_")){
    const queued=mock.calls.filter(q=>q.table==="automation_queue"&&has(q,"update")).map(q=>q.steps.find(s=>s[0]==="update")![1]);
    expect(queued).toContainEqual(expect.objectContaining({status:"pending",last_error:expect.stringContaining("Quota invii Operations OS non verificabile")}));
    expect(pauses).toHaveLength(0);
  }
});

// ── Protezioni del motore (18/12/2026): simulazioni sul codice vero di process-automation ──
describe("protezioni del motore: simulazioni sul motore vero", () => {
  const adessoIso = () => new Date().toISOString();
  it("un contatto importato non fa partire l'automazione che esclude gli importati; uno inserito a mano sì", async () => {
    const nuovo = [{ item_id: "contatto_creato", da_importazione: "no" }];
    expect((await load("handleTrigger")(triggerDb(nuovo), { ...base, payload: { source: "importazione" } })).body.enrolled).toBe(0);
    expect((await load("handleTrigger")(triggerDb(nuovo), { ...base, payload: { source: "sito_web" } })).body.enrolled).toBe(1);
  });
  it("il contatto importato con una fonte sua si riconosce dal registro delle importazioni", async () => {
    const mock = db(q => {
      if (q.table === "importazioni_registro_creati") return { data: [{ registro_id: "r" }], error: null };
      if (q.table === "automation_flows") return { data: [{ id: "flow", version: 1 }], error: null };
      if (q.table === "automation_nodes") return { data: [{ id: "trigger0", flow_id: "flow", config_json: { item_id: "contatto_creato", da_importazione: "no" } }], error: null };
      if (q.table === "automation_enrollments") return { data: has(q, "insert") ? { id: "enrollment" } : [], error: null };
      return { data: [], error: null };
    });
    expect((await load("handleTrigger")(mock, { ...base, payload: { source: "fiera" } })).body.enrolled).toBe(0);
    expect(mock.calls.some(q => has(q, "insert") && q.table === "automation_enrollments")).toBe(false);
  });
  it("un'automazione fatta prima della scelta continua a partire anche per gli importati", async () => {
    expect((await load("handleTrigger")(triggerDb([{ item_id: "contatto_creato" }]), { ...base, payload: { source: "importazione" } })).body.enrolled).toBe(1);
  });
  it("l'iscrizione porta con sé la catena, e un evento che ha già attraversato l'automazione non la fa ripartire", async () => {
    const mock = triggerDb([{ item_id: "contatto_creato" }], [], [{ flow_id: "flow", from_node_id: "trigger0", to_node_id: "passo" }]);
    await load("handleTrigger")(mock, base);
    expect(mock.receipts[0].payload._catena).toEqual(["flow"]);
    expect((await load("handleTrigger")(triggerDb([{ item_id: "contatto_creato" }]), { ...base, payload: { _catena: ["altra", "flow"] } })).body.enrolled).toBe(0);
  });
  it.each([[19, 1], [20, 0]])("%i partenze nell'ultima ora sullo stesso elemento → iscritti: %i", async (partenze, attesi) => {
    const gia = Array.from({ length: partenze }, () => ({ flow_id: "flow", status: "completed", created_at: adessoIso() }));
    const mock = triggerDb([{ item_id: "contatto_creato", allow_re_enrollment: true }], gia);
    expect((await load("handleTrigger")(mock, base)).body.enrolled).toBe(attesi);
    const avviso = mock.calls.filter(q => q.table === "automation_execution_log" && has(q, "insert")).map(q => q.steps.find(s => s[0] === "insert")![1]);
    expect(avviso.some((r: any) => /troppe volte/.test(String(r.error_message)))).toBe(attesi === 0);
  });
  it.each([
    ["piano senza Assistenza", { status: "active", subscription_plans: { is_full_plan: false, included_modules: ["orders"] } }, 0],
    ["piano con Assistenza", { status: "active", subscription_plans: { is_full_plan: false, included_modules: ["tickets"] } }, 1],
    ["azienda sospesa", { status: "suspended", subscription_plans: { is_full_plan: true, included_modules: [] } }, 0],
  ])("evento di un ticket, %s", async (_nome, azienda, attesi) => {
    protezioniMotore.dimenticaPiani();
    const mock = db(q => {
      if (q.table === "companies") return { data: azienda, error: null };
      if (q.table === "automation_flows") return { data: [{ id: "flow", version: 1 }], error: null };
      if (q.table === "automation_nodes") return { data: [{ id: "trigger0", flow_id: "flow", config_json: { trigger_event: "ticket_created" } }], error: null };
      if (q.table === "automation_enrollments") return { data: has(q, "insert") ? { id: "enrollment" } : [], error: null };
      return { data: [], error: null };
    });
    const rpc = mock.rpc.bind(mock);
    mock.rpc = async (name:string, args:any) => name === "commercial_automation_trigger_enroll"
      ? {data:{enrolled:true,enrollment_id:"enrollment"},error:null as null} : rpc(name,args);
    expect((await load("handleTrigger")(mock, { ...base, trigger_event: "ticket_created", entity_type: "ticket" })).body.enrolled).toBe(attesi);
    protezioniMotore.dimenticaPiani();
  });

  // Un passo di invio in coda, con il contatto e i messaggi già partiti che la prova decide.
  async function eseguiInvio(passo: Record<string, unknown>, contatto: Record<string, unknown> | null, giaPartiti: number, flusso: Record<string, unknown> = {}) {
    const item = { id: "queue", current_node_id: "passo", flow_id: "flow", enrollment_id: "enrollment", entity_id: id, entity_type: "contact", company_id: "company", context_json: {} };
    const mock = db(q => {
      if (q.table === "freno_invii_prenota") return { data: true, error: null };
      if (has(q, "update") || has(q, "insert")) return { data: [{ id: "updated" }] };
      if (q.table === "automation_queue") return { data: [item] };
      if (q.table === "automation_flows") return { data: has(q, "in") ? [{ id: "flow", status: "published" }] : { config_json: flusso } };
      if (q.table === "automation_enrollments") return has(q, "order") ? { data: [{ id: "enrollment" }, { id: "altra-automazione" }], error: null } : { data: { status: "active" } };
      if (q.table === "automation_execution_log") return { data: Array.from({ length: giaPartiti }, () => ({ created_at: adessoIso(), input_json: { config: { item_id: passo.item_id } } })), error: null };
      if (q.table === "marketing_contacts") return { data: contatto, error: null };
      if (q.table === "automation_nodes") return { data: { id: "passo", node_type: "action", config_json: passo } };
      return { data: null };
    });
    let eseguiti = 0;
    await load("processQueue", { automationEmailDelayMs, prendiInCarico: async () => ({ presa: true }),
      dentroLaFinestra: (date: Date) => date, executeNode: async () => { eseguiti++; return { success: true }; },
      markQueueItem: async () => {}, queueNextNodes: async () => {} })(mock);
    const scritture = mock.calls.filter(q => has(q, "update") || has(q, "insert")).map(q => ({ tabella: q.table, riga: q.steps.find(s => s[0] === "update" || s[0] === "insert")![1] }));
    return { eseguiti, scritture, mock };
  }
  it("invio «solo con consenso»: parte per chi l'ha dato, si ferma (senza errore rosso) per chi no", async () => {
    const passo = { item_id: "invia_whatsapp", solo_con_consenso: true };
    expect((await eseguiInvio(passo, { marketing_consent: true }, 0)).eseguiti).toBe(1);
    const senza = await eseguiInvio(passo, { marketing_consent: false }, 0);
    expect(senza.eseguiti).toBe(0);
    expect(senza.mock.calls.some(q => q.table === "freno_invii_prenota")).toBe(false);
    expect(senza.scritture.find(s => s.tabella === "automation_execution_log")?.riga).toMatchObject({ status: "skipped", error_message: expect.stringContaining("consenso") });
    expect(senza.scritture.find(s => s.tabella === "automation_enrollments")?.riga).toMatchObject({ status: "canceled" });
  });
  it("senza la scelta accesa il consenso non viene nemmeno letto", async () => {
    const esito = await eseguiInvio({ item_id: "invia_whatsapp" }, { marketing_consent: false }, 0);
    expect(esito.eseguiti).toBe(1);
    expect(esito.mock.calls.some(q => q.table === "marketing_contacts")).toBe(false);
  });
  it("tetto per persona: il sesto WhatsApp del giorno parte, il settimo aspetta e non occupa un posto al minuto", async () => {
    expect((await eseguiInvio({ item_id: "invia_whatsapp" }, null, 5)).eseguiti).toBe(1);
    const oltre = await eseguiInvio({ item_id: "invia_whatsapp" }, null, 6);
    expect(oltre.eseguiti).toBe(0);
    expect(oltre.mock.calls.some(q => q.table === "freno_invii_prenota")).toBe(false);
    expect(oltre.scritture.find(s => s.tabella === "automation_execution_log")?.riga).toMatchObject({ status: "skipped", output_json: { rinviato: "tetto_persona", inviati: 6, tetto: 6 } });
    const rimesso = oltre.scritture.find(s => s.tabella === "automation_queue" && s.riga.status === "pending")!.riga;
    expect(new Date(rimesso.execute_at).getTime() - Date.now()).toBeGreaterThan(23 * 3600_000);
    expect(oltre.scritture.some(s => s.tabella === "automation_enrollments" && ["failed", "canceled"].includes(s.riga.status))).toBe(false);
  });
  it("il tetto scelto sull'automazione vale al posto di quello generale, e 0 lo toglie", async () => {
    expect((await eseguiInvio({ item_id: "invia_email" }, null, 2, { tetto_persona_giorno: 2 })).eseguiti).toBe(0);
    expect((await eseguiInvio({ item_id: "invia_email" }, null, 40, { tetto_persona_giorno: 0 })).eseguiti).toBe(1);
  });
  it("una notifica al team non è un messaggio alla persona: nessun tetto", async () => {
    expect((await eseguiInvio({ item_id: "invia_notifica_inapp" }, null, 50)).eseguiti).toBe(1);
  });
});

// ── Conteggi e somme nelle condizioni (18/12/2026): simulazioni sul motore vero ──
describe("condizioni con conteggi e somme: simulazioni sul motore vero", () => {
  const contatto = "11111111-1111-4111-8111-111111111111";
  const dati = (preventivi: number, opportunita: number[]) => db(q => {
    if (q.table === "quotes") return { data: Array.from({ length: preventivi }, () => ({ total: 1000 })), error: null };
    if (q.table === "marketing_opportunities") return { data: opportunita.map(value => ({ value })), error: null };
    return { data: [], error: null };
  });
  const condizione = (campo: string, operatore: string, valore: unknown) => ({ item_id: "condition_multi", operatore_logico: "AND", condizioni: [{ campo, operatore, valore }] });
  it.each([[1, "no"], [2, "yes"], [5, "yes"]])("«ha almeno 2 preventivi che aspettano risposta»: con %i → ramo %s", async (quanti, ramo) => {
    const esito = await load("executeCondition")(dati(quanti, []), condizione("conteggio.preventivi_in_attesa", "maggiore_uguale", 2), contatto, "company", { entity_type: "contact", context_json: {} });
    expect(esito).toMatchObject({ success: true, branch: ramo });
  });
  it("la somma: «opportunità aperte per più di 10.000 €»", async () => {
    const cond = condizione("conteggio.valore_opportunita_aperte", "maggiore", 10000);
    expect((await load("executeCondition")(dati(0, [4000, 5000]), cond, contatto, "company", { entity_type: "contact", context_json: {} })).branch).toBe("no");
    expect((await load("executeCondition")(dati(0, [4000, 7000]), cond, contatto, "company", { entity_type: "contact", context_json: {} })).branch).toBe("yes");
  });
  it("si conta sempre dentro l'azienda e sul contatto giusto, anche quando l'automazione è partita da un preventivo", async () => {
    const mock = dati(3, []);
    const esito = await load("executeCondition")(mock, condizione("conteggio.preventivi_in_attesa", "maggiore", 2), "22222222-2222-4222-8222-222222222222", "company",
      { entity_type: "quote", context_json: { payload: { contact_id: contatto } } });
    expect(esito.branch).toBe("yes");
    const lettura = mock.calls.find(q => q.table === "quotes")!;
    expect(eq(lettura, "company_id")).toBe("company");
    expect(eq(lettura, "contact_id")).toBe(contatto);
  });
  it("se non riesce a contare il passo fallisce: non sceglie un ramo a caso", async () => {
    const rotto = db(q => q.table === "quotes" ? { data: null as null, error: { message: "giù" } } : { data: [], error: null });
    const esito = await load("executeCondition")(rotto, condizione("conteggio.preventivi_in_attesa", "maggiore", 0), contatto, "company", { entity_type: "contact", context_json: {} });
    expect(esito.success).toBe(false);
    expect(esito.error).toContain("Non sono riuscito a calcolare");
    const senzaContatto = await load("executeCondition")(dati(1, []), condizione("conteggio.preventivi_in_attesa", "maggiore", 0), "33333333-3333-4333-8333-333333333333", "company", { entity_type: "order", context_json: { payload: {} } });
    expect(senzaContatto).toMatchObject({ success: false, error: expect.stringContaining("non ha un contatto collegato") });
    const inventato = await load("executeCondition")(dati(1, []), condizione("conteggio.tutto_il_database", "maggiore", 0), contatto, "company", { entity_type: "contact", context_json: {} });
    expect(inventato).toMatchObject({ success: false, error: expect.stringContaining("Conteggio sconosciuto") });
  });
  it("una condizione senza conteggi non legge niente in più", async () => {
    const mock = db(() => ({ data: { id: contatto, city: "Torino" }, error: null }));
    await load("executeCondition")(mock, condizione("contatto.city", "uguale", "Torino"), contatto, "company", { entity_type: "contact", context_json: {} });
    expect(mock.calls.some(q => ["quotes", "marketing_opportunities", "tasks", "automation_execution_log"].includes(q.table))).toBe(false);
  });
});

// ── Numeri del segnale nelle condizioni (18/12/2026): simulazioni sul motore vero ──
describe("condizioni sui numeri del segnale", () => {
  const segnale = { entity_type: "scadenza", context_json: { payload: { residuo: 1200, giorni_scaduta: 15, gradino: 15, soglia: 90 } } };
  const cond = (campo: string, operatore: string, valore: unknown) => ({ item_id: "condition_multi", operatore_logico: "AND", condizioni: [{ campo, operatore, valore }] });
  it.each([
    ["segnale.residuo", "maggiore", 1000, "yes"], ["segnale.residuo", "maggiore", 5000, "no"],
    ["segnale.gradino", "uguale", 15, "yes"], ["segnale.giorni_scaduta", "minore", 7, "no"], ["segnale.soglia", "maggiore_uguale", 90, "yes"],
  ])("%s %s %s → ramo %s", async (campo, operatore, valore, ramo) => {
    const mock = db(() => ({ data: null, error: null }));
    const esito = await load("executeCondition")(mock, cond(campo, operatore, valore), "44444444-4444-4444-8444-444444444444", "company", segnale);
    expect(esito).toMatchObject({ success: true, branch: ramo });
    expect(mock.calls).toHaveLength(0);
  });
  it("un numero che il segnale non porta non fa passare la condizione", async () => {
    const esito = await load("executeCondition")(db(() => ({ data: null, error: null })), cond("segnale.margine_perc", "minore", 10), "44444444-4444-4444-8444-444444444444", "company", segnale);
    expect(esito.branch).toBe("no");
  });
});

it("riconosce solo il rifiuto definitivo per piano marketing Elastic scaduto", () => {
  const scaduto = load("pianoMarketingScaduto");
  const errore = { MessageID: "plan_expired_for_campaign" };
  // Vale per ogni email del motore: anche quelle di servizio escono da Elastic.
  expect(scaduto("elastic_email", 400, errore)).toBe(true);
  expect(scaduto("elastic_email", 429, errore)).toBe(false);
  expect(scaduto("resend", 400, errore)).toBe(false);
  expect(scaduto("elastic_email", 400, null)).toBe(false);
  expect(scaduto("elastic_email", 400, { MessageID: "other" })).toBe(false);
});

describe("ricevute degli invii in sandbox", () => {
  const contatto = { id, phone:"+390000000000", optout_sms:false };
  const contesto = {id:"q",context_json:{payload:{}}};
  const base = { resolveAutomationRecord:async()=>contatto, resolveContactText:async(_db:unknown,text:string)=>text,
    Deno:{env:{get:()=>"isolated-local"}} };
  it.each([
    ["rete interrotta",async()=>{throw new Error("offline")}],
    ["risposta non JSON",async()=>new Response("invalid")],
    ["conferma senza id",async()=>Response.json({success:true})],
    ["ricevuta vuota",async()=>Response.json({success:true,message_id:"  "})],
    ["esito mancante",async()=>Response.json({message_id:"receipt"})],
    ["servizio irraggiungibile",async()=>Response.json({error:"timeout"},{status:503})],
  ] as const)("sospende gli SMS se manca una conferma · %s",async(_caso,fetch)=>{
    const send=load("executeAction",{...base,fetch});
    const result=await send(db(),{action_type:"send_sms",sms_body:"Prova"},id,"company",contesto);
    expect(result).toMatchObject({success:false,manualReviewRequired:true,output:{requires_review:true}});
  });
  it("conserva il rifiuto esplicito del fornitore SMS",async()=>{
    const send=load("executeAction",{...base,fetch:async()=>Response.json({commercial_delivery_unknown:false,error:"Rifiutato"},{status:502})});
    expect(await send(db(),{action_type:"send_sms",sms_body:"Prova"},id,"company",contesto)).toEqual({success:false,error:"Rifiutato"});
  });
  it("non registra l’attività Meta se manca la ricevuta",async()=>{
    const mock=db(q=>({data:q.table==="marketing_contacts"?(has(q,"in")?[{id:chosen,optout_whatsapp:false}]:contatto):[]}));
    const send=load("executeSendWhatsApp",{...base,numeroWhatsApp,fetch:async()=>Response.json({success:true})});
    const res=await send(mock,{whatsapp_to:"+390000000001",whatsapp_body:"Prova",modello_whatsapp_numero:"number"},id,"company",contesto);
    expect(res).toMatchObject({success:false,manualReviewRequired:true});
    expect(mock.calls.some(q=>has(q,"insert"))).toBe(false);
  });
  it.each(["assigned","all_admins"])("distingue l’errore di lettura dai destinatari assenti · %s",async recipient=>{
    const mock=db(()=>({data:null,error:{message:"Lettura non riuscita"}}));
    const send=load("executeAction",base);
    const res=await send(mock,{action_type:"send_notification",notification_recipient:recipient},id,"company",contesto);
    expect(res).toMatchObject({success:false,error:"Lettura non riuscita"});
    expect(mock.calls.some(q=>has(q,"insert"))).toBe(false);
  });
});

describe("attività dei modelli di impresa nel motore",()=>{
  const execute=load("executeAction",{
    resolveTaskAssignee:load("resolveTaskAssignee"),collegamentiDelFlusso:load("collegamentiDelFlusso"),
  });
  const dati:Record<string,string>={
    order_id:id,"rapportino.data":"31/12/2026","rapportino.id":"R123","lavorazione.nome":"Posa",
    "mezzo.nome":"Escavatore",numero:"O123",giorni:"8",titolo:"Da controllare",order_code:"C123",
    numero_sal:"S123",residuo:"50",rata_numero:"2",movimenti:"4",settimana:"52",
  };
  it.each(MODELLI_IMPRESA)("risolve tutti i riferimenti e assegna al responsabile · $nome",async m=>{
    for(const n of m.nodes.filter(n=>n.nodeType==="action")){
      const mock=db();
      const cfg={...n.configJson,assegnato_a:chosen};
      const source=["rapportino_rifiutato","rapportino_approvato","collaudo_firmato"].includes(m.triggerTipo)?"order":"task";
      const result=await execute(mock,cfg,id,"company",{id:"q",entity_type:source,context_json:{payload:{...dati}}});
      expect(result.success).toBe(true);
      const insert=mock.calls.find(q=>q.table==="tasks")?.steps.find(s=>s[0]==="insert")?.[1];
      const title=String(n.configJson.titolo).replace(/{{([\w.]+)}}/g,(_,key)=>key==="cantiere.id"?id:dati[key]);
      expect(insert).toMatchObject({title,assigned_to:chosen,status:"da_fare"});
    }
  });
});
