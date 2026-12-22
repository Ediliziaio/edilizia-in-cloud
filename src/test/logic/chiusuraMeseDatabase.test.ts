import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { setup } from "../fixtures/hrSaldoUnicoSetup";

const company = "10000000-0000-4000-8000-000000000001", altra = "10000000-0000-4000-8000-0000000000ff";
const p = (n: number) => `10000000-0000-4000-8000-0000000001${String(n).padStart(2, "0")}`;
const sql = (nome: string) => readFileSync(`supabase/migrations/${nome}`, "utf8");
interface Esito { totale: number; pronto: boolean; giornate: number; ostacoli: { tipo: string; profilo_id: string; data: string }[]; riepilogo: { tipo: string; profilo_id: string; n: number; dal: string; al: string }[] }

async function prepara() {
  const db = await setup();
  await db.exec(`delete from hr_richieste; delete from hr_festivita; delete from hr_contratti_configurati;
    alter table hr_profili add column attivo boolean default true,add column data_assunzione date,add column data_cessazione date,add column tipo_contratto text,add column user_id uuid,add column employee_id uuid,
      add column orario_inizio time,add column orario_fine time,add column pausa_pranzo_minuti integer;
    update hr_profili set attivo=false;
    alter table hr_giornate add unique(profilo_id,data);alter table hr_giornate alter column source set default 'manual';alter table hr_giornate alter column bloccata set default false;
    alter table hr_giornate alter column stato set default 'presente';alter table hr_festivita add column descrizione text;
    alter table hr_richieste add column motivo text;alter table profiles add column is_blocked boolean;alter table orders add column deleted_at timestamptz;
    create schema if not exists private;
    create function utente_bloccato() returns boolean language sql as $$select false$$;
    create function utente_e_cliente_esterno() returns boolean language sql as $$select false$$;
    create function aziende_con_permesso(text) returns uuid[] language sql as $$select array['${company}'::uuid]$$;
    create or replace function utente_sola_lettura(uuid) returns boolean language sql as $$select coalesce(current_setting('test.readonly',true),'')='true'$$;
    create table user_roles(user_id uuid,role text);create table notifications(id uuid,company_id uuid,user_id uuid,type text,title text,body text,entity_type text,entity_id uuid,action_url text,created_at timestamptz);
    create table hr_chiusure_mensili(company_id uuid,mese date,stato text);
    create table hr_timbrature(id uuid default gen_random_uuid(),company_id uuid,profilo_id uuid,data_evento date,ora_evento time,tipo text);
    create table hr_assenze_eventi(id uuid primary key default gen_random_uuid(),company_id uuid,hr_profilo_id uuid,tipo text,data_inizio date,data_fine date,giorni numeric);
    create table employees(id uuid primary key,company_id uuid,user_id uuid);
    create table campo_rapportini(id uuid primary key default gen_random_uuid(),company_id uuid,order_id uuid,data_lavoro date,stato text,presenze jsonb,presenze_registrate jsonb,role_type text,user_id uuid,ore_lavorate numeric,ore_straordinario numeric,annullato_at timestamptz);`);
  for (const f of ["20290901460000_hr_orario_pausa.sql", "20290901462000_hr_assenze_da_presenze.sql", "20290901463000_hr_presenze_da_orario.sql", "20291228090000_presenze_leggono_assenze_scheda.sql"]) await db.exec(sql(f));
  await db.exec("set check_function_bodies=off");
  for (const f of ["20291212100000_verifiche_mese_reali.sql", "20291228095000_richieste_legge104_sciopero_studio.sql", "20300101090000_presenze_automatiche_e_avviso_contratti.sql"]) await db.exec(`begin;${sql(f)};commit`);
  await db.exec("set check_function_bodies=on");
  const nuova = sql("20300102090000_chiusura_mese_guidata.sql");
  await db.exec(`begin;${nuova};commit`);
  await db.exec(`begin;${nuova};commit`); // si può rilanciare
  for (const n of [1, 2, 3]) await db.query("insert into hr_profili(id,company_id,nome,cognome,employee_id,giorni_lavorativi,ore_giornaliere,data_assunzione,tipo_contratto) values($1,$2,'Persona',$3,$1,array['Lun','Mar','Mer','Gio','Ven'],8,'2020-01-01',$4)",
    [p(n), company, String(n), n === 3 ? "partita_iva" : "indeterminato"]);
  const verifica = async () => (await db.query<{ v: Esito }>("select private.hr_verifica_mese($1,'2026-04-01') v", [company])).rows[0].v;
  const sistema = async (tipo: string, voci: object[], az = company) => (await db.query<{ n: number }>("select hr_sistema_giornate_mese($1,'2026-04-01',$2,$3) n", [az, tipo, JSON.stringify(voci)])).rows[0].n;
  const giorni = async (chi: string) => (await db.query<{ g: string }>("select to_char(data,'MM-DD')||' '||stato||' '||ore_lavorate::float||'/'||coalesce(ore_straordinario,0)::float g from hr_giornate where profilo_id=$1 order by data", [chi])).rows.map((r) => r.g);
  return { db, verifica, sistema, giorni };
}

it("conta tutto a chi tocca e riempie solo i giorni vuoti di chi si sceglie, mai chi è assente o ha chiesto ferie", async () => {
  const { db, verifica, sistema, giorni } = await prepara();
  try {
    let v = await verifica();
    // 22 giorni feriali ad aprile 2026 per due persone; la partita IVA non deve giornate.
    expect(v.totale).toBe(44);
    expect(v.riepilogo).toEqual([1, 2].map((n) => ({ tipo: "giornata_mancante", profilo_id: p(n), n: 22, dal: "2026-04-01", al: "2026-04-30" })));

    await db.query("insert into hr_richieste(id,company_id,profilo_id,tipo,data_inizio,data_fine,stato) values(gen_random_uuid(),$1,$2,'ferie','2026-04-20','2026-04-21','in_attesa')", [company, p(1)]);
    await db.query("insert into hr_assenze_eventi(company_id,hr_profilo_id,tipo,data_inizio,data_fine) values($1,$2,'malattia','2026-04-08','2026-04-08')", [company, p(1)]);
    await db.query("insert into hr_giornate(company_id,profilo_id,data,stato,ore_lavorate) values($1,$2,'2026-04-02','assente',0)", [company, p(1)]);
    // 22 − 1 già scritta − 2 con ferie da decidere − Pasquetta aggiunta al calendario.
    expect(await sistema("giornata_mancante", [{ profilo: p(1) }])).toBe(18);
    const g = await giorni(p(1));
    expect(g).toContain("04-02 assente 0/0"); expect(g).toContain("04-08 malattia 0/0"); expect(g).toContain("04-01 presente 8/0");
    expect(g.some((x) => /^04-(06|20|21|25)/.test(x))).toBe(false);
    expect(await giorni(p(2))).toEqual([]);
    expect(await sistema("giornata_mancante", [{ profilo: p(1) }])).toBe(0); // ripetere non cambia niente

    v = await verifica();
    expect(v.riepilogo.find((r) => r.tipo === "richiesta")).toMatchObject({ profilo_id: p(1), n: 1 });
    expect(v.pronto).toBe(false);
    await db.query("update hr_richieste set stato='rifiutata'");
    await sistema("giornata_mancante", [{ profilo: p(1) }, { profilo: p(2) }]);
    expect(await verifica()).toMatchObject({ totale: 0, pronto: true, ostacoli: [], riepilogo: [] });
  } finally { await db.close(); }
}, 60000);

it("ricalcola dalle timbrature e riporta le ore di cantiere, con lo straordinario oltre l'orario", async () => {
  const { db, verifica, sistema, giorni } = await prepara();
  try {
    const ordine = crypto.randomUUID();
    await db.query("insert into orders(id,company_id) values($1,$2)", [ordine, company]);
    for (const [ora, tipo] of [["08:00", "entrata"], ["17:00", "uscita"]]) await db.query("insert into hr_timbrature(company_id,profilo_id,data_evento,ora_evento,tipo) values($1,$2,'2026-04-01',$3,$4)", [company, p(1), ora, tipo]);
    await db.query("insert into campo_rapportini(company_id,order_id,data_lavoro,stato,presenze,role_type) values($1,$2,'2026-04-02','approvato',$3,'employee')", [company, ordine, JSON.stringify([{ employee_id: p(2), ore: 10 }])]);
    expect((await verifica()).riepilogo.map((r) => r.tipo)).toEqual(expect.arrayContaining(["timbratura_orfana", "rapportino_da_consolidare"]));

    expect(await sistema("timbratura_orfana", [{ profilo: p(1) }])).toBe(1);
    expect(await giorni(p(1))).toEqual(["04-01 presente 9/1"]);
    // Un giorno che il controllo non segnala non si scrive, nemmeno se lo si chiede.
    expect(await sistema("rapportino_da_consolidare", [{ profilo: p(2), data: "2026-04-02", ore: 10 }, { profilo: p(2), data: "2026-04-03", ore: 8 }, { profilo: p(2) }])).toBe(1);
    expect(await giorni(p(2))).toEqual(["04-02 presente 10/2"]);
    await expect(sistema("rapportino_da_consolidare", [{ profilo: p(2), data: "2026-04-02", ore: 30 }])).resolves.toBe(0); // già scritta
  } finally { await db.close(); }
}, 60000);

it("rispetta permessi, altre aziende e mesi chiusi", async () => {
  const { db, sistema } = await prepara();
  try {
    await expect(sistema("giornata_mancante", [{ profilo: p(1) }], altra)).rejects.toThrow("non autorizzata");
    await expect(sistema("calendario", [{ profilo: p(1) }])).rejects.toThrow("non valida");
    await expect(sistema("giornata_mancante", [])).rejects.toThrow("non valida");
    await db.exec("set test.readonly='true'");
    await expect(sistema("giornata_mancante", [{ profilo: p(1) }])).rejects.toThrow("non autorizzata");
    await db.exec("set test.readonly='false'");
    await db.query("insert into hr_chiusure_mensili values($1,'2026-04-01','chiuso')", [company]);
    await expect(sistema("giornata_mancante", [{ profilo: p(1) }])).rejects.toThrow("chiuso");
    for (const [f, v] of [["private.hr_compila_da_orario(uuid,date,date,uuid)", false], ["public.hr_sistema_giornate_mese(uuid,date,text,jsonb)", true]] as const)
      expect((await db.query<{ v: boolean }>(`select has_function_privilege('authenticated','${f}','execute') v`)).rows[0].v).toBe(v);
    expect((await db.query<{ v: boolean }>("select has_function_privilege('anon','public.hr_sistema_giornate_mese(uuid,date,text,jsonb)','execute') v")).rows[0].v).toBe(false);
  } finally { await db.close(); }
}, 60000);
