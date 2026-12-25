/**
 * Il primo invio dei «Messaggi programmati» parte all'orario scelto (24/12/2026).
 *
 * Fino ad allora il wizard scriveva `next_run_at = adesso + 5 minuti` e il runner spediva subito:
 * un «Lun-Ven 07:00» creato alle 22 arrivava alle 22:05, e un messaggio riacceso dopo giorni in
 * bozza partiva entro dieci minuti. Ora la data la scrive il database.
 *
 * Qui girano la migrazione vera, le funzioni del runner e il suo `runScheduledBatch`, su un
 * Postgres in memoria. L'invio è finto: raccoglie i destinatari, non spedisce niente.
 */
import { PGlite } from "@electric-sql/pglite";
import { existsSync, readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { runScheduledBatch } from "../../../supabase/functions/automation-bulk-scheduler-runner/batch";
import { BULK_SCHEDULE_TEMPLATES, bulkTemplateToFlowPayload } from "@/lib/automations/bulkScheduleTemplates";

// In migrations-pending finché non viene applicata, poi in migrations.
const NOME = "20300128153700_messaggi_programmati_prossimo_invio.sql";
const migrazione = readFileSync(
  [`supabase/migrations/${NOME}`, `supabase/migrations-pending/${NOME}`].find((p) => existsSync(p))!, "utf8");
const leggi = (file: string) => readFileSync(`supabase/migrations/${file}`, "utf8");
const pezzo = (testo: string, da: string, a: string) => {
  const inizio = testo.indexOf(da);
  const fine = testo.indexOf(a, inizio);
  if (inizio < 0 || fine < 0) throw new Error(`Pezzo non trovato: ${da}`);
  return testo.slice(inizio, fine + a.length);
};

const AZIENDA = "00000000-0000-4000-8000-000000000001";
const OPERAIO = "00000000-0000-4000-8000-000000000002";
const db = new PGlite();

beforeAll(async () => {
  const cestino = leggi("20280919090000_automazioni_cestino.sql");
  await db.exec(`
    set timezone = 'UTC';
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema private; grant usage on schema private to service_role, authenticated;
    create schema auth;
    create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
    create table public.profiles(id uuid primary key, company_id uuid, first_name text, email text, is_blocked boolean);
    create table public.user_roles(user_id uuid, role text);
    create table public.internal_chat_messages(id uuid, company_id uuid);
    create table public.automation_queue(flow_id uuid, status text, updated_at timestamptz);
    create table public.automation_enrollments(flow_id uuid, status text, updated_at timestamptz);
    create table public.automation_flows(
      id uuid primary key default gen_random_uuid(), company_id uuid not null, name text not null,
      status text not null default 'draft', bulk_trigger_config jsonb, updated_at timestamptz default now(),
      deleted_at timestamptz, deleted_by uuid, stato_prima_eliminazione text);
  `);
  const originale = leggi("20260520153431_bulk_scheduler_messaging.sql");
  await db.exec(pezzo(originale, "CREATE TABLE IF NOT EXISTS public.bulk_scheduler_runs", "\n);")
    .replace("REFERENCES public.companies(id) ON DELETE CASCADE", ""));
  await db.exec(pezzo(originale, "CREATE OR REPLACE FUNCTION public.bulk_scheduler_resolve_targets", "$$;"));
  await db.exec(leggi("20290502081900_bulk_scheduler_ripresa_destinatari.sql"));
  await db.exec(pezzo(cestino, "create or replace function public.automazione_cestino_stato()", "$$;"));
  await db.exec(pezzo(cestino, "create trigger trg_automazione_cestino_stato", "automazione_cestino_stato();"));
  // Due volte: dev'essere idempotente.
  await db.exec(`begin; ${migrazione} commit;`);
  await db.exec(`begin; ${migrazione} commit;`);
  await db.exec(`
    grant select, insert, update, delete on all tables in schema public to service_role, authenticated;
    insert into public.profiles values ('${OPERAIO}', '${AZIENDA}', 'Mario', 'mario@example.test', false);
    insert into public.user_roles values ('${OPERAIO}', 'worker');
  `);
}, 60_000);
afterAll(() => db.close());
beforeEach(() => db.exec("reset role; delete from public.automation_flows;"));

/** Un istante detto in ora di Roma, com'è scritto sull'orologio. */
const roma = (d: Date | string) => new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Europe/Rome", dateStyle: "short", timeStyle: "short",
}).format(new Date(d));
const giornoRoma = (d: Date) => new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Rome", weekday: "short" }).format(d);

const prossima = async (cron: string, dopo: string, fuso = "Europe/Rome") => {
  const { rows } = await db.query<{ t: Date | null }>(
    "select private.cron_prossima_occorrenza($1, $2, $3) as t", [cron, fuso, dopo]);
  return rows[0].t;
};

describe("la prossima occorrenza, in ora italiana", () => {
  // 21/12/2026 è un lunedì. D'inverno Roma è +01:00, d'estate +02:00.
  it.each([
    ["Lun-Ven 07:00 creato alle 06:00 → oggi", "0 7 * * 1-5", "2026-12-23T06:00:00+01:00", "2026-12-23 07:00"],
    ["Lun-Ven 07:00 creato alle 22:00 → domani", "0 7 * * 1-5", "2026-12-23T22:00:00+01:00", "2026-12-24 07:00"],
    ["Lun-Ven 07:00 creato alle 07:00 precise → domani", "0 7 * * 1-5", "2026-12-23T07:00:00+01:00", "2026-12-24 07:00"],
    ["Lun-Ven 07:00 creato venerdì sera → lunedì", "0 7 * * 1-5", "2026-12-18T22:00:00+01:00", "2026-12-21 07:00"],
    ["Lun-Ven 07:00 creato sabato → lunedì", "0 7 * * 1-5", "2026-12-19T10:00:00+01:00", "2026-12-21 07:00"],
    ["Lun-Ven 07:00 creato domenica alle 06:00 → lunedì", "0 7 * * 1-5", "2026-12-20T06:00:00+01:00", "2026-12-21 07:00"],
    ["Ogni giorno 07:00 creato sabato sera → domenica", "0 7 * * *", "2026-12-19T22:00:00+01:00", "2026-12-20 07:00"],
    ["Lunedì 08:00 creato lunedì alle 09:00 → lunedì dopo", "0 8 * * 1", "2026-12-21T09:00:00+01:00", "2026-12-28 08:00"],
    ["Venerdì 17:00 creato lunedì → venerdì", "0 17 * * 5", "2026-12-21T09:00:00+01:00", "2026-12-25 17:00"],
    ["1° del mese 09:00 creato il 1° alle 08:00 → oggi", "0 9 1 * *", "2026-12-01T08:00:00+01:00", "2026-12-01 09:00"],
    ["1° del mese 09:00 creato il 1° alle 10:00 → mese dopo", "0 9 1 * *", "2026-11-01T10:00:00+01:00", "2026-12-01 09:00"],
    ["1° del mese 09:00 creato a fine dicembre → 1° gennaio", "0 9 1 * *", "2026-12-24T19:00:00+01:00", "2027-01-01 09:00"],
    ["il 31 salta i mesi corti", "0 9 31 * *", "2027-01-31T10:00:00+01:00", "2027-03-31 09:00"],
    ["il 29 febbraio aspetta l'anno bisestile", "0 9 29 2 *", "2026-12-24T10:00:00+01:00", "2028-02-29 09:00"],
    ["dopo mezzanotte a Roma ma non ancora a Londra", "30 0 * * *", "2026-07-01T00:10:00+02:00", "2026-07-01 00:30"],
    ["più orari nello stesso giorno: il primo che manca", "0,30 7,12 * * *", "2026-12-23T07:10:00+01:00", "2026-12-23 07:30"],
    ["ogni quarto d'ora", "*/15 * * * *", "2026-12-23T07:46:00+01:00", "2026-12-23 08:00"],
    ["domenica scritta 7", "0 8 * * 7", "2026-12-23T07:46:00+01:00", "2026-12-27 08:00"],
    ["giorni scritti per nome", "0 7 * * MON-FRI", "2026-12-19T10:00:00+01:00", "2026-12-21 07:00"],
    ["giorno del mese o giorno della settimana: basta uno", "0 9 15 * 1", "2026-12-08T10:00:00+01:00", "2026-12-14 09:00"],
  ])("%s", async (_caso, cron, dopo, attesa) => {
    expect(roma((await prossima(cron, dopo))!)).toBe(attesa);
  });

  it("le 07:00 restano le 07:00 quando entra e quando esce l'ora legale", async () => {
    // Domenica 28 marzo 2027 si va avanti di un'ora, domenica 31 ottobre 2027 indietro.
    expect((await prossima("0 7 * * *", "2027-03-27T06:00:00+01:00"))!.toISOString()).toBe("2027-03-27T06:00:00.000Z");
    expect((await prossima("0 7 * * *", "2027-03-27T22:00:00+01:00"))!.toISOString()).toBe("2027-03-28T05:00:00.000Z");
    expect((await prossima("0 7 * * *", "2027-10-30T06:00:00+02:00"))!.toISOString()).toBe("2027-10-30T05:00:00.000Z");
    expect((await prossima("0 7 * * *", "2027-10-30T22:00:00+02:00"))!.toISOString()).toBe("2027-10-31T06:00:00.000Z");
    // Creato venerdì, parte lunedì: nel mezzo c'è il cambio dell'ora.
    expect((await prossima("0 7 * * 1-5", "2027-03-26T22:00:00+01:00"))!.toISOString()).toBe("2027-03-29T05:00:00.000Z");
  });

  it("un orario che il cambio dell'ora salta o ripete parte una volta sola", async () => {
    const salta = await prossima("30 2 * * *", "2027-03-28T00:30:00+01:00");
    expect(roma(salta!)).toBe("2027-03-28 03:30");
    expect(roma((await prossima("30 2 * * *", salta!.toISOString()))!)).toBe("2027-03-29 02:30");
    const ripete = await prossima("30 2 * * *", "2027-10-31T00:30:00+02:00");
    expect(roma(ripete!)).toBe("2027-10-31 02:30");
    expect(roma((await prossima("30 2 * * *", ripete!.toISOString()))!)).toBe("2027-11-01 02:30");
  });

  it("capisce l'orario di tutti i modelli pronti", async () => {
    for (const m of BULK_SCHEDULE_TEMPLATES) {
      expect(await prossima(m.config.cron, "2026-12-23T12:00:00+01:00"), m.name).not.toBeNull();
    }
  });

  it.each(["", "domani", "0 7 * *", "0 0 7 * * *", "60 7 * * *", "0 24 * * *", "0 7 0 * *", "0 7 * 13 *", "0 7 * * 8",
    "0 7 * * 5-1", "*/0 7 * * *", "0 7 1,,2 * *", "0 7 30 2 *", "@daily"])("«%s» non è un orario", async (cron) => {
    expect(await prossima(cron, "2026-12-23T12:00:00+01:00")).toBeNull();
  });
});

// ── Trigger e runner ────────────────────────────────────────────────────────

/** Un cron giornaliero all'ora di Roma spostata di `minuti` da adesso. */
function cronFra(minuti: number) {
  const [ora, minuto] = roma(new Date(Date.now() + minuti * 60_000)).slice(11).split(":").map(Number);
  return `${minuto} ${ora} * * *`;
}
const config = (cron: string, resto: Record<string, unknown> = {}) => ({
  type: "bulk_scheduler", cron, timezone: "Europe/Rome", target: { type: "all_workers", value: null as null },
  channels: [{ type: "silvio_chat" }], template: { mode: "static", body: "Ciao" }, next_run_at: null as null, last_run_at: null as null, ...resto,
});
type Config = { cron: string; next_run_at: string | null; last_run_at: string | null };

const crea = async (cfg: Record<string, unknown>, status = "published") => (await db.query<{ id: string }>(
  "insert into public.automation_flows(company_id, name, status, bulk_trigger_config) values ($1, 'Briefing', $2, $3) returning id",
  [AZIENDA, status, cfg])).rows[0].id;
const leggiConfig = async (id: string) => (await db.query<{ c: Config }>(
  "select bulk_trigger_config as c from public.automation_flows where id = $1", [id])).rows[0].c;
const cambia = (id: string, sql: string) => db.query(`update public.automation_flows set ${sql} where id = $1`, [id]);
/** Come il ripristino di un'azienda dal backup: scrive a trigger spenti. */
const cambiaSenzaTrigger = async (id: string, prossimo: string) => {
  await db.exec("alter table public.automation_flows disable trigger all");
  await db.query(`update public.automation_flows set bulk_trigger_config =
    bulk_trigger_config || jsonb_build_object('next_run_at', $2::timestamptz) where id = $1`, [id, prossimo]);
  await db.exec("alter table public.automation_flows enable trigger all");
};
const fa = (minuti: number) => new Date(Date.now() - minuti * 60_000).toISOString();

/** Un giro del runner, con le sue funzioni e i suoi diritti. Restituisce chi ha ricevuto il messaggio. */
async function giroDelRunner() {
  const ricevuto: string[] = [];
  await db.exec("set role service_role");
  try {
    const client = {
      rpc: async (nome: string, args: Record<string, unknown>) => {
        const chiavi = Object.keys(args);
        const { rows } = await db.query<{ r: unknown }>(
          `select public.${nome}(${chiavi.map((k, i) => `${k} => $${i + 1}`).join(", ")}) as r`, chiavi.map((k) => args[k]));
        return { data: rows[0].r, error: null as null };
      },
    };
    const { rows } = await db.query<{ flow_id: string; config: Config }>("select * from public.bulk_scheduler_due_flows()");
    for (const flusso of rows) {
      await runScheduledBatch<Config>(client, flusso.flow_id, flusso.config.next_run_at!, {
        maxTargets: 200, deadline: Infinity,
        nextRun: () => new Date(Date.now() + 86_400_000).toISOString(),
        send: async (_f, destinatario) => { ricevuto.push(destinatario.user_id); return "silvio_chat"; },
      });
    }
  } finally {
    await db.exec("reset role");
  }
  return ricevuto;
}

const traMinuti = (iso: string | null) => (new Date(iso!).getTime() - Date.now()) / 60_000;
const UN_GIORNO = 24 * 60;

describe("quando parte un messaggio programmato", () => {
  it("creato dopo l'orario di oggi: niente subito, parte domani a quell'ora", async () => {
    // Quello che scriveva il wizard: fra 5 minuti. E una data già scaduta, che partirebbe adesso.
    for (const vecchia of [new Date(Date.now() + 5 * 60_000).toISOString(), fa(1), null]) {
      const cron = cronFra(-90);
      const id = await crea(config(cron, { next_run_at: vecchia }));
      const { next_run_at } = await leggiConfig(id);
      expect(traMinuti(next_run_at)).toBeGreaterThan(UN_GIORNO - 90 - 62); // 60' di margine per il cambio dell'ora
      expect(traMinuti(next_run_at)).toBeLessThan(UN_GIORNO - 90 + 62);
      expect(roma(next_run_at!).slice(11)).toBe(roma(fa(90)).slice(11));
    }
    expect(await giroDelRunner()).toEqual([]);
  });

  it("creato prima dell'orario di oggi: parte all'orario, una volta sola", async () => {
    const id = await crea(config(cronFra(90)));
    const { next_run_at } = await leggiConfig(id);
    expect(traMinuti(next_run_at)).toBeGreaterThan(28);
    expect(traMinuti(next_run_at)).toBeLessThan(152);
    expect(await giroDelRunner()).toEqual([]);

    await cambiaSenzaTrigger(id, fa(9)); // arriva l'ora: il runner passa ogni dieci minuti
    expect(await giroDelRunner()).toEqual([OPERAIO]);
    const dopo = await leggiConfig(id);
    expect(traMinuti(dopo.next_run_at)).toBeGreaterThan(UN_GIORNO - 5);
    expect(dopo.last_run_at).not.toBeNull();
    expect(await giroDelRunner()).toEqual([]);
  });

  it("«Lun-Ven» non cade mai di sabato o domenica", async () => {
    const { next_run_at } = await leggiConfig(await crea(config("0 7 * * 1-5")));
    expect(["Mon", "Tue", "Wed", "Thu", "Fri"]).toContain(giornoRoma(new Date(next_run_at!)));
    expect(roma(next_run_at!).slice(11)).toBe("07:00");
  });

  it("in bozza non ha una data; riacceso dopo giorni riparte dalla prossima occorrenza", async () => {
    const id = await crea(config(cronFra(-90)));
    await cambia(id, "status = 'draft'");
    expect((await leggiConfig(id)).next_run_at).toBeNull();
    // Una bozza di prima della correzione: la data di tre giorni fa è rimasta scritta.
    await cambiaSenzaTrigger(id, fa(3 * UN_GIORNO));

    await cambia(id, "status = 'published'");
    expect(traMinuti((await leggiConfig(id)).next_run_at)).toBeGreaterThan(UN_GIORNO - 152);
    expect(await giroDelRunner()).toEqual([]);
  });

  it("ripristinato dal cestino, dove lo stato lo rimette un altro trigger", async () => {
    const id = await crea(config(cronFra(-90)));
    await cambia(id, "deleted_at = now()");
    await cambiaSenzaTrigger(id, fa(3 * UN_GIORNO));

    await cambia(id, "deleted_at = null");
    expect((await db.query("select status from public.automation_flows where id = $1", [id])).rows).toEqual([{ status: "published" }]);
    expect(traMinuti((await leggiConfig(id)).next_run_at)).toBeGreaterThan(UN_GIORNO - 152);
    expect(await giroDelRunner()).toEqual([]);
  });

  it("duplicato: la copia non eredita le date dell'originale e, accesa, aspetta il suo orario", async () => {
    const copia = await crea(config(cronFra(-90), { next_run_at: fa(5), last_run_at: fa(UN_GIORNO) }), "draft");
    expect(await leggiConfig(copia)).toMatchObject({ next_run_at: null, last_run_at: null });
    await cambia(copia, "status = 'published'");
    expect(traMinuti((await leggiConfig(copia)).next_run_at)).toBeGreaterThan(UN_GIORNO - 152);
    expect(await giroDelRunner()).toEqual([]);
  });

  it("cambiando l'orario di un messaggio acceso la data si ricalcola, anche all'indietro", async () => {
    const id = await crea(config(cronFra(600)));
    await cambia(id, `bulk_trigger_config = bulk_trigger_config || '{"cron": "${cronFra(90)}"}'`);
    expect(traMinuti((await leggiConfig(id)).next_run_at)).toBeLessThan(152);
  });

  it("cambiando altro la data resta, e una copia vecchia della configurazione non la riporta indietro", async () => {
    const id = await crea(config(cronFra(90)));
    const { next_run_at } = await leggiConfig(id);
    await cambia(id, "name = 'Nuovo nome'");
    for (const vecchia of [`'${fa(30)}'`, "null"]) {
      await cambia(id, `bulk_trigger_config = bulk_trigger_config || jsonb_build_object('next_run_at', ${vecchia})`);
      expect((await leggiConfig(id)).next_run_at).toBe(next_run_at);
    }
    expect(await giroDelRunner()).toEqual([]);
  });

  it("un orario impossibile non si pubblica, e il motivo è in italiano", async () => {
    await expect(crea(config("alle sette"))).rejects.toMatchObject({
      code: "23514", message: expect.stringContaining("L'orario del messaggio programmato non è valido") });
    const bozza = await crea(config("alle sette"), "draft");
    await expect(cambia(bozza, "status = 'published'")).rejects.toMatchObject({ code: "23514" });
  });

  it("non tocca le altre automazioni", async () => {
    const { rows } = await db.query<{ c: unknown }>(
      "insert into public.automation_flows(company_id, name, status) values ($1, 'Flusso', 'published') returning bulk_trigger_config as c", [AZIENDA]);
    expect(rows[0].c).toBeNull();
  });
});

describe("un'occorrenza arretrata", () => {
  it("scaduta da più di 2 ore e mai iniziata: non parte, resta scritto, passa alla successiva", async () => {
    const id = await crea(config(cronFra(-90)));
    await cambiaSenzaTrigger(id, fa(3 * UN_GIORNO)); // per esempio un'azienda ripristinata dal backup
    expect(await giroDelRunner()).toEqual([]);
    expect(traMinuti((await leggiConfig(id)).next_run_at)).toBeGreaterThan(UN_GIORNO - 152);
    const { rows } = await db.query("select status, sent_ok, error_summary from public.bulk_scheduler_runs where flow_id = $1", [id]);
    expect(rows).toEqual([{ status: "failed", sent_ok: 0, error_summary: "Non inviato: l'orario era passato da più di 2 ore" }]);
    expect(await giroDelRunner()).toEqual([]);
  });

  it("in ritardo di un'ora parte lo stesso", async () => {
    const id = await crea(config(cronFra(90)));
    await cambiaSenzaTrigger(id, fa(60));
    expect(await giroDelRunner()).toEqual([OPERAIO]);
  });

  it("già iniziata e rimasta a metà: si finisce anche dopo 2 ore", async () => {
    const id = await crea(config(cronFra(90)));
    const scadenza = fa(180);
    await cambiaSenzaTrigger(id, scadenza);
    await db.query(`with giro as (
        insert into public.bulk_scheduler_runs(flow_id, company_id, scheduled_for, config_snapshot)
        values ($1, $2, $3, '{}') returning id)
      insert into public.bulk_scheduler_deliveries(run_id, user_id) select id, $4 from giro`, [id, AZIENDA, scadenza, OPERAIO]);
    expect(await giroDelRunner()).toEqual([OPERAIO]);
  });
});

describe("chi scrive la data", () => {
  it("le funzioni non sono chiamabili dal browser", async () => {
    const { rows } = await db.query<{ ruolo: string; f: string; ok: boolean }>(`
      select r as ruolo, p.oid::regprocedure::text as f, has_function_privilege(r, p.oid, 'execute') as ok
      from pg_proc p cross join unnest(array['anon', 'authenticated']) r
      where p.proname in ('cron_valori', 'cron_prossima_occorrenza', 'messaggio_programmato_prossimo_invio', 'bulk_scheduler_acquire')`);
    expect(rows).toHaveLength(8);
    expect(rows.filter((r) => r.ok)).toEqual([]);
  });

  it("wizard e modelli non mettono più una data di comodo", () => {
    const wizard = readFileSync("src/components/automazioni/BulkScheduleWizard.tsx", "utf8");
    expect(wizard).toContain("next_run_at: null");
    expect(wizard).not.toMatch(/Date\.now\(\)/);
    const flusso = bulkTemplateToFlowPayload(BULK_SCHEDULE_TEMPLATES[0], { company_id: AZIENDA, created_by: OPERAIO });
    expect(flusso.bulk_trigger_config.next_run_at).toBeNull();
  });
});
