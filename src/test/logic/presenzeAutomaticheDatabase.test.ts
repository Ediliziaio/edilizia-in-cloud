import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { easterSunday, italianHolidays } from "@/lib/personale/calendarioLavorativo";
import { setup } from "../fixtures/hrSaldoUnicoSetup";

const company = "10000000-0000-4000-8000-000000000001", profile = "10000000-0000-4000-8000-000000000002";
const p = (n: number) => `10000000-0000-4000-8000-0000000001${String(n).padStart(2, "0")}`;
const sql = (nome: string) => readFileSync(`supabase/migrations/${nome}`, "utf8");

async function prepara() {
  const db = await setup();
  await db.exec(`delete from hr_richieste; delete from hr_festivita;
    alter table hr_profili add column attivo boolean default true,add column data_assunzione date,add column data_cessazione date,add column tipo_contratto text,add column user_id uuid;
    alter table hr_giornate add unique(profilo_id,data);alter table hr_giornate alter column source set default 'manual';alter table hr_giornate alter column bloccata set default false;
    alter table hr_giornate alter column stato set default 'presente';
    alter table hr_richieste add column motivo text;alter table hr_festivita add column descrizione text;
    alter table profiles add column is_blocked boolean;
    create schema if not exists private;
    create function utente_bloccato() returns boolean language sql as $$select false$$;
    create function utente_e_cliente_esterno() returns boolean language sql as $$select false$$;
    create function aziende_con_permesso(text) returns uuid[] language sql as $$select array['${company}'::uuid]$$;
    create or replace function utente_sola_lettura(uuid) returns boolean language sql as $$select coalesce(current_setting('test.readonly',true),'')='true'$$;
    create table user_roles(user_id uuid,role text);insert into user_roles values('${profile}','company_admin');
    create table notifications(id uuid default gen_random_uuid(),company_id uuid,user_id uuid,type text,title text,body text,entity_type text,entity_id uuid,action_url text,created_at timestamptz default now());
    create table hr_chiusure_mensili(company_id uuid,mese date,stato text);
    create table hr_timbrature(company_id uuid,profilo_id uuid,data_evento date);
    create table hr_assenze_eventi(id uuid primary key default gen_random_uuid(),company_id uuid,hr_profilo_id uuid,tipo text,data_inizio date,data_fine date,giorni numeric);`);
  for (const f of ["20290901462000_hr_assenze_da_presenze.sql", "20290901463000_hr_presenze_da_orario.sql", "20291228090000_presenze_leggono_assenze_scheda.sql"]) await db.exec(sql(f));
  await db.exec("set check_function_bodies=off");
  await db.exec(sql("20291212100000_verifiche_mese_reali.sql"));
  await db.exec(sql("20291228100000_richieste_legge104_sciopero_studio.sql"));
  const nuova = sql("20300101090000_presenze_automatiche_e_avviso_contratti.sql");
  await db.exec(`begin;${nuova};commit`);
  await db.exec(`begin;${nuova};commit`); // si può rilanciare
  for (const n of [1, 2, 3, 4]) await db.query("insert into hr_profili(id,company_id,nome,cognome,giorni_lavorativi,ore_giornaliere,tipo_contratto) values($1,$2,'Persona',$3,$4,$5,$6)",
    [p(n), company, String(n), ["Lun", "Mar", "Mer", "Gio", "Ven"], n === 4 ? null : 8, n === 2 ? "partita_iva" : "indeterminato"]);
  const regole = (r: object) => db.query("select hr_salva_regole_personale($1,$2)", [company, JSON.stringify(r)]);
  const completa = (da: string, a: string) => db.query("select hr_completa_presenze_orario($1,$2,$3)", [company, da, a]);
  const giorni = async (chi: string) => (await db.query<{ g: string; stato: string; ore: number }>("select to_char(data,'MM-DD') g,stato,ore_lavorate::float ore from hr_giornate where profilo_id=$1 order by data", [chi])).rows.map((r) => `${r.g} ${r.stato} ${r.ore}`);
  return { db, regole, completa, giorni };
}

it("chi non timbra risulta presente secondo l'orario, salvo ferie, festività ed esclusi", async () => {
  const { db, regole, completa, giorni } = await prepara();
  try {
    await completa("2026-04-01", "2026-04-07");
    expect(await giorni(p(1))).toEqual([]); // spenta: tutto come prima

    await regole({ presenze_da_orario_dal: "2026-04-01", presenze_esclusi: [p(3), crypto.randomUUID()] });
    // Il calendario era vuoto: adesso Natale c'è, e c'è anche Pasquetta (6 aprile 2026).
    expect((await db.query("select 1 from hr_festivita where data='2026-12-25'")).rows).toHaveLength(1);
    expect((await db.query("select 1 from hr_festivita where data='2026-04-06'")).rows).toHaveLength(1);

    // Stesse festività che propone l'app, anche negli anni a venire (nel 2038 Pasqua cade il 25 aprile, già festa).
    for (let anno = 2027; anno <= 2046; anno++) {
      await db.query("select private.hr_assicura_festivita($1,$2::int)", [company, anno]);
      expect((await db.query("select 1 from hr_festivita where data=$1::date or (ricorrente and to_char(data,'MM-DD')=to_char($1::date,'MM-DD'))", [easterSunday(anno)])).rows, String(anno)).toHaveLength(1);
    }
    expect((await db.query("select 1 from hr_festivita where ricorrente")).rows).toHaveLength(italianHolidays(2027).filter((h) => h.ricorrente).length);

    const ferie = crypto.randomUUID();
    await db.query("insert into hr_richieste(id,company_id,profilo_id,tipo,data_inizio,data_fine,stato,consumo_calendario) values($1,$2,$3,'ferie','2026-04-02','2026-04-02','approvata',array['2026-04-02'::date])", [ferie, company, p(1)]);
    await completa("2026-04-01", "2026-04-07");
    expect(await giorni(p(1))).toEqual(["04-01 presente 8", "04-02 ferie 0", "04-03 presente 8", "04-07 presente 8"]);
    expect(await giorni(p(2))).toEqual([]); // partita IVA
    expect(await giorni(p(3))).toEqual([]); // esclusa a mano
    expect(await giorni(p(4))).toEqual([]); // senza orario non si inventa
    expect((await db.query<{ e: string[] }>("select presenze_esclusi e from hr_personale_regole")).rows[0].e).toEqual([p(3)]);

    await regole({ presenze_da_orario_dal: null });
    await completa("2026-04-08", "2026-04-09");
    expect(await giorni(p(1))).toHaveLength(4);
  } finally { await db.close(); }
}, 60000);

it("la timbratura vince: chi timbra di solito non viene completato e chi timbra dopo torna alle timbrature", async () => {
  const { db, regole, completa, giorni } = await prepara();
  try {
    await regole({ presenze_da_orario_dal: "2026-04-01" });
    for (const g of ["2026-03-25", "2026-03-26", "2026-03-27"]) await db.query("insert into hr_timbrature values($1,$2,$3)", [company, p(3), g]);
    await completa("2026-04-01", "2026-04-01");
    expect(await giorni(p(3))).toEqual([]); // ha dimenticato: si deve vedere
    expect(await giorni(p(1))).toEqual(["04-01 presente 8"]);

    await db.query("insert into hr_timbrature values($1,$2,'2026-04-01')", [company, p(1)]);
    const g = (await db.query("select source,bloccata,ore_lavorate::float ore from hr_giornate where profilo_id=$1", [p(1)])).rows[0];
    expect(g).toMatchObject({ source: "manual", bloccata: false, ore: 0 });
    await completa("2026-04-01", "2026-04-01");
    expect(await giorni(p(1))).toEqual(["04-01 presente 0"]); // non torna a 8: le ore le danno le timbrature
  } finally { await db.close(); }
}, 60000);

it("giro notturno, sola lettura e permessi", async () => {
  const { db, regole, completa, giorni } = await prepara();
  try {
    const oggi = (await db.query<{ d: string }>("select ((now() at time zone 'Europe/Rome')::date-3)::text d")).rows[0].d;
    await regole({ presenze_da_orario_dal: oggi });
    await db.exec("set test.readonly='true'");
    await completa(oggi, oggi);
    expect(await giorni(p(1))).toEqual([]);
    await expect(regole({ contratti_giorni_preavviso: 60 })).rejects.toThrow("non autorizzata");
    await db.exec("set test.readonly='false'");
    await db.exec("update hr_profili set giorni_lavorativi=array['Lun','Mar','Mer','Gio','Ven','Sab','Dom'];delete from hr_contratti_configurati;delete from hr_festivita;update hr_personale_regole set festivita_fino=9999");
    await db.query("select hr_presenze_da_orario_notte()");
    expect(await giorni(p(1))).toHaveLength(4);
    await expect(regole({ contratti_giorni_preavviso: 3 })).rejects.toThrow();
    await expect(regole({ presenze_da_orario_dal: "2010-01-01" })).rejects.toThrow("troppo lontana");
    for (const f of ["hr_presenze_da_orario_notte()", "hr_contratti_promemoria()"])
      expect((await db.query<{ v: boolean }>(`select has_function_privilege('authenticated','public.${f}','execute') v`)).rows[0].v).toBe(false);
  } finally { await db.close(); }
}, 60000);

it("avvisa del contratto quando entra nel preavviso e a 7 giorni, senza ripetersi, e riparte dopo una proroga", async () => {
  const { db, regole } = await prepara();
  try {
    const fine = (n: number) => db.query("update hr_profili set tipo_contratto='determinato',data_cessazione=(now() at time zone 'Europe/Rome')::date+$2::int where id=$1", [p(1), n]);
    const giro = async () => (await db.query<{ n: number }>("select hr_contratti_promemoria() n")).rows[0].n;
    const invecchia = (n: number) => db.query("update notifications set created_at=created_at-make_interval(days=>$1::int)", [n]);
    await fine(40); expect(await giro()).toBe(0);
    await regole({ contratti_giorni_preavviso: 60 });
    expect(await giro()).toBe(1); expect(await giro()).toBe(0);
    await invecchia(10); await fine(30); expect(await giro()).toBe(0);
    await invecchia(23); await fine(7); expect(await giro()).toBe(1); expect(await giro()).toBe(0);
    await fine(200); expect(await giro()).toBe(0);
    await invecchia(150); await fine(50); expect(await giro()).toBe(1);
    expect((await db.query<{ b: string }>("select body b from notifications order by created_at desc limit 1")).rows[0].b).toContain("Finisce fra 50 giorni");
  } finally { await db.close(); }
}, 60000);
