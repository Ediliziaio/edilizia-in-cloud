/// <reference types="node" />
// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";

const db = new PGlite();
const sql = (nome:string) => readFileSync("supabase/migrations/"+nome+".sql","utf8");
const id = (n:number) => "10000000-0000-4000-8000-"+String(n).padStart(12,"0");
const riga = {name:"Cavo",warehouse_id:id(2),quantity:2.75,unit_cost:4,vat_rate:22,min_stock_level:0,unita_misura:"m"};
const costo = {paid_date:"2026-12-13",category:"Materiali"};
const crea = (dati:object=riga,spesa:object|null=costo,azienda=id(1)) =>
  db.query("select warehouse_salva_scheda_articolo($1,$2,$3,$4) articolo",[azienda,id(3),JSON.stringify(dati),spesa && JSON.stringify(spesa)]);
const saldi = async () => (await db.query(`select
  (select count(*)::int from warehouse_stock) articoli,
  (select sum(quantity)::float from warehouse_stock) giacenza,
  (select count(*)::int from warehouse_movements) movimenti,
  (select sum(quantity)::float from warehouse_movements) carico,
  (select count(*)::int from company_costs) costi,
  (select sum(amount)::float from company_costs) spesa`)).rows[0];
beforeAll(async () => {
  const sorgente = sql("20280904040000_magazzino_transazionale");
  const trigger = sorgente.slice(sorgente.indexOf("CREATE OR REPLACE FUNCTION public.warehouse_stock_ensure_initial_movement()"));
  await db.exec(`
    ${readFileSync("scripts/magazzino-integrato/fixture_scheda.sql","utf8")}
    ${trigger.slice(0,trigger.indexOf("$function$;")+11)}
    create constraint trigger trg_wh_stock_initial_movement after insert on warehouse_stock deferrable initially deferred for each row
      execute function warehouse_stock_ensure_initial_movement();
    ${sql("20291213151000_magazzino_scheda_articolo")}
  `);
});
beforeEach(async () => { await db.exec("reset role; reset test.revoca; truncate warehouse_stock,warehouse_movements,company_costs; set role authenticated;"); });
afterAll(async () => { await db.close(); });
it("2,75 metri e un solo costo da 11 euro anche dopo retry e trigger differito",async()=>{
  expect((await crea()).rows[0]).toEqual({articolo:id(3)});
  await expect(crea()).rejects.toMatchObject({code:"PT409"});
  expect(await saldi()).toEqual({articoli:1,giacenza:2.75,movimenti:1,carico:2.75,costi:1,spesa:11});
});
it("senza quantità non inventa un carico",async()=>{
  await crea({...riga,quantity:0},null);
  expect(await saldi()).toMatchObject({articoli:1,giacenza:0,movimenti:0,costi:0});
});
it("se fallisce il costo o il movimento non rimangono dati parziali",async()=>{
  await expect(crea(riga,{...costo,category:"rifiutato"})).rejects.toMatchObject({code:"23514"});
  await expect(crea({...riga,quantity:101})).rejects.toMatchObject({code:"23514"});
  expect(await saldi()).toMatchObject({articoli:0,movimenti:0,costi:0});
});
it("rifiuta frazioni di pezzi, soglia frazionaria e pagamenti senza data",async()=>{
  for (const dati of [{...riga,unita_misura:"pz"},{...riga,min_stock_level:0.5},{...riga,tracking_mode:"serialized"}])
    await expect(crea(dati)).rejects.toMatchObject({code:"22023"});
  await expect(crea(riga,{})).rejects.toMatchObject({code:"22023"});
  expect(await saldi()).toMatchObject({articoli:0,movimenti:0,costi:0});
});
it("isola i riferimenti tra aziende e rispetta permessi distinti",async()=>{
  await expect(crea(riga,costo,id(5))).rejects.toMatchObject({code:"42501"});
  await expect(crea({...riga,warehouse_id:id(4)})).rejects.toMatchObject({code:"42501"});
  await db.exec("set test.revoca='can_edit_warehouse'");
  await expect(crea()).rejects.toMatchObject({code:"42501"});
  await db.exec("set test.revoca='can_view_costs'");
  await expect(crea()).rejects.toMatchObject({code:"42501"});
  await crea({...riga,unit_cost:0},null);
  expect(await saldi()).toMatchObject({articoli:1,movimenti:1,costi:0});
});

const leggiVista = async () => (await db.query<{vista:string}>("select jsonb_build_object('quantity',quantity,'updated_at',updated_at)::text vista from warehouse_stock")).rows[0].vista;
const modifica = (vista:string, dati:object) => db.query("select warehouse_salva_scheda_articolo($1,$2,$3,null,$4)",[id(1),id(3),JSON.stringify({...riga,...dati}),vista]);

it("rettifica di 0,25 e successivo conflitto su una seconda scheda aperta",async()=>{
  await crea();
  const vista=await leggiVista();
  await modifica(vista,{quantity:2.5});
  await expect(modifica(vista,{quantity:1})).rejects.toMatchObject({code:"PT409"});
  expect((await db.query("select quantity::float q from warehouse_movements where movement_type='scarico'")).rows).toEqual([{q:0.25}]);
  expect(await saldi()).toMatchObject({giacenza:2.5,movimenti:2,costi:1,spesa:11});
});
it("se fallisce il movimento annulla anche la modifica del nome",async()=>{
  await crea();
  await expect(modifica(await leggiVista(),{quantity:110,name:"Nuovo"})).rejects.toMatchObject({code:"23514"});
  expect((await db.query("select name from warehouse_stock")).rows).toEqual([{name:"Cavo"}]);
  expect(await saldi()).toMatchObject({giacenza:2.75,movimenti:1});
});
it("una modifica senza accesso ai costi conserva il prezzo e non genera un altro carico",async()=>{
  await crea();
  await db.exec("set test.revoca='can_view_costs'");
  await modifica(await leggiVista(),{name:"Cavo blu",unit_cost:0});
  expect((await db.query("select name,unit_cost::float prezzo from warehouse_stock")).rows).toEqual([{name:"Cavo blu",prezzo:4}]);
  expect(await saldi()).toMatchObject({giacenza:2.75,movimenti:1,costi:1});
});
it("la rettifica non può consumare la riserva",async()=>{
  await crea();
  await db.exec("update warehouse_stock set quantity_reserved=2");
  await expect(modifica(await leggiVista(),{quantity:1.75})).rejects.toMatchObject({code:"PT409"});
  expect(await saldi()).toMatchObject({giacenza:2.75,movimenti:1});
});
it("94 · la correzione anagrafica dopo uno scarico conserva movimenti e costo originari", async()=>{
  await crea();
  await modifica(await leggiVista(),{quantity:1.75});
  const storico = async () => (await db.query(`select
    (select jsonb_agg(to_jsonb(m) order by movement_type) from warehouse_movements m) movimenti,
    (select jsonb_agg(to_jsonb(c)) from company_costs c) costi`)).rows[0];
  const prima=await storico();
  await modifica(await leggiVista(),{name:"Cavo corretto",unit_cost:8,quantity:1.75});
  expect(await storico()).toEqual(prima);
  expect(await saldi()).toMatchObject({giacenza:1.75,movimenti:2,costi:1,spesa:11});
  expect((await db.query("select name,unit_cost::float prezzo from warehouse_stock")).rows).toEqual([{name:"Cavo corretto",prezzo:8}]);
});

it("la rettifica senza modalità esplicita rispetta le matricole già attive", async()=>{
  await crea({...riga,quantity:2,tracking_mode:"serialized"},null);
  await expect(modifica(await leggiVista(),{quantity:1.5})).rejects.toMatchObject({code:"22023"});
  expect(await saldi()).toMatchObject({giacenza:2,movimenti:1,costi:0});
});
