/**
 * Lead, campagne, obiettivi, report e attività dell'agenzia: SQL vero (supabase/migrations,
 * non ancora applicato) su un database isolato. Conta soprattutto chi NON deve vedere.
 */
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ANNA = id(1), BRUNO = id(2), CARLA = id(3), ESTRANEO = id(4), TITOLARE = id(5), SOLO = id(6);
const AGENZIA = id(10), ALFA = id(11), BETA = id(12), GAMMA = id(13);

let db: PGlite;
beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
  create schema auth; create schema private; create role authenticated; create role anon;
  grant usage on schema auth, public to authenticated, anon;
  create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.uid', true), '')::uuid$$;
  create table profiles(id uuid primary key, company_id uuid, is_blocked boolean, first_name text, last_name text, email text, deleted_at timestamptz);
  create table user_roles(user_id uuid, role text);
  create function utente_bloccato() returns boolean language sql stable security definer as $$select coalesce((select is_blocked from public.profiles where id=auth.uid()),false)$$;
  create table staff_permissions(user_id uuid, company_id uuid, only_assigned boolean);
  create table companies(id uuid primary key, name text, logo_url text, legal_city text, is_platform_admin_company boolean);
  create table multi_company_access(user_id uuid, company_id uuid, access_role text, status text, expires_at timestamptz);
  create function e_amministratore_di(p uuid) returns boolean language sql stable security definer as $$select exists(select 1 from public.multi_company_access m where m.user_id=auth.uid() and m.company_id=p and m.access_role='company_admin' and m.status='active')$$;
  create table permessi_test(user_id uuid, company_id uuid, permesso text);
  create function has_permission_for_company(_user_id uuid,_permission text,_company_id uuid) returns boolean language sql stable as
   $$select exists(select 1 from public.permessi_test p where p.user_id=_user_id and p.permesso=_permission and p.company_id=_company_id)$$;
  create function private.commercial_rpc_restricted(uuid,uuid[]) returns boolean language sql stable as $$select false$$;
  create function private.commercial_reporting_value(uuid,uuid,numeric) returns numeric language sql stable as $$select $3$$;
  create function mkt_obiettivo_awareness(p text) returns boolean language sql immutable as $$select coalesce(p,'')='OUTCOME_AWARENESS'$$;
  create table marketing_contacts(id uuid primary key, company_id uuid, created_at timestamptz, deleted_at timestamptz, first_name text, last_name text, company_name text, email text, phone text, city text,
    source text, source_channel text, meta_lead_id text, fbclid text, gclid text, meta_campaign_id text, google_campaign_id text, attr_campaign text, assigned_to uuid);
  create table marketing_opportunities(id uuid primary key, company_id uuid, contact_id uuid, created_at timestamptz, updated_at timestamptz, won_at timestamptz, deleted_at timestamptz, status text, value numeric,
    next_action_date date, stage_id uuid, assigned_to uuid, pipeline_id uuid, probability int, lost_at timestamptz, last_activity_at timestamptz, stage_changed_at timestamptz, lost_reason_category text, loss_reason text, lost_reason text);
  create table marketing_opportunity_stage_history(opportunity_id uuid, company_id uuid, stage_id uuid, entered_at timestamptz);
  create table marketing_contact_activities(contact_id uuid, company_id uuid, activity_type text, created_at timestamptz, created_by uuid);
  create table marketing_pipelines(id uuid, name text, position int);
  create table marketing_pipeline_stages(id uuid, name text, pipeline_id uuid, position int, win_probability int, stalled_threshold_days int);
  create table meta_assets(company_id uuid, asset_id text, asset_name text, asset_type text, selected boolean, metadata jsonb);
  create table meta_lead_forms(company_id uuid, status text);
  create table google_ads_connections(company_id uuid, status text, customer_descriptive_name text, google_account_email text, last_sync_at timestamptz, last_error text, updated_at timestamptz);
  create table appointments(id uuid default gen_random_uuid(), company_id uuid, opportunity_id uuid, contact_id uuid, appointment_date date, status text, is_blocked_slot boolean, calendar_id uuid, assigned_to uuid);
  create table mkt_spesa_giornaliera(company_id uuid, canale text, giorno date, spesa numeric);
  create table mkt_spesa_inserzione(company_id uuid, campagna_id text, campagna_nome text, gruppo_id text, inserzione_id text, giorno date, spesa numeric, canale text default 'meta', obiettivo text, lead_dichiarati int, account_esterno_id text, sincronizzato_il timestamptz);
  create table google_ads_campaigns(id uuid, company_id uuid, google_campaign_id text, name text);
  create table google_ads_insights_cache(company_id uuid, campaign_id uuid, ad_group_id uuid, ad_id uuid, date_start date, cost_micros int8);
  create table campaign_costs(company_id uuid, date date, spend_amount numeric);
  create table integrations(company_id uuid, provider text, status text, updated_at timestamptz, health text, last_healthy_at timestamptz);
  `);
  // Le regole di vendita sono quelle vere del gestionale, prese dalle loro migrazioni.
  const funzione = (file: string, nome: string, fine: string) => { const s = readFileSync(`supabase/migrations/${file}`, "utf8"), da = s.indexOf(`create or replace function public.${nome}(`); return s.slice(da, s.indexOf(fine, da) + fine.length); };
  await db.exec(funzione("20280915410001_vendite_una_definizione.sql", "vendite_appuntamenti", "\n$$;"));
  await db.exec(funzione("20290323123000_sales_os_stati_e_probabilita.sql", "vendite_opportunita", "\n$function$;"));
  // Solo la parte agenzia del file comune: quella dello studio vuole tabelle che qui non servono.
  const comune = readFileSync("supabase/migrations/20291216170000_quadro_studio_e_agenzia.sql", "utf8");
  const nuovo = readFileSync("supabase/migrations/20291217190000_agenzia_lavoro_quotidiano.sql", "utf8");
  await db.exec(comune.slice(comune.indexOf("-- ─── Agenzia:")).split("\n").filter((r) => !/^(REVOKE|GRANT).*studio_/.test(r)).join("\n"));
  await db.exec(nuovo);
  await db.exec(nuovo); // idempotente
  const contatto = (n: number, azienda: string, quando: string, extra = "") =>
    `insert into marketing_contacts(id,company_id,created_at,first_name,last_name,phone,source,meta_lead_id,meta_campaign_id) values('${id(n)}','${azienda}',now()-interval '${quando}','Lead','${n}','+39 333 000${n}','Meta Lead Ads',${extra || "null,null"});`;
  await db.exec(`
  insert into companies values('${AGENZIA}','Agenzia Uno','https://x/logo.png',null,false),('${ALFA}','Alfa Infissi',null,null,false),('${BETA}','Beta Bagni',null,null,false),('${GAMMA}','Gamma Tetti',null,null,false);
  insert into profiles(id,company_id,first_name,last_name,email) values('${ANNA}','${AGENZIA}','Anna','Rossi','a@x'),('${BRUNO}','${AGENZIA}','Bruno','Neri','b@x'),('${CARLA}','${AGENZIA}','Carla','Cliente','c@x'),
   ('${ESTRANEO}','${GAMMA}','Ezio','Altro','e@x'),('${TITOLARE}','${ALFA}','Tina','Titolare','t@x'),('${SOLO}',null,'Sara','Sola','s@x');
  insert into user_roles values('${ANNA}','company_admin'),('${BRUNO}','company_staff'),('${CARLA}','customer'),('${TITOLARE}','company_admin');
  insert into multi_company_access values('${ANNA}','${ALFA}','company_staff','active',null),('${ANNA}','${BETA}','company_staff','active',null),('${BRUNO}','${ALFA}','company_staff','active',null),('${SOLO}','${ALFA}','company_staff','active',null);
  insert into permessi_test select u::uuid, c::uuid, p from (values('${ANNA}','${ALFA}'),('${ANNA}','${BETA}'),('${BRUNO}','${ALFA}'),('${SOLO}','${ALFA}'),('${TITOLARE}','${ALFA}'),('${ESTRANEO}','${GAMMA}')) x(u,c), unnest(array['can_view_marketing_reports','can_view_marketing_contacts']) p
   where not (u='${ANNA}' and c='${BETA}' and p='can_view_marketing_contacts');
  ${contatto(101, ALFA, "3 hours")}
  ${contatto(102, ALFA, "3 days", "'m','c1'")}
  ${contatto(103, ALFA, "12 days", "'m','c1'")}
  ${contatto(104, ALFA, "12 days")}
  ${contatto(105, ALFA, "12 days")}
  ${contatto(106, ALFA, "12 days", "'m','c1'")}
  ${contatto(107, ALFA, "12 days")}
  ${contatto(108, ALFA, "12 days")}
  ${contatto(201, BETA, "5 days")}
  -- 102: solo messaggi automatici e assegnazione, quindi nessuno l'ha contattato
  insert into marketing_contact_activities values('${id(102)}','${ALFA}','message_sent',now()-interval '2 days',null),('${id(102)}','${ALFA}','contact_assigned',now()-interval '2 days','${TITOLARE}'),
  -- 103: contattato e poi dimenticato; 104: ha risposto lui e aspetta; 105: fermo ma con un appuntamento davanti; 107: richiamo in agenda
   ('${id(103)}','${ALFA}','note_added',now()-interval '11 days','${TITOLARE}'),
   ('${id(104)}','${ALFA}','message_sent',now()-interval '3 days','${TITOLARE}'),('${id(104)}','${ALFA}','whatsapp_marketing_reply',now()-interval '2 days',null),
   ('${id(105)}','${ALFA}','note_added',now()-interval '11 days','${TITOLARE}'),('${id(107)}','${ALFA}','note_added',now()-interval '11 days','${TITOLARE}');
  insert into appointments(company_id,contact_id,appointment_date,status) values('${ALFA}','${id(105)}',current_date+3,'confermato');
  insert into marketing_opportunities(id,company_id,contact_id,created_at,updated_at,won_at,status,value,next_action_date) values
   ('${id(301)}','${ALFA}','${id(106)}',now()-interval '12 days',now(),now()-interval '1 day','won',12000,null),('${id(302)}','${ALFA}','${id(107)}',now()-interval '12 days',now(),null,'open',null,current_date+2),
   ('${id(303)}','${ALFA}','${id(108)}',now()-interval '12 days',now(),null,'lost',null,null);
  insert into mkt_spesa_inserzione(company_id,campagna_id,campagna_nome,gruppo_id,inserzione_id,giorno,spesa,obiettivo,lead_dichiarati) values
   ('${ALFA}','c1','Infissi',null,null,current_date-3,300,'OUTCOME_LEADS',2),('${ALFA}','c1','Infissi','g','a1',current_date-3,180,'OUTCOME_LEADS',1),('${ALFA}','c1','Infissi','g','a2',current_date-3,120,'OUTCOME_LEADS',1),
   ('${ALFA}','c9','Video di marca',null,null,current_date-3,50,'OUTCOME_AWARENESS',0),('${BETA}','c1','Bagni',null,null,current_date-3,70,'OUTCOME_LEADS',0),('${GAMMA}','c7','Tetti',null,null,current_date-3,999,'OUTCOME_LEADS',0);
  insert into google_ads_campaigns values('${id(401)}','${ALFA}','g-77','Ricerca infissi');
  insert into google_ads_insights_cache values('${ALFA}','${id(401)}',null,null,current_date-2,45000000),('${ALFA}','${id(401)}','${id(402)}',null,current_date-2,45000000);
  `);
}, 60_000);
afterAll(() => db?.close());
beforeEach(() => db.exec("reset role"));

async function come<T = Record<string, unknown>>(utente: string, sql: string, valori: unknown[] = []) {
  await db.exec(`reset role; select set_config('test.uid','${utente}',false); set role authenticated`);
  return (await db.query<T>(sql, valori)).rows;
}
type Lead = { totale: number; per_stato: Record<string, number>; per_azienda: { nome: string; lead: number }[]; senza_permesso: { nome: string }[]; righe: { nome: string; stato: string; azienda: string }[] };
const lead = async (u: string, resto = "") => (await come<{ r: Lead }>(u, `select agenzia_lead(current_date-29,current_date${resto}) r`))[0].r;
const attivita = async (u: string, p_id: string | null, azienda: string, extra: { scadenza?: string; ripete?: string; a?: string } = {}) =>
  (await come<{ id: string }>(u, "select agenzia_attivita_salva($1,$2,'Report mensile','',$3,$4,$5) id", [p_id, azienda, extra.scadenza ?? null, extra.ripete ?? "mai", extra.a ?? null]))[0].id;

describe("lead di tutti i clienti", () => {
  it("dà a ognuno lo stato vero: gli automatismi non contano come risposta", async () => {
    const r = await lead(ANNA);
    expect(Object.fromEntries(r.righe.map((l) => [l.nome, l.stato]))).toEqual({ "Lead 101": "nuovo", "Lead 102": "senza_risposta", "Lead 103": "fermo", "Lead 104": "senza_risposta",
      "Lead 105": "in_lavorazione", "Lead 106": "vinto", "Lead 107": "in_lavorazione", "Lead 108": "perso" });
    expect(r.righe[0].stato).toBe("senza_risposta");
  });
  it("senza il permesso Contatti i nomi non escono, ma si sa quale cliente manca", async () => {
    const r = await lead(ANNA);
    expect(r.righe.every((l) => l.azienda === "Alfa Infissi")).toBe(true);
    expect(r.senza_permesso.map((a) => a.nome)).toEqual(["Agenzia Uno", "Beta Bagni"]);
    expect((await lead(ANNA, `,'${BETA}'`)).totale).toBe(0);
    expect((await lead(ANNA, `,'${GAMMA}'`)).totale).toBe(0);
  });
  it("filtra e conta: il conto degli stati non cambia scegliendone uno, la pagina sì", async () => {
    const r = await lead(ANNA, ",null,'fermo'");
    expect([r.totale, r.righe.length, r.per_stato.senza_risposta, r.per_azienda[0].lead]).toEqual([1, 1, 2, 1]);
    expect((await lead(ANNA, ",null,null,null,'3330 00103'")).righe.map((l) => l.nome)).toEqual(["Lead 103"]);
    expect((await lead(ANNA, ",null,null,null,null,3,6")).righe).toHaveLength(2);
    expect((await lead(ANNA, ",null,null,'google'")).totale).toBe(0);
  });
  it("il quadro clienti conta gli stessi lead senza risposta della lista", async () => {
    const [q] = await come(ANNA, "select ferme from agenzia_riepilogo_clienti(current_date-29,current_date,$1)", [ALFA]);
    expect(Number(q.ferme)).toBe(2);
  });
});

describe("campagne di tutti i clienti", () => {
  it("spesa una volta sola, stesso codice in due clienti resta separato, Google compreso", async () => {
    const r = await come(ANNA, "select * from agenzia_campagne_clienti(current_date-29,current_date)");
    expect(r.map((c) => [c.azienda, c.campagna, c.canale, Number(c.spesa), Number(c.lead), Number(c.valore), c.notorieta])).toEqual([
      ["Alfa Infissi", "Infissi", "meta", 300, 3, 12000, false], ["Beta Bagni", "Bagni", "meta", 70, 0, 0, false],
      ["Alfa Infissi", "Video di marca", "meta", 50, 0, 0, true], ["Alfa Infissi", "Ricerca infissi", "google", 45, 0, 0, false]]);
  });
});

describe("obiettivi e persone", () => {
  const salva = (u: string, azienda: string, mese: string, n: number, ref: string | null = null) =>
    come(u, "select agenzia_scheda_salva($1,$2,$3,20,500,2,$4,'nota')", [azienda, mese, n, ref]);
  it("un obiettivo vale finché non cambia e non riscrive i mesi prima", async () => {
    await salva(ANNA, ALFA, "2026-10-15", 30, BRUNO);
    await salva(ANNA, ALFA, "2026-12-01", 50, BRUNO);
    const a = async (m: string) => (await come(ANNA, "select * from agenzia_schede($1) where company_id=$2", [m, ALFA]))[0];
    expect([(await a("2026-09-01")).lead, (await a("2026-11-01")).lead, (await a("2026-12-31")).lead]).toEqual([null, 30, 50]);
    expect((await a("2026-12-01")).referente).toBe("Bruno Neri");
  });
  it("i colleghi vedono lo stesso lavoro, il cliente e chi lavora da solo no", async () => {
    const note = async (u: string) => (await come(u, "select note from agenzia_schede('2026-12-01') where company_id=$1", [ALFA]))[0]?.note;
    expect([await note(BRUNO), await note(TITOLARE), await note(SOLO), await note(ESTRANEO)]).toEqual(["nota", null, null, undefined]);
  });
  it("si assegna solo a un collega che può aprire quel cliente", async () => {
    await expect(salva(ANNA, BETA, "2026-12-01", 5, BRUNO)).rejects.toThrow(/non ha accesso/);
    await expect(salva(ANNA, ALFA, "2026-12-01", 5, TITOLARE)).rejects.toThrow(/non ha accesso/);
    await expect(salva(BRUNO, BETA, "2026-12-01", 5)).rejects.toThrow(/Accesso negato/);
    const p = await come<{ nome: string; io: boolean; aziende: string[] }>(ANNA, "select * from agenzia_persone()");
    expect(p.map((x) => [x.nome, x.io, x.aziende.length])).toEqual([["Anna Rossi", true, 2], ["Bruno Neri", false, 1]]);
  });
});

describe("report", () => {
  it("segue gli stessi lead fino alla vendita e mette accanto il periodo prima", async () => {
    const [{ d }] = await come<{ d: Record<string, Record<string, number>> }>(ANNA, "select agenzia_report_dati($1,current_date-29,current_date) d", [ALFA]);
    expect(d.imbuto).toEqual({ lead: 8, contattati: 5, appuntamenti: 1, preventivi: 0, vendite: 1, persi: 1 });
    expect([d.cliente.lead, d.prima.lead, d.prima.lead_giorni]).toEqual([8, 0, undefined]);
  });
  it("salvato non cambia da solo, risalvato si aggiorna senza doppioni", async () => {
    const salva = async (c: string) => (await come<{ id: string }>(ANNA, "select agenzia_report_salva($1,current_date-29,current_date,$2) id", [ALFA, c]))[0].id;
    const primo = await salva("Bene");
    await db.exec(`reset role; insert into marketing_contacts(id,company_id,created_at,source) values('${id(109)}','${ALFA}',now(),'form')`);
    const apri = async (u: string) => (await come<{ r: { commento: string; dati: { cliente: { lead: number } } } }>(u, "select agenzia_report_apri($1) r", [primo]))[0].r;
    expect((await apri(ANNA)).dati.cliente.lead).toBe(8);
    expect((await apri(BRUNO)).commento).toBe("Bene");
    expect(await salva("Meglio")).toBe(primo);
    expect((await apri(ANNA)).dati.cliente.lead).toBe(9);
    expect(await come(ANNA, "select * from agenzia_report_elenco($1)", [ALFA])).toHaveLength(1);
    for (const u of [TITOLARE, SOLO, ESTRANEO]) {
      await expect(apri(u)).rejects.toThrow(/Accesso negato/);
      await expect(come(u, "select agenzia_report_elimina($1)", [primo])).rejects.toThrow(/Accesso negato/);
      await expect(come(u, "select agenzia_report_commenta($1,'x')", [primo])).rejects.toThrow(/Accesso negato/);
    }
    await expect(come(BRUNO, "select agenzia_report_salva($1,current_date-29,current_date,'')", [BETA])).rejects.toThrow(/Accesso negato/);
  });
  it("il marchio parte dall'azienda di casa e accetta solo immagini", async () => {
    const marchio = async () => (await come(BRUNO, "select * from agenzia_marchio()"))[0];
    expect(await marchio()).toMatchObject({ nome: "Agenzia Uno", logo: "https://x/logo.png", salvato: false });
    await expect(come(ANNA, "select agenzia_marchio_salva('Uno','','data:image/svg+xml;base64,AAAA')")).rejects.toThrow(/check/);
    await come(ANNA, "select agenzia_marchio_salva('Uno Marketing','info@uno.it','data:image/png;base64,AAAA')");
    expect(await marchio()).toMatchObject({ nome: "Uno Marketing", contatti: "info@uno.it", salvato: true });
  });
});

describe("attività", () => {
  it("quella mensile rinasce una volta sola, il 31 torna 31 dopo febbraio", async () => {
    const a = await attivita(ANNA, null, ALFA, { scadenza: "2035-01-31", ripete: "mese", a: BRUNO });
    const segna = async (x: string, fatta = true) => (await come<{ d: string | null }>(BRUNO, "select agenzia_attivita_segna($1,$2)::text d", [x, fatta]))[0].d;
    expect(await segna(a)).toBe("2035-02-28");
    expect(await segna(a)).toBeNull();
    const aperte = () => come<{ id: string; scadenza: string; persona: string }>(ANNA, "select id, scadenza::text, persona from agenzia_attivita_elenco()");
    const [seconda, ...altre] = await aperte();
    expect([altre.length, seconda.persona]).toEqual([0, "Bruno Neri"]);
    expect(await segna(seconda.id)).toBe("2035-03-31");
    // Riaprire la seconda toglie la terza appena nata.
    await segna(seconda.id, false);
    expect((await aperte()).map((x) => x.scadenza)).toEqual(["2035-02-28"]);
  });
  it("chi non segue il cliente o è di un'altra agenzia non legge e non tocca", async () => {
    const b = await attivita(ANNA, null, BETA);
    expect((await come(BRUNO, "select * from agenzia_attivita_elenco()")).some((x) => x.id === b)).toBe(false);
    for (const u of [BRUNO, TITOLARE, ESTRANEO]) {
      await expect(come(u, "select agenzia_attivita_segna($1,true)", [b])).rejects.toThrow(/Accesso negato/);
      await expect(come(u, "select agenzia_attivita_elimina($1)", [b])).rejects.toThrow(/Accesso negato/);
      await expect(attivita(u, b, u === ESTRANEO ? GAMMA : ALFA)).rejects.toThrow(/Accesso negato/);
    }
    await expect(attivita(ANNA, null, GAMMA)).rejects.toThrow(/Accesso negato/);
    await expect(attivita(ANNA, b, BETA, { a: BRUNO })).rejects.toThrow(/non ha accesso/);
  });
});

describe("commerciale e collegamenti", () => {
  type Com = { venditori: Record<string, unknown>[]; fasi: Record<string, unknown>[]; motivi: Record<string, unknown>[]; prima: Record<string, unknown>[] };
  const V1 = id(21), CAL = id(31), FASE = id(41), PIPE = id(51);
  const commerciale = async (u: string) => (await come<{ r: Com }>(u, "select agenzia_commerciale('2026-10-01','2026-10-31') r"))[0].r;
  beforeAll(async () => {
    await db.exec(`reset role;
    insert into profiles(id,company_id,first_name,last_name) values('${V1}','${ALFA}','Vito','Venditore');
    insert into marketing_pipelines values('${PIPE}','Vendita',1); insert into marketing_pipeline_stages values('${FASE}','Preventivo','${PIPE}',1,null,30);
    insert into marketing_opportunities(id,company_id,created_at,won_at,lost_at,status,value,assigned_to,stage_id,loss_reason,last_activity_at) values
     ('${id(601)}','${ALFA}','2026-10-01 00:30+02','2026-10-11 00:30+02',null,'won',1000,'${V1}','${FASE}',null,null),
     ('${id(602)}','${ALFA}','2026-09-01','2026-10-20',null,'won',3000,'${V1}','${FASE}',null,null),
     ('${id(603)}','${ALFA}','2026-10-05',null,'2026-10-31 23:30+01','lost',500,'${V1}','${FASE}','Prezzo alto',null),
     ('${id(604)}','${ALFA}','2026-10-06',null,null,'abandoned',500,'${V1}','${FASE}',null,null),
     ('${id(605)}','${ALFA}','2026-10-07',null,null,'open',700,null,'${FASE}',null,now()-interval '40 days'),
     ('${id(606)}','${ALFA}','2026-10-07',null,null,'open',800,'${V1}','${FASE}',null,now()-interval '20 days'),
     ('${id(607)}','${ALFA}','2026-09-05','2026-09-20',null,'won',900,'${V1}','${FASE}',null,null),
     ('${id(608)}','${GAMMA}','2026-10-05','2026-10-06',null,'won',99999,null,null,null,null);
    insert into marketing_opportunities(id,company_id,created_at,won_at,deleted_at,status,value) values('${id(609)}','${ALFA}','2026-10-05','2026-10-06',now(),'won',7777);
    insert into appointments(company_id,appointment_date,status,calendar_id,assigned_to) values('${ALFA}','2026-10-10','presentato','${CAL}','${V1}'),('${ALFA}','2026-10-11','no_show','${CAL}','${V1}'),('${ALFA}','2026-10-12','confermato','${CAL}','${V1}'),
     ('${ALFA}','2026-10-13','annullato','${CAL}','${V1}'),('${ALFA}','2026-10-14','presentato',null,'${V1}');
    insert into integrations values('${ALFA}','meta','connected',now(),'ok',now()),('${GAMMA}','meta','connected',now(),'ok',now());
    insert into google_ads_connections values('${ALFA}','connected','Alfa Ads','segreta@alfa.it',now(),null,now());
    insert into meta_assets values('${ALFA}','act_1','Alfa Lead','ad_account',true,'{"currency":"EUR","account_status":1}'),('${ALFA}','act_2','Altra azienda','ad_account',false,'{}'),('${ALFA}','p1','Alfa','page',true,'{"biz_name":"Alfa BM"}');
    insert into meta_lead_forms values('${ALFA}','active'),('${ALFA}','inactive');
    update mkt_spesa_inserzione set account_esterno_id='act_1', sincronizzato_il=now() where company_id='${ALFA}';`);
  });
  it("conta come Reportistica: vinte per data di vincita, scartate e cancellate fuori, chi non ha venditore si vede", async () => {
    const r = await commerciale(ANNA), vito = r.venditori.find((v) => v.nome === "Vito Venditore"), nessuno = r.venditori.find((v) => v.venditore_id === null);
    expect(vito).toMatchObject({ company_id: ALFA, nuove: 4, convertite: 1, vinte: 2, perse: 1, venduto: 4000, aperte: 1, ferme: 0, appuntamenti: 3, effettuati: 1, non_presentati: 1, senza_esito: 1 });
    expect(nessuno).toMatchObject({ company_id: ALFA, nuove: 1, vinte: 0 });
    expect(Number(nessuno?.ferme)).toBeGreaterThanOrEqual(1);
    expect(r.motivi).toEqual([{ company_id: ALFA, motivo: "Prezzo alto", n: 1 }]);
    expect(r.fasi.find((f) => f.fase === "Preventivo")).toMatchObject({ pipeline: "Vendita", n: 2, ferme: 1, valore: 1500 });
    expect(r.prima.find((p) => p.company_id === ALFA)).toMatchObject({ vinte: 1, venduto: 900 });
  });
  it("ognuno vede solo i suoi clienti, e nei collegamenti niente email né nomi di account altrui", async () => {
    expect(JSON.stringify(await commerciale(ANNA))).not.toContain("99999");
    expect((await commerciale(ESTRANEO)).venditori.every((v) => v.company_id === GAMMA)).toBe(true);
    const c = (await come<{ r: Record<string, unknown>[] }>(ANNA, "select agenzia_collegamenti() r"))[0].r, alfa = c.find((x) => x.company_id === ALFA);
    expect(c.map((x) => x.company_id)).toEqual([ALFA, BETA]);
    expect(alfa).toMatchObject({ meta: { stato: "connected" }, google: { account: "Alfa Ads", errore: false }, account_non_scelti: 1, moduli: 1, pagine: [{ nome: "Alfa", business: "Alfa BM" }] });
    expect((alfa?.account as { nome: string; spesa_30: number }[]).map((a) => [a.nome, a.spesa_30])).toEqual([["Alfa Lead", 350]]);
    expect(JSON.stringify(c)).not.toMatch(/segreta|Altra azienda/);
  });
  it("chi nel cliente vede solo i propri non legge i totali, da amministratore sì", async () => {
    await db.exec(`reset role; insert into staff_permissions values('${ANNA}','${ALFA}',true)`);
    expect((await commerciale(ANNA)).venditori).toEqual([]);
    expect((await come(ANNA, "select livello from agenzia_riepilogo_clienti(current_date-29,current_date) where company_id=$1", [ALFA]))[0].livello).toBe("limitato");
    await expect(come(ANNA, "select agenzia_report_dati($1,current_date-29,current_date)", [ALFA])).rejects.toThrow(/Accesso negato/);
    await db.exec(`reset role; update multi_company_access set access_role='company_admin' where user_id='${ANNA}' and company_id='${ALFA}'`);
    expect((await commerciale(ANNA)).venditori.length).toBeGreaterThan(0);
    await db.exec(`reset role; delete from staff_permissions; update multi_company_access set access_role='company_staff' where user_id='${ANNA}' and company_id='${ALFA}'`);
  });
});

it("le tabelle e le funzioni interne non si toccano da fuori, e tolto l'accesso sparisce tutto", async () => {
  for (const t of ["agenzia_clienti", "agenzia_obiettivi", "agenzia_report", "agenzia_marchi", "agenzia_attivita"])
    await expect(come(ANNA, `select * from ${t}`)).rejects.toThrow(/permission denied/);
  await db.exec("reset role; grant usage on schema private to authenticated");
  await expect(come(ANNA, "select private.agenzia_lead_stato(array[$1]::uuid[],'-infinity','infinity')", [GAMMA])).rejects.toThrow(/permission denied/);
  await db.exec("reset role; revoke usage on schema private from authenticated");
  const aperte = await db.query("select p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace where p.proname like 'agenzia%' and has_function_privilege('anon',p.oid,'execute')");
  expect(aperte.rows).toEqual([]);
  await db.exec(`update multi_company_access set status='revoked' where user_id='${ANNA}' and company_id='${ALFA}'`);
  expect((await come(ANNA, "select * from agenzia_report_elenco()"))).toEqual([]);
  expect((await lead(ANNA)).totale).toBe(0);
  // Senza più nessun cliente non resta nemmeno l'agenzia.
  await db.exec("reset role; update multi_company_access set status='revoked'");
  await expect(come(ANNA, "select * from agenzia_attivita_elenco()")).rejects.toThrow(/Accesso negato/);
});
