// @vitest-environment node
import { afterAll, beforeAll, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";

const u = (n: number) => `00000000-0000-4000-a000-${String(n).padStart(12, "0")}`;
const leggi = (file: string) => {
  for (const cartella of ["migrations-pending", "migrations"]) {
    try { return readFileSync(`supabase/${cartella}/${file}`, "utf8"); } catch { /* spostata */ }
  }
  throw new Error(`${file} non trovata`);
};
const AZIENDA = u(9), ALTRA = u(10), UTENTE = u(7), ROSSI = u(21), BIANCHI = u(22);
const MACRO = u(50), MACRO_B = u(51), CANTIERE = u(52), CONTRATTO = u(60), SOLO_POMPA = u(61);
const cose = Array.from({ length: 10 }, (_, i) => u(100 + i));
const POMPA = u(120);
let db: PGlite;
const righe = async <T,>(q: string) => (await db.query<T>(q)).rows;
const uno = async <T,>(q: string) => (await righe<{ e: T }>(`select ${q} e`))[0].e;
const giorno = (c: string) => `to_char(${c},'YYYY-MM-DD')`;
const daFatturare = (oggi: string, macro: string | null = null) =>
  righe<{ dal: string; al: string; importo: number }>(`select ${giorno("dal")} dal, ${giorno("al")} al, importo::float importo from manutenzione_canoni_da_fatturare('${AZIENDA}', ${macro ? `'${macro}'` : "null"}, '${oggi}')`);
const fattura = async (dal: string, al: string, contratto = CONTRATTO) =>
  (await uno<{ id: string }>(`manutenzione_crea_fattura_canone('${contratto}','${dal}','${al}','{"tipo":"fattura","righe":[{}]}'::jsonb)`)).id;
const copertura = (id: string, g = "2026-06-10") => uno<{ comprese: number | null; usate: number; compreso: boolean; tutta: boolean } | null>(`manutenzione_copertura('${id}','${g}')`);
const conto = (dal = "2026-01-01", al = "2026-12-31") => uno<Record<string, number> | null>(`manutenzione_conto('${MACRO}','${dal}','${al}')`);

beforeAll(async () => {
  const prepara = leggi("20291231190000_manutenzioni_riparazioni.sql");
  const da = prepara.indexOf("create or replace function private.manutenzione_prepara_visite(");
  db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create role service_role; create schema private; create schema auth;
    create function auth.uid() returns uuid language sql stable as $f$ select nullif(current_setting('test.uid', true), '')::uuid $f$;
    create function get_my_company_id() returns uuid language sql stable as $f$ select nullif(current_setting('test.azienda', true), '')::uuid $f$;
    create function has_permission(uuid, p text) returns boolean language sql stable as $f$ select p = any(string_to_array(current_setting('test.permessi', true), ',')) $f$;
    create function has_permission_for_company(a uuid, p text, uuid) returns boolean language sql stable as $f$ select has_permission(a, p) $f$;
    create function puo_gestire_documento_fiscale(uuid, text) returns boolean language sql as $f$ select true $f$;
    create function utente_sola_lettura(uuid) returns boolean language sql as $f$ select coalesce(current_setting('test.sola', true), '') = 'si' $f$;
    create function utente_bloccato() returns boolean language sql as $f$ select false $f$;
    create function utente_e_cliente_esterno() returns boolean language sql as $f$ select false $f$;
    create function e_solo_campo() returns boolean language sql as $f$ select false $f$;
    create function private.commercial_rpc_restricted(uuid, uuid[]) returns boolean language sql as $f$ select false $f$;
    create table companies(id uuid primary key);
    create table profiles(id uuid primary key, business_name text, first_name text, last_name text);
    create table orders(id uuid primary key, company_id uuid, customer_id uuid, workflow_kind text default 'commessa', commessa_generale_id uuid, di_manutenzione boolean default false, deleted_at timestamptz);
    create table commesse_generali(order_id uuid primary key, modello text);
    create table impianti_cliente(id uuid primary key, company_id uuid, customer_id uuid, order_id uuid, commessa_manutenzione_id uuid, attivo boolean default true);
    create table contratti_manutenzione(id uuid primary key default gen_random_uuid(), company_id uuid not null, impianto_id uuid not null references impianti_cliente(id), customer_id uuid not null, nome_contratto text not null,
      tipo_fatturazione text default 'annuale', importo_canone numeric not null default 0, data_inizio date not null, data_scadenza date, rinnovo_automatico boolean default false, stato text default 'attivo', note text);
    create table documenti_fiscali(id uuid primary key default gen_random_uuid(), company_id uuid, stato text default 'bozza', imponibile_totale numeric default 0, data_emissione date, deleted_at timestamptz);
    create table company_costs(order_id uuid, ticket_id uuid, amount numeric, documento_data date, due_date date, annullato_il timestamptz, created_at timestamptz default now());
    create table tickets(id uuid primary key default gen_random_uuid(), company_id uuid, impianto_id uuid, piano_visita_id uuid, a_pagamento boolean not null default false, motivo_gratuito text, status text default 'aperto', serve_entro date, customer_id uuid, subject text, tipo text, priority text, assigned_to uuid,
      data_intervento_prevista timestamptz, data_intervento_effettiva timestamptz, documento_fiscale_id uuid, importo_finale numeric, importo_preventivato numeric, pagato boolean default false, data_pagamento date, created_at timestamptz default '2026-06-01');
    create table piani_manutenzione(id uuid primary key, company_id uuid, impianto_id uuid, contratto_id uuid, titolo text default 'Controllo', prossima_scadenza date, ultima_esecuzione date, tecnico_preferito uuid, prepara_intervento boolean default true, attivo boolean default true, giorni_anticipo int default 14);
    create table staff_permissions(company_id uuid, user_id uuid);
    create table automation_trigger_events(entity_type text, entity_id text, trigger_event text);
    create table internal_automation_queue(entity_type text, entity_id uuid);
    create table internal_automation_enrollments(entity_type text, entity_id uuid);
    create function documento_crea(p uuid, jsonb) returns jsonb language plpgsql as $f$ declare v uuid; begin insert into public.documenti_fiscali(company_id) values(p) returning id into v; return jsonb_build_object('id', v); end $f$;
    ${prepara.slice(da, prepara.indexOf("end $$;", da) + 7)}`);
  await db.exec(leggi("20290724103400_manutenzione_fatture_canone.sql"));
  const sql = leggi("20291231210000_manutenzioni_contratto_unico.sql");
  await db.exec(sql);
  await db.exec(sql); // idempotente
  await db.exec(`insert into companies values('${AZIENDA}'),('${ALTRA}');
    insert into profiles values('${ROSSI}', 'Residenza Aurora', null, null), ('${BIANCHI}', null, 'Anna', 'Bianchi');
    insert into orders(id,company_id,customer_id,workflow_kind,di_manutenzione) values('${MACRO}','${AZIENDA}','${ROSSI}','generale',true),('${MACRO_B}','${AZIENDA}','${BIANCHI}','generale',true),('${CANTIERE}','${AZIENDA}','${ROSSI}','generale',false);
    insert into commesse_generali values('${MACRO}','manutenzione'),('${MACRO_B}','manutenzione'),('${CANTIERE}','appalto');
    ${[...cose.map((c, i) => ({ c, s: u(200 + i), m: MACRO, k: ROSSI })), { c: POMPA, s: u(220), m: MACRO_B, k: BIANCHI }]
      .map(({ c, s, m, k }) => `insert into orders(id,company_id,customer_id,commessa_generale_id,di_manutenzione) values('${s}','${AZIENDA}','${k}','${m}',true); insert into impianti_cliente values('${c}','${AZIENDA}','${k}',null,'${s}',true);`).join("\n")}
    select set_config('test.uid','${UTENTE}',false), set_config('test.azienda','${AZIENDA}',false), set_config('test.permessi','can_view_billing,can_view_costs,can_edit_tickets',false);`);
}, 60000);
afterAll(() => db.close());

it("dieci cose sotto un contratto solo; mai due attivi, mai su un cantiere o sul cliente sbagliato", async () => {
  const metti = (id: string, macro: string | null, cliente = ROSSI) => db.exec(`insert into contratti_manutenzione(id,company_id,commessa_generale_id,customer_id,nome_contratto,tipo_fatturazione,importo_canone,data_inizio,data_scadenza,visite_comprese)
    values('${id}','${AZIENDA}',${macro ? `'${macro}'` : "null"},'${cliente}','Tutto compreso','semestrale',3000,'2026-01-01','2026-12-31',2)`);
  await expect(metti(u(70), null)).rejects.toThrow("Scegli la manutenzione o la commessa");
  await expect(metti(u(70), CANTIERE)).rejects.toThrow("non sono dello stesso cliente");
  await expect(metti(u(70), MACRO, BIANCHI)).rejects.toThrow("non sono dello stesso cliente");
  await metti(CONTRATTO, MACRO);
  await expect(metti(u(70), MACRO)).rejects.toThrow("contratti_manutenzione_uno_attivo_per_commessa");
  for (const c of cose) expect(await copertura(c)).toMatchObject({ tutta: true, comprese: 2, usate: 0, compreso: true });
  expect(await copertura(POMPA)).toBeNull();
  await db.exec(`insert into contratti_manutenzione(id,company_id,impianto_id,customer_id,nome_contratto,importo_canone,data_inizio) values('${SOLO_POMPA}','${AZIENDA}','${POMPA}','${BIANCHI}','Pompa',120,'2026-03-31')`);
  expect(await copertura(POMPA)).toMatchObject({ tutta: false, comprese: null, compreso: true });
});

it("la visita programmata nasce compresa finché ce n'è; un'altra azienda non vede niente", async () => {
  const visita = async (extra = "", valori = "") => (await righe<{ m: string | null }>(`insert into tickets(company_id,impianto_id,piano_visita_id,data_intervento_prevista${extra}) values('${AZIENDA}','${cose[0]}','${u(300)}','2026-06-10'${valori}) returning motivo_gratuito m`))[0].m;
  expect(await visita()).toBe("contratto_manutenzione");
  expect(await visita(",a_pagamento", ",true")).toBeNull();
  expect(await visita(",motivo_gratuito", ",'cortesia'")).toBe("cortesia");
  expect(await visita()).toBe("contratto_manutenzione");
  expect(await copertura(cose[5])).toMatchObject({ usate: 2, compreso: false });
  expect(await visita()).toBeNull(); // finite: decide una persona
  await db.exec(`select set_config('test.azienda','${ALTRA}',false)`);
  expect(await copertura(cose[0])).toBeNull();
  await db.exec(`select set_config('test.azienda','${AZIENDA}',false)`);
});

it("i canoni di un anno: ogni periodo una volta sola, anche ripetendo o cestinando la bozza", async () => {
  expect(await daFatturare("2026-08-01", MACRO)).toEqual([{ dal: "2026-01-01", al: "2026-06-30", importo: 3000 }, { dal: "2026-07-01", al: "2026-12-31", importo: 3000 }]);
  expect(await daFatturare("2026-08-01")).toHaveLength(3); // anche quello di una cosa sola, dal 31 marzo
  expect(await daFatturare("2025-12-31")).toEqual([]);
  const prima = await fattura("2026-01-01", "2026-06-30");
  expect(await fattura("2026-01-01", "2026-06-30")).toBe(prima);
  expect(await daFatturare("2026-08-01", MACRO)).toEqual([{ dal: "2026-07-01", al: "2026-12-31", importo: 3000 }]);
  // Bozza nel cestino: il periodo torna. Una fattura emessa no, nemmeno se sparisce.
  // Cestinandola l'app la segna anche «annullata».
  await db.exec(`update documenti_fiscali set deleted_at=now(), stato='annullata' where id='${prima}'`);
  expect(await daFatturare("2026-08-01", MACRO)).toHaveLength(2);
  const seconda = await fattura("2026-01-01", "2026-06-30");
  expect(seconda).not.toBe(prima);
  await db.exec(`update documenti_fiscali set stato='emessa', imponibile_totale=3000, data_emissione='2026-01-05' where id='${seconda}'`);
  await db.exec(`update contratti_manutenzione set canoni_fatturati_fino='2027-03-30' where id='${SOLO_POMPA}'`);
  expect(await daFatturare("2026-08-01")).toEqual([{ dal: "2026-07-01", al: "2026-12-31", importo: 3000 }]);
  await db.exec("select set_config('test.permessi','can_edit_tickets',false)");
  expect(await daFatturare("2026-08-01")).toEqual([]);
  await db.exec("select set_config('test.permessi','can_view_billing,can_view_costs,can_edit_tickets',false)");
});

it("il rinnovo tiene lo storico, non si raddoppia e non cambia i canoni di prima", async () => {
  expect(await daFatturare("2027-02-01", MACRO)).toHaveLength(1); // scaduto: niente canoni nuovi
  await expect(fattura("2027-01-01", "2027-06-30")).rejects.toThrow("rinnovalo prima di fatturare");
  const rinnova = (attuale: string, nuova: string, canone: number) => db.query(`select manutenzione_rinnova_contratto('${CONTRATTO}','${attuale}','${nuova}',${canone})`);
  await expect(rinnova("2026-12-31", "2026-12-31", 3200)).rejects.toThrow("deve venire dopo");
  await db.exec("select set_config('test.sola','si',false)");
  await expect(rinnova("2026-12-31", "2027-12-31", 3200)).rejects.toThrow("Non hai il permesso");
  await db.exec("select set_config('test.sola','no',false)");
  await rinnova("2026-12-31", "2027-12-31", 3200);
  await expect(rinnova("2026-12-31", "2028-12-31", 3200)).rejects.toThrow("già stato cambiato");
  expect(await daFatturare("2027-02-01", MACRO)).toEqual([{ dal: "2026-07-01", al: "2026-12-31", importo: 3000 }, { dal: "2027-01-01", al: "2027-06-30", importo: 3200 }]);
  expect(await righe(`select ${giorno("scadenza_prima")} p, ${giorno("scadenza_dopo")} d, canone_prima::float a, canone_dopo::float b, created_by c from manutenzione_rinnovi`))
    .toEqual([{ p: "2026-12-31", d: "2027-12-31", a: 3000, b: 3200, c: UTENTE }]);
});

it("il margine è quello fatto a mano: ogni euro una volta", async () => {
  await fattura("2026-07-01", "2026-12-31"); // bozza, senza data: non è ancora fatturata
  await db.exec(`insert into documenti_fiscali(id,company_id,stato,imponibile_totale,data_emissione) values('${u(400)}','${AZIENDA}','emessa',250,'2026-05-02');
    insert into tickets(company_id,impianto_id,a_pagamento,documento_fiscale_id,importo_finale,pagato,data_pagamento) values
      ('${AZIENDA}','${cose[1]}',true,'${u(400)}',250,true,'2026-05-10'),('${AZIENDA}','${cose[2]}',true,'${u(400)}',250,false,null),
      ('${AZIENDA}','${cose[3]}',true,null,80,true,'2026-06-01'),('${AZIENDA}','${cose[4]}',true,null,999,false,null),('${AZIENDA}','${POMPA}',true,null,70,true,'2026-06-01');
    insert into company_costs(order_id,amount,due_date,annullato_il) values('${u(200)}',400,'2026-02-01',null),('${u(201)}',150,'2026-02-01',null),('${u(201)}',500,'2025-02-01',null),('${u(202)}',90,'2026-02-01',now()),('${u(220)}',33,'2026-02-01',null)`);
  expect(await conto()).toMatchObject({ canoni: 3000, extra: 330, costi: 550 });
  await db.exec("select set_config('test.permessi','can_view_billing',false)");
  expect(await conto()).toBeNull();
  await db.exec("select set_config('test.permessi','can_view_billing,can_view_costs,can_edit_tickets',false)");
});

it("la commessa col contratto vivo non finisce nel cestino; chiuso il contratto sì, e le visite si fermano", async () => {
  const cestina = `update orders set deleted_at=now() where id='${MACRO}'`;
  await expect(db.exec(cestina)).rejects.toThrow("Il contratto «Tutto compreso» vale per tutta la commessa");
  await db.exec(`update contratti_manutenzione set stato='terminato' where id='${CONTRATTO}'`);
  expect(await daFatturare("2027-02-01", MACRO)).toEqual([]);
  expect(await copertura(cose[0])).toBeNull();
  await db.exec(`${cestina}; delete from orders where id='${MACRO}'`);
  expect(await righe(`select commessa_generale_id c from contratti_manutenzione where id='${CONTRATTO}'`)).toEqual([{ c: null }]);
  expect((await righe<{ d: string }>("select prosrc d from pg_proc where proname='manutenzione_prepara_visite'"))[0].d).toContain("k.commessa_generale_id = s.commessa_generale_id");
});

it("cambiare ogni quanto si fattura non perde periodi e non li fattura due volte", async () => {
  const C = u(62), righeC = async (oggi: string) => (await righe<{ dal: string; al: string; c: string }>(`select ${giorno("dal")} dal, ${giorno("al")} al, contratto_id c from manutenzione_canoni_da_fatturare('${AZIENDA}', null, '${oggi}')`)).filter((r) => r.c === C).map((r) => `${r.dal} ${r.al}`);
  await db.exec(`insert into contratti_manutenzione(id,company_id,impianto_id,customer_id,nome_contratto,tipo_fatturazione,importo_canone,data_inizio) values('${C}','${AZIENDA}','${POMPA}','${BIANCHI}','Mensile','mensile',10,'2026-01-01')`);
  await fattura("2026-01-01", "2026-01-31", C);
  const febbraio = await fattura("2026-02-01", "2026-02-28", C);
  expect(await righeC("2026-03-10")).toEqual(["2026-03-01 2026-03-31"]);
  await db.exec(`update contratti_manutenzione set tipo_fatturazione='annuale' where id='${C}'`);
  expect(await righeC("2027-03-10")).toEqual(["2026-03-01 2027-02-28", "2027-03-01 2028-02-29"]);
  // Buttata la bozza di febbraio, si riparte da lì.
  await db.exec(`update documenti_fiscali set deleted_at=now(), stato='annullata' where id='${febbraio}'`);
  expect(await righeC("2026-03-10")).toEqual(["2026-02-01 2027-01-31"]);
  // «Già fatturato» un anno e poi si passa al mese: quell'anno non torna.
  await db.exec(`update contratti_manutenzione set canoni_fatturati_fino='2027-01-31', tipo_fatturazione='mensile' where id='${C}'`);
  expect(await righeC("2027-02-10")).toEqual(["2027-02-01 2027-02-28"]);
  // Un periodo saltato resta da fatturare anche se quello dopo è già fatto.
  await db.exec(`update contratti_manutenzione set canoni_fatturati_fino=null where id='${C}'`);
  await fattura("2026-03-01", "2026-03-31", C);
  expect(await righeC("2026-04-10")).toEqual(["2026-02-01 2026-02-28", "2026-04-01 2026-04-30"]);
  await db.exec(`update contratti_manutenzione set stato='terminato' where id='${C}'`);
});

it("le visite si preparano se un contratto attivo copre la cosa, il suo o quello della commessa", async () => {
  const M2 = u(53), COSA = u(121), PIANO = u(310), COMUNE = u(63), SUO = u(64);
  await db.exec(`insert into orders(id,company_id,customer_id,workflow_kind,di_manutenzione) values('${M2}','${AZIENDA}','${BIANCHI}','generale',true); insert into commesse_generali values('${M2}','manutenzione');
    insert into orders(id,company_id,customer_id,commessa_generale_id,di_manutenzione) values('${u(221)}','${AZIENDA}','${BIANCHI}','${M2}',true); insert into impianti_cliente values('${COSA}','${AZIENDA}','${BIANCHI}',null,'${u(221)}',true);
    insert into contratti_manutenzione(id,company_id,impianto_id,customer_id,nome_contratto,data_inizio) values('${SUO}','${AZIENDA}','${COSA}','${BIANCHI}','Suo','2026-01-01');
    insert into contratti_manutenzione(id,company_id,impianto_id,commessa_generale_id,customer_id,nome_contratto,data_inizio,visite_comprese) values('${COMUNE}','${AZIENDA}','${COSA}','${M2}','${BIANCHI}','Comune','2026-02-01',1);
    insert into piani_manutenzione(id,company_id,impianto_id,contratto_id,prossima_scadenza) values('${PIANO}','${AZIENDA}','${COSA}','${SUO}','2027-02-03')`);
  expect(await righe(`select impianto_id i from contratti_manutenzione where id='${COMUNE}'`)).toEqual([{ i: null }]);
  const prepara = async (suo: string, comune: string, piano: string | null = SUO) => {
    await db.exec(`delete from tickets where piano_visita_id='${PIANO}'; update contratti_manutenzione set stato='${suo}' where id='${SUO}'; update contratti_manutenzione set stato='${comune}' where id='${COMUNE}'; update piani_manutenzione set contratto_id=${piano ? `'${piano}'` : "null"}`);
    return uno<number>("private.manutenzione_prepara_visite('2027-01-25')");
  };
  expect(await prepara("terminato", "attivo")).toBe(1); // il vecchio contratto suo non blocca quello comune
  // Preparata il 25 gennaio per il 3 febbraio: conta nell'anno di contratto della visita.
  expect(await copertura(COSA, "2027-02-10")).toMatchObject({ usate: 1, compreso: false });
  expect(await copertura(COSA, "2027-01-25")).toMatchObject({ usate: 0, compreso: true });
  expect(await prepara("attivo", "sospeso")).toBe(1); // né il contrario
  expect(await prepara("terminato", "sospeso")).toBe(0);
  expect(await prepara("terminato", "terminato", null)).toBe(0);
  await db.exec(`delete from contratti_manutenzione where id in ('${SUO}','${COMUNE}')`);
  await db.exec(`delete from tickets where piano_visita_id='${PIANO}'`);
  expect(await uno<number>("private.manutenzione_prepara_visite('2027-01-25')")).toBe(1); // senza contratti, come prima
});

it("fuori dall'azienda non si chiama niente", async () => {
  const r = await righe<{ f: string }>(`select p.proname f from pg_proc p join pg_namespace n on n.oid=p.pronamespace where p.proname in ('manutenzione_copertura','manutenzione_canoni_da_fatturare','manutenzione_rinnova_contratto','manutenzione_conto','manutenzione_libera_canone','manutenzione_coperte') and has_function_privilege('anon', p.oid, 'execute')`);
  expect(r).toEqual([]);
  expect(await uno<boolean>("has_table_privilege('authenticated','manutenzione_rinnovi','insert')")).toBe(false);
});
