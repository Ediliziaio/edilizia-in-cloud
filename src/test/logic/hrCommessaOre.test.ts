import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leggiConfrontoOre, limitaConfrontoOre } from "@/lib/personale/hrCommessaOre";
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12,"0")}`;
const scope = { companyId:id(1),orderId:id(2),start:"2026-11-01",end:"2026-11-30" };
let db: PGlite;
const call = async () => (await db.query<{ result: unknown }>("select public.hr_confronto_ore_commessa($1,$2,$3) result",[scope.orderId,scope.start,scope.end])).rows[0].result;
beforeAll(async()=>{
  db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create role service_role; create schema auth; create schema private;
    create function auth.uid() returns uuid language sql as $$select '${id(3)}'::uuid$$;
    create function public.utente_bloccato() returns boolean language sql as $$select false$$;
    create function public.utente_e_cliente_esterno() returns boolean language sql as $$select false$$;
    create function public.puo_vedere_persone(uuid) returns boolean language sql as $$select current_setting('test.hr')='on'$$;
    create function public.has_permission_for_company(uuid,text,uuid) returns boolean language sql as $$select current_setting('test.hr')='on'$$;
    create function private.office_visible_order(uuid) returns boolean language sql as $$select $1='${id(2)}'::uuid$$;
    create function private.office_order_rights(uuid) returns jsonb language sql as $$select current_setting('test.rights')::jsonb$$;
    create function public.puo_vedere_commessa(uuid) returns boolean language sql as $$
      select private.office_visible_order($1) and current_setting('test.iva_read',true) is distinct from 'off'
    $$;
    create table public.companies(id uuid primary key);
    create table public.appalto_contratti(id uuid primary key,regime_iva text);
    create table public.orders(id uuid primary key,company_id uuid,deleted_at timestamptz,appalto_contratto_id uuid);
    create table public.campo_rapportini(id uuid primary key,company_id uuid,order_id uuid,data_lavoro date,annullato_at timestamptz,stato text,costo_registrato_at timestamptz,presenze_registrate jsonb,presenze jsonb,ore_lavorate numeric,ore_straordinario numeric,role_type text default 'employee');
    create table public.rendiconti_giornalieri(id uuid primary key,company_id uuid,order_id uuid,data date,stato text);
    create table public.appalto_sal(id uuid primary key,company_id uuid,order_id uuid,stato text);
    create table public.appalto_rendiconto_righe(id uuid primary key,company_id uuid,order_id uuid,data date,unita_misura text,stato text,rendiconto_giornaliero_id uuid,sal_id uuid,subappaltatore_id uuid,categoria text,employee_id uuid,prezzo_unitario numeric,prezzo_a_mano boolean,quantita numeric,importo numeric);
    insert into public.companies values ('${id(1)}'),('${id(8)}');
    insert into public.orders(id,company_id) values ('${id(2)}','${id(1)}'),('${id(9)}','${id(8)}');
    grant usage on schema public to authenticated;
  `);
  const nativeVat = readFileSync("supabase/migrations/20290630400000_rendiconto_iva_compresa_o_aggiunta.sql", "utf8");
  await db.exec(nativeVat.slice(0, nativeVat.indexOf("-- La scelta la fa chi può scrivere")));
  await db.exec(readFileSync("docs/sql-proposte/hr-commessa-ore-20261201.sql","utf8"));
},30_000);
afterAll(async()=>{ await db.close(); });
beforeEach(async()=>{
  await db.exec(`reset role; truncate public.campo_rapportini, public.appalto_rendiconto_righe,public.rendiconti_giornalieri,public.appalto_sal,
    public.commessa_rendiconto_iva,public.appalto_contratti;
    update public.orders set appalto_contratto_id=null;
    set test.hr='on'; set test.iva_read='on'; set test.rights='{"personal":true,"amounts":true,"margins":true}';
    insert into public.campo_rapportini values ('${id(4)}','${id(1)}','${id(2)}','2026-11-10',null,'approvato',now(),'[{"employee_id":"${id(5)}","ore":10,"costo":250}]','[]',10,0,'employee');
    insert into public.appalto_rendiconto_righe values ('${id(6)}','${id(1)}','${id(2)}','2026-11-10','ora','confermata',null,null,null,'manodopera','${id(5)}',45,true,8,360);
    set role authenticated;`);
});
describe("confronto commessa dal database (guardie simulate, SQL reale)",()=>{
  it("10 ore costano 250, 8 rendicontate valgono 360, margine lavoro 110; la rilettura non scrive",async()=>{
    const first=leggiConfrontoOre(await call(),scope);
    expect(first).toMatchObject({workedHours:10,billableHours:8,laborCost:250,revenue:360,laborMargin:110});
    expect(await call()).toEqual(first);
  });
  it("a corpo non inventa ore: 1000 di ricavo su 30 ore a costo 750",async()=>{
    await db.exec(`reset role; update public.campo_rapportini set presenze_registrate='[{"employee_id":"${id(5)}","ore":15,"costo":375},{"employee_id":"${id(7)}","ore":15,"costo":375}]'; update public.appalto_rendiconto_righe set unita_misura='corpo',quantita=1,prezzo_unitario=1000,importo=1000; set role authenticated;`);
    expect(await call()).toMatchObject({workedHours:30,billableHours:null,laborCost:750,revenue:1000,laborMargin:250,nonHourlyLines:1});
  });
  it("un costo storico mancante non diventa zero e una bozza non genera margine",async()=>{
    await db.exec(`reset role; update public.campo_rapportini set presenze_registrate='[{"employee_id":"${id(5)}","ore":10,"costo":0}]'; set role authenticated;`);
    expect(await call()).toMatchObject({workedHours:10,laborCost:null,laborMargin:null,invalidSnapshots:1});
    await db.exec(`reset role; update public.campo_rapportini set stato='inviato'; set role authenticated;`);
    expect(await call()).toMatchObject({laborMargin:null,pendingReports:1});
  });
  it("esclude un altro mese, un'altra azienda e righe annullate",async()=>{
    await db.exec(`reset role; insert into public.campo_rapportini select '${id(10)}','${id(8)}',order_id,data_lavoro,null,stato,now(),presenze_registrate,presenze,ore_lavorate,0,'employee' from public.campo_rapportini; update public.appalto_rendiconto_righe set data='2026-10-10'; set role authenticated;`);
    expect(await call()).toMatchObject({workedHours:10,revenue:null,confirmedLines:0});
  });
  it("una riga già entrata in SAL conserva il ricavo e lo stato fatturato dal SAL",async()=>{
    await db.exec(`reset role; insert into public.appalto_sal values ('${id(12)}','${id(1)}','${id(2)}','fatturato'); update public.appalto_rendiconto_righe set sal_id='${id(12)}',stato='in_sal'; set role authenticated;`);
    expect(await call()).toMatchObject({revenue:360,confirmedLines:1,invoicedLines:1});
  });
  it("scorpora il 22% dagli importi lordi del rendiconto, incluse le righe già entrate in SAL", async () => {
    await db.exec(`reset role;
      insert into public.commessa_rendiconto_iva(order_id,company_id,iva_pct,iva_compresa) values('${scope.orderId}','${scope.companyId}',22,true);
      insert into public.appalto_sal values ('${id(12)}','${scope.companyId}','${scope.orderId}','fatturato');
      update public.appalto_rendiconto_righe set sal_id='${id(12)}',stato='in_sal',prezzo_unitario=54.90,importo=439.20;
      set role authenticated;`);
    expect(await call()).toMatchObject({workedHours:10,billableHours:8,laborCost:250,revenue:360,laborMargin:110,invoicedLines:1});
    await db.exec("reset role");
    expect((await db.query("select importo::float8 as lordo from public.appalto_rendiconto_righe")).rows).toEqual([{ lordo:439.20 }]);
  });
  it.each([{ pct: 22, inclusa: false, regime: null }, { pct: null, inclusa: true, regime: null }, { pct: 22, inclusa: true, regime: "reverse_charge" }])(
    "usa l'imponibile scritto con IVA aggiunta, senza aliquota o inversione ($regime / $pct / $inclusa)",
    async ({ pct, inclusa, regime }) => {
      await db.exec("reset role");
      await db.query("insert into public.commessa_rendiconto_iva(order_id,company_id,iva_pct,iva_compresa) values($1,$2,$3,$4)",
        [scope.orderId, scope.companyId, pct, inclusa]);
      if (regime) {
        await db.query("insert into public.appalto_contratti values ($1,$2)", [id(13), regime]);
        await db.query("update public.orders set appalto_contratto_id=$1 where id=$2", [id(13), scope.orderId]);
      }
      await db.exec("set role authenticated");
      expect(await call()).toMatchObject({workedHours:10,billableHours:8,laborCost:250,revenue:360,laborMargin:110});
    },
  );
  it("arrotonda l'imponibile al centesimo dopo avere sommato le righe", async () => {
    await db.exec(`reset role;
      insert into public.commessa_rendiconto_iva(order_id,company_id,iva_pct,iva_compresa) values('${scope.orderId}','${scope.companyId}',22,true);
      update public.appalto_rendiconto_righe set prezzo_unitario=0.03,quantita=1,importo=0.03;
      insert into public.appalto_rendiconto_righe values ('${id(11)}','${scope.companyId}','${scope.orderId}','2026-11-10','ora','confermata',null,null,null,'manodopera','${id(5)}',0.03,true,1,0.03);
      set role authenticated;`);
    expect(await call()).toMatchObject({revenue:0.05,laborMargin:-249.95});
  });
  it("senza Importi conserva ore e costi senza chiamare il lettore IVA", async () => {
    await db.exec(`set test.iva_read='off'; set test.rights='{"personal":true,"amounts":false,"margins":true}';`);
    await expect(db.query("select public.rendiconto_iva_commessa($1)", [scope.orderId])).rejects.toMatchObject({ code:"42501" });
    expect(await call()).toMatchObject({workedHours:10,billableHours:null,laborCost:250,revenue:null,laborMargin:null});
  });
  it("non presenta un margine completo quando una quota interna è ancora anonima o scoperta",async()=>{
    await db.exec(`reset role; update public.campo_rapportini set presenze='[{"employee_id":"${id(5)}","ore":10},{"aggregato_id":"anonimi","ore":8}]'; set role authenticated;`);
    expect(await call()).toMatchObject({workedHours:null,laborCost:null,laborMargin:null,missingSnapshots:1});
    await db.exec(`reset role; update public.campo_rapportini set presenze='[{"employee_id":"${id(5)}","ore":10},{"subappaltatore_id":"${id(7)}","ore":8}]'; set role authenticated;`);
    expect(await call()).toMatchObject({workedHours:10,laborCost:250,laborMargin:110,missingSnapshots:0});
    await db.exec(`reset role; update public.campo_rapportini set role_type='subcontractor',presenze='[{"subappaltatore_id":"${id(7)}","ore":8}]',presenze_registrate='[]'; set role authenticated;`);
    expect(await call()).toMatchObject({workedHours:0,missingSnapshots:0,invalidSnapshots:0});
  });
  it("nega tenant non visibile e ruolo senza HR; maschera prezzi e margini sul server",async()=>{
    await expect(db.query("select public.hr_confronto_ore_commessa($1,$2,$3)",[id(9),scope.start,scope.end])).rejects.toMatchObject({code:"42501"});
    await db.exec(`set test.rights='{}';`);
    expect(await call()).toMatchObject({workedHours:10,laborCost:null,revenue:null,laborMargin:null,billableHours:null,confirmedLines:null});
    await db.exec(`set test.hr='off'`);
    await expect(call()).rejects.toMatchObject({code:"42501"});
  });
});
describe("validazione della risposta e revoca permessi",()=>{
  it("rifiuta un payload di tenant/periodo diverso",()=>{
    expect(()=>leggiConfrontoOre({...scope,companyId:id(9)},scope)).toThrow("non corrisponde");
    expect(()=>leggiConfrontoOre(scope,scope)).toThrow("non valido");
  });
  it("non espone valori finanziari rimasti in cache dopo revoca",()=>{
    const data={...scope,workedHours:10,billableHours:8,laborCost:250,revenue:360,laborMargin:110,reports:1,pendingReports:0,missingSnapshots:0,invalidSnapshots:0,confirmedLines:1,draftLines:0,invoicedLines:0,nonHourlyLines:0,missingPrices:0};
    expect(limitaConfrontoOre(leggiConfrontoOre(data,scope),{costs:false,amounts:false,margins:false})).toMatchObject({laborCost:null,revenue:null,laborMargin:null,confirmedLines:null});
  });
});
