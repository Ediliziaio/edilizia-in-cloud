/** Quali avvisi suonano sul telefono, con che testo, e cosa non si scrive sullo schermo bloccato. */
// @vitest-environment node
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";

const sql = readFileSync("supabase/migrations/20300215090000_notifiche_telefono_complete.sql", "utf8").replace(/^set local.*$/gm, "");
const u = (n: number) => `0000000${n}-0000-4000-8000-000000000000`;
const [CAPO, OPERAIO, AZ, CANALE, COMM, ATT, ATT_UFF, MALATTIA, FERIE] = [1, 2, 3, 4, 5, 6, 7, 8, 9].map(u);
let db: PGlite;
type Push = { ids: string[]; titolo: string; testo: string; url: string; tag: string };
const inviate = async () => (await db.query<Push>("select ids,titolo,testo,url,tag from inviate order by n")).rows;
const avviso = (tipo: string, titolo = "t", testo = "b", entita = "null") =>
  db.exec(`insert into notifications(company_id,user_id,type,title,body,entity_id) values('${AZ}','${CAPO}','${tipo}','${titolo}','${testo}',${entita})`);

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create schema private; create schema auth;
    create function auth.uid() returns uuid language sql as $$ select null::uuid $$;
    create table profiles(id uuid, company_id uuid, first_name text, last_name text, email text, is_blocked boolean, deleted_at timestamptz);
    create table user_roles(user_id uuid, role text);
    create table notifications(id uuid default gen_random_uuid(), company_id uuid, user_id uuid, type text, title text, body text, entity_type text, entity_id uuid,
      action_url text, is_read boolean default false, is_dismissed boolean default false, created_at timestamptz default now(), programmazione_consegne jsonb);
    create table internal_chat_channels(id uuid, company_id uuid, name text, type text, is_dm boolean, order_id uuid);
    create table internal_chat_members(channel_id uuid, user_id uuid, is_muted boolean);
    create table internal_chat_messages(channel_id uuid, sender_id uuid, content text, message_type text, attachment_name text, mentions uuid[], last_model_id text);
    create table orders(id uuid, order_code text, work_lat float8, work_lng float8);
    create table tasks(id uuid, company_id uuid, title text, ufficio_id uuid, assigned_to uuid, created_by uuid);
    create table task_comments(id uuid, task_id uuid, user_id uuid); create table task_actions(company_id uuid, task_id uuid, actor uuid, recipient uuid, kind text, subject text);
    create table tickets(id uuid, company_id uuid, assigned_to uuid, customer_id uuid, subject text);
    create table hr_richieste(id uuid, tipo text);
    create table inviate(n serial, ids uuid[], titolo text, testo text, url text, tag text);
    create function private.hr_tipo_riservato(p text) returns boolean language sql as $$ select p in ('malattia') $$;
    create function utente_ha_dispositivi(p uuid) returns boolean language sql as $$ select true $$;
    create function utente_in_silenzio(p uuid) returns boolean language sql as $$ select false $$;
    create function utente_solo_campo(p uuid) returns boolean language sql as $$ select p = '${OPERAIO}' $$;
    create function link_notifica_per_utente(p uuid, l text) returns text language sql as $$ select coalesce(l, '/') $$;
    create function campo_push_invia(a uuid[], b text, c text, d text, e text) returns void language sql as $$ insert into inviate(ids,titolo,testo,url,tag) values(a,b,c,d,e) $$;
    insert into profiles values('${CAPO}','${AZ}','Mario','Capo',null,false,null),('${OPERAIO}','${AZ}','Luca','Operaio',null,false,null);
    insert into orders values('${COMM}','ORD-1',null,null);
    insert into tasks values('${ATT}','${AZ}','Ordinare i serramenti',null),('${ATT_UFF}','${AZ}','SEGRETO','${AZ}');
    insert into hr_richieste values('${MALATTIA}','malattia'),('${FERIE}','ferie');
  `);
  await db.exec(sql);
  await db.exec(`create trigger chat after insert on internal_chat_messages for each row execute function tg_campo_chat_push();
    create trigger azioni after insert on task_actions for each row execute function task_action_notify();`);
}, 60_000);
beforeEach(() => db.exec("truncate inviate, notifications, internal_chat_channels, internal_chat_members, internal_chat_messages"));
afterAll(() => db.close());

it("il secondo messaggio della stessa persona suona di nuovo; segnarlo letto no", async () => {
  await avviso("conversazione_messaggio", "Nuovo messaggio da Anna", "WhatsApp: ciao");
  await db.exec("update notifications set body='WhatsApp: ci sei?', created_at=created_at + interval '1 minute'");
  await db.exec("update notifications set is_read=true");
  await db.exec("update notifications set created_at=created_at + interval '1 minute'");
  expect((await inviate()).map(p => p.testo)).toEqual(["WhatsApp: ciao", "WhatsApp: ci sei?"]);
});

it("suonano programma, menzioni, buste paga e ticket; non le scadenze amministrative né i promemoria con coda propria", async () => {
  for (const tipo of ["programmazione", "task_mention", "busta_paga", "ticket", "quote_approval_approved", "uscita_scaduta", "warning"]) await avviso(tipo, tipo);
  await db.exec(`insert into notifications(user_id,type,title,programmazione_consegne) values('${CAPO}','programmazione','coda','{}')`);
  expect((await inviate()).map(p => p.titolo)).toEqual(["programmazione", "task_mention", "busta_paga", "ticket", "quote_approval_approved"]);
});

it("la malattia non finisce sullo schermo bloccato, le ferie sì", async () => {
  await avviso("hr_richiesta", "Luca — Malattia", "Influenza", `'${MALATTIA}'`);
  await avviso("hr_richiesta", "Luca — Ferie", "Matrimonio", `'${FERIE}'`);
  const [malattia, ferie] = await inviate();
  expect(malattia).toMatchObject({ titolo: "Nuova richiesta del personale", testo: "Apri l'app per i dettagli." });
  expect(ferie).toMatchObject({ titolo: "Luca — Ferie", testo: "Matrimonio" });
});

it("la chat arriva all'ufficio e all'operaio, ognuno nella sua area; Silvio e i silenziati no", async () => {
  const canale = (nome: string, dm: boolean, ordine = "null") => db.exec(`truncate internal_chat_channels, internal_chat_members;
    insert into internal_chat_channels values('${CANALE}','${AZ}','${nome}','group',${dm},${ordine});
    insert into internal_chat_members values('${CANALE}','${CAPO}',false),('${CANALE}','${OPERAIO}',false)`);
  const scrive = (chi: string, testo: string, extra = "null,null") =>
    db.exec(`insert into internal_chat_messages(channel_id,sender_id,content,message_type,attachment_name) values('${CANALE}','${chi}','${testo}',${extra})`);
  await canale("dm", true);
  await scrive(OPERAIO, "Arrivo alle 8");
  await scrive(CAPO, "Ok");
  await canale("cantiere-ord-1", false, `'${COMM}'`);
  await scrive(CAPO, "", "'file','tavola.pdf'");
  await db.exec("update internal_chat_members set is_muted=true");
  await scrive(CAPO, "silenziato");
  await canale("silvio-ai", true);
  await scrive(CAPO, "Silvio?");
  expect(await inviate()).toEqual([
    { ids: [CAPO], titolo: "Luca Operaio", testo: "Arrivo alle 8", url: `/azienda/chat?channel=${CANALE}`, tag: `campo_chat:${CANALE}` },
    { ids: [OPERAIO], titolo: "Mario Capo", testo: "Ok", url: `/campo/chat/${CANALE}`, tag: `campo_chat:${CANALE}` },
    { ids: [OPERAIO], titolo: "Mario Capo · ORD-1", testo: "Ha mandato un file: tavola.pdf", url: `/campo/chat/${CANALE}`, tag: `campo_chat:${CANALE}` },
  ]);
});

it("un'attività dice chi e quale; quella riservata a un ufficio non mostra il titolo", async () => {
  await db.exec(`insert into task_actions values('${AZ}','${ATT}','${OPERAIO}','${CAPO}','approve',null),('${AZ}','${ATT_UFF}','${OPERAIO}','${CAPO}','request','SEGRETO')`);
  expect((await inviate()).map(p => [p.titolo, p.testo])).toEqual([
    ["Luca Operaio ha approvato la tua attività", "Ordinare i serramenti"],
    ["Luca Operaio ti ha fatto una richiesta", "Apri la scheda per i dettagli."],
  ]);
});
