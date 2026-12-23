// Simulazione locale della migrazione 20291222110000_automazioni_eventi_operativi.sql.
//
// Usa PGlite (un Postgres vero che gira dentro il processo, senza toccare nessun
// database online) con uno SCHEMA RIDOTTO: solo le tabelle e le colonne che la
// bozza legge. Prova che le funzioni compilano, che i trigger scattano quando
// devono e SOLO quando devono, cosa finisce nel dato dell'evento, e che un errore
// nell'evento non blocca il salvataggio.
//
// NON prova: le regole di accesso, i trigger già esistenti sulle tabelle vere, le
// colonne vere del database di produzione (fonte: src/integrations/supabase/types.ts).
//
// Come si lancia (PGlite sta fuori dal progetto, non è una dipendenza dell'app):
//   mkdir -p /tmp/sim-pg && cd /tmp/sim-pg && bun add @electric-sql/pglite
//   PGLITE_DIR=/tmp/sim-pg bun docs/automazioni/simulazioni/simula-eventi-operativi.mjs
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const qui = dirname(fileURLToPath(import.meta.url));
const dirPglite = process.env.PGLITE_DIR;
if (!dirPglite) { console.error("Manca PGLITE_DIR (cartella dove è installato @electric-sql/pglite)"); process.exit(2); }
const { PGlite } = await import(pathToFileURL(join(dirPglite, "node_modules/@electric-sql/pglite/dist/index.js")).href);
const BOZZA = readFileSync(join(qui, "../../../supabase/migrations/20291222110000_automazioni_eventi_operativi.sql"), "utf8");

const db = new PGlite();
let ok = 0; const falliti = [];
const prova = (nome, cond, dettaglio = "") => { if (cond) { ok++; console.log("  ✓ " + nome); } else { falliti.push(nome); console.log("  ✗ " + nome + (dettaglio ? " — " + dettaglio : "")); } };
const eventi = async (ev) => (await db.query("select * from automation_trigger_events where trigger_event = $1 order by created_at, id", [ev])).rows;
const tutti = async () => (await db.query("select trigger_event, entity_type from automation_trigger_events order by created_at, id")).rows;
const svuota = () => db.exec("delete from automation_trigger_events");

const AZ = "d2000000-0000-4000-a000-000000000002";
const u = (n) => `00000000-0000-4000-a000-${String(n).padStart(12, "0")}`;

await db.exec(`
  create role anon; create role authenticated; create role service_role;
  create table automation_trigger_events (
    id uuid primary key default gen_random_uuid(), company_id uuid not null, trigger_event text not null,
    entity_id text not null, entity_type text not null, payload jsonb, dedup_key text,
    processed boolean not null default false, created_at timestamptz not null default clock_timestamp());
  create unique index automation_trigger_events_dedup on automation_trigger_events (dedup_key) where dedup_key is not null;
  create table automation_enrollments (id uuid primary key default gen_random_uuid(), entity_type text not null,
    constraint automation_enrollments_entity_type_check check (entity_type in ('contact','order','employee','leave_request','company','appointment')));
  create table hr_profili (id uuid primary key, company_id uuid, nome text not null, cognome text not null);
  create table hr_richieste (id uuid primary key default gen_random_uuid(), company_id uuid not null, profilo_id uuid, user_id uuid,
    tipo text not null, stato text default 'in_attesa', data_inizio date not null, data_fine date not null, motivo text, updated_at timestamptz);
  create table hr_assenze_eventi (id uuid primary key default gen_random_uuid(), company_id uuid not null, hr_profilo_id uuid not null,
    tipo text not null, data_inizio date not null, data_fine date, giorni numeric);
  -- com'è oggi: il tipo esce in chiaro come «ferie richieste»
  create function fire_hr_assenza_automation() returns trigger language plpgsql as $f$ begin
    insert into automation_trigger_events (company_id, trigger_event, entity_id, entity_type, payload)
    values (new.company_id, 'leave_requested', new.hr_profilo_id::text, 'employee', jsonb_build_object('tipo', new.tipo));
    return new; end $f$;
  create trigger trg_hr_assenza_automation after insert on hr_assenze_eventi for each row execute function fire_hr_assenza_automation();
  create table appointments (id uuid primary key default gen_random_uuid(), company_id uuid not null, contact_id uuid, title text not null,
    status text not null default 'scheduled', appointment_type text not null default 'sopralluogo', appointment_date date not null,
    appointment_time time, calendar_id uuid);
  create table campo_rapportini (id uuid primary key default gen_random_uuid(), company_id uuid not null, order_id uuid not null, user_id uuid,
    data_lavoro date not null, stato text not null default 'bozza', motivo_rifiuto text, ore_lavorate numeric, lavoro_completato boolean,
    costo_manodopera numeric, annullato_at timestamptz, updated_at timestamptz default now());
  create table rapportino_modifiche (id uuid primary key default gen_random_uuid(), company_id uuid not null, order_id uuid not null,
    rapportino_id uuid not null, prima jsonb not null, dopo jsonb not null, motivo text, fatta_da_nome text, fatta_il timestamptz not null default now());
  create table ordini_variazione (id uuid primary key default gen_random_uuid(), company_id uuid not null, order_id uuid not null,
    numero_odv int not null, titolo text not null, status text not null default 'bozza', impatto_economico numeric not null default 0,
    impatto_giorni int, link_expires_at timestamptz, approval_channel text);
  create table order_item_misure_storico (id uuid primary key default gen_random_uuid(), company_id uuid not null, order_id uuid not null,
    order_item_id uuid not null, evento text not null, survey_id uuid, misure_prima jsonb, misure_dopo jsonb, stato_prima text, stato_dopo text,
    created_at timestamptz not null default now());
  create table order_acceptance_reports (id uuid primary key default gen_random_uuid(), company_id uuid not null, order_id uuid not null,
    content jsonb not null default '{}', status text not null default 'draft', version int not null default 1, finalized_at timestamptz,
    firma_cliente_at timestamptz, firma_cliente_nome text);
  create table mezzi (id uuid primary key, company_id uuid not null, nome text, targa text);
  create table mezzi_segnalazioni (id uuid primary key default gen_random_uuid(), company_id uuid not null, mezzo_id uuid not null,
    tipo text not null, stato text not null default 'aperta', descrizione text, contatore numeric, created_at timestamptz not null default now());
  create table order_work_phases (id uuid primary key, company_id uuid not null, order_id uuid not null, name text not null);
  create table order_work_subphases (id uuid primary key default gen_random_uuid(), phase_id uuid not null, name text not null,
    data_fine date, percentuale numeric not null default 0, ritardo_avvisato_il timestamptz);
  insert into hr_profili values ('${u(1)}', '${AZ}', 'Mario', 'Rossi');
  insert into mezzi values ('${u(20)}', '${AZ}', 'Furgone Ducato', 'AB123CD');
  insert into order_work_phases values ('${u(30)}', '${AZ}', '${u(10)}', 'Impianti');
`);

console.log("\n0. La bozza si applica, e si applica due volte senza errori");
let errore = null;
try { await db.exec(BOZZA); await db.exec(BOZZA); } catch (e) { errore = e; }
prova("la bozza compila ed è ripetibile", !errore, errore?.message);
if (errore) { console.log("\nImpossibile proseguire."); process.exit(1); }
const regola = (await db.query("select pg_get_constraintdef(oid) d from pg_constraint where conname = 'automation_enrollments_entity_type_check'")).rows[0].d;
prova("il tipo «mezzo» è ammesso nelle iscrizioni, una volta sola", regola.split("'mezzo'").length === 2, regola);
prova("i tipi di prima restano ammessi", regola.includes("'leave_request'") && regola.includes("'order'"));
const aperte = (await db.query(`select p.proname from pg_proc p where p.proname like 'automazione_%' and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))`)).rows;
prova("le funzioni nuove non sono chiamabili da anon/authenticated", aperte.length === 0, JSON.stringify(aperte));

console.log("\n1. Ferie e permessi");
await db.exec(`insert into hr_richieste (id, company_id, profilo_id, tipo, data_inizio, data_fine) values ('${u(100)}', '${AZ}', '${u(1)}', 'ferie', '2026-12-22', '2026-12-24')`);
let r = await eventi("leave_requested");
prova("una richiesta di ferie fa partire UN evento", r.length === 1);
prova("record = la richiesta (leave_request)", r[0]?.entity_type === "leave_request" && r[0]?.entity_id === u(100));
prova("giorni contati (3) e date leggibili", r[0]?.payload.giorni === 3 && r[0]?.payload["richiesta.data_inizio"] === "22/12/2026");
prova("nome del dipendente nelle variabili", r[0]?.payload["dipendente.first_name"] === "Mario" && r[0]?.payload["dipendente.last_name"] === "Rossi");
await svuota();
await db.exec(`insert into hr_richieste (company_id, profilo_id, tipo, data_inizio, data_fine, motivo) values ('${AZ}', '${u(1)}', 'malattia', '2026-12-22', '2026-12-23', 'influenza')`);
r = await eventi("leave_requested");
prova("una richiesta per malattia esce come «altro»", r.length === 1 && r[0].payload.tipo === "altro");
prova("nel dato non compaiono né «malattia» né il motivo", !JSON.stringify(r[0]?.payload ?? {}).match(/malattia|influenza/));
await svuota();
await db.exec(`insert into hr_richieste (company_id, profilo_id, tipo, data_inizio, data_fine) values ('${AZ}', '${u(1)}', 'rol', '2026-12-22', '2026-12-22')`);
prova("il ROL è un permesso", (await eventi("leave_requested"))[0]?.payload.tipo === "permesso");
await svuota();
for (const t of ["straordinario", "rimborso", "trasferta", "cambio_turno", "smart_working", "rettifica", "segnalazione"])
  await db.query(`insert into hr_richieste (company_id, profilo_id, tipo, data_inizio, data_fine) values ($1, $2, $3, '2026-12-22', '2026-12-22')`, [AZ, u(1), t]);
prova("straordinari, rimborsi, trasferte… non sono ferie: nessun evento", (await tutti()).length === 0);
await db.exec(`update hr_richieste set stato = 'approvata' where id = '${u(100)}'`);
r = await eventi("leave_request_decided");
prova("approvare la richiesta fa partire «richiesta decisa»", r.length === 1 && r[0].payload.stato === "approvata");
await db.exec(`update hr_richieste set stato = 'approvata' where id = '${u(100)}'`);
prova("salvarla di nuovo uguale non ripete l'evento", (await eventi("leave_request_decided")).length === 1);
await db.exec(`update hr_richieste set stato = 'annullata' where id = '${u(100)}'`);
prova("annullarla non fa partire «decisa»", (await eventi("leave_request_decided")).length === 1);
await svuota();
await db.exec(`insert into hr_assenze_eventi (company_id, hr_profilo_id, tipo, data_inizio, data_fine, giorni) values ('${AZ}', '${u(1)}', 'infortunio', '2026-12-22', '2026-12-30', 7)`);
r = await tutti();
prova("l'assenza registrata dall'ufficio NON esce più come «ferie richieste»", r.length === 1 && r[0].trigger_event === "absence_registered");
prova("…e l'infortunio non compare nel dato", !JSON.stringify((await eventi("absence_registered"))[0].payload).includes("infortunio"));

console.log("\n2. Appuntamenti senza contatto");
await svuota();
await db.exec(`insert into appointments (id, company_id, title, appointment_date, appointment_time) values ('${u(200)}', '${AZ}', 'Sopralluogo interno', '2026-12-22', '09:30')`);
r = await eventi("appointment_booked");
prova("un appuntamento senza contatto ora fa partire l'evento", r.length === 1 && r[0].entity_type === "appointment" && r[0].entity_id === u(200));
prova("ora e segnale «senza contatto» nel dato", r[0]?.payload.time === "09:30" && r[0]?.payload.senza_contatto === true && r[0]?.payload.appointment_id === u(200));
await db.exec(`update appointments set status = 'no_show' where id = '${u(200)}'`);
prova("mancata presentazione riconosciuta", (await eventi("appointment_no_show")).length === 1);
await db.exec(`update appointments set title = 'altro titolo' where id = '${u(200)}'`);
prova("cambiare solo il titolo non fa partire niente", (await tutti()).length === 2);
await svuota();
await db.exec(`insert into appointments (id, company_id, contact_id, title, appointment_date) values ('${u(201)}', '${AZ}', '${u(5)}', 'Con contatto', '2026-12-22'); update appointments set status = 'confirmed' where id = '${u(201)}'`);
prova("con il contatto NON raddoppia (ci pensa già il trigger esistente)", (await tutti()).length === 0);

console.log("\n3. Rapportini");
await svuota();
await db.exec(`insert into campo_rapportini (id, company_id, order_id, data_lavoro, stato, costo_manodopera, ore_lavorate) values ('${u(300)}', '${AZ}', '${u(10)}', '2026-12-18', 'bozza', 480, 8)`);
prova("una bozza non fa partire niente", (await tutti()).length === 0);
await db.exec(`update campo_rapportini set stato = 'inviato', updated_at = now() where id = '${u(300)}'`);
r = await eventi("report_submitted");
prova("inviato → evento sulla commessa", r.length === 1 && r[0].entity_type === "order" && r[0].entity_id === u(10));
prova("il costo della manodopera NON è nel dato", !("costo_manodopera" in r[0].payload) && !JSON.stringify(r[0].payload).includes("480"));
await db.exec(`update campo_rapportini set stato = 'rifiutato', motivo_rifiuto = 'mancano le foto', updated_at = now() + interval '1 second' where id = '${u(300)}'`);
r = await eventi("report_rejected");
prova("rifiutato → evento con il motivo", r.length === 1 && r[0].payload["rapportino.motivo_rifiuto"] === "mancano le foto");
await db.exec(`update campo_rapportini set stato = 'inviato', updated_at = now() + interval '2 second' where id = '${u(300)}'`);
prova("rimandato dopo la correzione → di nuovo «inviato»", (await eventi("report_submitted")).length === 2);
await db.exec(`update campo_rapportini set stato = 'approvato', updated_at = now() + interval '3 second' where id = '${u(300)}'`);
prova("approvato → evento", (await eventi("report_approved")).length === 1);
await db.exec(`update campo_rapportini set ore_lavorate = 9 where id = '${u(300)}'`);
prova("cambiare le ore senza cambiare stato non fa partire niente", (await tutti()).length === 4);
await svuota();
await db.exec(`insert into campo_rapportini (company_id, order_id, data_lavoro, stato) values ('${AZ}', '${u(10)}', '2026-12-18', 'inviato')`);
prova("rapportino nato già «inviato» (telefono) → evento", (await eventi("report_submitted")).length === 1);
await svuota();
await db.exec(`insert into campo_rapportini (company_id, order_id, data_lavoro, stato, annullato_at) values ('${AZ}', '${u(10)}', '2026-12-18', 'inviato', now())`);
prova("un rapportino annullato non fa partire niente", (await tutti()).length === 0);
await db.exec(`insert into rapportino_modifiche (company_id, order_id, rapportino_id, prima, dopo, motivo, fatta_da_nome) values ('${AZ}', '${u(10)}', '${u(300)}', '{"ore_lavorate":8,"costo_manodopera":480}', '{"ore_lavorate":9,"costo_manodopera":540}', 'ore sbagliate', 'Ufficio')`);
r = await eventi("report_corrected");
prova("correzione dopo l'approvazione → evento", r.length === 1 && r[0].payload["rapportino.motivo_correzione"] === "ore sbagliate");
prova("solo i nomi dei campi cambiati, non i valori", JSON.stringify(r[0].payload.campi_cambiati) === '["costo_manodopera","ore_lavorate"]' && !JSON.stringify(r[0].payload).includes("540"));

console.log("\n4. Varianti");
await svuota();
await db.exec(`insert into ordini_variazione (id, company_id, order_id, numero_odv, titolo, impatto_economico, impatto_giorni) values ('${u(400)}', '${AZ}', '${u(10)}', 3, 'Parete in più', 1850, 2)`);
r = await eventi("variation_status_changed");
prova("variante creata → evento in «bozza»", r.length === 1 && r[0].payload.status === "bozza" && r[0].payload.old_status === null);
prova("l'importo NON è nel dato", !JSON.stringify(r[0].payload).includes("1850"));
await db.exec(`update ordini_variazione set status = 'in_attesa' where id = '${u(400)}'; update ordini_variazione set status = 'approvato' where id = '${u(400)}'`);
r = await eventi("variation_status_changed");
// (si cerca per contenuto: due eventi nati nello stesso istante non hanno un ordine certo)
prova("mandata al cliente e poi approvata → due eventi in più", r.length === 3
  && r.some((e) => e.payload.status === "in_attesa" && e.payload.old_status === "bozza")
  && r.some((e) => e.payload.status === "approvato" && e.payload.old_status === "in_attesa"), JSON.stringify(r.map((e) => [e.payload.old_status, e.payload.status])));
await db.exec(`update ordini_variazione set titolo = 'Parete in più (cartongesso)' where id = '${u(400)}'`);
prova("cambiare il titolo non fa partire niente", (await tutti()).length === 3);

console.log("\n5. Misure cambiate dopo la conferma");
await svuota();
const misura = (evento, prima) => db.query(`insert into order_item_misure_storico (company_id, order_id, order_item_id, evento, misure_prima, misure_dopo, stato_prima, stato_dopo) values ($1, $2, $3, $4, '{"l":1200}', '{"l":1250}', $5, 'rilevato')`, [AZ, u(10), u(11), evento, prima]);
await misura("modificato", "rilevato");
prova("misura cambiata PRIMA della conferma: nessun evento", (await tutti()).length === 0);
await misura("confermato", "rilevato");
prova("la conferma stessa: nessun evento", (await tutti()).length === 0);
await misura("modificato", "confermato");
r = await eventi("measures_changed_after_confirmation");
prova("misura cambiata DOPO la conferma → evento con prima e dopo", r.length === 1 && r[0].payload.misure_prima.l === 1200 && r[0].payload.misure_dopo.l === 1250);

console.log("\n6. Collaudo");
await svuota();
await db.exec(`insert into order_acceptance_reports (id, company_id, order_id, content) values ('${u(600)}', '${AZ}', '${u(10)}', '{"outcome":"reserves"}')`);
prova("la bozza del verbale non fa partire niente", (await tutti()).length === 0);
await db.exec(`update order_acceptance_reports set status = 'finalized', finalized_at = now() where id = '${u(600)}'`);
r = await eventi("acceptance_report_finalized");
prova("verbale chiuso → evento con l'esito", r.length === 1 && r[0].payload["collaudo.esito"] === "reserves");
await db.exec(`update order_acceptance_reports set firma_cliente_at = now(), firma_cliente_nome = 'Anna Bianchi' where id = '${u(600)}'`);
r = await eventi("acceptance_report_signed");
prova("firma del cliente → evento a parte", r.length === 1 && r[0].payload["collaudo.firmato_da"] === "Anna Bianchi");
prova("la firma non ripete «chiuso»", (await eventi("acceptance_report_finalized")).length === 1);

console.log("\n7. Mezzi");
await svuota();
await db.exec(`insert into mezzi_segnalazioni (company_id, mezzo_id, tipo, descrizione, contatore) values ('${AZ}', '${u(20)}', 'guasto', 'Non parte', 84500)`);
r = await eventi("vehicle_fault_reported");
prova("guasto segnalato → evento sul mezzo", r.length === 1 && r[0].entity_type === "mezzo" && r[0].entity_id === u(20));
prova("nome e targa nelle variabili", r[0]?.payload["mezzo.nome"] === "Furgone Ducato" && r[0]?.payload["mezzo.targa"] === "AB123CD");
await db.exec(`insert into mezzi_segnalazioni (company_id, mezzo_id, tipo) values ('${AZ}', '${u(20)}', 'km'), ('${AZ}', '${u(20)}', 'altro')`);
prova("aggiornare i km non è un guasto: nessun evento in più", (await tutti()).length === 1);
await db.exec(`insert into mezzi_segnalazioni (company_id, mezzo_id, tipo) values ('${AZ}', '${u(20)}', 'danno')`);
prova("un danno sì", (await eventi("vehicle_fault_reported")).length === 2);

console.log("\n8. Lavorazione in ritardo");
await svuota();
await db.exec(`insert into order_work_subphases (id, phase_id, name, data_fine, percentuale) values ('${u(800)}', '${u(30)}', 'Tracce elettriche', '2026-12-10', 40)`);
await db.exec(`update order_work_subphases set percentuale = 50 where id = '${u(800)}'`);
prova("avanzare la percentuale non fa partire niente", (await tutti()).length === 0);
await db.exec(`update order_work_subphases set ritardo_avvisato_il = now() where id = '${u(800)}'`);
r = await eventi("site_subphase_overdue");
prova("quando parte l'avviso di ritardo → evento sulla commessa", r.length === 1 && r[0].entity_id === u(10) && r[0].payload["lavorazione.fase"] === "Impianti");
await db.exec(`update order_work_subphases set ritardo_avvisato_il = now() + interval '1 day' where id = '${u(800)}'`);
prova("lo stesso ritardo non si ripete", (await eventi("site_subphase_overdue")).length === 1);
await db.exec(`update order_work_subphases set ritardo_avvisato_il = null, data_fine = '2026-12-20' where id = '${u(800)}'; update order_work_subphases set ritardo_avvisato_il = now() where id = '${u(800)}'`);
prova("data spostata e poi di nuovo in ritardo → evento nuovo", (await eventi("site_subphase_overdue")).length === 2);

console.log("\n9. Un errore nell'evento non blocca il lavoro");
await db.exec("alter table automation_trigger_events rename to automation_trigger_events_rotta");
errore = null;
try {
  await db.exec(`insert into campo_rapportini (company_id, order_id, data_lavoro, stato) values ('${AZ}', '${u(10)}', '2026-12-19', 'inviato')`);
  await db.exec(`insert into hr_richieste (company_id, profilo_id, tipo, data_inizio, data_fine) values ('${AZ}', '${u(1)}', 'ferie', '2027-01-02', '2027-01-03')`);
  await db.exec(`insert into mezzi_segnalazioni (company_id, mezzo_id, tipo) values ('${AZ}', '${u(20)}', 'guasto')`);
  await db.exec(`insert into ordini_variazione (company_id, order_id, numero_odv, titolo) values ('${AZ}', '${u(10)}', 4, 'x')`);
} catch (e) { errore = e; }
prova("con la tabella degli eventi rotta rapportino, ferie, guasto e variante si salvano lo stesso", !errore, errore?.message);
await db.exec("alter table automation_trigger_events_rotta rename to automation_trigger_events");

console.log(`\n${ok} prove riuscite, ${falliti.length} fallite`);
if (falliti.length) { for (const f of falliti) console.log("  ✗ " + f); process.exit(1); }
