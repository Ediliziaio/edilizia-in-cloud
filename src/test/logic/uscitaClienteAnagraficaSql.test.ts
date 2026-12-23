import { PGlite } from "@electric-sql/pglite";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

/**
 * 23/12/2026 — `warehouse_uscite.customer_id` è un'anagrafica (`anagrafiche_native`) dell'azienda.
 *
 * Il desktop mandava l'anagrafica, la registrazione la cercava in `profiles` (42501), e il DDT
 * scriveva lo stesso id in `documenti_fiscali.anagrafica_id`: con un profilo, 23503. Nessuna uscita
 * verso un cliente arrivava al suo DDT.
 *
 * Qui girano le definizioni vere delle migrazioni, montate come in produzione: il corpo sta nelle
 * copie `commercial_raw_rpc_<oid>` (normale) e `commercial_rls_rpc_<oid>` (accesso ristretto), e la
 * funzione pubblica smista. La correzione deve valere per tutte e due.
 */
const MIGRAZIONI = "supabase/migrations";
const leggi = (percorso: string) => readFileSync(percorso, "utf8");
const applicata = readdirSync(MIGRAZIONI).find((f) => f.endsWith("_uscita_cliente_anagrafica.sql"));
// Finché non c'è il consenso ad applicarla, la correzione sta fuori dalla cartella delle migrazioni.
const CORREZIONE = applicata ? `${MIGRAZIONI}/${applicata}` : "docs/sql-proposte/uscita-cliente-anagrafica.sql";

function estrai(sql: string, inizio: string, fine: string): string {
  const da = sql.indexOf(inizio);
  const a = sql.indexOf(fine, da);
  if (da < 0 || a < 0) throw new Error(`definizione non trovata: ${inizio}`);
  return sql.slice(da, a + fine.length);
}
/** 20290704400000 ha sostituito così il nome della tabella dei clienti. */
const comeDopoLaGuardia = (sql: string) => sql.split("public.customers").join("public.profiles");

const NOSTRA = "10000000-0000-4000-8000-000000000001";
const ALTRA = "10000000-0000-4000-8000-000000000002";
const DEPOSITO = "20000000-0000-4000-8000-000000000001";
const ARTICOLO = "30000000-0000-4000-8000-000000000001";
const COMMESSA = "40000000-0000-4000-8000-000000000001";
const ANAGRAFICA = "50000000-0000-4000-8000-000000000001";
const ANAGRAFICA_ALTRUI = "50000000-0000-4000-8000-000000000002";
const PROFILO = "60000000-0000-4000-8000-000000000001";

const V2 = "public.warehouse_register_uscita_v2(uuid,jsonb,jsonb,uuid,jsonb,text)";
const V1 = "public.register_warehouse_uscita(uuid,jsonb,jsonb,jsonb,text)";
const DDT = "public.create_ddt_from_uscita(uuid,jsonb)";

const SCHEMA = `
create schema auth; create schema private;
create role anon; create role authenticated; create role service_role;
create function auth.uid() returns uuid language sql as $$select '${PROFILO}'::uuid$$;
create function public.get_my_company_id() returns uuid language sql as $$select '${NOSTRA}'::uuid$$;
create function public.has_permission_for_company(uuid,text,uuid) returns boolean language sql as $$select true$$;
create function public.e_super_admin_dentro(uuid) returns boolean language sql as $$select false$$;
create function public.user_can_write_accountant_company(uuid) returns boolean language sql as $$select false$$;
create function public.puo_gestire_documento_fiscale(uuid,text) returns boolean language sql as $$select true$$;
create function public.can_see_order(uuid,uuid,uuid) returns boolean language sql as $$select true$$;
create function public.unita_confrontabile(text) returns text language sql as $$select lower($1)$$;
create function public.fulfillment_status_holds_reserve(text) returns boolean language sql as $$select $1='reserved'$$;
create function public.warehouse_access_v2(uuid,text) returns void language sql as $$select$$;
create function public.warehouse_location_access_v2(uuid,uuid) returns void language sql as $$select$$;
create function public.warehouse_location_access_v3(uuid,uuid) returns void language sql as $$select$$;
create sequence public.numeri_ddt;
create function public.genera_numero_documento_native(uuid,text,integer) returns text language sql as $$select 'DDT-'||$3||'-'||nextval('public.numeri_ddt')$$;
create table public.warehouses(id uuid primary key,company_id uuid,is_active boolean default true);
create table public.profiles(id uuid primary key,company_id uuid,first_name text,last_name text);
create table public.anagrafiche_native(id uuid primary key,company_id uuid,ragione_sociale text,cliente_id uuid references public.profiles(id));
create table public.anagrafica_uffici_pa(id uuid primary key,company_id uuid);
create table public.orders(id uuid primary key,company_id uuid,order_code text,customer_id uuid,deleted_at timestamptz,assigned_to uuid,destination_warehouse_id uuid,indirizzo_lavori text,work_address text);
create table public.order_items(id uuid primary key,order_id uuid,stock_item_id uuid,fulfillment_status text,quantity numeric,warehouse_reserved_quantity numeric);
create table public.warehouse_stock(id uuid primary key,company_id uuid,warehouse_id uuid,name text,internal_code text,unita_misura text,tracking_mode text,quantity numeric,quantity_reserved numeric default 0,unit_cost numeric,vat_rate numeric,updated_at timestamptz);
create table public.stock_units(id uuid primary key default gen_random_uuid(),company_id uuid,stock_item_id uuid,warehouse_id uuid,serial_number text,status text,reserved_order_id uuid,reserved_order_item_id uuid,delivered_to_order_id uuid,delivered_order_item_id uuid,delivered_at timestamptz,updated_at timestamptz);
create table public.warehouse_movements(id uuid primary key default gen_random_uuid(),stock_item_id uuid,order_item_id uuid,movement_type text,quantity numeric,notes text,performed_by uuid,company_id uuid,warehouse_id uuid,order_id uuid,uscita_id uuid,unit_cost numeric,da_prelievo boolean);
create table public.warehouse_unit_exits(stock_unit_id uuid,movement_id uuid);
create table public.warehouse_scan_events(company_id uuid,user_id uuid,warehouse_id uuid,scanned_code text,scan_type text,resolved_stock_item_id uuid,resolution_status text,order_id uuid,quantity numeric);
create table public.warehouse_operation_requests(company_id uuid,request_id uuid,actor_id uuid,operation text,payload jsonb,response jsonb,primary key(company_id,request_id));
create table public.warehouse_uscite(id uuid primary key default gen_random_uuid(),company_id uuid,warehouse_id uuid,numero text,numero_seq integer,anno integer,destinatario_tipo text,customer_id uuid,order_id uuid,destinatario_libero jsonb,cliente_snapshot jsonb,vettore jsonb,note text,stato text,documento_id uuid,righe jsonb default '[]',created_by uuid,updated_at timestamptz);
create table public.documenti_fiscali(id uuid primary key default gen_random_uuid(),company_id uuid,tipo text,numero text,numero_progressivo integer,anno integer,data_emissione date,stato text,
  ordine_id uuid,anagrafica_id uuid references public.anagrafiche_native(id),ufficio_pa_id uuid,cliente_snapshot jsonb,righe jsonb,note_documento text,ddt_causale_trasporto text,ddt_aspetto_beni text,ddt_numero_colli integer,ddt_peso text,ddt_mezzo_trasporto text,ddt_porto text,ddt_vettore jsonb,ddt_indirizzo_consegna jsonb);
create table private.commercial_rpc_versions(signature text primary key,original_definition text);
create table private.commessa_importi_lettori_verificati(funzione text primary key,motivo text,verificato_il date,body_md5 text);
insert into public.warehouses values('${DEPOSITO}','${NOSTRA}');
insert into public.profiles values('${PROFILO}','${NOSTRA}','Mario','Rossi');
insert into public.anagrafiche_native values('${ANAGRAFICA}','${NOSTRA}','Cliente Nostro','${PROFILO}'),('${ANAGRAFICA_ALTRUI}','${ALTRA}','Cliente Altrui',null);
insert into public.orders(id,company_id,order_code,customer_id) values('${COMMESSA}','${NOSTRA}','C-1','${PROFILO}');
`;

/** Sposta il corpo nelle due copie interne e lascia alla funzione pubblica solo lo smistamento. */
const MONTA_INVOLUCRO = (firma: string, chiamata: string, tabella: boolean) => `do $monta$
declare o oid := '${firma}'::regprocedure; def text := pg_get_functiondef(o); corpo text; nome text; ramo text;
begin
  select prosrc, proname into corpo, nome from pg_proc where oid = o;
  insert into private.commercial_rpc_versions values (nome || '(' || replace(oidvectortypes((select proargtypes from pg_proc where oid = o)), ', ', ',') || ')', def);
  foreach ramo in array array['raw', 'rls'] loop
    execute replace(def, 'FUNCTION public.' || nome || '(', 'FUNCTION private.commercial_' || ramo || '_rpc_' || o || '(');
  end loop;
  execute replace(def, corpo, ' BEGIN IF current_setting(''test.ristretto'', true) = ''si'' THEN ' ||
    '${tabella ? "RETURN QUERY SELECT * FROM" : "RETURN"} private.commercial_rls_rpc_' || o || '${chiamata};${tabella ? " RETURN;" : ""} ELSE ' ||
    '${tabella ? "RETURN QUERY SELECT * FROM" : "RETURN"} private.commercial_raw_rpc_' || o || '${chiamata};${tabella ? " RETURN;" : ""} END IF; END ');
end $monta$;`;

let db: PGlite;
const corpi = async () =>
  (await db.query<{ f: string; m: string }>("select proname f, md5(prosrc) m from pg_proc where proname ~ '^commercial_(raw|rls)_rpc_' order by 1")).rows;

const destinatario = (tipo: string, customerId: string | null, extra = {}) =>
  JSON.stringify({ tipo, customer_id: customerId, cliente_snapshot: { ragione_sociale: "Cliente" }, ...extra });
const righe = JSON.stringify([{ stock_item_id: ARTICOLO, quantity: 1 }]);

async function registra(versione: "v2" | "v1", dest: string): Promise<string> {
  if (versione === "v2") {
    const r = await db.query<{ r: { uscita_id: string } }>(
      "select public.warehouse_register_uscita_v2($1,$2::jsonb,$3::jsonb,gen_random_uuid()) r", [DEPOSITO, dest, righe]);
    return r.rows[0].r.uscita_id;
  }
  const r = await db.query<{ uscita_id: string }>("select uscita_id from public.register_warehouse_uscita($1,$2::jsonb,$3::jsonb)", [DEPOSITO, dest, righe]);
  return r.rows[0].uscita_id;
}
async function anagraficaDelDdt(uscita: string): Promise<string | null> {
  // Due comandi: la riga creata dal primo non è visibile dentro lo stesso comando.
  const ddt = await db.query<{ documento_id: string }>("select documento_id from public.create_ddt_from_uscita($1,null)", [uscita]);
  const r = await db.query<{ anagrafica_id: string | null }>("select anagrafica_id from public.documenti_fiscali where id = $1", [ddt.rows[0].documento_id]);
  expect(r.rows).toHaveLength(1);
  return r.rows[0].anagrafica_id;
}
const conta = async (tabella: string) => Number((await db.query<{ n: number }>(`select count(*) n from public.${tabella}`)).rows[0].n);

async function prepara(): Promise<void> {
  const flussi = comeDopoLaGuardia(leggi(`${MIGRAZIONI}/20290420125000_magazzino_flussi_transazionali.sql`));
  const collegamenti = leggi(`${MIGRAZIONI}/20290410400000_fattura_riferimenti_pa.sql`);
  db = new PGlite();
  await db.waitReady;
  await db.exec(SCHEMA);
  await db.exec(estrai(flussi, "CREATE OR REPLACE FUNCTION public.warehouse_claim_v2(", "END $$;"));
  await db.exec(estrai(flussi, "CREATE OR REPLACE FUNCTION public.warehouse_effective_reserve_v2(", "\n$$;"));
  await db.exec(estrai(flussi, "CREATE OR REPLACE FUNCTION public.warehouse_register_uscita_v2(", "END $$;"));
  await db.exec(estrai(flussi, "CREATE OR REPLACE FUNCTION public.create_ddt_from_uscita(", "$function$\n;"));
  await db.exec(comeDopoLaGuardia(leggi(`${MIGRAZIONI}/20261106155136_bug108_uscita_atomica.sql`)));
  await db.exec(estrai(collegamenti, "create or replace function public.documento_fiscale_collegamenti_stessa_azienda()", "\n$$;"));
  await db.exec(estrai(collegamenti, "create trigger documento_fiscale_collegamenti_stessa_azienda", ";"));
  await db.exec(MONTA_INVOLUCRO(V2, "($1,$2,$3,$4,$5,$6)", false));
  await db.exec(MONTA_INVOLUCRO(V1, "($1,$2,$3,$4,$5)", true));
  await db.exec(MONTA_INVOLUCRO(DDT, "($1,$2)", true));
  await db.exec(`insert into private.commessa_importi_lettori_verificati
    select 'private.' || proname, 'verificata a mano', '2026-12-08', md5(prosrc) from pg_proc where proname = 'commercial_rls_rpc_' || '${V2}'::regprocedure::oid;`);
}
const pulisci = () => db.exec(`truncate public.warehouse_uscite, public.warehouse_movements, public.documenti_fiscali, public.warehouse_operation_requests, public.warehouse_stock;
  insert into public.warehouse_stock(id,company_id,warehouse_id,name,unita_misura,tracking_mode,quantity,unit_cost) values('${ARTICOLO}','${NOSTRA}','${DEPOSITO}','Malta','sacchi','fungible',100,5);`);
/** Come le 48 uscite della Demo 2: cantiere, col profilo del cliente al posto dell'anagrafica. */
const uscitaVecchiaDiCantiere = async () =>
  (await db.query<{ id: string }>(`insert into public.warehouse_uscite(company_id,warehouse_id,numero,numero_seq,anno,destinatario_tipo,customer_id,order_id,cliente_snapshot,righe,stato)
    values('${NOSTRA}','${DEPOSITO}','DEMO-1',9001,2025,'cantiere','${PROFILO}','${COMMESSA}','{"ragione_sociale":"X"}','[{"descrizione":"Malta","quantita":1}]','registrata') returning id`)).rows[0].id;

afterAll(async () => { await db?.close(); });

describe("uscita di magazzino verso un cliente", () => {
  beforeAll(prepara, 60_000);
  beforeEach(async () => { await pulisci(); });

  it("riproduce il difetto: con l'anagrafica non si registra, col profilo non nasce il DDT", async () => {
    await expect(registra("v2", destinatario("cliente", ANAGRAFICA))).rejects.toThrow("Cliente non accessibile");
    await expect(registra("v1", destinatario("cliente", ANAGRAFICA))).rejects.toThrow("Cliente non valido");
    const uscita = await registra("v2", destinatario("cliente", PROFILO));
    await expect(anagraficaDelDdt(uscita)).rejects.toThrow("Cliente non trovato tra quelli di questa azienda");
  });

  it("si ferma se il corpo da correggere non è quello atteso, senza cambiare niente", async () => {
    const prima = await corpi();
    await db.exec("begin");
    await db.exec(`do $x$ declare f regprocedure := format('private.commercial_rls_rpc_%s(uuid,jsonb)', '${DDT}'::regprocedure::oid)::regprocedure;
      begin execute replace(pg_get_functiondef(f), 'v_u.order_id, v_u.customer_id, v_snapshot,', 'v_u.order_id, v_u.customer_id , v_snapshot,'); end $x$;`);
    await expect(db.exec(leggi(CORREZIONE))).rejects.toThrow("Versione inattesa");
    await db.exec("rollback");
    expect(await corpi()).toEqual(prima);
  });

  describe("dopo la correzione", () => {
    beforeAll(async () => {
      const prima = await corpi();
      await db.exec(leggi(CORREZIONE));
      const dopo = await corpi();
      expect(dopo.filter((r, i) => r.m !== prima[i].m)).toHaveLength(6);
      await db.exec(leggi(CORREZIONE)); // si può rilanciare
      expect(await corpi()).toEqual(dopo);
    });

    for (const ristretto of ["no", "si"]) {
      describe(ristretto === "si" ? "accesso ristretto" : "accesso normale", () => {
        beforeEach(async () => { await db.exec(`set test.ristretto = '${ristretto}'`); });

        it.each(["v2", "v1"] as const)("%s: l'uscita si registra e il DDT è collegato all'anagrafica", async (versione) => {
          const uscita = await registra(versione, destinatario("cliente", ANAGRAFICA));
          expect(await anagraficaDelDdt(uscita)).toBe(ANAGRAFICA);
          expect((await db.query("select quantity::int q from public.warehouse_stock")).rows).toEqual([{ q: 99 }]);
        });

        it.each([
          ["v2", "un'anagrafica di un'altra azienda", ANAGRAFICA_ALTRUI],
          ["v1", "un'anagrafica di un'altra azienda", ANAGRAFICA_ALTRUI],
          ["v2", "un profilo", PROFILO],
          ["v1", "un profilo", PROFILO],
          ["v2", "nessun cliente", null],
          ["v1", "nessun cliente", null],
        ] as const)("%s: rifiuta %s senza scaricare niente", async (versione, _nome, id) => {
          await expect(registra(versione, destinatario("cliente", id))).rejects.toThrow(/Cliente non|Scegli il cliente/);
          expect(await conta("warehouse_uscite")).toBe(0);
          expect(await conta("warehouse_movements")).toBe(0);
          expect((await db.query("select quantity::int q from public.warehouse_stock")).rows).toEqual([{ q: 100 }]);
        });

        it("cantiere e destinatario libero restano come prima", async () => {
          expect(await anagraficaDelDdt(await registra("v2", destinatario("cantiere", null, { order_id: COMMESSA })))).toBeNull();
          expect(await anagraficaDelDdt(await registra("v2", destinatario("libero", null, { libero: { ragione_sociale: "Tizio" } })))).toBeNull();
        });

        it("il DDT di una vecchia uscita di cantiere col profilo nasce, senza collegamento", async () => {
          expect(await anagraficaDelDdt(await uscitaVecchiaDiCantiere())).toBeNull();
        });
      });
    }

    it("tiene allineati il registro delle versioni e quello dei lettori di importi", async () => {
      const versioni = await db.query<{ ok: boolean }>(`select split_part(v.original_definition,'AS $function$',2) = split_part(pg_get_functiondef(p.oid),'AS $function$',2) ok
        from private.commercial_rpc_versions v join pg_proc p on p.proname = 'commercial_raw_rpc_' || ('public.' || v.signature)::regprocedure::oid`);
      expect(versioni.rows).toEqual([{ ok: true }, { ok: true }, { ok: true }]);
      const lettori = await db.query<{ ok: boolean }>(`select v.body_md5 = md5(p.prosrc) ok from private.commessa_importi_lettori_verificati v join pg_proc p on 'private.' || p.proname = v.funzione`);
      expect(lettori.rows).toEqual([{ ok: true }]);
    });
  });
});

it("nessuna migrazione successiva riporta il cliente dell'uscita su profiles", () => {
  const dopo = readdirSync(MIGRAZIONI).filter((f) => f > "20300119113000_~" && f.endsWith(".sql") && f !== applicata);
  const sbagliate = dopo.filter((f) => /target_customer\s+FROM\s+public\.(?:profiles|customers)\b|public\.(?:profiles|customers)\s+c\s+WHERE\s+c\.id\s*=\s*v_customer_id/i.test(leggi(`${MIGRAZIONI}/${f}`)));
  expect(sbagliate).toEqual([]);
  expect(existsSync(CORREZIONE)).toBe(true);
});
