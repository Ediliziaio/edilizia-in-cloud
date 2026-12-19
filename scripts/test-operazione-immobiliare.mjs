// Collaudo ripetibile, solo su un PostgreSQL effimero senza rete. Nessuna credenziale reale.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { setTimeout as pausa } from "node:timers/promises";

const leggi = file => readFileSync(new URL("../supabase/migrations/" + file + ".sql", import.meta.url), "utf8");
const base = leggi("20281031120000_generale_unita_vendite");
const storico = leggi("20290313155500_commesse_storico_dipendenze");
const correzione = leggi("20291214020000_unita_prezzo_varianti_approvate");
function porzione(sql, da, a) {
  const inizio = sql.indexOf(da);
  const fine = sql.indexOf(a, inizio + da.length);
  assert(inizio >= 0 && fine > inizio, da);
  return sql.slice(inizio, fine);
}
const docker = (args, input) => execFileSync("docker", args, { input, encoding: "utf8", stdio: "pipe", timeout: 30000 }).trim();
const id = docker(["run", "--pull=never", "--rm", "-d", "--network", "none", "--user", "postgres",
  "--tmpfs", "/tmp:rw,mode=1777", "--entrypoint", "sh", "public.ecr.aws/supabase/postgres:17.6.1.084", "-c",
  'initdb -D /tmp/qadb --auth-local=trust --auth-host=reject --username=qa --no-locale --encoding=UTF8 >/tmp/init && exec postgres -D /tmp/qadb -k /tmp -h ""']);
const sql = input => docker(["exec", "-i", id, "psql", "-XAtq", "-h", "/tmp", "-U", "qa", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-v", "VERBOSITY=verbose"], input);
const nega = (input, codice) => assert.throws(() => sql(input), e => e.stderr.includes(codice));
const uuid = n => "00000000-0000-0000-0000-" + String(n).padStart(12, "0");
const azienda = uuid(1), altra = uuid(2), cliente = uuid(3), ordine = uuid(4), generale = uuid(5);
const stato = (nome, dati = {}) => "select generale_unita_stato('" + ordine + "','" + nome + "','" + JSON.stringify(dati) + "');";
try {
  for (let i = 0; i < 80; i++) {
    try { if (sql("select 1") === "1") break; } catch { await pausa(250); }
  }
  // Anagrafiche minime e autorizzazioni simulate. Le funzioni di vendita e i trigger sono quelli delle migrazioni.
  sql(`
    create schema private;
    create schema auth;
    create role anon;
    create role authenticated;
    create table companies(id uuid primary key);
    create table profiles(id uuid primary key, company_id uuid, deleted_at timestamptz, first_name text, last_name text, business_name text);
    create table orders(id uuid primary key, company_id uuid, commessa_generale_id uuid, order_code text, description text, total_amount numeric,
      deleted_at timestamptz, updated_at timestamptz, customer_id uuid, client_name text, vat_rate numeric default 10);
    create table commesse_generali(order_id uuid, modello text);
    create table ordini_variazione(order_id uuid, company_id uuid, impatto_economico numeric, status text check(status in ('bozza','approvato','rifiutato','annullato','in_attesa')));
    create table prima_nota_entries(id uuid primary key default gen_random_uuid(),company_id uuid,direction text,category text,description text,
      amount numeric,entry_date date,payment_method text,order_id uuid,is_auto boolean,auto_source text,created_by uuid,unita_movimento_id uuid unique,
      payment_request_id uuid,payment_payload jsonb,reference_number text,reversal_of uuid);
    create function auth.uid() returns uuid language sql as $$select '${uuid(9)}'::uuid$$;
    create function get_order_company_id(uuid) returns uuid language sql as $$select company_id from public.orders where id=$1$$;
    create function user_can_access_company(uuid) returns boolean language sql as $$select $1='${azienda}'::uuid$$;
    create function has_permission_for_company(uuid,text,uuid) returns boolean language sql as $$select public.user_can_access_company($3)$$;
    create function utente_bloccato() returns boolean language sql as $$select false$$;
    create function puo_incassare_fatture(uuid) returns boolean language sql as $$select public.user_can_access_company($1)$$;
    create function azienda_ancora_esiste(uuid) returns boolean language sql as $$select true$$;
    insert into companies values ('${azienda}'), ('${altra}');
    insert into profiles(id,company_id,first_name) values ('${cliente}','${azienda}','Cliente QA'), ('${uuid(8)}','${altra}','Altro QA');
    insert into commesse_generali values ('${generale}','sviluppo');
    insert into orders(id,company_id,commessa_generale_id,order_code,total_amount) values ('${ordine}','${azienda}','${generale}','A1',300000);
  `);
  for (const nome of ["unita_immobiliari", "unita_movimenti"])
    sql(porzione(base, "create table if not exists public." + nome + " (", ");") + ");");
  sql(`alter table unita_movimenti add column stornato_at timestamptz, add column stornato_da uuid, add column storno_prima_nota_id uuid,
    add column importo_cassa numeric, add column prima_nota_id uuid, add column richiesta_id uuid, add column richiesta_payload jsonb,
    add unique(company_id, richiesta_id);`);
  sql(porzione(base, "create or replace function public.generale_unita_numero", "create or replace function public.generale_unita_sigla_libera"));
  sql(porzione(base, "create or replace function public.generale_unita_allinea", "create or replace function public.generale_unita_nuova_commessa"));
  sql(porzione(storico, "create or replace function public.generale_unita_puo_incassare", "create or replace function public.generale_unita_movimento_aggiungi"));
  sql(porzione(storico, "CREATE OR REPLACE FUNCTION public.generale_unita_stato", "CREATE OR REPLACE FUNCTION public.generale_unita_dividi"));
  sql(leggi("20290901640000_unita_prezzo_copre_pagamenti"));
  nega(stato("prenotata", { acquirente_id: uuid(8) }), "P0002");
  const prenota = stato("prenotata", { acquirente_id: cliente, data: "2025-01-01", caparra: 20000, richiesta_id: uuid(11) });
  sql(prenota);
  sql(prenota);
  assert.equal(sql("select count(*) from unita_movimenti"), "1");
  nega(stato("libera"), "22023");
  sql(stato("compromesso", { prezzo: 280000, data: "2025-02-01", rogito_previsto: "2025-04-01" }));
  const acconto = `select generale_unita_incasso_registra('${ordine}','${uuid(12)}','acconto',50000,55000,'2025-03-01');`;
  assert.equal(sql(acconto), sql(acconto));
  sql(`insert into ordini_variazione values ('${ordine}','${azienda}',5000,'approvato'), ('${ordine}','${azienda}',2000,'bozza');`);
  const rogito = stato("rogitata", { prezzo: 280000, saldo: 215000, data: "2025-04-01", richiesta_id: uuid(13) });
  sql(rogito);
  sql(rogito);
  const cambia = prezzo => "update unita_immobiliari set prezzo_rogito=" + prezzo;
  nega(cambia(280001), "22023");
  sql(correzione);
  sql(correzione);
  sql(cambia(280001));
  sql(cambia(280000));
  nega(cambia(279999.99), "22023");
  nega(stato("libera"), "22023");
  assert.equal(sql("select stato_vendita from unita_immobiliari"), "rogitata");
  assert.equal(sql("select customer_id from orders"), cliente);
  assert.equal(sql("select count(*),sum(importo)::int,count(distinct prima_nota_id) from unita_movimenti"), "3|285000|3");
  assert.equal(sql("select count(*),sum(amount)::int from prima_nota_entries"), "3|313500");
  console.log("OK prenotazione, compromesso, rogito, retry, varianti, collegamenti in prima nota. Netto 285000, cassa 313500.");
  // Seconda operazione indipendente. Ogni sql() riapre una sessione PostgreSQL.
  const progetto = uuid(20), esterna = uuid(21);
  const piano = leggi("20281031110000_generale_piano_economico");
  const investitori = leggi("20281031140000_generale_investitori");
  sql(`
    alter table commesse_generali add column company_id uuid;
    insert into orders(id,company_id) values ('${progetto}','${azienda}'), ('${esterna}','${altra}');
    insert into commesse_generali values ('${progetto}','sviluppo','${azienda}'), ('${esterna}','sviluppo','${altra}');
    create function puo_modificare_commessa(uuid) returns boolean language sql security definer
      as $$select user_can_access_company(get_order_company_id($1))$$;
    grant usage on schema auth to authenticated;
    grant select on commesse_generali, orders to authenticated;
  `);
  sql(porzione(piano, "create table if not exists public.generale_piano_versioni", "create table if not exists public.generale_fotografie"));
  sql(porzione(piano, "create or replace function public.generale_piano_norm", "-- ── 5."));
  sql(porzione(storico, "CREATE OR REPLACE FUNCTION public.generale_piano_nuova_versione", "$function$;") + "$function$;");
  sql(porzione(piano, "create or replace function public.generale_piano_approva", "-- ── 9."));
  sql(porzione(investitori, "create table if not exists public.generale_fonti", "insert into storage.buckets"));
  sql(leggi("20281031140500_generale_fonti_debito"));
  const voci = Object.entries({terreno:200000, progettazione:40000, costruzione:260000, finanziari:12000, vendite:812000})
    .map(([categoria, importo]) => ({ categoria, importo, tipo: categoria === "vendite" ? "ricavo" : "costo" }));
  const crea = `select generale_piano_nuova_versione('${progetto}','${JSON.stringify(voci)}');`;
  const versione = sql(crea);
  assert.equal(sql(crea), versione);
  sql(`select generale_piano_approva('${versione}');`);
  nega(`update generale_piano_voci set importo=0 where versione_id='${versione}'`, "23514");
  assert.equal(sql(`select count(*),sum(case when tipo='ricavo' then importo else -importo end)::int from generale_piano_voci where versione_id='${versione}'`), "5|300000");
  const ruolo = "set role authenticated; ";
  sql(`insert into generale_fonti(id,generale_id,nome,tipo,impegno,tasso_pct,quota_utile_pct) values
    ('${uuid(30)}','${progetto}','Impresa','propri',100000,null,75),
    ('${uuid(31)}','${progetto}','Socio','capitale',100000,null,25),
    ('${uuid(32)}','${progetto}','Mutuo','banca',300000,4,null),
    ('${uuid(33)}','${esterna}','Altro','banca',50000,4,null);
    insert into generale_fonti_movimenti(fonte_id,tipo,data,importo) values ('${uuid(33)}','versamento','2025-01-01',50000);`);
  assert.equal(sql(ruolo + "select count(*) from generale_fonti"), "3");
  assert.equal(sql(ruolo + "select count(*) from generale_fonti_movimenti"), "0");
  nega(ruolo + `insert into generale_fonti_movimenti(fonte_id,tipo,data,importo) values ('${uuid(33)}','versamento','2025-01-01',50000)`, "P0002");
  const registra = (id, fonte, tipo, importo, data) =>
    ruolo + `insert into generale_fonti_movimenti(id,fonte_id,tipo,importo,data) values ('${uuid(id)}','${uuid(fonte)}','${tipo}',${importo},'${data}');`;
  const capitale = registra(40,30,"versamento",100000,"2025-01-01");
  sql(capitale);
  nega(capitale, "23505");
  nega(registra(41,31,"interessi",1000,"2025-01-01"),"22023");
  sql(registra(41,31,"versamento",100000,"2025-01-01") + registra(42,32,"versamento",300000,"2025-01-01"));
  console.log("OK piano approvato bloccato, RLS fonti e movimenti con identità simulate, retry versamento.");
  sql(`create table auth.users(id uuid primary key);
    create table suppliers(id uuid primary key);
    create table article_templates(id uuid primary key);
    create table order_items(id uuid primary key);
    insert into suppliers values ('${uuid(50)}');`);
  for (const file of [
    "20260309185924_8877cc25-da20-489d-8b00-e5b96cbef23a_part2",
    "20260309185937_8877cc25-da20-489d-8b00-e5b96cbef23a_part15",
    "20260405000000_ddt_ricezione", "20281029180000_ddt_righe_lettura_ai", "20260328100200_fatture_ricevute",
  ]) {
    const ddl = leggi(file);
    sql(porzione(ddl, ddl.match(/create table if not exists/i)[0], "\n);") + "\n);");
  }
  sql(porzione(leggi("20280112000000_fattura_ordine_link"), "alter table public.fatture_ricevute", ";") + ";");
  sql(porzione(leggi("20290110110000_bolla_righe_abbinate_ordine"), "alter table public.ddt_righe", ";") + ";");
  sql(`insert into purchase_orders(id, company_id, supplier_id, oda_number, order_id, subtotal,total,status)
      values ('${uuid(51)}','${azienda}','${uuid(50)}','ODA-QA-1','${progetto}',260000,260000,'ricevuto');
    insert into purchase_order_items(id, company_id,purchase_order_id,description,quantity,unit_price,quantity_received,vat_rate)
      values ('${uuid(52)}','${azienda}','${uuid(51)}','Lavori',10,26000,10,0);
    insert into prima_nota_entries(company_id,order_id,direction,amount,entry_date) values
      ('${azienda}','${progetto}','uscita',200000,'2025-01-01'),('${azienda}','${progetto}','uscita',40000,'2025-03-01');`);
  for (const i of [1,2]) {
    const data = i === 1 ? "2025-05-10" : "2025-07-10";
    sql(`begin;
      insert into ddt_ricezione(id,company_id,purchase_order_id,numero_ddt,data_ricezione,quantita_ricevuta)
        values ('${uuid(52+i)}','${azienda}','${uuid(51)}','DDT-${i}','${data}',5);
      insert into ddt_righe(company_id,ddt_ricezione_id,purchase_order_item_id,descrizione,quantita,prezzo_unitario,importo)
        values ('${azienda}','${uuid(52+i)}','${uuid(52)}','Lavori',5,26000,130000);
      insert into fatture_ricevute(company_id,cedente_ragione_sociale,purchase_order_id,numero_fattura,data_fattura,imponibile_totale,righe)
        values ('${azienda}','Fornitore QA','${uuid(51)}','QA-${i}','${data}',130000,
        '[{"purchase_order_item_id":"${uuid(52)}","quantita":5,"prezzo_unitario":26000,"prezzo_totale":130000}]');
      insert into prima_nota_entries(company_id,order_id,direction,amount,entry_date,reference_number)
        select company_id,'${progetto}','uscita',imponibile_totale,data_fattura,numero_fattura from fatture_ricevute where numero_fattura='QA-${i}';
      commit;`);
    assert.equal(sql(`select (p.subtotal-sum(f.imponibile_totale))::int from purchase_orders p
      join fatture_ricevute f on f.purchase_order_id=p.id where p.order_id='${progetto}' group by p.id`), i===1 ? "130000" : "0");
  }
  assert.equal(sql(`select sum(d.quantita)::int,sum(d.importo)::int from ddt_righe d
    join purchase_order_items r on r.id=d.purchase_order_item_id where r.purchase_order_id='${uuid(51)}'`), "10|260000");
  for (const [i,prezzo] of [185000,192000,225000,210000].entries()) {
    const unita = uuid(60+i);
    sql(`insert into orders(id,company_id,commessa_generale_id,order_code,total_amount)
      values ('${unita}','${azienda}','${progetto}','${["A1","A2","A3","B1"][i]}',${prezzo});`);
    const caparra = [0,19200,0,189000][i];
    const cambiaStato = (nome,dati) => stato(nome,dati).replace(ordine,unita);
    sql(cambiaStato("prenotata",{acquirente_id:cliente,data:"2025-08-01",caparra,richiesta_id:uuid(70+i)}));
    sql(cambiaStato("compromesso",{prezzo,data:"2025-09-01",rogito_previsto:"2025-12-01"}));
    const chiudi = cambiaStato("rogitata",{prezzo,saldo:prezzo-caparra,data:"2025-12-01",richiesta_id:uuid(80+i)});
    sql(chiudi);
    sql(chiudi);
  }
  sql(registra(43,32,"interessi",12000,"2026-01-01")+registra(44,32,"rimborso",300000,"2026-01-01")
    +registra(45,30,"rimborso",100000,"2026-01-15")+registra(46,31,"rimborso",100000,"2026-01-15")
    +registra(47,30,"distribuzione",225000,"2026-01-31")+registra(48,31,"distribuzione",75000,"2026-01-31"));
  const vendite = sql(`select count(distinct o.id),count(distinct m.id),sum(m.importo)::int,sum(p.amount)::int
    from orders o join unita_immobiliari u on u.order_id=o.id and u.stato_vendita='rogitata'
    join unita_movimenti m on m.unita_id=u.id join prima_nota_entries p on p.id=m.prima_nota_id
    where o.commessa_generale_id='${progetto}'`);
  assert.equal(vendite,"4|6|812000|893200");
  const uscite = sql(`select sum(amount)::int from prima_nota_entries where order_id='${progetto}' and direction='uscita'`);
  assert.equal(uscite,"500000");
  const flussi = sql(ruolo + `select count(*),sum(case when tipo='versamento' then importo else -importo end)::int
    from generale_fonti_movimenti where generale_id='${progetto}'`);
  assert.equal(flussi,"9|-312000");
  assert.equal(Number(vendite.split("|")[2])-Number(uscite)+Number(flussi.split("|")[1]),0);
  console.log("OK 4 unità, 6 incassi, 2 DDT, 2 fatture, 9 movimenti finanziari. Saldo al netto IVA zero.");
} finally {
  docker(["stop", "-t", "3", id]);
}
