import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import ts from "typescript";
import { FREE_PLAN_ID } from "../../../shared/freemium";
import * as freePlan from "../../../supabase/functions/_shared/freePlan";
import * as distyra from "../../../supabase/functions/_shared/distyra";
import { SaltTestDatabase } from "../helpers/saltedgeDatabase";

const company = "aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa", user = "cccccccc-cccc-4ccc-cccc-cccccccccccc";
const conn = "dddddddd-dddd-4ddd-dddd-dddddddddddd";
const db = new SaltTestDatabase();
let handler: (req: Request) => Promise<Response>;
let directEnabled=false;
let denied = false;
const fetcher = vi.fn<typeof fetch>();
beforeAll(async () => {
  await db.setup();
  await db.pg.exec(`alter table bank_connections add column auth_state text, add column if not exists created_at timestamptz default now(), add column if not exists requisition_link text;
   create table bank_account_choices(company_id uuid,account_id uuid);
   create table bank_sync_settings(company_id uuid primary key,automatic_sync boolean);
   create table bank_sync_runs(id uuid primary key,company_id uuid,connection_id uuid,status text,started_at timestamptz,finished_at timestamptz,movements integer,error_message text);
   create table bank_sync_logs(id uuid primary key default gen_random_uuid(),company_id uuid,connection_id uuid,sync_type text,status text default 'running',accounts_synced integer default 0,transactions_fetched integer default 0,error_message text,started_at timestamptz default now(),completed_at timestamptz,triggered_by uuid);`);
  await db.pg.exec(await readFile("supabase/migrations/20290902090000_distyra_finestra_completa.sql", "utf8"));
  await db.pg.exec(await readFile("supabase/migrations/20291214123000_distyra_rinnovo.sql", "utf8"));
  const source = ts.transpileModule(await readFile("supabase/functions/bank-distyra/index.ts", "utf8"), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
  vm.runInNewContext(source, { exports: {}, Response, Request, URL, URLSearchParams, Date, Error, crypto, console, fetch: (...args: Parameters<typeof fetch>) => fetcher(...args),
    Deno: { serve: (h: typeof handler) => { handler = h; }, env: { get: (key:string) => directEnabled && key==="DISTYRA_DIRECT_RENEWAL" ? "v1" : "synthetic-only" } },
    require: (p: string) => {
      if (p.includes("supabase-js")) return { createClient: () => db };
      if (p.endsWith("/withMetricsRapida.ts")) return {serveConMetricheRapida: (_name:string,h:typeof handler)=>{handler=h;}};
      if (p.endsWith("/cronAuth.ts")) return {cronSecretValido:(r:Request)=>r.headers.get("x-cron-secret")==="synthetic-only"};
      if (p.endsWith("/freePlan.ts")) return freePlan;
      if (p.endsWith("/distyra.ts")) return distyra;
      if (p.endsWith("/headers.ts")) return { getCorsHeaders: () => ({}), jsonResponse: (v: unknown, s: number) => Response.json(v, { status: s }), errorResponse: (e: string, s: number) => Response.json({ error: e }, { status: s }) };
      if (p.endsWith("/auth.ts")) return { requireAuth: async () => ({ userId: user, supabaseAdmin: db }), requireCompanyAccess: async (_db: unknown, _user: string, id: string) => { if (id !== company) throw new Response(null, { status: 403 }); } };
      if (p.endsWith("/permessoAzienda.ts")) return { verificaPermessoAzienda: async () => { if (denied) throw new Error("Non autorizzato"); } };
      throw new Error(`Unexpected import ${p}`);
    },
  });
}, 30000);
beforeEach(async () => {
  db.failTable = ""; denied = false; directEnabled=false; fetcher.mockReset();
  await db.pg.exec(`delete from bank_account_choices;delete from bank_transactions;delete from bank_sync_runs;delete from bank_sync_logs;delete from bank_sync_settings;delete from bank_accounts; delete from bank_connections;
    insert into bank_connections(id,company_id,provider_slug,institution_id,institution_name,status,auth_state,created_by)
      values('${conn}','${company}','distyra','ignoto','Banca da scegliere','pending','rif','${user}');`);
});
afterAll(() => db.pg.close());
const request = (body: Record<string, unknown> = {}) => handler(new Request("https://local.invalid", { method: "POST", body: JSON.stringify({ company_id: company, action: "finalize", connection_id: conn, ...body }) }));
function provider(accounts: Record<string, unknown>[], status = "active") {
  fetcher.mockImplementation(async url => new URL(String(url)).pathname === "/v1/connect/connections"
    ? Response.json({ connections: [{ id: "remote", external_ref: "rif", aspsp_name: "Banca esempio", status }] })
    : Response.json({ accounts }));
}

describe("Distyra: gestore reale, banca simulata e Postgres locale", () => {
  it("nega la connessione Free prima di contattare la banca", async () => {
    await db.pg.query("update companies set subscription_plan_id=$1 where id=$2", [FREE_PLAN_ID, company]);
    try {
      expect((await request()).status).toBe(403);
      expect(fetcher).not.toHaveBeenCalled();
    } finally {
      await db.pg.query("update companies set subscription_plan_id=null where id=$1", [company]);
    }
  });
  it("collega tre conti e salva saldi strutturati come numeri", async () => {
    provider([1,2,3].map(i => ({ account_id: `a${i}`, name: `Conto ${i}`, currency: "EUR", balance_booked: { amount: i * 100, currency: "EUR" }, balance_available: { amount: i * 90, currency: "EUR" }, balance_known: true })));
    const r = await request();
    expect(r.status).toBe(200); expect(await r.json()).toMatchObject({ conti: 3 });
    const rows = (await db.pg.query<{current_balance:string;available_balance:string}>("select current_balance,available_balance from bank_accounts order by external_account_id")).rows;
    expect(rows.map(r=>Number(r.current_balance))).toEqual([100,200,300]);
    expect(rows.map(r=>Number(r.available_balance))).toEqual([90,180,270]);
    expect(String(fetcher.mock.calls[1][0])).toContain("balances=false&allow_stored=true");
    expect((await db.pg.query<{status:string;accounts_count:number}>("select status,accounts_count from bank_connections")).rows[0]).toEqual({status:"linked",accounts_count:3});
  });
  it("riprendere il collegamento è idempotente e non azzera saldi già conosciuti", async () => {
    provider([{account_id:"a",balance:{amount:42,currency:"EUR"},balance_known:true}]);
    expect((await request()).status).toBe(200);
    provider([{account_id:"a",balance_known:false,balance:null}]);
    expect((await request()).status).toBe(200);
    const rows = (await db.pg.query<{current_balance:string}>("select current_balance from bank_accounts")).rows;
    expect(rows).toHaveLength(1); expect(Number(rows[0].current_balance)).toBe(42);
  });
  it("un errore di salvataggio non viene mascherato da banca senza conti", async () => {
    db.failTable = "bank_accounts"; provider([{account_id:"a",balance_booked:{amount:42}}]);
    const r = await request(); expect(r.status).toBe(500);
    expect((await r.json()).error).toMatch(/salvare i conti/);
    expect((await db.pg.query<{status:string}>("select status from bank_connections")).rows[0].status).toBe("pending");
  });
  it("non dichiara successo con zero conti e non consuma una lettura mentre il consenso è pending", async () => {
    provider([], "pending");
    expect((await request()).status).toBe(409); expect(fetcher).toHaveBeenCalledTimes(1);
    provider([]); expect((await request()).status).toBe(409);
  });
  it("mantiene il 429, il codice e l'attesa del provider senza esporre messaggi interni", async () => {
    fetcher.mockResolvedValue(Response.json({error:"bank_fetch_limit_reached",detail:"private provider detail",retry_after_seconds:120,resets_at:"2026-11-13T00:00:00Z"}, {status:429}));
    const r = await request(); expect(r.status).toBe(429);
    const b = await r.json(); expect(b).toMatchObject({code:"bank_fetch_limit_reached",retry_after_seconds:120,resets_at:"2026-11-13T00:00:00Z"});
    expect(b.error).toMatch(/Non serve ricollegare/); expect(b.error).not.toContain("private provider detail");
  });
  it("blocca azienda diversa e permessi mancanti prima del provider", async () => {
    expect((await request({company_id:"bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb"})).status).toBe(403);
    denied = true; expect((await request()).status).toBe(403); expect(fetcher).not.toHaveBeenCalled();
  });
});

describe("Contesto di una richiesta bancaria visibile", () => {
  const req = new Request("https://local.invalid",{headers:{"cf-connecting-ip":"203.0.113.42","user-agent":"Browser sintetico"}});
  it("usa l'IP reale del gateway soltanto per il titolare che aspetta sullo schermo", () => expect(distyra.intestazioniPsu(req,true,user,user)).toEqual({"Psu-Ip-Address":"203.0.113.42","Psu-User-Agent":"Browser sintetico"}));
  it("cron, altro utente, flag assente e IP invalido non dichiarano presenza", () => {
    expect(distyra.intestazioniPsu(req,false,user,user)).toEqual({});
    expect(distyra.intestazioniPsu(req,true,"altro",user)).toEqual({});
    expect(distyra.intestazioniPsu(new Request("https://local.invalid",{headers:{"cf-connecting-ip":"invalid","user-agent":"Browser"}}),true,user,user)).toEqual({});
  });
  it("non scambia dati sconosciuti per saldo zero", () => {
    expect(distyra.importoDistyra({amount:0})).toBe(0); expect(distyra.importoDistyra({amount:-123.45})).toBe(-123.45);
    expect(distyra.importoDistyra(null)).toBeNull(); expect(distyra.importoDistyra(" ")).toBeNull();
    expect(()=>distyra.importoDistyra({amount:"errato"})).toThrow();
  });
});

describe("Sincronizzazione programmata: gestore reale con Postgres",()=>{
 const run="ffffffff-ffff-4fff-afff-ffffffffffff";
 async function prepare(){await db.pg.exec(`update bank_connections set status='linked',provider_connection_id='remote';insert into bank_sync_settings values('${company}',true);insert into bank_sync_runs(id,company_id,connection_id,status)values('${run}','${company}','${conn}','queued');insert into bank_accounts(id,company_id,connection_id,external_account_id,is_active)values('eeeeeeee-eeee-4eee-aeee-eeeeeeeeeeee','${company}','${conn}','a1',true),(gen_random_uuid(),'${company}','${conn}','a2',false);`);}
 const scheduled=(secret="synthetic-only")=>handler(new Request("https://local.invalid",{method:"POST",headers:{"x-cron-secret":secret},body:JSON.stringify({company_id:company,connection_id:conn,run_id:run,action:"sync-scheduled"})}));
 it("aggiorna saldi e movimenti solo dei conti scelti e non ripete lo stesso giro",async()=>{
  await prepare();fetcher.mockImplementation(async url=>String(url).endsWith("/accounts")?Response.json({accounts:[{account_id:"a1",balance_known:true,balance_booked:{amount:500,currency:"EUR"}}]}):Response.json({complete:true,transactions:[{id:"t1",account_id:"a1",amount:125,credit_debit:"CRDT",status:"BOOK",booking_date:"2026-11-12"},{id:"t2",account_id:"a2",amount:999,credit_debit:"CRDT",status:"BOOK",booking_date:"2026-11-12"}]}));
  const r=await scheduled();expect(r.status).toBe(200);expect(await r.json()).toMatchObject({movimenti:1});expect(fetcher).toHaveBeenCalledTimes(2);
  expect(String(fetcher.mock.calls[0][0])).toContain("/accounts");expect(String(fetcher.mock.calls[1][0])).toContain("/transactions?");expect(fetcher.mock.calls[0][1]?.headers).not.toHaveProperty("Psu-Ip-Address");
  expect((await db.pg.query<{current_balance:string}>("select current_balance from bank_accounts where external_account_id='a1'")).rows[0].current_balance).toBe("500.00");
  expect((await db.pg.query("select amount from bank_transactions")).rows).toEqual([{amount:"125.00"}]);
  expect((await db.pg.query("select status,movements from bank_sync_runs")).rows).toEqual([{status:"completed",movements:1}]);
  await scheduled();expect(fetcher).toHaveBeenCalledTimes(2);
 });
 it("un 429 resta un fallimento visibile, non zero movimenti sincronizzati",async()=>{
  await prepare();fetcher.mockResolvedValue(Response.json({error:"bank_fetch_limit_reached"},{status:429}));expect((await scheduled()).status).toBe(429);
  expect((await db.pg.query<{status:string;error_message:string}>("select status,error_message from bank_sync_runs")).rows[0]).toMatchObject({status:"failed",error_message:expect.stringContaining("limite giornaliero")});
 });
 it("il giro automatico parte anche senza impostazioni dell'azienda e si ferma se è spento",async()=>{
  await prepare();await db.pg.exec("delete from bank_sync_settings");
  fetcher.mockImplementation(async url=>String(url).endsWith("/accounts")?Response.json({accounts:[]}):Response.json({complete:true,transactions:[]}));
  expect((await scheduled()).status).toBe(200);
  // Il giro automatico non arricchisce mai i movimenti: è quello che consuma la quota mensile.
  expect(fetcher.mock.calls.some(([u])=>String(u).includes("enrich"))).toBe(false);
  fetcher.mockClear();
  await db.pg.exec(`update bank_sync_runs set status='queued';insert into bank_sync_settings values('${company}',false)`);
  expect((await scheduled()).status).toBe(500);expect(fetcher).not.toHaveBeenCalled();
 });
 it("rifiuta il cron senza segreto prima di consultare il provider",async()=>{
  await prepare();expect((await scheduled("wrong")).status).toBe(401);expect(fetcher).not.toHaveBeenCalled();expect((await db.pg.query<{status:string}>("select status from bank_sync_runs")).rows[0].status).toBe("queued");
 });
});

it("una revoca bancaria fallita non viene dichiarata disconnessa localmente",async()=>{
 await db.pg.exec("update bank_connections set status='linked',provider_connection_id='remote'");fetcher.mockResolvedValue(Response.json({error:"provider_unavailable"},{status:503}));const r=await request({action:"disconnect"});expect(r.status).toBe(503);expect((await db.pg.query<{status:string}>("select status from bank_connections")).rows[0].status).toBe("linked");
});

describe("Ripresa delle pagine bancarie", () => {
  async function preparaConto() {
    await db.pg.exec(`update bank_connections set status='linked',provider_connection_id='remote';
      insert into bank_accounts(id,company_id,connection_id,external_account_id,is_active)
      values('eeeeeeee-eeee-4eee-aeee-eeeeeeeeeeee','${company}','${conn}','a1',true);`);
  }
  const movimento = (id: string) => ({ id,account_id:"a1",amount:50,credit_debit:"CRDT",status:"BOOK",booking_date:"2026-11-19" });
  it("invia solo il token alle pagine successive e salva tutto lo storico", async () => {
    await preparaConto();
    fetcher.mockImplementation(async url => {
      const q = new URL(String(url)).searchParams;
      if (!q.has("continuation")) {
        expect(Object.fromEntries(q)).toEqual({ history:"all",resumable:"true",enrich:"true" });
        return Response.json({ complete:false,continuation:"token-ripresa",transactions:[movimento("prima")] });
      }
      if (q.size !== 1) return Response.json({error:"invalid_continuation"},{status:400});
      expect(q.get("continuation")).toBe("token-ripresa");
      return Response.json({ complete:true,transactions:[movimento("seconda")] });
    });
    const r = await request({action:"sync"});
    expect(r.status).toBe(200); expect(await r.json()).toMatchObject({movimenti:2});
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect((await db.pg.query("select * from bank_transactions")).rows).toHaveLength(2);
    expect((await db.pg.query<{last_sync_at:string|null}>("select last_sync_at from bank_connections")).rows[0].last_sync_at).not.toBeNull();
  });
  describe("banca che non manda il riferimento", () => {
    const senza = (extra: Record<string, unknown> = {}) => ({ id:null as string | null,id_source:null as string | null,entry_reference:null as string | null,transaction_id:null as string | null,account_id:"a1",amount:50,
      credit_debit:"DBIT",status:"BOOK",booking_date:"2026-12-10",remittance_information:["COMMISSIONI"],...extra });
    const leggi = async (pagine: Record<string, unknown>[][]) => {
      let i = 0;
      fetcher.mockImplementation(async () => { const n = i++; const ultima = n === pagine.length - 1;
        return Response.json({ complete:ultima,continuation:ultima?null:`t${n}`,transactions:pagine[n] ?? [] }); });
      return await request({ action:"sync",connection_id:conn });
    };
    const righe = async () => (await db.pg.query<{ amount: string; description: string }>("select amount,description from bank_transactions order by description,amount")).rows;
    it("importa i movimenti, tiene i gemelli dello stesso giorno e non li raddoppia rileggendo", async () => {
      await preparaConto();
      const gemelloNellaPaginaDopo = [[senza(),senza({ remittance_information:["BONIFICO"] })],[senza()]];
      expect((await leggi(gemelloNellaPaginaDopo)).status).toBe(200);
      expect((await righe()).map(r => r.description)).toEqual(["BONIFICO","COMMISSIONI","COMMISSIONI"]);
      // Secondo scarico completo: altro ordine, spazi diversi, data valuta corretta e identificativo volatile.
      await db.pg.exec("update bank_accounts set distyra_completa_al=null");
      expect((await leggi([[senza({ transaction_id:"cambia",value_date:"2026-12-11" }),senza({ remittance_information:["Commissioni "],id:"cambia-2",id_source:"transaction_id" }),
        senza({ remittance_information:["BONIFICO"] })]])).status).toBe(200);
      expect(await righe()).toHaveLength(3);
      expect((await db.pg.query("select error_message from bank_connections")).rows).toEqual([{ error_message:null }]);
    });
    it("una rilettura parziale non aggiunge e un gemello nuovo si aggiunge una volta sola", async () => {
      await preparaConto();
      for (const [lettura, attesi] of [[[senza(),senza()],2],[[senza()],2],[[senza(),senza(),senza()],3]] as const) {
        await db.pg.exec("update bank_accounts set distyra_completa_al=null");
        expect((await leggi([[...lettura]])).status).toBe(200);
        expect(await righe()).toHaveLength(attesi);
      }
    });
    it("aspetta la contabilizzazione e convive con i movimenti che hanno il riferimento", async () => {
      await preparaConto();
      expect((await leggi([[senza({ status:"PDNG",remittance_information:["IN ATTESA"] }),movimento("con-riferimento"),senza()]])).status).toBe(200);
      expect(await righe()).toHaveLength(2);
      expect((await db.pg.query<{ n: number }>("select count(*)::int n from bank_transactions where external_transaction_id like '%:con-riferimento'")).rows[0].n).toBe(1);
    });
  });
  it("rilegge anche le pagine vecchie dopo una prima pagina recente interrotta", async () => {
    await preparaConto();
    fetcher.mockResolvedValueOnce(Response.json({complete:false,continuation:"stop",transactions:[movimento("nuova")]}))
      .mockResolvedValueOnce(Response.json({error:"invalid_continuation"},{status:400}));
    expect((await request({action:"sync"})).status).toBe(400);
    fetcher.mockResolvedValueOnce(Response.json({complete:true,transactions:[movimento("nuova"),{...movimento("vecchia"),booking_date:"2026-01-01"}]}));
    expect((await request({action:"sync"})).status).toBe(200);
    expect(String(fetcher.mock.calls[2][0])).toContain("history=all");
    expect((await db.pg.query("select * from bank_transactions")).rows).toHaveLength(2);
    expect((await db.pg.query<{distyra_completa_al:string|null}>("select distyra_completa_al from bank_accounts")).rows[0].distyra_completa_al).toBeTruthy();
  });
  it("completa anche la ventunesima pagina e non segue cicli di token", async () => {
    await preparaConto();
    for(let i=1;i<=21;i++) fetcher.mockResolvedValueOnce(Response.json({
      complete:i===21, continuation:i===21?null:"p"+i, transactions:[movimento("t"+i)]
    }));
    expect((await request({action:"sync"})).status).toBe(200);
    expect((await db.pg.query("select * from bank_transactions")).rows).toHaveLength(21);
    for(let i=0;i<2;i++) fetcher.mockResolvedValueOnce(Response.json({
      complete:false,continuation:"loop",transactions:[]
    }));
    expect((await request({action:"sync"})).ok).toBe(false);
    expect(fetcher).toHaveBeenCalledTimes(23);
  });
  it.each([{amount:null},{credit_debit:"?"},{account_id:null},{booking_date:"2026-02-31"}])("non importa movimenti ambigui %j",async dati=>{
    await preparaConto();
    fetcher.mockResolvedValueOnce(Response.json({complete:true,transactions:[{...movimento("t"),...dati}]}));
    expect((await request({action:"sync"})).ok).toBe(false);
    expect((await db.pg.query("select * from bank_transactions")).rows).toHaveLength(0);
  });
  it("non sovrascrive un movimento contabilizzato in una pagina precedente",async()=>{
    await preparaConto();
    fetcher.mockResolvedValueOnce(Response.json({complete:false,continuation:"next",transactions:[movimento("t")]}))
      .mockResolvedValueOnce(Response.json({complete:true,transactions:[{...movimento("t"),amount:100}]}));
    expect((await request({action:"sync"})).ok).toBe(false);
    expect((await db.pg.query("select amount::float8 importo from bank_transactions")).rows).toEqual([{importo:50}]);
    expect((await db.pg.query("select distyra_completa_al from bank_accounts")).rows).toEqual([{distyra_completa_al:null}]);
  });
  // Il riferimento vuoto non è più un errore: vedi «banca che non manda il riferimento».
  it("segnala un riferimento troppo lungo senza avanzare",async()=>{
    await preparaConto();
    fetcher.mockResolvedValueOnce(Response.json({complete:true,transactions:[movimento("x".repeat(220))]}));
    expect((await request({action:"sync"})).status).toBe(500);
    expect((await db.pg.query("select * from bank_transactions")).rows).toHaveLength(0);
  });
  it("una banca che rifiuta tutto lo storico non lascia il conto vuoto per sempre", async () => {
    // 12/12/2026: Banca Popolare dell'Alto Adige rispondeva 502 a `history=all`.
    // Senza movimenti il cursore non avanza, quindi il giro dopo è di nuovo un primo
    // scarico: la richiesta che fallisce sarebbe sempre la stessa e il conto non
    // vedrebbe mai un movimento.
    await preparaConto();
    fetcher.mockImplementation(async url => {
      const q = new URL(String(url)).searchParams;
      if (q.has("history")) return Response.json({ error: "upstream_error" }, { status: 502 });
      return Response.json({ complete: true, transactions: [movimento("recuperata")] });
    });
    const r = await request({ action: "sync" });
    expect(r.status).toBe(200); expect(await r.json()).toMatchObject({ movimenti: 1 });
    expect(new URL(String(fetcher.mock.calls[1][0])).searchParams.has("date_from")).toBe(true);
    expect((await db.pg.query("select * from bank_transactions")).rows).toHaveLength(1);
  });
  it("una sincronizzazione fallita resta scritta, non solo in un messaggio che sparisce", async () => {
    await preparaConto();
    // Una Response si legge una volta sola: ogni tentativo ne vuole una sua.
    fetcher.mockImplementation(async () => Response.json({ error: "upstream_error", detail: "dato riservato" }, { status: 502 }));
    expect((await request({ action: "sync" })).status).toBe(502);
    expect((await db.pg.query<{status:string;error_message:string;sync_type:string}>("select status,error_message,sync_type from bank_sync_logs")).rows[0])
      .toMatchObject({ status: "error", sync_type: "manual", error_message: expect.stringContaining("upstream_error") });
    expect(JSON.stringify((await db.pg.query("select error_message from bank_sync_logs")).rows)).not.toContain("dato riservato");
    expect((await db.pg.query<{error_message:string|null}>("select error_message from bank_connections")).rows[0].error_message).not.toBeNull();
  });
  it("nessun nuovo movimento con storico disponibile non genera l'avviso di conto vuoto", async () => {
    await preparaConto();
    fetcher.mockResolvedValueOnce(Response.json({ complete:true, transactions:[movimento("storico")] }))
      .mockImplementation(async () => Response.json({ complete:true, transactions:[] }));
    expect((await request({action:"sync"})).status).toBe(200);
    expect((await db.pg.query("select id from bank_transactions")).rows).toHaveLength(1);
    expect((await request({action:"sync"})).status).toBe(200);
    expect((await db.pg.query("select status from bank_sync_logs")).rows).toEqual([{status:"success"},{status:"success"}]);
  });
  it("una sincronizzazione che non porta niente resta distinguibile da una riuscita", async () => {
    await preparaConto();
    fetcher.mockImplementation(async () => Response.json({ complete: true, transactions: [] }));
    expect((await request({ action: "sync" })).status).toBe(200);
    expect((await db.pg.query<{status:string}>("select status from bank_sync_logs")).rows[0].status).toBe("empty");
  });
  it("un token scaduto conserva le righe importate e non dichiara la sincronizzazione completa", async () => {
    await preparaConto();
    fetcher.mockResolvedValueOnce(Response.json({complete:false,continuation:"scaduto",transactions:[movimento("prima")]}))
      .mockResolvedValueOnce(Response.json({error:"invalid_continuation",detail:"dato privato del provider"},{status:400}));
    const r = await request({action:"sync"});
    expect(r.status).toBe(400);
    expect(await r.json()).toMatchObject({code:"invalid_continuation",error:expect.stringContaining("già importati restano salvati")});
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect((await db.pg.query("select * from bank_transactions")).rows).toHaveLength(1);
    expect((await db.pg.query<{last_sync_at:string|null}>("select last_sync_at from bank_connections")).rows[0].last_sync_at).toBeNull();
  });
});

it("disconnettere libera i posti e disattiva i conti soltanto dopo la revoca",async()=>{
 await db.pg.exec(`update bank_connections set status='linked',provider_connection_id='remote';insert into bank_accounts(id,company_id,connection_id,external_account_id,is_active) values('eeeeeeee-eeee-4eee-aeee-eeeeeeeeeeee','${company}','${conn}','a1',true);insert into bank_account_choices values('${company}','eeeeeeee-eeee-4eee-aeee-eeeeeeeeeeee');`);fetcher.mockResolvedValue(Response.json({ok:true}));expect((await request({action:"disconnect"})).status).toBe(200);expect((await db.pg.query("select * from bank_account_choices")).rows).toHaveLength(0);expect((await db.pg.query<{is_active:boolean}>("select is_active from bank_accounts")).rows[0].is_active).toBe(false);
});

describe("Tentativi Distyra",()=>{
 it("riconosce una conferma oltre la prima pagina e salva la scadenza del consenso",async()=>{
   fetcher.mockResolvedValueOnce(Response.json({connections:[{external_ref:"rif",status:"pending",id:"altro"}],next_cursor:"seconda"}))
     .mockResolvedValueOnce(Response.json({connections:[{id:"bpm",external_ref:"rif",status:"active",aspsp_name:"Banco BPM",consent_expires_at:"2027-06-11T00:00:00Z"}]}))
     .mockResolvedValueOnce(Response.json({accounts:[{account_id:"a"}]}));
   expect((await request()).status).toBe(200);
   expect(String(fetcher.mock.calls[0][0])).toContain("external_ref=rif");
   expect(String(fetcher.mock.calls[1][0])).toContain("cursor=seconda");
   expect((await db.pg.query("select institution_name,expires_at::date::text as fine from bank_connections")).rows[0]).toMatchObject({institution_name:"Banco BPM",fine:"2027-06-11"});
 });
 it("distingue la banca in attesa e archivia senza revocare il consenso",async()=>{
   await db.pg.exec("update bank_connections set accounts_count=0");
   provider([],"pending");
   expect(await (await request()).json()).toMatchObject({code:"consenso_in_attesa"});
   expect((await request({action:"discard-attempt"})).status).toBe(200);
   expect(fetcher.mock.calls.every(([,init])=>!init?.method || init.method==="GET")).toBe(true);
   expect((await db.pg.query("select institution_name,status from bank_connections")).rows[0]).toMatchObject({institution_name:"Banca esempio",status:"disconnected"});
   expect((await request()).status).toBe(404);
 });
 it("non elimina un tentativo diventato attivo sul provider o fuori azienda",async()=>{
   await db.pg.exec("update bank_connections set accounts_count=0");
   provider([]);
   expect((await request({action:"discard-attempt",company_id:"altra"})).status).toBe(403);
   expect((await request({action:"discard-attempt"})).status).toBe(409);
   expect((await request({action:"disconnect"})).status).toBe(404);
   expect((await db.pg.query("select status from bank_connections")).rows[0]).toMatchObject({status:"pending"});
 });
});
it("un riferimento estraneo non può autorizzare né rimuovere un tentativo",async()=>{
  await db.pg.exec("update bank_connections set accounts_count=0");
  fetcher.mockImplementation(async()=>Response.json({connections:[{external_ref:"altra",id:"altro",status:"active"}]}));
  expect((await request()).status).toBe(500);
  expect((await request({action:"discard-attempt"})).status).toBe(500);
  expect((await db.pg.query("select status from bank_connections")).rows[0]).toMatchObject({status:"pending"});
});

describe("Rinnovo Distyra",()=>{
  const account={account_id:"old",account_key:"key1",account_key_basis:"iban"};
  const original={id:"remote",external_ref:"rif",aspsp_name:"UniCredit",bank_id:"uc",country:"IT",mode:"end_user",psu_type:"business",status:"expired"};
  it("non genera un secondo link per lo stesso utente entro un minuto",async()=>{
    expect((await request({action:"start-link"})).status).toBe(409);
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("rinnovo diretto con banca verificata e consenso vincolato alla richiesta",async()=>{
    provider([account]);
    expect((await request()).status).toBe(200);
    directEnabled=true;
    fetcher.mockResolvedValueOnce(Response.json(original))
      .mockResolvedValueOnce(Response.json({aspsps:[{bank_id:"uc",country:"IT"}]}))
      .mockResolvedValueOnce(Response.json({connection_id:"new",authorization_url:"https://authorize.enablebanking.com/test"}));
    const r=await request({action:"renew",screen:"v1",bank_id:"client-injection"});
    expect(await r.json()).toMatchObject({direct:true,url:"https://authorize.enablebanking.com/test"});
    expect(JSON.parse(String(fetcher.mock.calls.at(-1)?.[1]?.body))).toMatchObject({external_ref:"rif",bank_id:"uc"});
    expect((await request({action:"renew",screen:"v1"})).status).toBe(409);
    fetcher.mockResolvedValueOnce(Response.json({connections:[{...original,id:"different",status:"active",created_at:new Date().toISOString()}]}));
    expect((await request({renewal:true})).status).toBe(409);
    expect((await finish("key1")).status).toBe(200);
  });
  it("approvazione scaduta: usa la lista bancaria solo su rifiuto esplicito",async()=>{
    provider([account]);
    await request();
    directEnabled=true;
    fetcher.mockResolvedValueOnce(Response.json(original))
      .mockResolvedValueOnce(Response.json({aspsps:[{bank_id:"uc",country:"IT"}]}))
      .mockResolvedValueOnce(Response.json({error:"connect_screen_approval_required"},{status:403}))
      .mockResolvedValueOnce(Response.json({url:"https://connect.distyra.com/test"}));
    expect(await (await request({action:"renew",screen:"v1"})).json()).toMatchObject({direct:false,url:"https://connect.distyra.com/test"});
  });
  async function begin(){
    provider([account]);
    expect((await request()).status).toBe(200);
    await db.pg.exec("update bank_connections set status='expired'; update bank_accounts set is_active=false");
    fetcher.mockResolvedValueOnce(Response.json(original)).mockResolvedValueOnce(Response.json({url:"https://connect.distyra.com/example"}));
    expect((await request({action:"renew"})).status).toBe(200);
    const body=JSON.parse(String(fetcher.mock.calls.at(-1)?.[1]?.body));
    expect(body.external_ref).toBe("rif");
    expect(body.return_url).toBe("https://app.ediliziaincloud.com/azienda/tesoreria?bank_provider=distyra&dy=rif&tab=conti&renew=1");
  }
  function finish(key:string){
    fetcher.mockResolvedValueOnce(Response.json({connections:[{...original,id:"new",status:"active",created_at:new Date(Date.now()+1000).toISOString()}]}))
      .mockResolvedValueOnce(Response.json({accounts:[{...account,account_id:"changed",account_key:key}]}));
    return request({renewal:true});
  }
  it("riusa id e selezione del conto anche dopo scadenza, senza duplicati",async()=>{
    await begin();
    const before=(await db.pg.query<{id:string}>("select id from bank_accounts")).rows[0];
    const r=await finish("key1");
    expect(await r.json()).toMatchObject({renewed:true,conti:1});
    fetcher.mockResolvedValueOnce(Response.json({connections:[{...original,id:"new",status:"active"}]}))
      .mockResolvedValueOnce(Response.json({accounts:[{...account,account_id:"changed"}]}));
    expect((await request()).status).toBe(200);
    expect((await db.pg.query("select id,external_account_id,is_active from bank_accounts")).rows).toEqual([{...before,external_account_id:"changed",is_active:false}]);
    expect((await db.pg.query("select status,provider_connection_id from bank_connections")).rows).toEqual([{status:"linked",provider_connection_id:"new"}]);
  });
  it("non accetta il vecchio consenso, un'altra banca o un altro conto",async()=>{
    await begin();
    fetcher.mockResolvedValueOnce(Response.json({connections:[{...original,status:"active"},{...original,status:"active",bank_id:"other",id:"wrong",created_at:new Date(Date.now()+1000).toISOString()}]}));
    expect((await request({renewal:true})).status).toBe(409);
    expect((await finish("wrong")).status).toBe(409);
    expect((await db.pg.query("select external_account_id from bank_accounts")).rows).toEqual([{external_account_id:"old"}]);
  });
  it("non avvia un rinnovo su un tentativo in attesa",async()=>{
    expect((await request({action:"renew"})).status).toBe(409);
    expect(fetcher).not.toHaveBeenCalled();
  });
});
