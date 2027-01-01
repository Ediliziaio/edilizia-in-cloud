/** Ognuno sceglie quali avvisi ricevere (01/01/2027): il database applica la scelta, e il catalogo delle schermate dice lo stesso. */
// @vitest-environment node
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_NOTIF_PREFS, type NotifPrefs } from "@/hooks/useUserNotificationPrefs";
import { applicaInterruttori, GRUPPI_AVVISI, gruppoDellAvviso, valoreInterruttore } from "@/lib/notifiche/gruppiAvvisi";

const PRIMA = readFileSync("supabase/migrations/20300215090000_notifiche_telefono_complete.sql", "utf8");
const DOPO = readFileSync("supabase/migrations/20300216090000_avvisi_scelti_per_gruppo.sql", "utf8");
const pulisci = (sql: string) => sql.replace(/^set local.*$/gm, "");
const U = "00000001-0000-4000-8000-000000000000";
const V = "00000002-0000-4000-8000-000000000000";
const COLONNE = ["message_whatsapp_in_app", "message_email_received_in_app", "task_assigned_in_app", "task_due_soon_in_app", "task_overdue_in_app", "commesse_generali_in_app"] as const;
let db: PGlite;

const avviso = async (tipo: string, testo = "b", altro = "") => {
  const { rows } = await db.query<{ is_read: boolean; is_dismissed: boolean }>(
    `insert into notifications(user_id,type,title,body${altro && ",programmazione_consegne"}) values('${U}','${tipo}','${tipo}','${testo}'${altro && `,'${altro}'`}) returning is_read,is_dismissed`);
  return rows[0];
};
const suonati = async () => (await db.query<{ tag: string; ids: string[] }>("select tag, ids from inviate order by n")).rows;
const scegli = (prefs: Partial<NotifPrefs>) => {
  const p = { ...DEFAULT_NOTIF_PREFS, ...prefs };
  return db.exec(`insert into user_notification_preferences(user_id,${COLONNE.join()},avvisi_gruppi)
    values('${U}',${COLONNE.map((c) => p[c]).join()},'${JSON.stringify(p.avvisi_gruppi)}')`);
};

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role; create schema private; create schema vault; create schema net; create schema auth;
    create function auth.uid() returns uuid language sql as $$ select null::uuid $$;
    create table user_notification_preferences(user_id uuid primary key, ${COLONNE.map((c) => `${c} boolean not null default true`).join()});
    create table notifications(id uuid default gen_random_uuid(), company_id uuid, user_id uuid, type text, title text, body text, entity_type text, entity_id uuid,
      action_url text, is_read boolean default false, is_dismissed boolean default false, created_at timestamptz default now(), programmazione_consegne jsonb);
    create table profiles(id uuid, company_id uuid, first_name text, last_name text, email text, is_blocked boolean, deleted_at timestamptz);
    create table user_roles(user_id uuid, role text);
    create table internal_chat_channels(id uuid, company_id uuid, name text, type text, is_dm boolean, order_id uuid);
    create table internal_chat_members(channel_id uuid, user_id uuid, is_muted boolean);
    create table internal_chat_messages(channel_id uuid, sender_id uuid, content text, message_type text, attachment_name text, mentions uuid[], last_model_id text);
    create table orders(id uuid, order_code text, work_lat float8, work_lng float8);
    create table tasks(id uuid, company_id uuid, title text, ufficio_id uuid, assigned_to uuid, created_by uuid);
    create table task_comments(id uuid, task_id uuid, user_id uuid); create table task_actions(company_id uuid, task_id uuid, actor uuid, recipient uuid, kind text, subject text);
    create table tickets(id uuid, company_id uuid, assigned_to uuid, customer_id uuid, subject text);
    create table hr_richieste(id uuid, tipo text);
    create table inviate(n serial, ids jsonb, tag text);
    create table vault.decrypted_secrets(name text, decrypted_secret text); insert into vault.decrypted_secrets values('silvio_internal_cron_secret','x');
    create function net.http_post(url text, headers jsonb, body jsonb, timeout_milliseconds int) returns bigint language sql as
      $$ insert into public.inviate(ids,tag) values(body->'user_ids', body->>'tag'); select 1::bigint $$;
    create function private.hr_tipo_riservato(p text) returns boolean language sql as $$ select p = 'malattia' $$;
    create function utente_ha_dispositivi(p uuid) returns boolean language sql as $$ select true $$;
    create function utente_in_silenzio(p uuid) returns boolean language sql as $$ select false $$;
    create function utente_solo_campo(p uuid) returns boolean language sql as $$ select false $$;
    create function link_notifica_per_utente(p uuid, l text) returns text language sql as $$ select coalesce(l, '/') $$;
    create function campo_push_invia(p_user_ids uuid[], p_title text, p_body text, p_url text, p_tag text default 'campo') returns void language sql as $$ select null::void $$;
  `);
  await db.exec(pulisci(PRIMA));
  await db.exec(pulisci(DOPO));
  await db.exec(pulisci(DOPO)); // due volte: una migrazione si può rilanciare
}, 60_000);
beforeEach(() => db.exec("truncate inviate, notifications, user_notification_preferences"));
afterAll(() => db.close());

describe("il catalogo delle schermate e il database dicono lo stesso", () => {
  it("ogni tipo sta nello stesso gruppo", async () => {
    for (const g of GRUPPI_AVVISI) for (const tipo of g.tipi) {
      const { rows } = await db.query<{ g: string }>("select private.gruppo_avviso($1, 'x') g", [tipo]);
      expect(rows[0].g, tipo).toBe(g.id);
    }
    const { rows } = await db.query<{ g: string }>("select private.gruppo_avviso('conversazione_messaggio', 'Email: ciao') g");
    expect(rows[0].g).toBe(gruppoDellAvviso("conversazione_messaggio", "Email: ciao")?.id);
    // E il database non conosce tipi che la schermata non ha.
    const nelDb = DOPO.split("language sql immutable")[1].split("$$;")[0].matchAll(/p_tipo in \(([^)]*)\)/g);
    const tipiDb = [...nelDb].flatMap((m) => [...m[1].matchAll(/'(\w+)'/g)].map((x) => x[1])).sort();
    expect(tipiDb).toEqual(GRUPPI_AVVISI.flatMap((g) => [...g.tipi]).sort());
    expect(new Set(tipiDb).size).toBe(tipiDb.length);
  });

  it("gli interruttori valgono uguale: di serie, tutti spenti, solo telefono, solo campanella", async () => {
    const casi: NotifPrefs[] = [DEFAULT_NOTIF_PREFS];
    for (const m of [{ app: false }, { push: false }, { app: true, push: true }, { app: false, push: true }] as const) {
      casi.push(applicaInterruttori(DEFAULT_NOTIF_PREFS, Object.fromEntries(GRUPPI_AVVISI.flatMap((g) => Object.entries(m).map(([c, v]) => [`${g.id}:${c}`, v])))));
    }
    for (const [i, prefs] of casi.entries()) {
      await db.exec("truncate user_notification_preferences");
      if (i) await scegli(prefs);
      for (const g of GRUPPI_AVVISI) {
        const { rows } = await db.query<{ app: boolean; push: boolean }>(`select private.avviso_scelto('${U}',$1,'app') app, private.avviso_scelto('${U}',$1,'push') push`, [g.id]);
        expect(rows[0].app, `${g.id} app, caso ${i}`).toBe(valoreInterruttore(prefs, g, "app"));
        // Nel database la push si chiede solo per un avviso che è entrato in campanella.
        expect(rows[0].app && rows[0].push, `${g.id} telefono, caso ${i}`).toBe(valoreInterruttore(prefs, g, "push"));
      }
    }
  });

  it("nessun tipo che prima suonava è rimasto senza gruppo", () => {
    const elenco = PRIMA.split("when (new.type like 'campo_%'")[1].split("execute function")[0];
    const tipi = [...elenco.matchAll(/'(\w+)'/g)].map((m) => m[1]);
    expect(tipi.length).toBeGreaterThan(15);
    for (const tipo of tipi) expect(gruppoDellAvviso(tipo)?.push, tipo).toBe(true);
  });
});

describe("la scelta vale per ogni avviso", () => {
  it("chi non ha scelto niente ha tutto in campanella; le scadenze amministrative non suonano", async () => {
    for (const tipo of ["uscita_scaduta", "warning", "mezzo_scadenza", "ticket", "cron_failure", "tipo_mai_visto"])
      expect(await avviso(tipo), tipo).toEqual({ is_read: false, is_dismissed: false });
    expect((await suonati()).map((p) => p.tag)).toEqual(["ticket"]);
  });

  it("un gruppo spento nasce archiviato e non suona, ma la riga resta; gli altri arrivano", async () => {
    await scegli({ avvisi_gruppi: { ticket: { app: false }, mezzi: { app: false, push: true } } });
    expect(await avviso("ticket")).toEqual({ is_read: true, is_dismissed: true });
    expect(await avviso("mezzo_scadenza")).toEqual({ is_read: true, is_dismissed: true });
    expect(await avviso("busta_paga")).toEqual({ is_read: false, is_dismissed: false });
    expect((await suonati()).map((p) => p.tag)).toEqual(["busta_paga"]);
  });

  it("solo il telefono spento: resta in campanella; acceso su una scadenza: suona con un'etichetta sola", async () => {
    await scegli({ avvisi_gruppi: { ticket: { push: false }, pagamenti: { push: true } } });
    expect(await avviso("ticket")).toEqual({ is_read: false, is_dismissed: false });
    await avviso("uscita_scaduta"); await avviso("rata_scaduta");
    expect((await suonati()).map((p) => p.tag)).toEqual(["gruppo:pagamenti", "gruppo:pagamenti"]);
  });

  it("il lavoro assegnato non si può togliere dalla campanella; il telefono sì", async () => {
    await scegli({ avvisi_gruppi: { lavoro: { app: false, push: false } } });
    expect(await avviso("campo_assegnazione")).toEqual({ is_read: false, is_dismissed: false });
    expect(await suonati()).toEqual([]);
  });

  it("messaggi ed email dei contatti si spengono separati, dalle colonne di prima", async () => {
    await scegli({ message_email_received_in_app: false });
    expect(await avviso("conversazione_messaggio", "Email: preventivo")).toMatchObject({ is_dismissed: true });
    expect(await avviso("conversazione_messaggio", "WhatsApp: ciao")).toMatchObject({ is_dismissed: false });
  });

  it("i promemoria con una coda propria non passano di qui", async () => {
    await scegli({ avvisi_gruppi: { lavoro: { push: false } } });
    expect(await avviso("programmazione", "b", "{}")).toEqual({ is_read: false, is_dismissed: false });
    expect(await suonati()).toEqual([]);
  });

  it("una preferenza rovinata non fa perdere l'avviso", async () => {
    await scegli({ avvisi_gruppi: { ticket: { app: "boh" } } as unknown as NotifPrefs["avvisi_gruppi"] });
    expect(await avviso("ticket")).toEqual({ is_read: false, is_dismissed: false });
  });

  it("la chat tra colleghi suona solo a chi la vuole", async () => {
    await scegli({ avvisi_gruppi: { chat: { push: false } } });
    await db.exec(`select campo_push_invia(array['${U}','${V}']::uuid[],'t','b','/','campo_chat:1'); select campo_push_invia(array['${U}']::uuid[],'t','b','/','campo_chat:2')`);
    expect(await suonati()).toEqual([{ ids: [V], tag: "campo_chat:1" }]);
  });
});
