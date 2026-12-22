// Database usa e getta. La policy di visibilità delle commesse viene dal repository.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const sql = (name) =>
  readFileSync(
    new URL("../supabase/migrations/" + name + ".sql", import.meta.url),
    "utf8",
  );
const id = (n) => "10000000-0000-4000-8000-" + String(n).padStart(12, "0");
const A = id(10), B = id(20), actor = id(30), other = id(40);
const db = new PGlite();
const schema = [];
async function prepara(sql) {
  schema.push(sql);
  return db.exec(sql);
}
try {
  await prepara(`
 create role anon; create role authenticated; create schema auth;
 create type app_role as enum('super_admin','customer','company_staff','company_admin');
 create function auth.uid() returns uuid language sql as $$select '${actor}'::uuid$$;
 create function get_effective_company_id() returns uuid language sql as $$select '${A}'::uuid$$;
 create table profiles(id uuid,company_id uuid,deleted_at timestamptz,is_blocked boolean default false);
 insert into profiles(id,company_id,deleted_at) values('${actor}','${A}',null),('${other}','${A}',null),('${
    id(50)
  }','${B}',null);
 create table multi_company_access(user_id uuid,company_id uuid,status text,expires_at timestamptz,access_role text);
 create table user_roles(user_id uuid,role app_role);
 insert into user_roles values('${actor}','company_staff'),('${other}','customer'),('${
    id(50)
  }','customer');
 create function chiamante_anonimo() returns boolean language sql as $$select false$$;
 create function e_ruolo_piattaforma(uuid) returns boolean language sql as $$select false$$;
 create function get_user_company_id(uuid) returns uuid language sql as $$select company_id from public.profiles where id=$1$$;
 create function aziende_con_permesso(text) returns uuid[] language sql as $$select '{}'::uuid[]$$;
 create function utente_bloccato() returns boolean language sql as $$select false$$;
 create function e_amministratore_di(uuid) returns boolean language sql as $$select false$$;
 create function has_role(uuid,app_role) returns boolean language sql security definer as $$select exists(select from public.user_roles where user_id=$1 and role=$2)$$;
 create function e_solo_campo() returns boolean language sql as $$select false$$;
 create function order_has_item_in_my_warehouse(uuid) returns boolean language sql as $$select false$$;
 create function get_my_warehouse_ids() returns uuid[] language sql as $$select array['${
    id(1)
  }'::uuid]$$;
 create table staff_permissions(user_id uuid,company_id uuid,only_assigned boolean,only_my_warehouse boolean,can_view_orders boolean,can_view_order_amounts boolean,can_edit_orders boolean default false,sola_lettura boolean default false);
 insert into staff_permissions values('${actor}','${A}',true,false,true,false);
 create table orders(id uuid default gen_random_uuid(),company_id uuid,assigned_to uuid,destination_warehouse_id uuid,order_code text,description text,status text,total_amount numeric,percentuale_avanzamento numeric,work_start_date date,work_end_date date,deleted_at timestamptz,created_at timestamptz default now());
 insert into orders(company_id,assigned_to,destination_warehouse_id,order_code,description,total_amount,status)
 select '${A}',case when i<=2 then '${actor}' else '${other}' end::uuid,
 (case when i=7 then '${id(1)}' when i<=5 then '${id(2)}' else '${
    id(3)
  }' end)::uuid,
 'C-'||i,'Prova_'||i,1000,'attiva' from generate_series(1,10) i;
 insert into orders(company_id,assigned_to,order_code) values('${B}','${actor}','Non disponibile');
 grant usage on schema auth to authenticated;
 grant select on staff_permissions to authenticated;
 alter table orders enable row level security;
 create policy visibili on orders for select to authenticated using (company_id=get_effective_company_id());
 grant select(id,company_id,assigned_to,destination_warehouse_id,order_code,description,status,percentuale_avanzamento,work_start_date,work_end_date,deleted_at,created_at) on orders to authenticated;
 -- Vista ridotta: anche con la riga visibile il ruolo non può leggere total_amount dalla tabella.
 create function importi_demo(uuid) returns numeric language sql security definer set search_path='' as $$
 select total_amount from public.orders where id=$1 and company_id=public.get_effective_company_id()
 and exists(select from public.staff_permissions where company_id=public.get_effective_company_id() and user_id=auth.uid() and can_view_order_amounts) $$;
 create view orders_visibili with(security_invoker=true) as select id,company_id,assigned_to,destination_warehouse_id,order_code,description,status,percentuale_avanzamento,work_start_date,work_end_date,deleted_at,created_at,importi_demo(id) total_amount from orders;
 grant select on orders_visibili to authenticated;
 `);
  const permessi = sql("20281028020000_campo_permessi_staff_qualificati");
  await prepara(permessi.split("-- Contabilità riservata")[0]);
  const lettura = sql(
    "20280918130000_modifica_segue_visibilita_e_sola_lettura",
  );
  const inizio = lettura.indexOf(
    "create or replace function public.utente_sola_lettura",
  );
  await prepara(lettura.slice(inizio, lettura.indexOf("$$;", inizio) + 3));
  const guard = sql("20290314000003_uffici_commesse_crm_separati");
  await prepara(
    guard.slice(
      guard.indexOf("create or replace function public.can_see_order"),
      guard.indexOf("create or replace function public.ufficio_vede"),
    ),
  );
  await prepara(sql("20291225090002_mcp_commesse_visibili"));
  const search = async (query = null, company = A) => {
    await db.exec("set role authenticated");
    try {
      return (await db.query(
        "select mcp_commesse_visibili($1,$2,null,0,50) as elenco",
        [company, query],
      )).rows[0].elenco;
    } finally {
      await db.exec("reset role");
    }
  };
  assert.equal((await search()).length, 2);
  assert.ok((await search()).every((r) => !("total_amount" in r)));
  assert.deepEqual(await search("%"), []);
  await assert.rejects(search(null, B), /autorizzata/);
  await db.exec("update orders set assigned_to=null where order_code='C-2'");
  assert.equal((await search()).length, 1);
  await db.exec(
    "update orders set assigned_to=null; update staff_permissions set only_assigned=false,only_my_warehouse=true,can_view_order_amounts=true",
  );
  assert.deepEqual(
    (await search()).map((r) => [r.order_code, r.total_amount]),
    [["C-7", 1000]],
  );
  await db.exec("delete from user_roles where role='company_staff'");
  await assert.rejects(search(), /autorizzata/);
  await db.exec(
    `insert into user_roles values('${actor}','company_staff'); update staff_permissions set can_view_orders=false`,
  );
  await assert.rejects(search(), /autorizzata/);
  console.log(
    "OK T30 · 2/10 → 1/10, 1 magazzino su 3, importi, B e revoca permesso",
  );
  // T22. Schema ridotto, corpi delle tre RPC del gestionale caricati dai file SQL.
  function body(file, name) {
    const raw = sql(file);
    const start = raw.toLowerCase().indexOf(
      "create or replace function public." + name + "(",
    );
    const end = raw.indexOf("$function$;", start);
    assert.ok(start >= 0 && end > start, name);
    return raw.slice(start, end + 11);
  }
  const create = body(
    "20290313155500_commesse_storico_dipendenze",
    "create_order_atomic",
  );
  function columns(table) {
    const names = create.split("INSERT INTO public." + table + " (")[1].split(
      ")",
    )[0].split(",").map((x) => x.trim());
    return names.map((x) => {
      const type = /_id$|^assigned_to$|^created_by$/.test(x)
        ? "uuid"
        : /amount$|^quantity$|^unit_price$|^vat_rate$/.test(x)
        ? "numeric"
        : /date$/.test(x)
        ? "date"
        : /_paid$/.test(x)
        ? "boolean"
        : /^(position|giorni_preavviso)$/.test(x)
        ? "integer"
        : "text";
      return x + " " + type;
    });
  }
  await prepara(`
 create schema private;
 create table private.order_creation_requests(company_id uuid, request_id uuid,order_id uuid,actor_id uuid,payload jsonb,primary key(company_id,request_id));
 create function assert_permesso(text,text) returns void language sql as $$select$$;
 create function assert_company_access(uuid) returns void language sql as $$select$$;
 create function utente_e_cliente_esterno() returns boolean language sql as $$select false$$;
 create function check_staff_visibility(uuid,uuid) returns boolean language sql as $$select true$$;
 create function can_access_company_people(uuid) returns boolean language sql as $$select true$$;
 create table companies(id uuid,order_code_prefix text);
 update staff_permissions set can_view_orders=true,only_my_warehouse=false,only_assigned=false,can_edit_orders=true,can_view_order_amounts=true;
 create table order_statuses(id uuid,company_id uuid,name text,is_default boolean,position int,created_at timestamptz);
 insert into order_statuses values('${id(60)}','${A}','Avvio',true,1,now());
 create table order_status_history(order_id uuid,status_id uuid,changed_by uuid);
 alter table orders ${
    columns("orders").map((x) => "add column if not exists " + x).join(",")
  };
 create table order_items(id uuid default gen_random_uuid(), unita_misura text,${
    columns("order_items")
  });
 create table order_installments(${columns("order_installments")});
 create table order_work_phases(id uuid default gen_random_uuid(),company_id uuid,order_id uuid,name text check(name<>'Errore'),position int,importo_venduto numeric,start_date date,end_date date);
 create table order_work_subphases(phase_id uuid,position int);
 grant select(customer_id,created_by,vat_rate) on orders to authenticated;
 create or replace view orders_visibili with(security_invoker=true) as select id,company_id,assigned_to,destination_warehouse_id,order_code,description,status,percentuale_avanzamento,work_start_date,work_end_date,deleted_at,created_at,importi_demo(id) total_amount,customer_id,created_by,vat_rate from orders;
 create view order_installments_visibili as select * from order_installments where order_id in (select id from orders where company_id=get_effective_company_id());
 create view order_work_phases_visibili as select * from order_work_phases where company_id=get_effective_company_id();
 grant select on profiles,order_statuses,order_items,order_installments_visibili,order_work_phases_visibili to authenticated;
 ${
    sql("20271231000000_order_code_progressive").match(
      /CREATE UNIQUE INDEX[^;]+;/,
    )[0]
  }
 ${create}
 alter table orders add column quote_id uuid,add column quote_number text,add column client_name text,add column client_email text,add column client_phone text,add column client_company text,add column client_address text,add column indirizzo_lavori text,add column tipo_lavoro text,add column opportunity_id uuid;
 alter table order_work_phases add column notes text;
 create table quotes(id uuid primary key,company_id uuid,status text,version int,quote_number text,source text,deleted_at timestamptz,updated_at timestamptz,parent_quote_id uuid,subtotal numeric,discount_amount numeric,vat_amount numeric,total numeric,prezzo_manuale numeric,client_name text,client_email text,client_phone text,client_company text,client_address text,indirizzo_lavori text,tipo_lavoro text,opportunity_id uuid);
 create table quote_items(id uuid default gen_random_uuid(),quote_id uuid,is_optional boolean,quantity numeric,item_category text,item_type text,sort_order int,name text,description text,unit_of_measure text,line_total numeric,prezzo_acquisto numeric,tariffa_id uuid);
 create table order_work_phase_voci(company_id uuid, order_id uuid,phase_id uuid,position int,descrizione text,unita text,quantita numeric,costo_manodopera numeric,importo numeric,tariffa_id uuid,origine text,origine_id uuid,origine_codice text);
 insert into quotes(id,company_id,status,version,quote_number,subtotal,discount_amount,vat_amount,total) values('${
    id(80)
  }','${A}','bozza',4,'T07',5200,260,1086.80,6026.80);
 insert into quote_items(quote_id,quantity,item_category,name,line_total) values('${
    id(80)
  }',7,'posa','Posa',700);
 ${
    body(
      "20290418120000_commessa_da_computo_con_detrazioni",
      "crea_commessa_preventivo_atomic",
    )
  }
 ${
    body(
      "20290422150000_rapportini_modifica_e_fasi_idempotenti",
      "aggiungi_fasi_commessa",
    )
  }
 ${
    body(
      "20280927170000_numero_commessa_anche_dal_connettore",
      "prossimo_numero_commessa",
    )
  }
 ${sql("20291225090003_mcp_commessa_completa")}
 set role authenticated;
 `);
  const ordine = {
    company_id: A,
    assigned_to: actor,
    customer_id: other,
    description: "T22",
    current_status_id: id(60),
    order_code: "O-0001",
    total_amount: 12000,
    vat_rate: 22,
  };
  const righe = ["Finestre", "Porte", "Posa"].map((name) => ({
    name,
    quantity: 2,
    unit_price: 2000,
    unita_misura: "pz",
  }));
  const rate = [4392, 5856, 4392].map((amount, i) => ({
    amount,
    label: "Rata " + i,
    expected_date: "2027-01-0" + (i + 1),
  }));
  const fasi = ["Rilievo", "Ordine", "Consegna", "Posa"].map((nome) => ({
    nome,
    data_inizio: "2027-01-01",
    data_fine: "2027-01-03",
  }));
  if (process.argv.includes("--concorrenza")) {
    const { concorrenza } = await import("./mcp-concorrenza.mjs");
    await concorrenza(schema.join("\n"), {
      ordine,
      righe,
      rate,
      fasi,
      quote: id(80),
    });
  }
  const save = (o = ordine, r = rate, f = fasi, req = id(70)) =>
    db.query("select mcp_commessa_completa($1,$2,$3,$4,$5) as esito", [
      ...[o, righe, r, f].map((x) => JSON.stringify(x)),
      req,
    ]);
  await assert.rejects(save({ ...ordine, customer_id: actor }), /autorizzata/);
  await assert.rejects(save({ ...ordine, customer_id: id(50) }), /autorizzata/);
  await assert.rejects(save({ ...ordine, assigned_to: other }), /autorizzata/);
  await assert.rejects(
    save(ordine, [{ amount: 12000, label: "Netto" }]),
    /incoerenti/,
  );
  await assert.rejects(
    save(ordine, [{ amount: 14640, label: "Saldo", is_paid: true }]),
    /incoerenti/,
  );
  await assert.rejects(
    save(ordine, rate, [...fasi, { nome: "Errore" }]),
    /check constraint/,
  );
  await assert.rejects(
    save(ordine, rate, [...fasi, { nome: "POSA" }]),
    /Fasi non applicate/,
  );
  assert.equal(
    (await db.query(
      "select count(*)::int as n from orders where description='T22'",
    )).rows[0].n,
    0,
  );
  const result = (await save()).rows[0].esito;
  assert.equal(result.verificata, true);
  await assert.rejects(save(), /Anteprima superata/);
  await assert.rejects(save(ordine, rate, fasi, id(71)), /Anteprima superata/);
  await db.exec("reset role");
  assert.deepEqual(
    (await db.query(
      `select (select count(*)::int from private.order_creation_requests) richieste,
 (select count(*)::int from order_work_phases) fasi,(select count(*)::int from order_items) righe,
 (select array_agg(amount::int order by position) from order_installments) rate,
 (select count(*)::int from order_status_history) stati`,
    )).rows[0],
    { richieste: 1, fasi: 4, righe: 3, rate: [4392, 5856, 4392], stati: 1 },
  );
  const esente = {
    ...ordine,
    vat_rate: 0,
    order_code: "O-0002",
    assigned_to: null,
  };
  const piano = [3600, 4800, 3600].map((amount, i) => ({
    label: "Rata " + i,
    amount,
  }));
  await db.exec("set role authenticated");
  const seconda = (await save(esente, piano, fasi, id(72))).rows[0].esito;
  await db.exec("reset role");
  assert.deepEqual(
    (await db.query(
      `select deposit_amount::int,deposit_2_amount::int,balance_amount::int,
   (select count(*)::int from order_work_phases_visibili where order_id=o.id) fasi,
   (select array_agg(amount::int order by position) from order_installments_visibili where order_id=o.id) rate
   from orders o where id=$1`,
      [seconda.id],
    )).rows[0],
    {
      deposit_amount: 3600,
      deposit_2_amount: 4800,
      balance_amount: 3600,
      fasi: 4,
      rate: [3600, 4800, 3600],
    },
  );
  await db.exec(`reset role;
    update staff_permissions set can_edit_orders=false;
    set role authenticated;`);
  await assert.rejects(
    save({ ...esente, order_code: "O-0003" }, piano, fasi, id(73)),
    /autorizzata/,
  );
  for (const col of ["sola_lettura", "only_my_warehouse", "only_assigned"]) {
    await db.exec(
      `reset role; update staff_permissions set can_edit_orders=true,${col}=true; set role authenticated;`,
    );
    await assert.rejects(
      save({ ...esente, order_code: "O-0003" }, piano, fasi, id(73)),
      /autorizzata/,
    );
    await db.exec(`reset role; update staff_permissions set ${col}=false;`);
  }
  console.log(
    "OK T22 · 3 righe, 3 rate, 4 fasi, rollback, codice superato, cliente B e assegnatario",
  );
  const converti = (version = 4) =>
    db.query(
      "select crea_commessa_preventivo_atomic($1,$2,'[]',$3,null,$4) as ordine",
      [
        id(80),
        JSON.stringify({
          ...ordine,
          description: "T07",
          order_code: "T07-A",
          deposit_amount: 1808.04,
          balance_amount: 4218.76,
        }),
        JSON.stringify([{
          position: 0,
          type: "deposit",
          label: "Acconto",
          amount: 1808.04,
        }, { position: 1, type: "balance", label: "Saldo", amount: 4218.76 }]),
        version,
      ],
    );
  await db.exec("set role authenticated");
  await assert.rejects(converti(), /deve essere accettato/);
  await db.exec(
    "reset role; update quotes set status='accettata'; set role authenticated;",
  );
  await assert.rejects(converti(3), /cambiato/);
  const convertita = (await converti()).rows[0].ordine;
  await assert.rejects(converti(), /deve essere accettato|già una commessa/);
  await db.exec("reset role");
  assert.deepEqual(
    (await db.query(
      `select q.status,o.id,o.total_amount::int netto,o.vat_rate::int iva,
   (select array_agg(round(amount*100)::int order by position) from order_installments where order_id=o.id) centesimi,
   (select count(*)::int from order_work_phases where order_id=o.id) fasi
   from quotes q join orders o on o.quote_id=q.id and q.company_id=o.company_id where q.id=$1`,
      [id(80)],
    )).rows,
    [{
      status: "convertita",
      id: convertita.id,
      netto: 4940,
      iva: 22,
      centesimi: [180804, 421876],
      fasi: 1,
    }],
  );
  console.log(
    "OK T07 · contratto, versione, doppio tentativo, due rate e una fase",
  );
  // Percorso distinto dal classico. Ogni capitolo è una fase, ogni lavoro una
  // sottofase. Una detrazione resta nel capitolo e non crea una squadra fittizia.
  await db.exec(`
    alter table order_installments add column trigger_soglia numeric,add column trigger_fase text,
      add column termine_giorni int,add column termine_fine_mese boolean,add column importo_da_misurare boolean;
    ${sql("20290313170000_create_order_atomic_condizione_intera")}
    alter table quote_items add column custom_field_values jsonb, add column codice_prezzario text;
    alter table order_work_phase_voci add column subphase_id uuid, add column costo_materiali numeric;
    alter table order_work_subphases add column id uuid default gen_random_uuid(), add column name text, add column peso int;
    create table tariffe_aziendali(id uuid,company_id uuid,codice text,attiva boolean,created_at timestamptz,
      prezzo_costo numeric,costo_interno numeric,incidenza_manodopera_pct numeric);
    insert into quotes(id,company_id,status,version,quote_number,source,subtotal,discount_amount,vat_amount,total)
      values('${id(81)}','${A}','accettata',2,'T07-N','modulo:computo:${
    id(82)
  }',4940,0,1086.80,6026.80);
    insert into quote_items(quote_id,quantity,item_category,name,line_total,sort_order,custom_field_values)
    values ('${
    id(81)
  }',6,'posa','Finestre',3600,1,'{"computo":{"capitolo":"Serramenti"}}'),
      ('${
    id(81)
  }',1,'posa','Portafinestra',900,2,'{"computo":{"capitolo":"Serramenti"}}'),
      ('${
    id(81)
  }',-1,'posa','Detrazione',-260,3,'{"computo":{"capitolo":"Serramenti"}}'),
      ('${
    id(81)
  }',7,'posa','Posa',700,4,'{"computo":{"capitolo":"Installazione"}}');
    set role authenticated;
  `);
  const nativa = async () =>
    (await db.query(
      "select crea_commessa_preventivo_atomic($1,$2,'[]',$3,null,2) as ordine",
      [
        id(81),
        JSON.stringify({
          ...ordine,
          description: "T07-N",
          order_code: "T07-N",
          deposit_amount: 1808.04,
          balance_amount: 4218.76,
        }),
        JSON.stringify([{
          position: 0,
          type: "deposit",
          label: "Acconto",
          amount: 1808.04,
          trigger_evento: "inizio_lavori",
        }, {
          position: 1,
          type: "balance",
          label: "Saldo",
          amount: 4218.76,
          trigger_evento: "fine_lavori",
          termine_giorni: 30,
        }]),
      ],
    )).rows[0].ordine;
  const risultato = await nativa();
  await assert.rejects(nativa(), /accettato|già una commessa/);
  await db.exec("reset role");
  assert.deepEqual(
    (await db.query(
      `select f.name,f.importo_venduto::int netto,count(v.id_riga)::int voci,count(v.subphase_id)::int sottofasi
    from order_work_phases f join (select phase_id,subphase_id,origine_id as id_riga from order_work_phase_voci) v on v.phase_id=f.id
    where f.order_id=$1 group by f.name,f.importo_venduto order by f.name`,
      [risultato.id],
    )).rows,
    [
      { name: "Installazione", netto: 700, voci: 1, sottofasi: 1 },
      { name: "Serramenti", netto: 4240, voci: 3, sottofasi: 2 },
    ],
  );
  assert.equal(
    (await db.query(
      "select sum(amount*100)::int totale from order_installments where order_id=$1",
      [risultato.id],
    )).rows[0].totale,
    602680,
  );
  assert.deepEqual(
    (await db.query(
      "select trigger_evento,termine_giorni from order_installments where order_id=$1 order by position",
      [risultato.id],
    )).rows,
    [
      { trigger_evento: "inizio_lavori", termine_giorni: 0 },
      { trigger_evento: "fine_lavori", termine_giorni: 30 },
    ],
  );
  console.log(
    "OK T07-N · computo, due capitoli, tre sottofasi, detrazione e due rate",
  );
} finally {
  await db.close();
}
