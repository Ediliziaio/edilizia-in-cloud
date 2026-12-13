import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const azienda = "10000000-0000-4000-8000-000000000001";
const persona = "10000000-0000-4000-8000-000000000002";
const assuntoDopo = "10000000-0000-4000-8000-000000000003";
const commessa = "10000000-0000-4000-8000-000000000004";
const rapporto = "10000000-0000-4000-8000-000000000005";
const dipendente = "10000000-0000-4000-8000-000000000006";
const mese = "2001-09-01";
const giorno = "2001-09-30";

async function setup() {
  const db = new PGlite();
  await db.exec(`
    create schema auth;create role authenticated;create role anon;create type app_role as enum('super_admin');
    create function auth.uid() returns uuid language sql stable as $$select '${persona}'::uuid$$;
    create function e_amministratore_di(uuid) returns boolean language sql stable as
      $$select $1='${azienda}'::uuid and coalesce(current_setting('test.admin',true),'yes')<>'no'$$;
    create function has_role(uuid,app_role) returns boolean language sql stable as $$select false$$;
    create function utente_bloccato() returns boolean language sql stable as $$select false$$;
    create function utente_e_cliente_esterno() returns boolean language sql stable as $$select false$$;
    create function utente_sola_lettura(uuid) returns boolean language sql stable as $$select false$$;
    create function get_my_company_id() returns uuid language sql stable as $$select '${azienda}'::uuid$$;
    create function puo_modificare_persone(uuid) returns boolean language sql stable as $$select e_amministratore_di($1)$$;
    create table companies(id uuid primary key);insert into companies values('${azienda}');
    create table hr_profili(id uuid primary key,company_id uuid,attivo boolean,data_assunzione date,data_cessazione date,
      giorni_lavorativi text[], employee_id uuid,user_id uuid,ore_giornaliere numeric,nome text,cognome text);
    create table hr_festivita(company_id uuid,data date,ricorrente boolean);
    create table hr_giornate(id uuid primary key default gen_random_uuid(),company_id uuid,profilo_id uuid,data date,
      stato text,anomalia boolean,anomalia_motivo text,prima_entrata time,ultima_uscita time,ore_lavorate numeric,
      ore_straordinario numeric,ore_previste numeric,source text,bloccata boolean,updated_at timestamptz not null default now(),unique(profilo_id,data));
    create table hr_timbrature(id uuid primary key default gen_random_uuid(),company_id uuid,profilo_id uuid,
      data_evento date,ora_evento time,tipo text);
    create table hr_richieste(id uuid primary key default gen_random_uuid(),company_id uuid,profilo_id uuid,
      data_inizio date,data_fine date,stato text,tipo text,ore_richieste numeric,user_id uuid,consumo_calendario date[]);
    create table profiles(id uuid primary key,company_id uuid);
    create table campo_timbrature_correzioni(company_id uuid,user_id uuid,ora_richiesta timestamptz,tipo text,stato text);
    create table orders(id uuid primary key,company_id uuid,deleted_at timestamptz,order_code text);
    create table employees(id uuid primary key,company_id uuid,user_id uuid);
    create table campo_rapportini(id uuid primary key,company_id uuid,order_id uuid,user_id uuid,role_type text,
      data_lavoro date,stato text,annullato_at timestamptz,source text,ufficio_employee_id uuid,ore_lavorate numeric,
      ore_straordinario numeric,presenze jsonb,presenze_registrate jsonb,costo_registrato_at timestamptz,descrizione_lavori text);
    create table rettifiche(before jsonb,after jsonb,metadata jsonb);
    create function log_activity(uuid,text,text,uuid,text,text,text,text,jsonb,jsonb,jsonb,text,jsonb,text,text)
      returns void language sql as $$insert into rettifiche values($10,$11,$13)$$;
    insert into hr_profili values
      ('${persona}','${azienda}',true,'${giorno}',null,array['Dom'],'${dipendente}','${persona}',8,'Anna','Rossi'),
      ('${assuntoDopo}','${azienda}',true,'2001-10-01',null,array[]::text[],null,null,8,'Mario','Bianchi');
    insert into employees values('${dipendente}','${azienda}','${persona}');
    insert into profiles values('${persona}','${azienda}');
    insert into hr_giornate(company_id,profilo_id,data,stato,anomalia,prima_entrata,ultima_uscita,ore_lavorate,ore_straordinario,ore_previste)
      values('${azienda}','${persona}','${giorno}','presente',false,'08:00','16:00',8,0,8);
    insert into orders values('${commessa}','${azienda}',null,'Rossi');
    insert into campo_rapportini(id,company_id,order_id,user_id,role_type,data_lavoro,stato,source,ore_lavorate,
      ore_straordinario,presenze,presenze_registrate,costo_registrato_at,descrizione_lavori)
      values('${rapporto}','${azienda}','${commessa}','${persona}','employee','${giorno}','approvato','app',0,0,
      '[{"employee_id":"${dipendente}","ore":8}]','[{"employee_id":"${dipendente}","ore":8,"costo":160}]',now(),'Posa');
    grant usage on schema auth,public to authenticated;
    grant select,insert,update,delete on hr_giornate,hr_richieste,hr_timbrature,campo_rapportini to authenticated;
  `);
  await db.exec(readFileSync("supabase/migrations/20261026202733_hr_chiusura_mese_autorizzata.sql", "utf8"));
  await db.exec(readFileSync("docs/sql-proposte/hr-mensile-20261201.sql", "utf8"));
  await db.exec("set role authenticated");
  return db;
}

async function stato(db: PGlite) {
  const risposta = await db.query<{ esito: { pronto: boolean; ostacoli: { tipo: string; profilo_id: string; record_id: string }[] } }>(
    "select hr_verifica_mese($1,$2) esito", [azienda, mese]);
  return risposta.rows[0].esito;
}
function transizione(db: PGlite, revisione: number, prossimo: "aperto" | "chiuso") {
  return db.query("select hr_transizione_mese($1,$2,$3,$4,'Motivo della transizione')", [azienda, mese, revisione, prossimo]);
}

it("mostra l’orfana e il conflitto sul rapportino e ignora l’assunzione fuori periodo", async () => {
  const db = await setup();
  try {
    expect(await stato(db)).toMatchObject({ pronto: true, ostacoli: [] });
    await db.exec(`reset role; insert into hr_profili(id,company_id,employee_id,nome,cognome,attivo,data_assunzione,giorni_lavorativi)
      values(gen_random_uuid(),'${azienda}','${dipendente}','Anna','Duplicata',true,'2001-09-30',array['Dom']); set role authenticated;`);
    expect((await stato(db)).ostacoli).toContainEqual(expect.objectContaining({tipo:"profilo_ambiguo",record_id:rapporto}));
    await db.exec(`update campo_rapportini set presenze='[]',presenze_registrate='[]',ore_lavorate=8`);
    expect((await stato(db)).ostacoli).toContainEqual(expect.objectContaining({tipo:"profilo_ambiguo",record_id:rapporto}));
    await db.exec(`update campo_rapportini set presenze='[{"employee_id":"${dipendente}","ore":8}]',
      presenze_registrate='[{"employee_id":"${dipendente}","ore":8,"costo":160}]',ore_lavorate=0`);

    await db.exec(`reset role; delete from hr_profili where nome='Anna' and cognome='Duplicata'; set role authenticated;`);

    await db.query("insert into hr_timbrature(company_id,profilo_id,data_evento,tipo) values($1,$2,'2001-09-29','entrata')", [azienda, persona]);
    await db.exec("update hr_giornate set stato='ferie'");
    expect((await stato(db)).ostacoli).toEqual([
      expect.objectContaining({ tipo: "timbratura_orfana", profilo_id: persona }),
      expect.objectContaining({ tipo: "assenza_rapportino", profilo_id: persona, record_id: rapporto }),
    ]);
    await expect(transizione(db, 0, "chiuso")).rejects.toThrow("2 registrazioni");
  } finally { await db.close(); }
}, 90_000);

it("protegge il periodo, conserva la fotografia e traccia la rettifica senza alterare le timbrature", async () => {
  const db = await setup();
  try {
    await db.query("insert into hr_richieste(company_id,profilo_id,data_inizio,data_fine,stato,tipo,ore_richieste) values($1,$2,$3,$3,'approvata','permesso',4)",
      [azienda, persona, giorno]);
    await transizione(db, 0, "chiuso");
    await expect(db.exec("update campo_rapportini set descrizione_lavori='Rettifica'")).rejects.toThrow("riapertura autorizzata");
    await expect(db.exec("select snapshot from hr_chiusure_storico")).rejects.toThrow("permission denied");
    await db.exec("reset role; set session_replication_role=replica");
    await expect(db.exec("update campo_rapportini set presenze_registrate='[]'")).rejects.toThrow("riapertura autorizzata");
    await db.exec("set session_replication_role=origin; set role authenticated");
    await transizione(db, 1, "aperto");
    const { rows } = await db.query<{ updated_at: string }>("select updated_at::text from hr_giornate");
    const rettifica = () => db.query("select hr_rettifica_giornata($1,$2,$3,$4,'presente',4,0,'08:00','12:00','Controllo orari con il capocantiere')", [
      azienda, persona, giorno, rows[0].updated_at]);
    await rettifica();
    await expect(rettifica()).rejects.toThrow("giornata è cambiata");
    await db.query("insert into hr_timbrature(company_id,profilo_id,data_evento,tipo,ora_evento) values($1,$2,$3,'uscita','13:00')", [azienda, persona, giorno]);
    expect((await db.query("select ore_lavorate,bloccata,anomalia from hr_giornate")).rows[0])
      .toEqual({ ore_lavorate: "4", bloccata: true, anomalia: true });
    expect((await db.query("select ora_evento from hr_timbrature")).rows).toEqual([{ ora_evento: "13:00:00" }]);
    await db.exec("reset role");
    expect((await db.query("select before->>'ore_lavorate' prima, after->>'ore_lavorate' dopo from rettifiche")).rows)
      .toEqual([{ prima: "8", dopo: "4" }]);
    const snapshot = (await db.query<{ snapshot: unknown }>("select snapshot from hr_chiusure_storico where revisione=1")).rows[0].snapshot;
    expect(snapshot).toMatchObject({
      versione: 1, giornate: [{ ore_lavorate: 8 }], causali: [{ ore_richieste: 4 }],
      rapportini: [{ id: rapporto, presenze_registrate: [{ costo: 160, ore: 8 }] }],
    });
  } finally { await db.close(); }
}, 90_000);

it("riconosce 4 ore lavorate più 4 di permesso e segnala uno sforamento", async () => {
  const db = await setup();
  try {
    await db.query("insert into hr_richieste(company_id,profilo_id,data_inizio,data_fine,stato,tipo,ore_richieste) values($1,$2,$3,$3,'approvata','permesso',4)",
      [azienda, persona, giorno]);
    await db.exec(`update hr_giornate set stato='permesso',ore_lavorate=4,anomalia=true,
      anomalia_motivo='Timbrature presenti su giornata con richiesta HR approvata'`);
    expect(await stato(db)).toMatchObject({ pronto: true, ostacoli: [] });
    const versione = (await db.query<{updated_at:string}>("select updated_at::text from hr_giornate")).rows[0].updated_at;
    await expect(db.query("select hr_rettifica_giornata($1,$2,$3,$4,'permesso',23,0,'00:00','23:00','Controllo orari con ufficio')",
      [azienda,persona,giorno,versione])).rejects.toThrow("permessi approvati superano");
    await db.exec("update hr_giornate set ore_lavorate=5,anomalia=false");
    expect(await stato(db)).toMatchObject({ pronto: false, ostacoli: [expect.objectContaining({ tipo: "giornata_hr" })] });
  } finally { await db.close(); }
}, 90_000);

it("il prospetto personale segue solo le ore, le attività e le richieste del profilo autenticato", async () => {
  const db = await setup();
  try {
    await transizione(db, 0, "chiuso");
    const result = () => db.query<{ esito: unknown }>("select campo_mie_ore($1) esito", [mese]);
    expect((await result()).rows[0].esito).toMatchObject({
      mese: "2001-09", stato_periodo: "chiuso", revisione: 1, totale_approvate: 8,
      giorni: [{ giorno, attivita: ["Posa"], cantieri: ["Rossi"] }],
    });
    await transizione(db, 1, "aperto");
    await db.exec(`
      insert into campo_rapportini(id,company_id,order_id,user_id,role_type,data_lavoro,stato,ore_lavorate,descrizione_lavori)
        values(gen_random_uuid(),'${azienda}','${commessa}','${assuntoDopo}','employee','${giorno}','inviato',5,'Altra persona');
      insert into hr_richieste(company_id,profilo_id,data_inizio,data_fine,stato,tipo)
        values('${azienda}','${persona}','2001-09-27','2001-09-27','in_attesa','rettifica_timbratura'),
              ('${azienda}','${assuntoDopo}','2001-09-28','2001-09-28','approvata','rettifica_timbratura');
      update hr_giornate set anomalia=true,anomalia_motivo='Uscita da verificare';
    `);
    await db.query(`update campo_rapportini set
      presenze='[{"employee_id":"${dipendente}","ore":3},{"employee_id":"${dipendente}","ore":5}]',
      presenze_registrate='[{"employee_id":"${dipendente}","ore":3,"costo":60},{"employee_id":"${dipendente}","ore":5,"costo":100}]'
      where id=$1`,[rapporto]);
    const riaperto = (await result()).rows[0].esito;
    expect(riaperto).toMatchObject({
      revisione: 2, stato_periodo: "aperto", totale_approvate: 8, totale_da_approvare: 0,
      giorni: [
        { giorno, attivita: ["Posa"], anomalie: ["Uscita da verificare"] },
        { giorno: "2001-09-27", correzioni: ["Richiesta HR: in_attesa"] },
      ],
    });
    expect(JSON.stringify(riaperto)).not.toMatch(/Altra persona|2001-09-28|costo|160/);
  } finally { await db.close(); }
}, 90_000);

// §11 del collaudo 12/12/2026: le verifiche del mese non devono inventare errori.
// Le ore di un rapportino senza giornata HR vanno segnalate una volta sola, come
// lavoro da consolidare; i giorni non ancora trascorsi non sono buchi.
it("segnala il rapportino da consolidare e non pretende i giorni futuri", async () => {
  const db = await setup();
  try {
    await db.exec("reset role; delete from hr_giornate; set role authenticated");
    const ostacoli = (await stato(db)).ostacoli;
    expect(ostacoli).toContainEqual(expect.objectContaining({
      tipo: "rapportino_da_consolidare", profilo_id: persona, record_id: rapporto,
    }));
    expect(ostacoli.filter(o => o.tipo === "giornata_mancante")).toEqual([]);

    const futuro = "20000000-0000-4000-8000-000000000001";
    const oggi = (await db.query<{ d: string }>(
      "select (now() at time zone 'Europe/Rome')::date::text d")).rows[0].d;
    const mesePresente = `${oggi.slice(0, 7)}-01`;
    await db.exec(`reset role; insert into hr_profili(id,company_id,attivo,data_assunzione,giorni_lavorativi,nome,cognome)
      values('${futuro}','${azienda}',true,'${mesePresente}',
        array['Lun','Mar','Mer','Gio','Ven','Sab','Dom'],'Futura','Rossi'); set role authenticated`);
    const presente = await db.query<{ esito: { ostacoli: { tipo: string; profilo_id: string; data: string }[] } }>(
      "select hr_verifica_mese($1,$2) esito", [azienda, mesePresente]);
    const mancanti = presente.rows[0].esito.ostacoli
      .filter(o => o.tipo === "giornata_mancante" && o.profilo_id === futuro);
    // Tutti i giorni fino a oggi sono buchi veri; nessuno oltre oggi.
    expect(mancanti.length).toBeGreaterThan(0);
    expect(mancanti.filter(o => o.data > oggi)).toEqual([]);
  } finally { await db.close(); }
}, 90_000);

it("attribuisce le ore al membro di squadra su due cantieri e segue rettifica, rimozione e annullamento", async () => {
  const db = await setup();
  try {
    const sql = readFileSync("supabase/migrations/20290730100000_hr_registro_mensile_economia.sql", "utf8");
    const start = sql.indexOf("create or replace function public.campo_mie_ore(");
    const end = sql.indexOf("revoke all on function public.campo_mie_ore", start);
    expect(start).toBeGreaterThan(0);
    expect(end).toBeGreaterThan(start);
    await db.exec(`reset role; ${sql.slice(start, end)}
      insert into orders values('${assuntoDopo}','${azienda}',null,'Milano');
      update campo_rapportini set user_id='${assuntoDopo}',ore_lavorate=12,
        presenze='[{"employee_id":"${dipendente}","ore":4}]',
        presenze_registrate='[{"employee_id":"${dipendente}","ore":4,"costo":80}]';
      insert into campo_rapportini(id,company_id,order_id,user_id,role_type,data_lavoro,stato,ore_lavorate,presenze)
        values(gen_random_uuid(),'${azienda}','${assuntoDopo}','${assuntoDopo}','employee','${giorno}','inviato',12,
        '[{"employee_id":"${dipendente}","ore":4}]');
      set role authenticated;`);
    const leggi = async () => (await db.query<{r:unknown}>("select campo_mie_ore($1) r",[mese])).rows[0].r;
    expect(await leggi()).toMatchObject({totale_approvate:4,totale_da_approvare:4,
      giorni:[{giorno,approvate:4,da_approvare:4,cantieri:["Milano","Rossi"]}]});
    await db.exec(`update campo_rapportini set presenze='[{"employee_id":"${dipendente}","ore":3}]' where stato='inviato'`);
    expect(await leggi()).toMatchObject({totale_approvate:4,totale_da_approvare:3});
    await db.exec("update campo_rapportini set presenze='[]' where stato='inviato'");
    expect(await leggi()).toMatchObject({totale_approvate:4,totale_da_approvare:0});
    await db.exec("update campo_rapportini set annullato_at=now() where stato='approvato'");
    expect(await leggi()).toMatchObject({totale_approvate:0,totale_da_approvare:0});
    expect((await db.query("select ore_lavorate::text ore from hr_giornate")).rows).toEqual([{ore:"8"}]);
  } finally { await db.close(); }
}, 90_000);
