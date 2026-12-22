import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { setup } from "../fixtures/hrSaldoUnicoSetup";

const company = "10000000-0000-4000-8000-000000000001";
const id = (n: number) => `10000000-0000-4000-8000-0000000002${String(n).padStart(2, "0")}`;
const sql = (nome: string) => readFileSync(`supabase/migrations/${nome}`, "utf8");
const GIORNO = "2026-04-01";

type Db = Awaited<ReturnType<typeof setup>>;
async function prepara(prima?: (db: Db) => Promise<unknown>) {
  const db = await setup();
  await db.exec(`delete from hr_richieste;
    alter table hr_profili add column if not exists employee_id uuid,add column if not exists data_assunzione date,add column if not exists data_cessazione date;
    alter table hr_giornate add unique(profilo_id,data);alter table hr_giornate alter column source set default 'manual';alter table hr_giornate alter column bloccata set default false;alter table hr_giornate alter column stato set default 'presente';
    create schema if not exists private;
    create table hr_personale_regole(company_id uuid primary key);
    create table hr_chiusure_mensili(company_id uuid,mese date,stato text);
    alter table hr_profili add column if not exists pausa_pranzo_inizio time,add column if not exists pausa_pranzo_fine time,add column if not exists pausa_pranzo_minuti integer,add column if not exists orario_inizio time,add column if not exists orario_fine time;
    alter table hr_giornate add column if not exists prima_entrata time,add column if not exists ultima_uscita time;
    create table hr_timbrature(id uuid primary key default gen_random_uuid(),company_id uuid,profilo_id uuid,data_evento date,ora_evento time,tipo text);
    create table campo_rapportini(id uuid primary key default gen_random_uuid(),company_id uuid,user_id uuid,data_lavoro date,stato text,annullato_at timestamptz,presenze jsonb,ore_lavorate numeric,ore_straordinario numeric,presenze_registrate jsonb);
    create function campo_presenze_effettive(p campo_rapportini) returns jsonb language sql as $$select coalesce(p.presenze,'[]'::jsonb)$$;
    delete from hr_contratti_configurati;`);
  await db.exec(sql("20290901460000_hr_orario_pausa.sql"));
  await db.exec(`create or replace function calcola_giornata_hr() returns trigger language plpgsql as $$begin
      if tg_op in ('INSERT','UPDATE') then perform ricalcola_giornata_hr(new.profilo_id,new.data_evento);end if;
      if tg_op='DELETE' then perform ricalcola_giornata_hr(old.profilo_id,old.data_evento);end if;return coalesce(new,old);end$$;
    create trigger trg_calcola_giornata_hr after insert or update or delete on hr_timbrature for each row execute function calcola_giornata_hr()`);
  await prima?.(db);
  const nuova = sql("20300103090000_presenze_dai_rapportini.sql");
  await db.exec(`begin;${nuova};commit`);
  await db.exec(`begin;${nuova};commit`); // si può rilanciare
  await db.exec("create trigger aa_hr_timbratura_vince after insert on hr_timbrature for each row execute function private.hr_timbratura_vince()");
  if (!prima) await persone(db);
  const rapportino = async (ore: Record<string, number>, stato = "approvato", giorno = GIORNO) => (await db.query<{ id: string }>(
    "insert into campo_rapportini(company_id,data_lavoro,stato,presenze_registrate) values($1,$2,$3,$4) returning id",
    [company, giorno, stato, stato === "approvato" ? JSON.stringify(Object.entries(ore).map(([employee_id, o]) => ({ employee_id, ore: o }))) : null])).rows[0].id;
  const giorni = async (chi = id(1)) => (await db.query<{ s: string; o: number; x: number; f: string }>(
    "select stato s,ore_lavorate::float o,ore_straordinario::float x,source f from hr_giornate where profilo_id=$1 order by data", [chi])).rows.map((r) => `${r.s} ${r.o} +${r.x} ${r.f}`);
  return { db, rapportino, giorni };
}

const persone = (db: Db) => db.query("insert into hr_profili(id,company_id,nome,cognome,ore_giornaliere,employee_id) values($1,$2,'Mario','Rossi',8,$3),($4,$2,'Luca','Bianchi',8,$5)", [id(1), company, id(11), id(2), id(12)]);
const timbra = (db: Db, chi: string, ...ore: [string, string][]) => ore.reduce<Promise<unknown>>((p, [ora, tipo]) => p.then(() => db.query("insert into hr_timbrature(company_id,profilo_id,data_evento,ora_evento,tipo) values($1,$2,$3,$4,$5)", [company, chi, GIORNO, ora, tipo])), Promise.resolve());

it("approvare segna la presenza, più cantieri si sommano, ritirare la toglie", async () => {
  const { db, rapportino, giorni } = await prepara();
  try {
    const attesa = await rapportino({}, "inviato");
    expect(await giorni()).toEqual([]); // solo inviato: niente
    await db.query("update campo_rapportini set stato='approvato',presenze_registrate=$2 where id=$1", [attesa, JSON.stringify([{ employee_id: id(11), ore: 5 }, { employee_id: id(12), ore: 8 }, { nome: "Ditta esterna", ore: 8 }])]);
    expect(await giorni()).toEqual(["presente 5 +0 campo"]);
    expect(await giorni(id(2))).toEqual(["presente 8 +0 campo"]);
    const altro = await rapportino({ [id(11)]: 4.5 });
    expect(await giorni()).toEqual(["presente 9.5 +1.5 campo"]);
    await db.query("update campo_rapportini set presenze_registrate=$2 where id=$1", [altro, JSON.stringify([{ employee_id: id(11), ore: 3 }])]);
    expect(await giorni()).toEqual(["presente 8 +0 campo"]);
    await db.query("update campo_rapportini set stato='inviato',presenze_registrate=null where id=$1", [altro]);
    expect(await giorni()).toEqual(["presente 5 +0 campo"]);
    await db.query("delete from campo_rapportini where id=$1", [attesa]);
    expect(await giorni()).toEqual([]);
    expect(await giorni(id(2))).toEqual([]);
  } finally { await db.close(); }
}, 60000);

it("la timbratura buona vince prima e dopo; tolta, tornano le ore del rapportino", async () => {
  const { db, rapportino, giorni } = await prepara();
  try {
    await timbra(db, id(2), ["07:00", "entrata"], ["16:00", "uscita"]);
    await rapportino({ [id(11)]: 8, [id(12)]: 8 });
    expect(await giorni(id(2))).toEqual(["presente 9 +1 manual"]);
    await timbra(db, id(1), ["08:00", "entrata"], ["15:00", "uscita"]);
    expect(await giorni()).toEqual(["presente 7 +0 manual"]);
    expect((await db.query<{ a: boolean }>("select anomalia a from hr_giornate where profilo_id=$1", [id(1)])).rows[0].a).toBe(false);
    await db.query("delete from hr_timbrature where profilo_id=$1", [id(1)]);
    expect(await giorni()).toEqual(["presente 8 +0 campo"]);
  } finally { await db.close(); }
}, 60000);

it("timbrature che non fanno una giornata: valgono le ore del rapportino, segnalate", async () => {
  const { db, rapportino, giorni } = await prepara();
  const segno = async (chi: string) => (await db.query<{ m: string | null }>("select case when anomalia then anomalia_motivo end m from hr_giornate where profilo_id=$1", [chi])).rows[0].m;
  try {
    await timbra(db, id(1), ["20:21", "entrata"], ["20:22", "uscita"]); // entrata e uscita di fila
    await timbra(db, id(2), ["07:00", "entrata"]); // uscita dimenticata
    const r = await rapportino({ [id(11)]: 8, [id(12)]: 9 });
    expect(await giorni()).toEqual(["presente 8 +0 campo"]); expect(await segno(id(1))).toContain("Timbrature incomplete");
    expect(await giorni(id(2))).toEqual(["presente 9 +1 campo"]);
    await timbra(db, id(2), ["15:30", "uscita"]); // l'uscita arriva: torna la timbratura
    expect(await giorni(id(2))).toEqual(["presente 8.5 +0.5 manual"]); expect(await segno(id(2))).toBeNull();
    await db.query("delete from campo_rapportini where id=$1", [r]);
    expect(await giorni()).toEqual(["presente 0.02 +0 manual"]); expect(await segno(id(1))).toBeNull();
  } finally { await db.close(); }
}, 60000);

it("tre operai con 8 ore danno tre presenze da 8, e una correzione fatta da un altro automatismo si vede", async () => {
  const { db, rapportino, giorni } = await prepara();
  try {
    await db.query("insert into hr_profili(id,company_id,nome,cognome,ore_giornaliere,employee_id) values($1,$2,'Ion','Popa',8,$3)", [id(3), company, id(13)]);
    await db.exec(`create function ricopia() returns trigger language plpgsql as $$begin if new.stato='approvato' then new.presenze_registrate:=new.presenze;end if;return new;end$$;
      create trigger a_ricopia before update on campo_rapportini for each row execute function ricopia()`);
    const r = await rapportino({}, "inviato");
    const scrivi = (ore: number) => JSON.stringify([11, 12, 13].map((n) => ({ employee_id: id(n), ore })));
    await db.query("update campo_rapportini set presenze=$2,stato='approvato' where id=$1", [r, scrivi(8)]);
    for (const chi of [1, 2, 3]) expect(await giorni(id(chi))).toEqual(["presente 8 +0 campo"]);
    await db.query("update campo_rapportini set presenze=$2 where id=$1", [r, scrivi(6)]);
    for (const chi of [1, 2, 3]) expect(await giorni(id(chi))).toEqual(["presente 6 +0 campo"]);
    await db.query("update campo_rapportini set data_lavoro='2026-04-02' where id=$1", [r]);
    expect((await db.query("select data::text d,count(*)::int n from hr_giornate group by 1")).rows).toEqual([{ d: "2026-04-02", n: 3 }]);
  } finally { await db.close(); }
}, 60000);

it("alla partenza recupera gli approvati da novembre 2026, non quelli di prima", async () => {
  const { db, giorni } = await prepara(async (d) => {
    await persone(d);
    for (const [giorno, ore] of [["2026-10-30", "8"], ["2026-11-03", "8"], ["2026-12-01", "7,5"]])
      await d.query("insert into campo_rapportini(company_id,data_lavoro,stato,presenze) values($1,$2,'approvato',$3)", [company, giorno, JSON.stringify([{ employee_id: id(11), ore }])]);
  });
  try { expect(await giorni()).toEqual(["presente 8 +0 campo", "presente 7.5 +0 campo"]); } finally { await db.close(); }
}, 60000);

it("ferie, correzioni a mano, mesi chiusi, doppie schede e regola spenta non si toccano", async () => {
  const { db, rapportino, giorni } = await prepara();
  try {
    const metti = (stato: string, ore: number, source: string, bloccata: boolean) => db.query("insert into hr_giornate(company_id,profilo_id,data,stato,ore_previste,ore_lavorate,ore_straordinario,source,bloccata) values($1,$2,$3,$4,8,$5,0,$6,$7)", [company, id(1), GIORNO, stato, ore, source, bloccata]);
    const pulisci = () => db.exec("delete from campo_rapportini;delete from hr_giornate;delete from hr_richieste;delete from hr_personale_regole;delete from hr_chiusure_mensili");
    for (const [stato, ore, source, bloccata, atteso] of [
      ["ferie", 0, "hr_richiesta", true, "ferie 0 +0 hr_richiesta"], ["presente", 6, "manual", true, "presente 6 +0 manual"], ["presente", 0, "manual", true, "presente 0 +0 manual"],
      ["presente", 8, "orario", true, "presente 4 +0 campo"], ["permesso", 0, "hr_richiesta", false, "permesso 4 +0 hr_richiesta"]] as const) {
      await metti(stato, ore, source, bloccata); await rapportino({ [id(11)]: 4 });
      expect(await giorni(), `${stato} ${source}`).toEqual([atteso]); await pulisci();
    }
    await db.query("insert into hr_richieste(id,company_id,profilo_id,tipo,data_inizio,data_fine,stato) values(gen_random_uuid(),$1,$2,'malattia',$3,$3,'approvata')", [company, id(1), GIORNO]);
    await rapportino({ [id(11)]: 8 }); expect(await giorni()).toEqual([]); await pulisci();
    await db.query("insert into hr_chiusure_mensili values($1,'2026-04-01','chiuso')", [company]);
    await rapportino({ [id(11)]: 8 }); expect(await giorni()).toEqual([]); await pulisci();
    await db.query("insert into hr_personale_regole(company_id,presenze_da_rapportini) values($1,false)", [company]);
    await rapportino({ [id(11)]: 8 }); expect(await giorni()).toEqual([]); await pulisci();
    await db.query("update hr_profili set employee_id=$1 where id=$2", [id(11), id(2)]);
    await rapportino({ [id(11)]: 8 }); expect(await giorni()).toEqual([]);
    for (const f of ["hr_giornata_da_rapportini(uuid,uuid,date)", "hr_rapportino_su_presenze()"])
      expect((await db.query<{ v: boolean }>(`select has_function_privilege('authenticated','private.${f}','execute') v`)).rows[0].v).toBe(false);
  } finally { await db.close(); }
}, 60000);

it("se la presenza non si scrive, l'approvazione passa lo stesso", async () => {
  const { db, rapportino, giorni } = await prepara();
  try {
    await db.exec("create function rompi() returns trigger language plpgsql as $$begin raise exception 'no';end$$;create trigger rompi before insert on hr_giornate for each row execute function rompi()");
    expect(await rapportino({ [id(11)]: 8 })).toBeTruthy();
    expect(await giorni()).toEqual([]);
  } finally { await db.close(); }
}, 60000);
