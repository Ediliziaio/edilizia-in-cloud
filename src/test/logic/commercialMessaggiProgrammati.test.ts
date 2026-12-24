/**
 * I «Messaggi programmati» nelle aziende con regole commerciali o prenotazioni (24/12/2026).
 *
 * A fine giro il runner scrive sul flusso la data del prossimo invio. In quelle aziende
 * `commercial_flow_editor_guard` la prendeva per una modifica dell'automazione senza un utente
 * verificato e la rifiutava (42501): partiva il primo messaggio e poi più nessuno.
 *
 * Qui girano le migrazioni commerciali vere, le funzioni del runner e il suo `runScheduledBatch`,
 * su un Postgres in memoria. L'invio è finto: raccoglie i destinatari, non spedisce niente.
 */
import { PGlite } from "@electric-sql/pglite";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { runScheduledBatch } from "../../../supabase/functions/automation-bulk-scheduler-runner/batch";

const leggi = (file: string) => readFileSync(`supabase/migrations/${file}`, "utf8");
// In migrations-pending finché non vengono applicate, poi in migrations.
const nuova = (nome: string) => readFileSync(
  [`supabase/migrations/${nome}`, `supabase/migrations-pending/${nome}`].find((p) => existsSync(p))!, "utf8");
const pezzo = (testo: string, da: string, a: string) => {
  const inizio = testo.indexOf(da);
  const fine = testo.indexOf(a, inizio);
  if (inizio < 0 || fine < 0) throw new Error(`Pezzo non trovato: ${da}`);
  return testo.slice(inizio, fine + a.length);
};
const MIGRAZIONE = nuova("20300128153600_messaggi_programmati_data_dopo_invio.sql");
const PROSSIMO_INVIO = nuova("20300128153700_messaggi_programmati_prossimo_invio.sql");

const BASE = [
  "src/test/fixtures/commercial-integration-database.sql",
  "src/test/fixtures/commercial-email-scope.sql",
  "src/test/fixtures/commercial-resource-automation-fields.sql",
  "supabase/migrations/20271111000028_automation_assign_round_robin_state.sql",
  "supabase/migrations/20290311160000_team_calendars_atomic_booking.sql",
  "supabase/migrations/20290801123100_commercial_resource_access.sql",
  "supabase/migrations/20290801123200_commercial_booking_configuration.sql",
  "supabase/migrations/20290801123300_commercial_workflow_isolation.sql",
  "supabase/migrations/20290801123400_commercial_reporting_integrity.sql",
  "supabase/migrations/20290801123500_commercial_messaging_scope.sql",
  "supabase/migrations/20290801123600_commercial_automation_data_scope.sql",
  "src/test/fixtures/commercial-workflow-transitions.sql",
  "supabase/migrations/20290801123900_commercial_workflow_transitions.sql",
  "src/test/fixtures/commercial-flow-actor-openwa.sql",
  "supabase/migrations/20290801124100_commercial_flow_execution_actor.sql",
  "supabase/migrations/20290801124200_commercial_email_scope.sql",
  "supabase/migrations/20290802130200_commercial_automation_regression_fixes.sql",
];

const id = (n: number) => `30000000-0000-4000-a000-${String(n).padStart(12, "0")}`;
const [AZIENDA, TITOLARE, COLLEGA, PIPELINE, CALENDARIO] = [1, 2, 3, 4, 5].map(id);
const db = new PGlite();

const proprietario = () => db.exec("reset role; select set_config('request.jwt.claim.sub', '', false), set_config('request.headers', '', false)");
const utente = async (chi: string) => {
  await proprietario();
  await db.exec(`select set_config('request.jwt.claim.sub', '${chi}', false); set role authenticated`);
};
/** Una edge function: service role, con o senza l'utente verificato che l'ha chiamata. */
const server = async (delegato?: string) => {
  await proprietario();
  if (delegato) await db.query("select set_config('request.headers', $1, false)", [JSON.stringify({ "x-commercial-actor": delegato })]);
  await db.exec("set role service_role");
};

beforeAll(async () => {
  await db.exec("set timezone = 'UTC'");
  for (const file of BASE) await db.exec(readFileSync(file, "utf8"));
  // Senza questa correzione un'automazione nuova non si crea nemmeno (la riga appena creata).
  await db.exec(pezzo(leggi("20290801150100_regola_riga_appena_creata_guardiano.sql"),
    "CREATE OR REPLACE FUNCTION private.commercial_resource_exists", "$function$;"));
  const originale = leggi("20260520153431_bulk_scheduler_messaging.sql");
  await db.exec(`
    alter table public.automation_flows add column if not exists bulk_trigger_config jsonb,
      add column if not exists updated_at timestamptz default now(),
      add column if not exists deleted_at timestamptz;
    alter table public.profiles add column if not exists first_name text, add column if not exists email text;
    create table if not exists public.internal_chat_messages(id uuid, company_id uuid);
  `);
  await db.exec(pezzo(originale, "CREATE TABLE IF NOT EXISTS public.bulk_scheduler_runs", "\n);"));
  await db.exec(pezzo(originale, "CREATE OR REPLACE FUNCTION public.bulk_scheduler_resolve_targets", "$$;"));
  await db.exec(leggi("20290502081900_bulk_scheduler_ripresa_destinatari.sql"));
  // Due volte: devono essere idempotenti.
  for (const sql of [MIGRAZIONE, PROSSIMO_INVIO, MIGRAZIONE, PROSSIMO_INVIO]) await db.exec(`begin; ${sql} commit;`);
  await db.exec("grant select, insert, update, delete on all tables in schema public to service_role");
}, 120_000);
afterAll(() => db.close());

beforeEach(async () => {
  await proprietario();
  await db.exec(`
    truncate public.companies, public.marketing_pipelines, public.marketing_calendars, public.automation_flows, public.user_roles,
      public.staff_permissions, public.commercial_resource_policies, public.company_feature_overrides cascade;
    insert into public.companies(id) values ('${AZIENDA}');
    insert into public.profiles(id, company_id) values ('${TITOLARE}', '${AZIENDA}'), ('${COLLEGA}', '${AZIENDA}');
    insert into public.user_roles(user_id, role) values ('${TITOLARE}', 'company_admin'), ('${COLLEGA}', 'company_staff');
    insert into public.staff_permissions(user_id, company_id) values ('${COLLEGA}', '${AZIENDA}');
    insert into public.company_feature_overrides(company_id, feature_key, is_enabled) values ('${AZIENDA}', 'crm_advanced_access', true);
  `);
});

const conRegole = async () => {
  await db.query("insert into public.marketing_pipelines(id, company_id, name) values ($1, $2, 'Riservata')", [PIPELINE, AZIENDA]);
  await utente(TITOLARE);
  await db.query("select public.commercial_save_resource_access($1, 'pipeline', $2, $3)", [AZIENDA, PIPELINE,
    { mode: "users", grants: [{ subject_type: "user", subject_id: TITOLARE, effect: "allow", actions: ["view", "manage_automations"] }] }]);
  await proprietario();
};
const conPrenotazioni = async () => {
  await db.query(`insert into public.marketing_calendars(id, company_id, name, booking_settings)
    values ($1, $2, 'Sopralluoghi', '{"version": 1, "published": false}')`, [CALENDARIO, AZIENDA]);
};

type Config = { cron: string; next_run_at: string | null; last_run_at: string | null };
type Flusso = { c: Config; commercial_actor_id: string | null; updated_by: string | null };
const fa = (minuti: number) => new Date(Date.now() - minuti * 60_000).toISOString();

/** Il titolare crea dal wizard un messaggio acceso, che scatta ogni giorno alle 7. */
const crea = async () => {
  await utente(TITOLARE);
  const { rows } = await db.query<{ id: string }>(`insert into public.automation_flows(company_id, name, status, created_by, bulk_trigger_config)
    values ($1, 'Briefing', 'published', $2, $3) returning id`, [AZIENDA, TITOLARE, {
    type: "bulk_scheduler", cron: "0 7 * * *", timezone: "Europe/Rome", target: { type: "role", value: "company_admin" },
    channels: [{ type: "silvio_chat" }], template: { mode: "static", body: "Ciao" }, next_run_at: null as null, last_run_at: null as null,
  }]);
  await proprietario();
  return rows[0].id;
};
const leggiFlusso = async (flusso: string) => {
  await proprietario();
  return (await db.query<Flusso>("select bulk_trigger_config as c, commercial_actor_id, updated_by from public.automation_flows where id = $1", [flusso])).rows[0];
};
/** L'orologio non si sposta: si sposta la data, a trigger spenti, come se fosse arrivata l'ora. */
const arrivaLOra = async (flusso: string, minutiFa: number) => {
  await proprietario();
  await db.exec("alter table public.automation_flows disable trigger all");
  await db.query(`update public.automation_flows set bulk_trigger_config =
    bulk_trigger_config || jsonb_build_object('next_run_at', $2::timestamptz) where id = $1`, [flusso, fa(minutiFa)]);
  await db.exec("alter table public.automation_flows enable trigger all");
};

/** Un giro del runner, con le sue funzioni e i suoi diritti. Restituisce chi ha ricevuto il messaggio. */
async function giroDelRunner() {
  const ricevuto: string[] = [];
  await server();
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
    await proprietario();
  }
  return ricevuto;
}

describe.each([
  ["senza regole né prenotazioni", async () => {}],
  ["con regole commerciali", conRegole],
  ["con un calendario di prenotazione", conPrenotazioni],
])("un'azienda %s", (_caso, prepara) => {
  beforeEach(prepara);

  it("dopo il primo messaggio partono anche i successivi, uno per occorrenza", async () => {
    const flusso = await crea();
    const prima = await leggiFlusso(flusso);
    for (let giorno = 1; giorno <= 3; giorno++) {
      await arrivaLOra(flusso, 9);
      expect(await giroDelRunner()).toEqual([TITOLARE]);
      const { c } = await leggiFlusso(flusso);
      expect(new Date(c.next_run_at!).getTime()).toBeGreaterThan(Date.now());
      expect(new Date(c.last_run_at!).getTime()).toBeGreaterThan(Date.now() - 60_000);
      expect(await giroDelRunner()).toEqual([]);
    }
    const { rows } = await db.query("select status, sent_ok from public.bulk_scheduler_runs where flow_id = $1", [flusso]);
    expect(rows).toEqual(Array(3).fill({ status: "success", sent_ok: 1 }));
    // Il giro non cambia chi risulta responsabile dell'automazione.
    const dopo = await leggiFlusso(flusso);
    expect(dopo.commercial_actor_id).toBe(TITOLARE);
    expect([dopo.commercial_actor_id, dopo.updated_by]).toEqual([prima.commercial_actor_id, prima.updated_by]);
  });

  it("un'occorrenza arretrata si salta e la data avanza", async () => {
    const flusso = await crea();
    await arrivaLOra(flusso, 3 * 24 * 60);
    expect(await giroDelRunner()).toEqual([]);
    expect(new Date((await leggiFlusso(flusso)).c.next_run_at!).getTime()).toBeGreaterThan(Date.now());
  });
});

it("un messaggio rimasto fermo per il difetto riparte da solo, senza rispedire quello già arrivato", async () => {
  await conRegole();
  const flusso = await crea();
  // Com'era rimasto: consegnato giorni fa, giro mai chiuso, data ferma.
  await arrivaLOra(flusso, 3 * 24 * 60);
  const scadenza = (await leggiFlusso(flusso)).c.next_run_at;
  await db.query(`with giro as (
      insert into public.bulk_scheduler_runs(flow_id, company_id, scheduled_for, config_snapshot, lease_token, lease_until)
      select id, company_id, $2, bulk_trigger_config, gen_random_uuid(), now() - interval '5 minutes'
      from public.automation_flows where id = $1 returning id)
    insert into public.bulk_scheduler_deliveries(run_id, user_id, status, channel) select id, $3, 'sent', 'silvio_chat' from giro`,
  [flusso, scadenza, TITOLARE]);

  expect(await giroDelRunner()).toEqual([]);
  expect(new Date((await leggiFlusso(flusso)).c.next_run_at!).getTime()).toBeGreaterThan(Date.now());
  expect((await db.query("select status, sent_ok from public.bulk_scheduler_runs where flow_id = $1", [flusso])).rows)
    .toEqual([{ status: "success", sent_ok: 1 }]);

  await arrivaLOra(flusso, 9);
  expect(await giroDelRunner()).toEqual([TITOLARE]);
});

describe("il resto del guardiano non cambia", () => {
  beforeEach(conRegole);
  const cambia = (flusso: string, sql: string) => db.query(`update public.automation_flows set ${sql} where id = $1`, [flusso]);
  const DATE = `bulk_trigger_config = bulk_trigger_config || jsonb_build_object('next_run_at', now() + interval '3 days', 'last_run_at', now())`;

  it.each([
    ["l'orario", `bulk_trigger_config = jsonb_set(bulk_trigger_config, '{cron}', '"0 9 * * *"')`],
    ["il testo", `bulk_trigger_config = jsonb_set(bulk_trigger_config, '{template,body}', '"Altro"')`],
    ["i destinatari", `bulk_trigger_config = jsonb_set(bulk_trigger_config, '{target,value}', '"company_staff"')`],
    ["una data e il testo insieme", `bulk_trigger_config = jsonb_set(bulk_trigger_config, '{template,body}', '"Altro"') || jsonb_build_object('next_run_at', now() + interval '3 days')`],
    ["una data e lo stato insieme", `${DATE}, status = 'draft'`],
    ["una data e il responsabile insieme", `${DATE}, commercial_actor_id = null`],
    ["lo stato", "status = 'draft'"],
    ["la configurazione tolta", "bulk_trigger_config = null"],
    ["il resto del flusso", `config_json = '{"altro": true}'`],
  ])("il server senza un utente verificato non cambia %s", async (_cosa, sql) => {
    const flusso = await crea();
    await server();
    await expect(cambia(flusso, sql)).rejects.toMatchObject({ code: "42501", message: "Verified automation editor required" });
  });

  it("chi non può gestire le automazioni non sposta le date, né dal browser né attraverso il server", async () => {
    const flusso = await crea();
    await db.query("update public.automation_flows set config_json = $2 where id = $1",
      [flusso, { commercial_scope: { pipeline_ids: [PIPELINE], include_public: false } }]);
    const { next_run_at } = (await leggiFlusso(flusso)).c;
    // Dal browser la riga non si vede nemmeno, oppure il guardiano la rifiuta: in ogni caso non cambia.
    await utente(COLLEGA);
    const dalBrowser = await cambia(flusso, DATE).then((r) => r.affectedRows, (e) => e.code);
    expect([0, "42501"]).toContain(dalBrowser);
    await server(COLLEGA);
    await expect(cambia(flusso, DATE)).rejects.toMatchObject({ code: "42501" });
    expect((await leggiFlusso(flusso)).c.next_run_at).toBe(next_run_at);
  });

  it("rispetto alla versione di prima c'è una riga in più, e nessun'altra differenza", () => {
    const corpo = (sql: string) => sql.slice(sql.indexOf("FUNCTION private.commercial_flow_editor_guard()")).split("$$")[1];
    const prima = corpo(leggi("20290801124100_commercial_flow_execution_actor.sql"));
    const righe = corpo(MIGRAZIONE).split("\n");
    const aggiunte = righe.filter((r) => r.includes("messaggio_cambia_solo_date"));
    expect(aggiunte).toHaveLength(1);
    const senza = righe.filter((r) => r !== aggiunte[0]).join("\n");
    expect(senza).toBe(prima);
    // L'impronta letta in produzione il 24/12/2026: se lì cambia, questa migrazione va rifatta sopra.
    expect(createHash("md5").update(senza).digest("hex")).toBe("46603dce69178a2697d773ee8e4047e1");
  });

  it("le due funzioni non sono chiamabili dal browser", async () => {
    const { rows } = await db.query<{ ok: boolean }>(`
      select has_function_privilege(r, p.oid, 'execute') as ok from pg_proc p cross join unnest(array['anon', 'authenticated']) r
      where p.proname in ('messaggio_cambia_solo_date', 'commercial_flow_editor_guard')`);
    expect(rows).toEqual(Array(4).fill({ ok: false }));
  });
});
