import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import schema from "@/test/fixtures/campoMagazzino.sql?raw";
import base from "../../../supabase/migrations/20280929100000_prelievo_magazzino_campo.sql?raw";
import ddt from "../../../supabase/migrations/20280929110000_ddt_da_prelievo_campo.sql?raw";
import sorgenteAssegnazioni from "../../../supabase/migrations/20281019130000_terzo_controllo_cantiere_economia.sql?raw";
import migrazione from "../../../supabase/migrations/20290504125650_magazzino_campo_permessi_e_prelievi.sql?raw";
import definizioneUnita from "../../../supabase/migrations/20281030180000_rientro_e_contratti_correzioni.sql?raw";
import riepilogoMateriali from "../../../supabase/migrations/20290506134200_campo_materiali_cantiere_unita.sql?raw";
import inventarioDettaglio from "../../../supabase/migrations/20290506141000_campo_magazzino_ubicazioni_disponibilita.sql?raw";
import statoResi from "../../../supabase/migrations/20290420125000_magazzino_flussi_transazionali.sql?raw";
import avanziFattura from "../../../supabase/migrations/20300213080000_avanzi_quota_fattura.sql?raw";
import fattureBolle from "../../../supabase/migrations/20290423109000_fatture_ddt_commesse_multiple.sql?raw";
import divideComeBolle from "../../../supabase/migrations/20290510112000_fattura_divisa_come_le_bolle.sql?raw";
import quoteAttive from "../../../supabase/migrations/20291224204000_ce_consuntivo_quote_attive.sql?raw";
import quotaMagazzino from "../../../supabase/migrations/20281129110000_fattura_quota_magazzino.sql?raw";
import costoMedio from "../../../supabase/migrations/20281129100000_magazzino_costo_medio_ponderato.sql?raw";
import cicloMateriali from "../../../supabase/migrations/20290801083000_ciclo_materiali_integrato.sql?raw";
import merceDaFatturare from "../../../supabase/migrations/20290830240000_merce_da_fatturare_distingue_il_costo_altrove.sql?raw";
import scattoCosto from "../../../supabase/migrations/20290313200000_ddt_carico_e_costi_provvisori.sql?raw";
import resoDalCantiere from "../../../supabase/migrations/20300213090000_reso_dal_cantiere.sql?raw";

const db = new PGlite();
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [azienda, esterna, operaio, collega, admin, deposito, secondario, depositoEsterno, inattivo, cantiere, chiuso,
  nonAssegnato, cantiereEsterno, squadra, tubo, cemento, esterno, dismesso, richiesta] =
  Array.from({ length: 19 }, (_, i) => uuid(i + 1));

async function come<T>(utente: string, query: string, args: unknown[] = [], companyId = azienda) {
  return db.transaction(async (tx) => {
    await tx.query("select set_config('test.uid', $1, true), set_config('test.company', $2, true)", [utente, companyId]);
    await tx.exec("set local role authenticated");
    return (await tx.query<T>(query, args)).rows;
  });
}

async function registra({
  utente = operaio, companyId = azienda, orderId = cantiere, warehouseId = deposito, requestId = richiesta,
  righe = [{ stock_item_id: tubo, quantita: 1.25 }],
}: {
  utente?: string; companyId?: string; orderId?: string | null; warehouseId?: string | null;
  requestId?: string; righe?: Array<{ stock_item_id: string; quantita: number }>;
} = {}) {
  const [result] = await come<{ esito: { id: string; stato: string } }>(
    utente, "select campo_magazzino_preleva($1,$2,$3,$4::jsonb,'Per il piano terra',$5) esito",
    [companyId, orderId, warehouseId, JSON.stringify(righe), requestId],
  );
  return result.esito;
}

const giacenza = async (stock = tubo) =>
  Number((await db.query<{ q: string }>("select quantity as q from warehouse_stock where id = $1", [stock])).rows[0].q);

beforeAll(async () => {
  await db.exec(schema);
  await db.exec(base);
  await db.exec(ddt);
  const assegnazioni = sorgenteAssegnazioni.match(/create or replace function public\.campo_lavoro_su_commessa[\s\S]*?\$\$;/);
  if (!assegnazioni) throw new Error("Funzione assegnazioni non trovata nella migrazione");
  await db.exec(assegnazioni[0]);

  await db.transaction(async (tx) => {
    await tx.exec(migrazione);
    await tx.exec(migrazione);
  });
  const confrontoUnita = definizioneUnita.match(/create or replace function public\.unita_confrontabile[\s\S]*?\$\$;/);
  if (!confrontoUnita) throw new Error("Confronto delle unità non trovato");
  await db.exec(confrontoUnita[0]);
  await db.exec(`
    alter table warehouse_movements add column order_item_id uuid, add column rientro_commessa boolean default false;
    create table order_items(id uuid primary key, order_id uuid, stock_item_id uuid);
    create table campo_rapportini(order_id uuid, company_id uuid, user_id uuid, stato text, materiali_usati jsonb);
  `);
  await db.transaction(async (tx) => {
    await tx.exec(riepilogoMateriali);
    await tx.exec(riepilogoMateriali);
    await tx.exec(inventarioDettaglio);
    await tx.exec(inventarioDettaglio);
  });
  await db.exec("grant select, insert, update, delete on prelievi_campo to authenticated");
  const saldo = statoResi.match(/CREATE OR REPLACE FUNCTION public\.warehouse_return_state_v2[\s\S]*?END \$\$;/);
  if (!saldo) throw new Error("Saldo dei resi non trovato");
  await db.exec(`
    alter table warehouse_movements add column id uuid primary key default gen_random_uuid(), add column unit_cost numeric,
      add column costo_provvisorio boolean default false, add column rendiconto_id uuid, add column created_at timestamptz default clock_timestamp();
    alter table warehouse_stock add column tracking_mode text default 'bulk';
    alter table order_items add column unita_misura text, add column status text;
    create table stock_units(id uuid, serial_number text, status text, delivered_to_order_id uuid);
    create table warehouse_unit_exits(movement_id uuid, stock_unit_id uuid, returned_by uuid);
    create table warehouse_return_allocations(id uuid primary key default gen_random_uuid(), outbound_movement_id uuid not null,
      return_movement_id uuid not null, stock_unit_id uuid, quantity numeric not null);
  `);
  await db.exec(saldo[0]);
  await db.exec(`
    alter table warehouse_stock add column prezzo_da_definire boolean default false;
    create table ddt_ricezione(id uuid primary key, company_id uuid, order_id uuid, destinazione text default 'cantiere', stato text default 'ricevuto',
      ricezione_esplicita boolean default false, data_ricezione date default current_date);
    create table ddt_righe(id uuid primary key default gen_random_uuid(), company_id uuid, ddt_ricezione_id uuid, descrizione text, unita_misura text,
      quantita numeric, prezzo_unitario numeric, order_item_id uuid, movimento_id uuid);
    create table ddt_consegne(ddt_id uuid, riga_id uuid, order_id uuid, tipo text, destinazione text, quantita numeric);
    create table purchase_orders(id uuid primary key, company_id uuid, order_id uuid, status text);
    create table purchase_order_items(purchase_order_id uuid, order_item_id uuid, quantity numeric, unit_price numeric, line_total numeric, discount_percent numeric);
    create or replace function ddt_unita(v text) returns text language sql immutable as $$ select case lower(btrim(coalesce(v,''))) when 'm' then 'ml' else lower(btrim(coalesce(v,''))) end $$;
  `);
  // La fattura del fornitore e il suo costo, con le funzioni vere.
  const funzione = (sorgente: string, nome: string) => {
    const inizio = sorgente.toLowerCase().indexOf(`function ${nome}(`);
    const corpo = sorgente.slice(inizio), apre = corpo.match(/as\s+(\$\w*\$)/i);
    if (inizio < 0 || !apre) throw new Error(`${nome} non trovata`);
    return "create or replace " + corpo.slice(0, corpo.indexOf(apre[1], apre.index! + apre[0].length) + apre[1].length) + ";";
  };
  await db.exec(`
    alter table warehouse_stock add column costo_ricalcolo_sospeso text, add column costo_ricalcolo_sospeso_at timestamptz;
    alter table warehouse_movements add column valorizza_medio boolean default true, add column medio_prima numeric;
    alter table ddt_ricezione add column numero_ddt text, add column supplier_id uuid, add column purchase_order_id uuid, add column warehouse_id uuid, add column company_cost_id uuid;
    alter table ddt_righe add column importo numeric, add column purchase_order_item_id uuid;
    alter table ddt_consegne add column id uuid default gen_random_uuid(), add column company_id uuid, add column warehouse_id uuid, add column order_item_id uuid,
      add column movimento_id uuid, add column stock_item_id uuid;
    alter table purchase_orders add column delivery_warehouse_id uuid;
    create table company_costs(id uuid primary key, company_id uuid, amount numeric, order_id uuid, allocations jsonb default '[]', quota_magazzino numeric, quota_magazzino_righe jsonb,
      purchase_order_id uuid, order_external_team_id uuid, order_work_phase_id uuid, annullato_il timestamptz, updated_at timestamptz);
    create table fatture_ricevute(id uuid primary key, company_id uuid, company_cost_id uuid, purchase_order_id uuid, fornitore_id uuid, xml_raw text, indice_corpo integer default 0,
      data_fattura date, imponibile_totale numeric, totale_documento numeric, stato text default 'contabilizzata', tipo_documento text default 'TD01', aggancio_oda_manuale boolean default false);
    create table fattura_ddt(id uuid primary key default gen_random_uuid(), company_id uuid, fattura_ricevuta_id uuid, numero_ddt text, data_ddt date, ddt_ricezione_id uuid);
    create table ddt_valorizzazioni(riga_id uuid, fattura_id uuid);
    create table ddt_ordini_acquisto(ddt_id uuid, purchase_order_id uuid, company_id uuid);
    create table goods_receipts(company_id uuid, ddt_ricezione_id uuid, order_item_id uuid, warehouse_id uuid);
    create table fattura_ricevuta_ordini(fattura_id uuid);
    create table contabilita_esercizi(company_id uuid, anno integer, chiuso_il timestamptz, stampato_fino_al date);
    create table fiscalita_periodi(company_id uuid, mese date, stato text);
    create table warehouse_oda_scan_receipts_v3(id uuid, movimento_id uuid, company_id uuid, request_id uuid, quantity_received numeric, ddt_ricezione_id uuid, receipt_date date);
    create table fattura_ddt_quantita(id uuid, company_id uuid, ddt_riga uuid, rettifica_di uuid);
    create function fattura_ddt_consumi(uuid, uuid[], uuid) returns table(riga_id uuid, quantita numeric) language sql as $$ select null::uuid, null::numeric where false $$;
    create function private.ricezione_autonoma_costo_certo(uuid, uuid) returns numeric language sql as $$ select null::numeric $$;
    create function e_nota_credito_ricevuta(text) returns boolean language sql as $$ select $1 = 'TD04' $$;
    create function azienda_collegamento_automatico(uuid) returns boolean language sql as $$ select coalesce(current_setting('test.automatico', true), '') <> 'no' $$;
    create function user_can_access_company(uuid) returns boolean language sql as $$ select true $$;
    create function user_can_read_accountant_company(uuid) returns boolean language sql as $$ select false $$;
    create function puo_vedere_documenti_fornitore() returns boolean language sql as $$ select true $$;
    create function puo_registrare_costi(uuid) returns boolean language sql as $$ select true $$;
    create function puo_vedere_commessa(uuid) returns boolean language sql as $$ select true $$;
    create function magazzino_prezzo_acquisto_riga(uuid, numeric) returns numeric language sql as $$ select null::numeric $$;
    create function puo_vedere_costi(uuid) returns boolean language sql as $$ select true $$;
  `);
  if (!(await db.query("select 1 from pg_proc where proname = 'e_super_admin_dentro'")).rows.length)
    await db.exec("create function e_super_admin_dentro(uuid) returns boolean language sql as $$ select false $$");
  await db.exec(fattureBolle);
  for (const [sorgente, nome] of [[quoteAttive, "private.ce_quote_attive"], [quotaMagazzino, "public.costo_ripartizione_valida"], [divideComeBolle, "public.fattura_ddt_applica_bolle"],
    [costoMedio, "public.magazzino_medio_ponderato"], [costoMedio, "public.magazzino_valorizza_medio"], [cicloMateriali, "public.ddt_prezzo_stock"], [scattoCosto, "public.warehouse_movement_snapshot_unit_cost"],
    [merceDaFatturare, "public.commessa_merce_da_fatturare"]]) await db.exec(funzione(sorgente, nome));
  await db.exec(`
    create trigger costo_ripartizione_valida before insert or update of allocations, company_id, quota_magazzino, amount on company_costs
      for each row execute function costo_ripartizione_valida();
    create trigger trg_scatto before insert on warehouse_movements for each row execute function warehouse_movement_snapshot_unit_cost();
    create trigger trg_medio before insert on warehouse_movements for each row execute function magazzino_valorizza_medio();
  `);
  await db.transaction(async (tx) => {
    await tx.exec(avanziFattura);
    await tx.exec(avanziFattura);
    await tx.exec(resoDalCantiere);
    await tx.exec(resoDalCantiere);
  });
}, 30_000);

afterAll(async () => { await db.close(); });

beforeEach(async () => {
  await db.exec(`
    truncate companies, profiles, staff_permissions, warehouses, warehouse_assignments, warehouse_stock, warehouse_sections,
      warehouse_movements, orders, prelievi_campo, order_campo_assignments, squadre_commesse, squadre_test,
      order_items, campo_rapportini, warehouse_return_allocations, employees,
      ddt_ricezione, ddt_righe, ddt_consegne, purchase_orders, purchase_order_items,
      company_costs, fatture_ricevute, fattura_ddt, ddt_valorizzazioni, fiscalita_periodi, contabilita_esercizi cascade;
    set test.automatico = 'si';
    insert into companies values ('${azienda}', true), ('${esterna}', false);
    insert into profiles(id,company_id,role) values ('${operaio}','${azienda}','employee'),
      ('${collega}','${azienda}','employee'), ('${admin}','${azienda}','company_admin');
    insert into staff_permissions(user_id,company_id,magazzino_campo)
      values ('${operaio}','${azienda}','prelievi'), ('${collega}','${azienda}','inventario');
    insert into warehouses values ('${deposito}','${azienda}','Deposito nord',true), ('${secondario}','${azienda}','Deposito sud',true),
      ('${depositoEsterno}','${esterna}','Altra azienda',true), ('${inattivo}','${azienda}','Archiviato',false);
    insert into warehouse_stock(id,company_id,warehouse_id,name,internal_code,unita_misura,unit_cost,quantity,quantity_reserved)
      values ('${tubo}','${azienda}','${deposito}','Tubo', 'TB-12','m',80,10,2),
      ('${cemento}','${azienda}','${secondario}','Cemento','C-12','kg',55,5,0),
      ('${esterno}','${esterna}','${depositoEsterno}','Tubo di altro cliente','TB-12','m',50,10,0),
      ('${dismesso}','${azienda}','${inattivo}','Tubo dismesso','TB-99','m',50,20,0);
    insert into orders(id,company_id,order_code,description,status) values
      ('${cantiere}','${azienda}','C26-10','Via Roma','in_corso'),
      ('${chiuso}','${azienda}','C26-11','Via Milano','completato'),
      ('${nonAssegnato}','${azienda}','C26-12','Via Torino','in_corso'),
      ('${cantiereEsterno}','${esterna}','C-01','Cantiere esterno','in_corso');
    insert into order_campo_assignments values ('${chiuso}','${operaio}'), ('${cantiereEsterno}','${operaio}');
    insert into squadre_commesse values ('${cantiere}','${squadra}');
    insert into squadre_test values ('${squadra}','${operaio}');
  `);
});

describe("app operaio — autorizzazioni, inventario e prelievi", () => {
  it("trova la zona visibile e filtra la giacenza disponibile prima di paginare", async () => {
    await db.query("insert into warehouse_assignments values ($1, $2, true)", [deposito, operaio]);
    const corsia = uuid(501), zonaEsterna = uuid(502);
    await db.query("insert into warehouse_sections values ($1,$2,$3,'Corsia A · Scaffale 4'), ($4,$5,$6,'Zona riservata')",
      [corsia, azienda, deposito, zonaEsterna, esterna, depositoEsterno]);
    await db.query("update warehouse_stock set section_id=$1 where id=$2", [corsia, tubo]);
    await db.query("update warehouse_stock set section_id=$1 where id=$2", [zonaEsterna, cemento]);
    await db.query(`insert into warehouse_stock(id,company_id,warehouse_id,name,quantity,quantity_reserved,section_id)
      select ('00000000-0000-4000-8000-' || lpad((600+i)::text,12,'0'))::uuid, $1, $2,
        'Articolo riservato ' || i, 2, 2, $3 from generate_series(1,62) i`, [azienda, deposito, corsia]);

    const rows = await come(operaio, "select * from campo_magazzino_inventario_dettaglio($1,'scaffale 4',0,true)", [azienda]);
    expect(rows).toEqual([{
      id: tubo, name: "Tubo", description: null, internal_code: "TB-12", unita_misura: "m", disponibile: "8",
      warehouse_id: deposito, magazzino: "Deposito nord", ubicazione: "Corsia A · Scaffale 4",
    }]);
    expect(await come(operaio, "select id from campo_magazzino_inventario_dettaglio($1,'deposito nord',0,false)", [azienda])).toHaveLength(60);
    expect(await come(operaio, "select id from campo_magazzino_inventario_dettaglio($1,'deposito sud',0,false)", [azienda])).toEqual([]);
    expect(await come(collega, "select ubicazione from campo_magazzino_inventario_dettaglio($1,'cemento',0,true)", [azienda]))
      .toEqual([{ ubicazione: null }]);
    await expect(come(operaio, "select * from campo_magazzino_inventario_dettaglio($1,'',0,true)", [esterna]))
      .rejects.toThrow(/non autorizzato/i);
    expect(await db.query("select has_function_privilege('anon','public.campo_magazzino_inventario_dettaglio(uuid,text,integer,boolean)','execute') as esposto"))
      .toMatchObject({ rows: [{ esposto: false }] });
  });

  it("espone i dati dell'inventario senza costi e applica assegnazioni e ricerca", async () => {
    await db.query("insert into warehouse_assignments values ($1, $2, true)", [deposito, operaio]);
    const rows = await come(operaio, "select * from campo_magazzino_inventario($1,'tb-12',0)", [azienda]);
    expect(rows).toEqual([{
      id: tubo, name: "Tubo", description: null, internal_code: "TB-12", unita_misura: "m",
      disponibile: "8", warehouse_id: deposito, magazzino: "Deposito nord",
    }]);
    expect(await come(operaio, "select unit_cost from warehouse_stock")).toEqual([]);
    await expect(come(operaio, "select * from campo_magazzino_inventario($1,'',0)", [esterna])).rejects.toThrow(/non autorizzato/i);
    await expect(registra({ warehouseId: secondario, righe: [{ stock_item_id: cemento, quantita: 1 }] })).rejects.toThrow(/magazzino/);
  });

  it("usa le assegnazioni di squadra ed esclude i cantieri chiusi, estranei o di altre aziende", async () => {
    expect(await come(operaio, "select id from campo_magazzino_cantieri($1)", [azienda])).toEqual([{ id: cantiere }]);
    for (const orderId of [null, chiuso, nonAssegnato, cantiereEsterno]) {
      await expect(registra({ orderId })).rejects.toThrow(/assegnato/);
    }
    await expect(registra({ warehouseId: depositoEsterno, righe: [{ stock_item_id: esterno, quantita: 1 }] }))
      .rejects.toThrow(/magazzino/);
  });

  it("rispetta nessun accesso, sola lettura e revoca anche per il vecchio client", async () => {
    expect(await come(collega, "select * from campo_magazzino_config($1)", [azienda]))
      .toEqual([{ livello: "inventario", conferma: true }]);
    await expect(registra({ utente: collega })).rejects.toThrow(/non autorizzati/i);
    await db.query("update staff_permissions set sola_lettura = true where user_id = $1", [operaio]);
    expect(await come(operaio, "select livello from campo_magazzino_config($1)", [azienda])).toEqual([{ livello: "inventario" }]);
    await expect(come(operaio, "select prelievo_campo_registra($1,$2,$3::jsonb)", [
      cantiere, deposito, JSON.stringify([{ stock_item_id: tubo, quantita: 1 }]),
    ])).rejects.toThrow(/non autorizzati/i);
    await db.query("update staff_permissions set magazzino_campo = 'nessuno', can_view_warehouse = true where user_id = $1", [operaio]);
    await expect(come(operaio, "select * from campo_magazzino_inventario($1,'',0)", [azienda])).rejects.toThrow(/non autorizzato/i);
  });

  it("conserva i prelievi in attesa e scala la giacenza solo all'approvazione dell'ufficio", async () => {
    expect(await registra()).toEqual({ id: richiesta, stato: "richiesto" });
    expect(await giacenza()).toBe(10);
    await expect(come(operaio, "select prelievo_campo_approva($1)", [richiesta])).rejects.toThrow(/non autorizzata/i);
    await expect(come(operaio, "select prelievo_campo_richiedi_ddt($1)", [richiesta])).rejects.toThrow(/consegnato non trovato/i);
    expect(await come(collega, "select id from prelievi_campo")).toEqual([]);
    expect(await come(admin, "select prelievo_campo_approva($1) esito", [richiesta]))
      .toEqual([{ esito: { id: richiesta, stato: "consegnato" } }]);
    expect(await giacenza()).toBe(8.75);
    await come(operaio, "select prelievo_campo_richiedi_ddt($1)", [richiesta]);
    expect(await come(operaio, "select ddt_richiesto from prelievi_campo")).toEqual([{ ddt_richiesto: true }]);
  });

  it("registra quantità decimali e attribuisce l'unico scarico al magazzino e al cantiere", async () => {
    await db.query("update companies set magazzino_prelievo_conferma = false where id = $1", [azienda]);
    expect(await registra({ righe: [{ stock_item_id: tubo, quantita: 8 }] })).toEqual({ id: richiesta, stato: "consegnato" });
    expect(await registra({ righe: [{ stock_item_id: tubo, quantita: 8 }] })).toEqual({ id: richiesta, stato: "consegnato" });
    expect(await giacenza()).toBe(2);
    const { rows } = await db.query("select warehouse_id, order_id, stock_item_id, quantity, movement_type from warehouse_movements");
    expect(rows).toEqual([{ warehouse_id: deposito, order_id: cantiere, stock_item_id: tubo, quantity: "8", movement_type: "scarico" }]);
    await expect(registra({ requestId: uuid(300) })).rejects.toThrow(/quantità disponibili/);
  });

  it("conferma più materiali con un unico prelievo anche dopo il reinvio", async () => {
    const viti = uuid(530);
    await db.query("update companies set magazzino_prelievo_conferma=false where id=$1", [azienda]);
    await db.query("insert into warehouse_stock(id,company_id,warehouse_id,name,quantity,unita_misura) values($1,$2,$3,'Viti',12,'pz')",
      [viti, azienda, deposito]);
    const righe = [{ stock_item_id: tubo, quantita: 1.25 }, { stock_item_id: viti, quantita: 3 }];
    expect(await registra({ righe })).toEqual({ id: richiesta, stato: "consegnato" });
    expect(await registra({ righe })).toEqual({ id: richiesta, stato: "consegnato" });
    expect(await giacenza(tubo)).toBe(8.75);
    expect(await giacenza(viti)).toBe(9);
    expect(await db.query("select stock_item_id, quantity from warehouse_movements order by stock_item_id"))
      .toMatchObject({ rows: [{ stock_item_id: tubo, quantity: "1.25" }, { stock_item_id: viti, quantity: "3" }] });
  });

  it("ricontrolla la giacenza in approvazione e la lascia integra se insufficiente", async () => {
    await registra({ righe: [{ stock_item_id: tubo, quantita: 8 }] });
    await db.query("update warehouse_stock set quantity_reserved = 3 where id = $1", [tubo]);
    await expect(come(admin, "select prelievo_campo_approva($1)", [richiesta])).rejects.toThrow(/giacenza insufficiente/i);
    expect(await come(operaio, "select stato from prelievi_campo")).toEqual([{ stato: "richiesto" }]);
    expect(await giacenza()).toBe(10);
    await come(admin, "select prelievo_campo_rifiuta($1, 'Materiale riservato')", [richiesta]);
    expect(await come(operaio, "select stato, motivo_rifiuto from prelievi_campo"))
      .toEqual([{ stato: "rifiutato", motivo_rifiuto: "Materiale riservato" }]);
  });

  it("non permette righe duplicate, stock misto o manipolazione diretta del registro", async () => {
    await expect(registra({ righe: [{ stock_item_id: tubo, quantita: 1 }, { stock_item_id: tubo, quantita: 1 }] }))
      .rejects.toThrow(/quantità disponibili/);
    await expect(registra({ righe: [{ stock_item_id: tubo, quantita: 1 }, { stock_item_id: cemento, quantita: 1 }] }))
      .rejects.toThrow(/quantità disponibili/);
    await expect(come(operaio, "insert into prelievi_campo(company_id,operaio_id) values($1,$2)", [azienda, operaio]))
      .rejects.toThrow(/row-level security/);
    await registra();
    expect(await come(operaio, "update prelievi_campo set stato = 'consegnato' returning id")).toEqual([]);
    expect(await come(operaio, "select stato from prelievi_campo")).toEqual([{ stato: "richiesto" }]);
  });

  it("mantiene il comportamento degli accessi storici e blocca gli account sospesi", async () => {
    await db.query("update staff_permissions set magazzino_campo = null, can_view_warehouse = true where user_id = $1", [operaio]);
    const righe = JSON.stringify([{ stock_item_id: tubo, quantita: 1 }]);
    expect(await come(operaio, "select (prelievo_campo_registra(null,null,$1::jsonb))->>'stato' stato", [righe]))
      .toEqual([{ stato: "richiesto" }]);
    await db.query("update profiles set bloccato = true where id = $1", [operaio]);
    await expect(registra()).rejects.toThrow(/non autorizzati/i);
  });

  it("riepiloga in metri consegne e residuo del cantiere anche prima dei rapportini", async () => {
    const leggi = () => come(operaio, "select * from campo_materiali_cantiere($1,$2,0)", [azienda, cantiere]);
    const atteso = { stock_item_id: tubo, nome: "Tubo", unita_misura: "m", consegnato: "2.25", residuo: "2.25" };
    await registra({ righe: [{ stock_item_id: tubo, quantita: 2.25 }] });
    expect(await leggi()).toEqual([]);
    await come(admin, "select prelievo_campo_approva($1)", [richiesta]);
    expect(await leggi()).toEqual([atteso]);

    const rigaOrdine = uuid(401);
    await db.query("insert into order_items values ($1,$2,$3)", [rigaOrdine, cantiere, tubo]);
    await db.query(`insert into warehouse_movements
      (stock_item_id,movement_type,quantity,performed_by,company_id,warehouse_id,order_id,notes,order_item_id,rientro_commessa)
      values ($1,'carico',0.25,$2,$3,$4,$5,'Reso',$6,true),
             ($1,'carico',8,$2,$3,$4,$5,'Arrivo fornitore',$6,false),
             ($1,'scarico',9,$2,$3,$4,$5,'Divisione tra le fasi: ripartito',$6,false)`,
      [tubo, admin, azienda, deposito, cantiere, rigaOrdine]);
    await db.query("insert into campo_rapportini values ($1,$2,$3,'approvato',$4::jsonb), ($1,$2,$3,'inviato',$5::jsonb)",
      [cantiere, azienda, collega, JSON.stringify([
        { stock_item_id: tubo, order_item_id: rigaOrdine, quantita: 0.5, unita: "m" },
        { order_item_id: rigaOrdine, quantita: "0,25", unita: "m" },
      ]), JSON.stringify([{ stock_item_id: tubo, quantita: 2, unita: "m" }])]);
    expect(await leggi()).toEqual([{ ...atteso, residuo: "1.25" }]);
    await db.query("insert into campo_rapportini values ($1,$2,$3,'approvato',$4::jsonb)",
      [cantiere, azienda, collega, JSON.stringify([{ stock_item_id: tubo, quantita: 1, unita: "kg" }])]);
    expect(await leggi()).toEqual([{ ...atteso, residuo: null }]);
  });

  it("mostra il riepilogo ai soli operai autorizzati al cantiere e al magazzino", async () => {
    await db.query("insert into warehouse_assignments values ($1, $2, true)", [deposito, operaio]);
    await db.query(`insert into warehouse_movements
      (stock_item_id,movement_type,quantity,performed_by,company_id,warehouse_id,order_id)
      values ($1,'scarico',2.25,$3,$4,$5,$7), ($2,'scarico',1,$3,$4,$6,$7)`,
      [tubo, cemento, admin, azienda, deposito, secondario, cantiere]);
    const leggi = (utente: string, aziendaId: string, cantiereId: string) =>
      come(utente, "select stock_item_id from campo_materiali_cantiere($1,$2,0)", [aziendaId, cantiereId]);
    expect(await leggi(operaio, azienda, cantiere)).toEqual([{ stock_item_id: tubo }]);
    await expect(leggi(collega, azienda, cantiere)).rejects.toThrow(/non accessibili/);
    await expect(leggi(operaio, azienda, nonAssegnato)).rejects.toThrow(/non accessibili/);
    await expect(leggi(operaio, esterna, cantiereEsterno)).rejects.toThrow(/non accessibili/);
    await db.query("update staff_permissions set magazzino_campo = 'inventario' where user_id = $1", [operaio]);
    expect(await leggi(operaio, azienda, cantiere)).toEqual([{ stock_item_id: tubo }]);
    await db.query("update staff_permissions set magazzino_campo = 'nessuno' where user_id = $1", [operaio]);
    await expect(leggi(operaio, azienda, cantiere)).rejects.toThrow(/non accessibili/);
  });
});

describe("app operaio — il materiale avanzato torna in magazzino", () => {
  const reso = uuid(701), rigaOrdine = uuid(702);
  const uscite = async (righe: [quantita: number, costo: number, riga?: string][]) => {
    for (const [quantita, costo, riga] of righe) await db.query(`insert into warehouse_movements
      (stock_item_id,movement_type,quantity,performed_by,company_id,warehouse_id,order_id,order_item_id,unit_cost)
      values ($1,'scarico',$2,$3,$4,$5,$6,$7,$8)`, [tubo, quantita, admin, azienda, deposito, cantiere, riga ?? null, costo]);
  };
  const daRendere = (utente = operaio, orderId = cantiere) =>
    come<{ stock_item_id: string; rendibile: string }>(utente, "select stock_item_id, rendibile::float rendibile from campo_magazzino_da_rendere($1,$2)", [azienda, orderId]);
  const rendi = async (quantita: number, { id = reso, utente = operaio, orderId = cantiere, stock = tubo } = {}) =>
    (await come<{ e: { id: string; stato: string } }>(utente, "select campo_magazzino_rendi($1,$2,$3::jsonb,'Avanzo',$4) e",
      [azienda, orderId, JSON.stringify([{ stock_item_id: stock, quantita }]), id]))[0].e;
  const senzaConferma = () => db.query("update companies set magazzino_prelievo_conferma = false where id = $1", [azienda]);
  const rientri = async () => (await db.query<{ q: number; c: number; o: string | null }>(
    `select m.quantity::float q, m.unit_cost::float c, m.order_item_id o from warehouse_movements m
     join warehouse_return_allocations a on a.return_movement_id = m.id and a.quantity = m.quantity
     where m.rientro_commessa order by m.created_at`)).rows;

  it("rientra subito, col costo delle uscite da cui viene, e un doppio invio non raddoppia", async () => {
    await senzaConferma();
    await uscite([[2, 10], [3, 12, rigaOrdine]]);
    await db.query("insert into order_items(id,order_id,stock_item_id,unita_misura) values ($1,$2,$3,'m')", [rigaOrdine, cantiere, tubo]);
    expect(await daRendere()).toEqual([{ stock_item_id: tubo, rendibile: 5 }]);
    const prima = await giacenza();
    expect(await rendi(4)).toEqual({ id: reso, stato: "consegnato" });
    expect(await rendi(4)).toEqual({ id: reso, stato: "consegnato" });
    expect(await giacenza()).toBe(prima + 4);
    expect((await rientri()).sort((a, b) => a.c - b.c)).toEqual([{ q: 2, c: 10, o: null }, { q: 2, c: 12, o: rigaOrdine }]);
    expect(await daRendere()).toEqual([{ stock_item_id: tubo, rendibile: 1 }]);
    await expect(rendi(1.5, { id: uuid(703) })).rejects.toThrow(/rimasto in cantiere/);
  });

  it("con la conferma aspetta l'ufficio: impegna la quantità, e la giacenza sale solo all'approvazione", async () => {
    await uscite([[5, 10]]);
    const prima = await giacenza();
    expect((await rendi(3)).stato).toBe("richiesto");
    expect(await giacenza()).toBe(prima);
    expect(await daRendere()).toEqual([{ stock_item_id: tubo, rendibile: 2 }]);
    await expect(rendi(3, { id: uuid(703) })).rejects.toThrow(/rimasto in cantiere/);
    await expect(come(operaio, "select prelievo_campo_approva($1)", [reso])).rejects.toThrow(/non autorizzata/);
    await come(admin, "select prelievo_campo_approva($1)", [reso]);
    expect(await giacenza()).toBe(prima + 3);
    expect(await rientri()).toEqual([{ q: 3, c: 10, o: null }]);
    await expect(come(admin, "select prelievo_campo_approva($1)", [reso])).rejects.toThrow(/già gestito/);
    await expect(come(operaio, "select prelievo_campo_richiedi_ddt($1)", [reso])).rejects.toThrow(/non trovato/);
  });

  it("un reso rifiutato libera la quantità, e se nel frattempo il materiale è stato usato l'approvazione si ferma", async () => {
    await uscite([[5, 10]]);
    await rendi(5);
    await come(admin, "select prelievo_campo_rifiuta($1, 'Non è arrivato')", [reso]);
    expect(await daRendere()).toEqual([{ stock_item_id: tubo, rendibile: 5 }]);
    await rendi(5, { id: uuid(703) });
    await db.query("insert into campo_rapportini values ($1,$2,$3,'approvato',$4::jsonb)",
      [cantiere, azienda, collega, JSON.stringify([{ stock_item_id: tubo, quantita: 2, unita: "m" }])]);
    const prima = await giacenza();
    await expect(come(admin, "select prelievo_campo_approva($1)", [uuid(703)])).rejects.toThrow(/al massimo 3/);
    expect(await giacenza()).toBe(prima);
    expect(await rientri()).toEqual([]);
  });

  it("solo chi può prelevare, sui suoi cantieri, e mai gli articoli a matricola", async () => {
    await senzaConferma();
    await uscite([[5, 10]]);
    // «collega» guarda l'inventario ma non è un dipendente del cantiere.
    await expect(daRendere(collega)).rejects.toThrow(/non autorizzati/);
    await expect(rendi(1, { utente: collega })).rejects.toThrow(/non autorizzati/);
    await expect(rendi(1, { orderId: nonAssegnato })).rejects.toThrow(/non autorizzati/);
    await expect(rendi(1, { orderId: cantiereEsterno })).rejects.toThrow(/non autorizzati/);
    await expect(rendi(1, { stock: cemento })).rejects.toThrow(/rimasto in cantiere/);
    await expect(rendi(-1)).rejects.toThrow(/rimasto in cantiere/);
    await expect(come(operaio, "select private.campo_reso_carica($1,$2,'[]',$3)", [azienda, cantiere, operaio])).rejects.toThrow(/permission denied/);
    await db.query("update warehouse_stock set tracking_mode = 'serialized' where id = $1", [tubo]);
    expect(await daRendere()).toEqual([]);
    await expect(rendi(1)).rejects.toThrow(/rimasto in cantiere/);
  });

  it("dal rapportino riporta anche chi non preleva, ma lo conferma sempre l'ufficio", async () => {
    await senzaConferma();
    await uscite([[5, 10]]);
    await db.query("insert into employees values ($1,$2,$3,true)", [uuid(720), collega, azienda]);
    await expect(daRendere(collega)).rejects.toThrow(/non autorizzati/); // non lavora su questo cantiere
    await db.query("insert into squadre_test values ($1,$2)", [squadra, collega]);
    for (const livello of ["inventario", null]) {
      await db.query("update staff_permissions set magazzino_campo = $1 where user_id = $2", [livello, collega]);
      expect(await come(collega, "select rendibile::float r, conferma from campo_magazzino_da_rendere($1,$2)", [azienda, cantiere]))
        .toEqual([{ r: 5, conferma: true }]);
    }
    const prima = await giacenza();
    expect((await rendi(2, { utente: collega })).stato).toBe("richiesto");
    expect(await giacenza()).toBe(prima);
    await expect(registra({ utente: collega })).rejects.toThrow(/non autorizzati/i); // prendere resta vietato

    for (const blocco of ["magazzino_campo = 'nessuno'", "magazzino_campo = null, sola_lettura = true"]) {
      await db.query(`update staff_permissions set ${blocco} where user_id = $1`, [collega]);
      await expect(rendi(1, { utente: collega, id: uuid(704) })).rejects.toThrow(/non autorizzati/);
    }
    await db.query("update staff_permissions set sola_lettura = false where user_id = $1", [collega]);
    await db.query("update employees set is_active = false where user_id = $1", [collega]);
    await expect(rendi(1, { utente: collega, id: uuid(704) })).rejects.toThrow(/non autorizzati/);
  });

  it("dice quanto è già dichiarato usato nei rapportini da approvare, nella stessa unità", async () => {
    await senzaConferma();
    await uscite([[5, 10]]);
    await db.query("insert into campo_rapportini values ($1,$2,$3,'inviato',$4::jsonb), ($1,$2,$3,'rifiutato',$4::jsonb)",
      [cantiere, azienda, collega, JSON.stringify([{ stock_item_id: tubo, quantita: 2, unita: "m" }, { stock_item_id: tubo, quantita: 9, unita: "kg" }])]);
    expect(await come(operaio, "select rendibile::float r, gia_usato::float u, conferma from campo_magazzino_da_rendere($1,$2)", [azienda, cantiere]))
      .toEqual([{ r: 5, u: 2, conferma: false }]);
  });

  describe("quello consegnato direttamente in cantiere", () => {
    const bolla = uuid(801), voce = uuid(802);
    type Riga = { nome: string; r: number; u: number; conferma: boolean; chiave: string; origine: string; stock_item_id: string | null };
    const elenco = () => come<Riga>(operaio, `select nome, rendibile::float r, gia_usato::float u, conferma, chiave, origine, stock_item_id
      from campo_magazzino_da_rendere($1,$2)`, [azienda, cantiere]);
    const arriva = async (righe: [nome: string, unita: string | null, quantita: number, prezzo: number | null, voce?: string][], id = bolla, campi = "") => {
      await db.query(`insert into ddt_ricezione(id,company_id,order_id) values ($1,$2,$3)`, [id, azienda, cantiere]);
      if (campi) await db.query(`update ddt_ricezione set ${campi} where id = $1`, [id]);
      for (const [nome, unita, quantita, prezzo, riga] of righe) await db.query(`insert into ddt_righe(company_id,ddt_ricezione_id,descrizione,unita_misura,quantita,prezzo_unitario,order_item_id)
        values ($1,$2,$3,$4,$5,$6,$7)`, [azienda, id, nome, unita, quantita, prezzo, riga ?? null]);
    };
    const manda = async (righe: unknown[], id = reso) =>
      (await come<{ e: { stato: string } }>(operaio, "select campo_magazzino_rendi($1,$2,$3::jsonb,null,$4) e", [azienda, cantiere, JSON.stringify(righe), id]))[0].e.stato;
    const conferma = (destinazioni: unknown, id = reso, utente = admin) => come(utente, "select reso_campo_conferma($1,$2::jsonb)", [id, JSON.stringify(destinazioni)]);
    const carichi = async () => (await db.query(`select s.name, m.quantity::float q, m.unit_cost::float c, m.order_item_id voce, m.order_id ordine
      from warehouse_movements m join warehouse_stock s on s.id = m.stock_item_id where m.movement_type = 'carico' order by s.name, q`)).rows;

    it("lo elenca dalle bolle, sommato, senza ciò che non può tornare; i prezzi restano in ufficio", async () => {
      await arriva([["Collante  C2", "sacchi", 30, 8], ["CALCESTRUZZO RCK 30", "mc", 9, 90], ["Trasporto", null, 1, 50]]);
      await arriva([["collante c2", "sacco", 10, 12]], uuid(803));
      await arriva([["Rete", "mq", 50, 2]], uuid(804), "stato = 'atteso'");
      await arriva([["Chiodi", "kg", 5, 2]], uuid(805), "destinazione = 'magazzino'");
      await db.query("insert into campo_rapportini values ($1,$2,$3,'approvato',$4::jsonb)",
        [cantiere, azienda, collega, JSON.stringify([{ nome: "Collante C2", quantita: "25", unita: "sacchi" }])]);
      const righe = await elenco();
      expect(righe).toMatchObject([{ r: 40, u: 25, conferma: true, origine: "cantiere", stock_item_id: null }]);
      await expect(come(operaio, "select * from private.campo_reso_arrivi($1,$2)", [azienda, cantiere])).rejects.toThrow(/permission denied/);
    });

    it("con la consegna confermata valgono le sue quantità, e solo quelle andate in cantiere", async () => {
      await arriva([["Pannello", "pz", 20, 30]], bolla, "ricezione_esplicita = true");
      expect(await elenco()).toEqual([]);
      const riga = (await db.query<{ id: string }>("select id from ddt_righe")).rows[0].id;
      await db.query(`insert into ddt_consegne values ($1,$2,$3,'ingresso','cantiere',12), ($1,$2,$3,'reso','cantiere',2), ($1,$2,null,'ingresso','magazzino',8)`, [bolla, riga, cantiere]);
      expect(await elenco()).toMatchObject([{ nome: "Pannello", r: 10 }]);
    });

    it("aspetta sempre l'ufficio, che ne fa un articolo nuovo col costo della bolla; non si riporta due volte", async () => {
      await senzaConferma();
      await arriva([["Collante C2", "sacchi", 40, 8]]);
      const [{ chiave }] = await elenco();
      await expect(manda([{ chiave, quantita: 41 }])).rejects.toThrow(/rimasto in cantiere/);
      expect(await manda([{ chiave, quantita: 15 }])).toBe("richiesto");
      expect(await elenco()).toMatchObject([{ r: 25 }]);
      await expect(come(admin, "select prelievo_campo_approva($1)", [reso])).rejects.toThrow(/Scegli a quale articolo/);
      await expect(conferma({ 0: { warehouse_id: deposito } }, reso, operaio)).rejects.toThrow(/non autorizzata/);
      await expect(conferma({ 0: { warehouse_id: depositoEsterno } })).rejects.toThrow(/questo magazzino/);
      await expect(conferma({ 0: { stock_item_id: esterno } })).rejects.toThrow(/non trovato/);
      expect(await carichi()).toEqual([]);
      await conferma({ 0: { warehouse_id: deposito, quantita: 14 } });
      expect(await carichi()).toEqual([{ name: "Collante C2", q: 14, c: 8, voce: null, ordine: null }]);
      expect((await db.query("select quantity::float q, unita_misura u from warehouse_stock where name = 'Collante C2'")).rows).toEqual([{ q: 14, u: "sacchi" }]);
      expect(await elenco()).toMatchObject([{ r: 26 }]);
      await expect(conferma({ 0: { warehouse_id: deposito } })).rejects.toThrow(/già gestito/);
      // Lo stesso materiale, un'altra volta: stesso articolo, non un doppione.
      await manda([{ chiave, quantita: 1 }], uuid(806));
      await conferma({ 0: { warehouse_id: deposito } }, uuid(806));
      expect((await db.query("select quantity::float q from warehouse_stock where name = 'Collante C2'")).rows).toEqual([{ q: 15 }]);
    });

    it("su un articolo che c'è già non consuma ciò che era uscito dal magazzino, e prende il costo dell'ordine", async () => {
      await uscite([[5, 10]]);
      await db.query("insert into order_items(id,order_id,unita_misura) values ($1,$2,'m')", [voce, cantiere]);
      await db.query("insert into purchase_orders values ($1,$2,$3,'ricevuto')", [uuid(810), azienda, cantiere]);
      await db.query("insert into purchase_order_items values ($1,$2,20,7,120,0)", [uuid(810), voce]);
      await arriva([["Tubo flessibile", "m", 20, 9, voce]]);
      const righe = await elenco();
      expect(righe.map(r => [r.nome, r.r])).toEqual([["Tubo", 5], ["Tubo flessibile", 20]]);
      await manda([{ stock_item_id: tubo, quantita: 2 }, { chiave: righe[1].chiave, quantita: 4 }]);
      const indice = (await db.query<{ righe: { chiave?: string }[] }>("select righe from prelievi_campo")).rows[0].righe.findIndex(r => r.chiave);
      await conferma({ [indice]: { stock_item_id: tubo } });
      expect(await carichi()).toEqual([{ name: "Tubo", q: 2, c: 10, voce: null, ordine: cantiere }, { name: "Tubo", q: 4, c: 6, voce, ordine: cantiere }]);
      expect((await elenco()).map(r => [r.nome, r.r])).toEqual([["Tubo", 3], ["Tubo flessibile", 16]]);
    });

    it("il materiale mai registrato si scrive a mano; l'ufficio lo converte, lo esclude o rifiuta tutto", async () => {
      await senzaConferma();
      for (const riga of [{ nome: "x", unita: "pz", quantita: 1 }, { nome: "Tubo vecchio", quantita: 1 }, { nome: "Tubo vecchio", unita: "pz", quantita: 0 }, { nome: "Tubo vecchio", unita: "pz", quantita: "3" }]) {
        await expect(manda([riga])).rejects.toThrow(/Controlla le quantità/);
      }
      expect(await manda([{ nome: "Assi da ponteggio", unita: "pz", quantita: 6 }, { nome: "Tubo  vecchio", unita: "rotolo", quantita: 2 }])).toBe("richiesto");
      await expect(conferma({ 0: { escludi: true }, 1: { escludi: true } })).rejects.toThrow(/rifiuta il reso/);
      await expect(conferma({ 0: { escludi: true }, 1: { stock_item_id: tubo } })).rejects.toThrow(/si conta in m/);
      await conferma({ 0: { escludi: true }, 1: { stock_item_id: tubo, quantita: 50 } });
      expect(await carichi()).toMatchObject([{ name: "Tubo", q: 50, voce: null }]);
      expect((await db.query("select righe from prelievi_campo")).rows).toMatchObject([{ righe: [{ name: "Tubo vecchio", quantita: 2, caricato: 50, articolo: "Tubo" }] }]);
    });

    it("dove il magazzino non si usa non si chiede niente", async () => {
      await db.exec("delete from warehouse_stock where company_id = '" + azienda + "'");
      await arriva([["Rete", "mq", 50, 2]], uuid(807));
      expect(await elenco()).toHaveLength(1); // magazzino vuoto: l'avanzo può essere il primo articolo
      await db.exec("update warehouses set is_active = false where company_id = '" + azienda + "'");
      await arriva([["Collante C2", "sacchi", 40, 8]]);
      await expect(elenco()).rejects.toThrow(/non in uso/);
    });

    describe("il costo della fattura lo segue", () => {
      const costo = uuid(901), fattura = uuid(902), fornitore = uuid(903);
      type Riparto = { order_id: string | null; quote: Record<string, number>; magazzino: number };
      const riparto = async (): Promise<Riparto> => (await db.query<Riparto>(`select order_id, coalesce(quota_magazzino, 0)::float magazzino,
        coalesce((select jsonb_object_agg(q.order_id, q.importo) from private.ce_quote_attive(amount, allocations) q), '{}'::jsonb) quote from company_costs where id = $1`, [costo])).rows[0];
      const torna = async (quantita: number, n = 1, destinazione: object = { warehouse_id: deposito }) => {
        const { chiave } = (await elenco()).find(r => r.origine === "cantiere")!;
        await manda([{ chiave, quantita }], uuid(910 + n));
        return (await conferma({ 0: destinazione }, uuid(910 + n)) as { reso_campo_conferma: { costo?: string } }[])[0].reso_campo_conferma.costo;
      };
      const registra = async (importo = 1000, commessa: string | null = null, allocazioni: object[] = [], quota: number | null = null) => {
        await db.query("insert into company_costs(id,company_id,amount,order_id,allocations,quota_magazzino) values ($1,$2,$3,$4,$5::jsonb,$6)", [costo, azienda, importo, commessa, JSON.stringify(allocazioni), quota]);
        await db.query("insert into fatture_ricevute(id,company_id,company_cost_id,fornitore_id,data_fattura,imponibile_totale,totale_documento) values ($1,$2,$3,$4,current_date,$5,$5)", [fattura, azienda, costo, fornitore, importo]);
      };
      const collega = async (id = bolla) => {
        await db.query("update ddt_ricezione set supplier_id = $2, numero_ddt = coalesce(numero_ddt, right(id::text, 3)) where id = $1", [id, fornitore]);
        await db.query("insert into fattura_ddt(company_id,fattura_ricevuta_id,numero_ddt,ddt_ricezione_id) select company_id,$2,numero_ddt,id from ddt_ricezione where id = $1", [id, fattura]);
      };
      const prezzo = (p: number | null, id = bolla) => db.query("update ddt_righe set prezzo_unitario = $2 where ddt_ricezione_id = $1", [id, p]);
      const tuttoQui: Riparto = { order_id: cantiere, quote: {}, magazzino: 0 };
      const diviso = (commessa: number, magazzino: number): Riparto => ({ order_id: null, quote: { [cantiere]: commessa }, magazzino });
      const articolo = async () => (await db.query(`select s.quantity::float q, s.unit_cost::float c, s.prezzo_da_definire da, m.unit_cost::float mc, m.costo_provvisorio pr
        from warehouse_stock s join warehouse_movements m on m.stock_item_id = s.id where s.name = 'Collante C2' order by m.created_at desc limit 1`)).rows[0];

      it("fattura già registrata: la quota passa subito dalla commessa al magazzino", async () => {
        await arriva([["Collante C2", "sacchi", 40, 25]]);
        await registra(); await collega();
        expect(await riparto()).toEqual(tuttoQui);
        expect(await torna(10)).toBe("spostato");
        expect(await riparto()).toEqual(diviso(750, 250));
        expect(await articolo()).toEqual({ q: 10, c: 25, da: false, mc: 25, pr: false });
        await torna(4, 2);
        expect(await riparto()).toEqual(diviso(650, 350));
        await torna(26, 3);
        expect(await riparto()).toEqual({ order_id: null, quote: {}, magazzino: 1000 });
      });

      it("fattura arrivata dopo, col prezzo vero dopo ancora: tutto si rimette in pari da solo", async () => {
        await arriva([["Collante C2", "sacchi", 40, null]]);
        expect(await torna(10)).toBe("in_attesa");
        expect(await articolo()).toMatchObject({ q: 10, da: true, pr: true });
        await registra(); await collega();
        expect(await riparto()).toEqual(tuttoQui); // senza prezzo non si inventa niente
        await prezzo(25);
        expect(await riparto()).toEqual(diviso(750, 250));
        expect(await articolo()).toEqual({ q: 10, c: 25, da: false, mc: 25, pr: false });
        await prezzo(20);
        expect(await riparto()).toEqual(diviso(800, 200));
        expect(await articolo()).toMatchObject({ c: 20, mc: 20 });
      });

      it("prezzo di bolla noto, fattura dopo: conta appena la bolla viene collegata, e si annulla se la si scollega", async () => {
        await arriva([["Collante C2", "sacchi", 40, 25]]);
        expect(await torna(10)).toBe("in_attesa");
        await registra(); await collega();
        expect(await riparto()).toEqual(diviso(750, 250));
        await db.exec("delete from fattura_ddt");
        expect((await riparto()).magazzino).toBe(0);
      });

      it("collegamento automatico spento: la commessa scelta a mano resta, meno ciò che è tornato", async () => {
        await db.exec("set test.automatico = 'no'");
        await arriva([["Collante C2", "sacchi", 40, 25]]);
        await torna(10);
        await registra(); await collega();
        expect(await riparto()).toEqual({ order_id: null, quote: {}, magazzino: 0 });
        await db.query("update company_costs set order_id = $2 where id = $1", [costo, cantiere]);
        expect(await riparto()).toEqual(diviso(750, 250));
        await come(admin, "select fattura_ddt_applica_bolle($1)", [fattura]);
        expect(await riparto()).toEqual(diviso(750, 250));
      });

      it("fattura divisa su più commesse: cala solo la sua, mai sotto zero", async () => {
        await arriva([["Collante C2", "sacchi", 40, 25]]);
        await registra(1000, null, [{ order_id: cantiere, pct: 30, importo: 300 }, { order_id: chiuso, pct: 50, importo: 500 }], 200);
        await collega();
        await torna(10);
        expect(await riparto()).toEqual({ order_id: null, quote: { [cantiere]: 50, [chiuso]: 500 }, magazzino: 450 });
        await torna(20, 2);
        expect(await riparto()).toEqual({ order_id: null, quote: { [chiuso]: 500 }, magazzino: 500 });
      });

      it("chi divide la fattura a mano dopo il rientro ha l'ultima parola", async () => {
        await arriva([["Collante C2", "sacchi", 40, 25]]);
        await registra(); await collega(); await torna(10);
        await db.query("update company_costs set order_id = $2, allocations = '[]', quota_magazzino = null where id = $1", [costo, cantiere]);
        expect(await riparto()).toEqual(tuttoQui);
        await prezzo(30);
        expect(await riparto()).toEqual(tuttoQui);
        await torna(5, 2); // un rientro nuovo conta, sulla divisione scelta
        expect(await riparto()).toEqual(diviso(850, 150));
      });

      it("nota di credito: l'importo scende, anche a zero, e le quote lo seguono", async () => {
        await arriva([["Collante C2", "sacchi", 40, 25]]);
        await registra(); await collega(); await torna(30);
        expect(await riparto()).toEqual(diviso(250, 750));
        await db.query("update company_costs set amount = 800 where id = $1", [costo]);
        expect(await riparto()).toEqual(diviso(50, 750));
        await db.query("update company_costs set amount = 0 where id = $1", [costo]);
        expect((await riparto()).magazzino).toBe(0);
        await db.query("update company_costs set amount = 1000 where id = $1", [costo]);
        expect(await riparto()).toEqual(diviso(250, 750));
      });

      it("più bolle: si parte dall'ultima consegna, ognuna col suo prezzo", async () => {
        await arriva([["Collante C2", "sacchi", 30, 20]], bolla, "data_ricezione = '2026-12-01'");
        await arriva([["Collante C2", "sacchi", 10, 40]], uuid(803), "data_ricezione = '2026-12-20'");
        await registra(1000); await collega(); await collega(uuid(803));
        await torna(15);
        expect(await riparto()).toEqual(diviso(500, 500)); // 10 × 40 + 5 × 20
        expect((await articolo() as { c: number }).c).toBeCloseTo(33.3333, 4);
      });

      it("altra unità di misura, carico eliminato, mese chiuso", async () => {
        await arriva([["Collante C2", "sacchi", 40, 25]]);
        await registra(); await collega();
        await torna(2, 1, { stock_item_id: tubo, quantita: 50 });
        expect(await riparto()).toEqual(diviso(950, 50));
        expect(await carichi()).toMatchObject([{ q: 50, c: 1 }]);
        await db.exec("insert into fiscalita_periodi select id, date_trunc('month', now() at time zone 'Europe/Rome')::date, 'chiuso' from companies");
        await prezzo(50);
        expect(await carichi()).toMatchObject([{ q: 50, c: 1 }]);
        await db.exec("delete from warehouse_movements where movement_type = 'carico'");
        expect(await riparto()).toEqual(tuttoQui);
      });

      it("coperta da un ordine d'acquisto, o costo annullato: la fattura non si tocca", async () => {
        await db.query("insert into order_items(id,order_id,unita_misura) values ($1,$2,'sacchi')", [voce, cantiere]);
        await db.query("insert into purchase_orders(id,company_id,order_id,status) values ($1,$2,$3,'ricevuto')", [uuid(810), azienda, cantiere]);
        await db.query("insert into purchase_order_items values ($1,$2,40,25,1000,0)", [uuid(810), voce]);
        await arriva([["Collante C2", "sacchi", 40, 25, voce]]);
        await registra(); await collega();
        expect(await torna(10)).toBeUndefined();
        expect(await riparto()).toEqual(tuttoQui);
        expect(await carichi()).toMatchObject([{ voce, ordine: cantiere }]);
        await arriva([["Rasante", "sacchi", 10, 10]], uuid(804));
        await collega(uuid(804));
        await db.query("update company_costs set annullato_il = now() where id = $1", [costo]);
        const rasante = (await elenco()).find(r => r.nome === "Rasante")!;
        await manda([{ chiave: rasante.chiave, quantita: 5 }], uuid(950));
        expect(await conferma({ 0: { warehouse_id: deposito } }, uuid(950))).toMatchObject([{ reso_campo_conferma: { costo: "da_controllare" } }]);
        expect((await riparto()).magazzino).toBe(0);
      });

      const valore = (n: number, senza: boolean, utente = admin, indice = 0) => come(utente, "select reso_campo_cambia_valore($1,$2,$3)", [uuid(910 + n), indice, senza]);
      const scorte = async () => (await db.query(`select name n, quantity::float q, unit_cost::float c, prezzo_da_definire da from warehouse_stock
        where company_id = $1 and (name like 'Collante%' or name like 'Tubo%') and name <> 'Tubo dismesso' order by name`, [azienda])).rows;

      it("recupero senza valore: entra a 0 € su un articolo a parte e il costo resta alla commessa; si può cambiare idea", async () => {
        await arriva([["Collante C2", "sacchi", 40, 25]]);
        await registra(); await collega(); await torna(10);
        expect(await torna(6, 2, { warehouse_id: deposito, senza_valore: true })).toBeUndefined();
        expect(await riparto()).toEqual(diviso(750, 250));
        expect(await elenco()).toMatchObject([{ r: 24 }]);
        const [buono, recupero] = (await scorte());
        expect([buono, recupero]).toEqual([{ n: "Collante C2", q: 10, c: 25, da: false }, { n: "Collante C2 (recupero)", q: 6, c: 0, da: false }]);
        await prezzo(30); // il prezzo nuovo non dà valore al recupero
        expect((await scorte())[1]).toMatchObject({ q: 6, c: 0 });
        expect(await riparto()).toEqual(diviso(700, 300));
        await expect(valore(2, false, operaio)).rejects.toThrow(/non autorizzata/);
        await valore(2, false);
        expect(await riparto()).toEqual(diviso(520, 480));
        expect((await scorte()).slice(0, 2)).toMatchObject([{ q: 16, c: 30 }, { q: 0, c: 0 }]);
        await valore(1, true); await valore(1, true);
        expect(await riparto()).toEqual(diviso(820, 180));
        expect((await scorte()).slice(0, 2)).toMatchObject([{ q: 6, c: 30 }, { q: 10, c: 0 }]);
        expect(await elenco()).toMatchObject([{ r: 24 }]);
      });

      it("recupero: uscendo costa zero davvero; una volta uscito, o a mese chiuso, non si cambia più", async () => {
        await arriva([["Collante C2", "sacchi", 40, 25]]);
        await torna(6, 1, { warehouse_id: deposito, senza_valore: true });
        await db.exec("insert into fiscalita_periodi select id, date_trunc('month', now() at time zone 'Europe/Rome')::date, 'chiuso' from companies");
        await expect(valore(1, false)).rejects.toThrow(/mese di questo rientro è chiuso/);
        await db.exec("truncate fiscalita_periodi");
        await db.query("insert into warehouse_movements(company_id,stock_item_id,movement_type,quantity,order_id) select company_id, id, 'scarico', 1, $1 from warehouse_stock where name like '%(recupero)'", [chiuso]);
        await db.exec("update warehouse_stock set quantity = 5 where name like '%(recupero)'");
        expect((await db.query("select unit_cost::float c, costo_provvisorio p from warehouse_movements where movement_type = 'scarico'")).rows).toEqual([{ c: 0, p: false }]);
        await expect(valore(1, false)).rejects.toThrow(/già uscita o prenotata/);
      });

      it("anche ciò che era uscito dal magazzino può tornare come recupero: la commessa lo paga, e non torna due volte", async () => {
        await uscite([[5, 10]]);
        await db.exec(`update warehouse_stock set quantity = 5, unit_cost = 80 where id = '${tubo}'`);
        const accredito = async () => (await db.query<{ v: number }>("select coalesce(sum(quantity * unit_cost), 0)::float v from warehouse_movements where movement_type = 'carico' and order_id = $1", [cantiere])).rows[0].v;
        await manda([{ stock_item_id: tubo, quantita: 2 }], uuid(911));
        await conferma({ 0: { senza_valore: true } }, uuid(911));
        expect(await accredito()).toBe(0);
        expect(await elenco()).toMatchObject([{ nome: "Tubo", r: 3 }]);
        expect(await scorte()).toMatchObject([{ n: "Tubo", q: 5, c: 80 }, { n: "Tubo (recupero)", q: 2, c: 0 }]);
        await valore(1, false);
        expect(await accredito()).toBe(20);
        expect(await elenco()).toMatchObject([{ nome: "Tubo", r: 3 }]);
        expect(await scorte()).toMatchObject([{ q: 7 }, { q: 0 }]);
        await valore(1, true);
        expect(await accredito()).toBe(0);
        expect(await scorte()).toMatchObject([{ n: "Tubo", q: 5 }, { q: 2 }]);
        await expect(valore(1, false, admin, 3)).rejects.toThrow(/non trovato/);
      });

      it("la merce in attesa di fattura non conta ciò che è già tornato; le tabelle restano chiuse", async () => {
        await arriva([["Collante C2", "sacchi", 40, 25]]);
        await torna(10);
        const [attesa] = await come<Record<string, unknown>>(admin, "select * from commessa_merce_da_fatturare($1)", [cantiere]);
        expect(Number(Object.values(attesa)[0])).toBe(750);
        for (const q of ["select * from private.avanzi_cantiere", "select * from private.avanzi_recupero", "select * from private.avanzi_riparti", `select private.avanzi_allinea('${fattura}')`])
          await expect(come(admin, q)).rejects.toThrow(/permission denied/);
      });
    });
  });
});
