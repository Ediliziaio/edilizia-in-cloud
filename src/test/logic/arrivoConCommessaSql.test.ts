import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, expect, it } from "vitest";

/**
 * 20300125090000: le tre strade che registrano un arrivo scrivono sul carico la commessa dell'ordine,
 * mai la riga, e il prezzo netto dell'ordine quando la bolla non ne ha uno. Qui si prova la
 * sostituzione sulle due copie di ogni funzione, con il pezzo di codice vero attorno al punto
 * cambiato; i conti con i numeri sono in merceOrdinataInMagazzino.test.ts, la catena fino alla
 * fattura in ddtCaricoCostiProvvisoriSql.test.ts.
 */
const MIGRAZIONE = readFileSync("supabase/migrations/20300125090000_arrivo_in_magazzino_con_commessa.sql", "utf8");
const id = (n: number) => `00000000-0000-4000-a000-${String(n).padStart(12, "0")}`;
const [azienda, altra, commessa, cestinata, deposito, scorta] = [1, 2, 3, 4, 5, 6].map(id);

const CORPI: Record<string, { argomenti: string; ritorno: string; corpo: string }> = {
  ddt_conferma_consegna: {
    argomenti: "uuid,uuid,jsonb", ritorno: "jsonb",
    corpo: `declare d record; r record; pi public.purchase_order_items%rowtype; po public.purchase_orders%rowtype; segno int; q numeric := 3; v_wh uuid; v_stock uuid; v_mov uuid;
begin
 select '${azienda}'::uuid company_id, '7'::text numero_ddt into d; select ($3->>'prezzo')::numeric prezzo_unitario into r;
 v_wh:='${deposito}';v_stock:='${scorta}'; segno:=case when $3->>'tipo'='reso' then -1 else 1 end;
 select * into pi from public.purchase_order_items where id=$2; select * into po from public.purchase_orders where id=pi.purchase_order_id;
   insert into public.warehouse_movements(company_id,warehouse_id,stock_item_id,quantity,movement_type,performed_by,order_id,order_item_id,unit_cost,notes)
   values(d.company_id,v_wh,v_stock,q,case when segno=1 then 'carico' else 'scarico' end,auth.uid(),null,null,r.prezzo_unitario,'DDT '||d.numero_ddt) returning id into v_mov;
 return '{}'::jsonb; end`,
  },
  receive_from_oda_via_scans: {
    argomenti: "uuid,uuid,jsonb,text,uuid", ritorno: "integer",
    corpo: `DECLARE s record; item record; po public.purchase_orders%rowtype; linked uuid := nullif($3->>'riga','')::uuid; qty numeric := 3; c uuid := '${azienda}'; p_warehouse_id uuid := $2; p_ddt_number text := $4; v_movimento uuid;
BEGIN
 SELECT * INTO po FROM public.purchase_orders WHERE id=$1; SELECT '${scorta}'::uuid id, 20::numeric unit_cost INTO s; SELECT 60::numeric line_total, 3::numeric quantity INTO item;
   INSERT INTO public.warehouse_movements(stock_item_id,movement_type,quantity,notes,performed_by,company_id,warehouse_id,unit_cost)
   VALUES(s.id,'carico',qty,'Carico da ODA '||po.oda_number||coalesce(' · DDT '||nullif(btrim(p_ddt_number),''),''),auth.uid(),c,p_warehouse_id,CASE WHEN linked IS NOT NULL THEN (item.line_total/nullif(item.quantity,0)) ELSE s.unit_cost END) RETURNING id INTO v_movimento;
 RETURN 1; END`,
  },
  oda_registra_arrivo: {
    argomenti: "uuid,jsonb,text,date,uuid,text,text,uuid", ritorno: "integer",
    corpo: `DECLARE v_order_id uuid; v_order_item_id uuid := '${id(40)}'; v_stock_item_id uuid := '${scorta}'; v_qty numeric := 3; v_company_id uuid := '${azienda}'; v_item_id uuid := nullif($2->0->>'item_id','')::uuid;
BEGIN
 SELECT order_id INTO v_order_id FROM public.purchase_orders WHERE id=$1;
          INSERT INTO public.warehouse_movements(
            stock_item_id, movement_type, quantity, notes, performed_by, company_id, warehouse_id,
            order_id, order_item_id
          ) VALUES (
            v_stock_item_id, 'carico', v_qty,
            'Arrivo merce ordine ',
            auth.uid(), v_company_id, $5,
            v_order_id, v_order_item_id
          );
 RETURN 1; END`,
  },
};

let db: PGlite;
const oid = async (nome: string) =>
  (await db.query<{ o: number }>(`select 'public.${nome}(${CORPI[nome].argomenti})'::regprocedure::oid::int o`)).rows[0].o;
const copie = async (nome: string) => {
  const o = await oid(nome);
  return [`private.commercial_raw_rpc_${o}`, `private.commercial_rls_rpc_${o}`];
};
const carichi = async () =>
  (await db.query("select movement_type tipo, order_id commessa, order_item_id riga from public.warehouse_movements order by n")).rows;

beforeEach(async () => {
  db = new PGlite();
  await db.waitReady;
  await db.exec(`create role authenticated; create schema auth; create schema private;
 create function auth.uid() returns uuid language sql stable as $$ select '${id(9)}'::uuid $$;
 create table public.orders(id uuid primary key, company_id uuid, deleted_at timestamptz);
 create table public.purchase_orders(id uuid primary key, order_id uuid, oda_number text);
 create table public.purchase_order_items(id uuid primary key, purchase_order_id uuid, quantity numeric default 4, line_total numeric default 72, price_pending boolean not null default false, unit_of_measure text default 'mq');
 create table public.warehouse_stock(id uuid primary key, unita_misura text);
 create function public.unita_confrontabile(p text) returns text language sql immutable as $$ select case lower(btrim(coalesce(p,''))) when '' then 'pz' when 'm²' then 'mq' else lower(btrim(p)) end $$;
 create table public.warehouse_movements(n int generated always as identity, id uuid default gen_random_uuid(), stock_item_id uuid, order_item_id uuid, movement_type text, quantity numeric, notes text, performed_by uuid, order_id uuid, company_id uuid, warehouse_id uuid, unit_cost numeric);
 insert into public.orders values('${commessa}','${azienda}',null),('${cestinata}','${azienda}',now()),('${id(7)}','${altra}',null);
 insert into public.purchase_orders values('${id(10)}','${commessa}','ODA-1'),('${id(11)}',null,'ODA-2'),('${id(12)}','${cestinata}','ODA-3'),('${id(13)}','${id(7)}','ODA-4');
 insert into public.warehouse_stock values('${scorta}','m²');
 insert into public.purchase_order_items(id,purchase_order_id) values('${id(20)}','${id(10)}'),('${id(21)}','${id(11)}'),('${id(22)}','${id(12)}'),('${id(23)}','${id(13)}');`);
  for (const [nome, { argomenti, ritorno, corpo }] of Object.entries(CORPI)) {
    await db.exec(`create function public.${nome}(${argomenti}) returns ${ritorno} language plpgsql as $f$ begin return null; end $f$;`);
    for (const f of await copie(nome)) {
      const definer = f.includes("_raw_") ? "security definer" : "";
      await db.exec(`create function ${f}(${argomenti}) returns ${ritorno} language plpgsql ${definer} set search_path to '' as $f$${corpo}$f$;
 revoke all on function ${f}(${argomenti}) from public; grant execute on function ${f}(${argomenti}) to authenticated;`);
    }
  }
}, 60_000);
afterEach(async () => { await db.close(); });

it("bolla confermata in magazzino: il carico porta la commessa dell'ordine", async () => {
  await db.exec(MIGRAZIONE);
  for (const f of await copie("ddt_conferma_consegna")) {
    await db.query(`select ${f}($1,$2,'{}')`, [id(90), id(20)]);
    expect((await carichi()).at(-1)).toEqual({ tipo: "carico", commessa, riga: null });
  }
});

it("il reso al fornitore resta senza commessa: non è un consumo del cantiere", async () => {
  await db.exec(MIGRAZIONE);
  const [f] = await copie("ddt_conferma_consegna");
  await db.query(`select ${f}($1,$2,'{"tipo":"reso"}')`, [id(90), id(20)]);
  expect(await carichi()).toEqual([{ tipo: "scarico", commessa: null, riga: null }]);
});

it("senza ordine, con l'ordine di magazzino, con la commessa cestinata o di un'altra azienda: nessuna commessa", async () => {
  await db.exec(MIGRAZIONE);
  const [f] = await copie("ddt_conferma_consegna");
  for (const riga of [id(99), id(21), id(22), id(23)]) await db.query(`select ${f}($1,$2,'{}')`, [id(90), riga]);
  expect(await carichi()).toEqual(Array(4).fill({ tipo: "carico", commessa: null, riga: null }));
});

it("arrivo col lettore: la commessa c'è per le righe dell'ordine, non per la merce in più", async () => {
  await db.exec(MIGRAZIONE);
  for (const f of await copie("receive_from_oda_via_scans")) {
    await db.query(`select ${f}($1,$2,$3,null,null)`, [id(10), deposito, JSON.stringify({ riga: id(20) })]);
    await db.query(`select ${f}($1,$2,'{}',null,null)`, [id(10), deposito]);
  }
  expect(await carichi()).toEqual([commessa, null, commessa, null].map((c) => ({ tipo: "carico", commessa: c, riga: null as string | null })));
});

it("ricezione senza DDT: resta la commessa e sparisce la riga, che nascondeva il carico ai conti", async () => {
  const [prima] = await copie("oda_registra_arrivo");
  await db.query(`select ${prima}($1,'[]',null,null,$2,null,null,null)`, [id(10), deposito]);
  expect((await carichi()).at(-1)).toEqual({ tipo: "carico", commessa, riga: id(40) });
  await db.exec(MIGRAZIONE);
  for (const f of await copie("oda_registra_arrivo")) {
    await db.query(`select ${f}($1,'[]',null,null,$2,null,null,null)`, [id(10), deposito]);
    expect((await carichi()).at(-1)).toEqual({ tipo: "carico", commessa, riga: null });
  }
});

const costi = async () => (await db.query<{ costo: number | null }>("select unit_cost::float8 costo from public.warehouse_movements order by n")).rows.map((x) => x.costo);

it("bolla senza prezzo: il carico vale il netto dell'ordine; se la bolla lo dice, vale la bolla", async () => {
  await db.exec(MIGRAZIONE);
  for (const f of await copie("ddt_conferma_consegna")) {
    await db.query(`select ${f}($1,$2,'{}')`, [id(90), id(20)]); // 72 € per 4 mq, sconto compreso
    await db.query(`select ${f}($1,$2,'{"prezzo":25}')`, [id(90), id(20)]);
    await db.query(`select ${f}($1,$2,'{"prezzo":0}')`, [id(90), id(20)]); // omaggio scritto sulla bolla
  }
  expect(await costi()).toEqual([18, 25, 0, 18, 25, 0]);
});

it("il prezzo dell'ordine non si inventa: da definire, a zero, fuori ordine o reso restano senza", async () => {
  await db.exec(MIGRAZIONE);
  const [f] = await copie("ddt_conferma_consegna");
  await db.query(`select ${f}($1,$2,'{"tipo":"reso"}')`, [id(90), id(20)]);
  await db.query(`select ${f}($1,$2,'{}')`, [id(90), id(99)]);
  await db.exec(`update public.purchase_order_items set price_pending=true where id='${id(20)}'; update public.purchase_order_items set line_total=0 where id='${id(21)}'; update public.purchase_order_items set quantity=0 where id='${id(22)}';`);
  for (const riga of [id(20), id(21), id(22)]) await db.query(`select ${f}($1,$2,'{}')`, [id(90), riga]);
  expect(await costi()).toEqual([null, null, null, null, null]);
});

it("ricezione senza DDT: il prezzo che si leggeva dalla riga di commessa ora viene dall'ordine", async () => {
  await db.exec(MIGRAZIONE);
  const arriva = (f: string) => db.query(`select ${f}($1,$2,null,null,$3,null,null,null)`, [id(10), JSON.stringify([{ item_id: id(20) }]), deposito]);
  const strade = await copie("oda_registra_arrivo");
  for (const f of strade) await arriva(f);
  expect(await costi()).toEqual([18, 18]);
  // Scatole sull'ordine e metri quadri in magazzino: 72 € diviso 4 scatole non è un prezzo al metro.
  await db.exec(`update public.purchase_order_items set unit_of_measure='scatola' where id='${id(20)}'`);
  await arriva(strade[0]);
  await db.exec(`update public.purchase_order_items set unit_of_measure='mq', price_pending=true where id='${id(20)}'`);
  await arriva(strade[0]);
  expect(await costi()).toEqual([18, 18, null, null]);
});

it("su un database ripristinato trova le copie dal nome scritto nella funzione pubblica", async () => {
  const strade: Record<string, string[]> = {};
  for (const [nome, { argomenti, ritorno }] of Object.entries(CORPI)) {
    strade[nome] = await copie(nome);
    // Il ripristino ricrea la funzione pubblica con un altro numero; le copie private tengono il loro.
    await db.exec(`drop function public.${nome}(${argomenti});
 create function public.${nome}(${argomenti}) returns ${ritorno} language plpgsql as $f$ begin if false then perform '${strade[nome][0]}'; end if; return null; end $f$;`);
    expect((await copie(nome))[0]).not.toBe(strade[nome][0]);
  }
  await db.exec(MIGRAZIONE);
  await db.query(`select ${strade.ddt_conferma_consegna[0]}($1,$2,'{}')`, [id(90), id(20)]);
  await db.query(`select ${strade.oda_registra_arrivo[1]}($1,'[]',null,null,$2,null,null,null)`, [id(10), deposito]);
  expect(await carichi()).toEqual(Array(2).fill({ tipo: "carico", commessa, riga: null }));
});

it("il registro da cui il controllo commerciale ricostruirebbe la funzione prende il corpo corretto", async () => {
  // In produzione quel testo può essere più vecchio delle copie vive: qui lo è apposta.
  await db.exec("create table private.commercial_rpc_versions(signature text primary key, original_definition text)");
  const testata = (nome: string) => `CREATE OR REPLACE FUNCTION public.${nome}(…)\n LANGUAGE plpgsql\nAS $function$`;
  for (const [nome, { argomenti }] of Object.entries(CORPI)) {
    await db.query("insert into private.commercial_rpc_versions values($1,$2)", [`${nome}(${argomenti})`, `${testata(nome)}testo di mesi fa$function$\n`]);
  }
  await db.query("insert into private.commercial_rpc_versions values('altra(uuid)','AS $function$non si tocca$function$')");
  const registro = async () =>
    (await db.query<{ s: string; d: string }>("select signature s, original_definition d from private.commercial_rpc_versions order by 1")).rows;
  await db.exec(MIGRAZIONE);
  const dopo = await registro();
  for (const [nome, { argomenti }] of Object.entries(CORPI)) {
    const [ufficiale] = await copie(nome);
    const corpo = (await db.query<{ c: string }>("select prosrc c from pg_proc where proname = $1", [ufficiale.split(".")[1]])).rows[0].c;
    expect(dopo.find((r) => r.s === `${nome}(${argomenti})`)?.d).toBe(`${testata(nome)}${corpo}$function$\n`);
  }
  expect(dopo.find((r) => r.s === "altra(uuid)")?.d).toBe("AS $function$non si tocca$function$");
  await db.exec(MIGRAZIONE);
  expect(await registro()).toEqual(dopo);
});

it("si può ripetere, non tocca permessi e proprietario, e si ferma se il codice non è quello atteso", async () => {
  const contratti = async () =>
    (await db.query("select proname, proacl::text, prosecdef, proconfig::text, proowner::int from pg_proc where proname ~ '^commercial_' order by 1")).rows;
  const impronta = async () =>
    (await db.query("select md5(string_agg(prosrc, '' order by proname)) m from pg_proc where proname ~ '^commercial_'")).rows;
  const prima = await contratti();
  await db.exec(MIGRAZIONE);
  const corpi = await impronta();
  await db.exec(MIGRAZIONE);
  expect(await impronta()).toEqual(corpi);
  expect(await contratti()).toEqual(prima);

  const [f] = await copie("oda_registra_arrivo");
  await db.exec(`create or replace function ${f}(${CORPI.oda_registra_arrivo.argomenti}) returns integer language plpgsql as $f$ begin return 0; end $f$;`);
  await expect(db.exec(MIGRAZIONE)).rejects.toThrow(/non riconosciuto/);
});
