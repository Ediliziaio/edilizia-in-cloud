// @vitest-environment node
import { afterAll, beforeAll, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";

const u = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const FILE = "20291231200000_manutenzioni_macro_commessa.sql";
const sql = () => {
  for (const cartella of ["migrations-pending", "migrations"]) {
    try { return readFileSync(`supabase/${cartella}/${FILE}`, "utf8"); } catch { /* spostata */ }
  }
  throw new Error(`${FILE} non trovata`);
};
const AZIENDA = u(9), ALTRA = u(10), ROSSI = u(21), BIANCHI = u(22), UTENTE = u(7), INSTALLAZIONE = u(50);
const CALDAIA = u(1), CANCELLO = u(2), CLIMA = u(3), ESTRANEA = u(4), CONDIZIONATORE = u(5), CALDAIA_NERI = u(6), NERI = u(23);
let db: PGlite;
const righe = async <T,>(q: string) => (await db.query<T>(q)).rows;
const lista = (ids: string[]) => `array[${ids.map((i) => `'${i}'`).join(",")}]::uuid[]`;
type Macro = { macro_id: string; nome: string; cliente: string | null; nuova: boolean; cose: { impianto_id: string; commessa_id: string; nome: string; codice: string }[] };
const porta = async (ids: string[], extra = "") =>
  (await righe<{ e: Macro[] }>(`select public.manutenzione_porta_in_commesse('${AZIENDA}', ${lista(ids)}${extra}) e`))[0].e;
const sottoDi = async (id: string) =>
  (await righe<{ id: string; macro: string; codice: string; cestino: boolean }>(`select o.id, o.commessa_generale_id macro, o.order_code codice, o.deleted_at is not null cestino
    from impianti_cliente i join orders o on o.id = i.commessa_manutenzione_id where i.id = '${id}'`))[0];

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create role service_role; create schema private; create schema auth;
    create function auth.uid() returns uuid language sql stable as $f$ select nullif(current_setting('test.uid', true), '')::uuid $f$;
    create table profiles(id uuid primary key, business_name text, first_name text, last_name text);
    create table permessi(user_id uuid, permesso text, company_id uuid);
    create function has_permission_for_company(a uuid, b text, c uuid) returns boolean language sql stable as $f$ select exists(select 1 from permessi p where p.user_id=a and p.permesso=b and p.company_id=c) $f$;
    create function private.commercial_rpc_restricted(uuid, uuid[]) returns boolean language sql as $f$ select false $f$;
    create table orders(id uuid primary key default gen_random_uuid(), company_id uuid not null, created_by uuid, description text not null, workflow_kind text not null default 'commessa',
      total_amount numeric not null default 0, order_type text not null default 'cliente', order_code text, customer_id uuid, client_name text, work_address text, indirizzo_lavori text,
      commessa_generale_id uuid references orders(id), current_status_id uuid, weekly_report_enabled boolean not null default true, giornale_auto_enabled boolean not null default true,
      deleted_at timestamptz, created_at timestamptz not null default now(), updated_at timestamptz);
    create unique index orders_company_order_code_uniq on orders(company_id, lower(order_code));
    create table commesse_generali(order_id uuid primary key references orders(id) on delete cascade, company_id uuid, modello text, valore_riferimento numeric, created_by uuid, constraint commesse_generali_modello check (modello in ('appalto','sviluppo','compravendita')));
    create table company_commesse_generali_settings(company_id uuid primary key, modelli_attivi text[], constraint company_commesse_generali_modelli check (modelli_attivi <@ array['appalto','sviluppo','compravendita']));
    create function commesse_generali_impostazioni_salva(p text[]) returns text[] language plpgsql as $f$ declare v_ammessi constant text[] := array['appalto', 'sviluppo', 'compravendita']; begin return array(select x from unnest(p) x where x = any(v_ammessi)); end $f$;
    create function generale_nome_modello(p_modello text) returns text language sql as $f$ select case p_modello when 'appalto' then 'Appalto a contratto' else p_modello end $f$;
    create table impianti_cliente(id uuid primary key, company_id uuid not null, customer_id uuid not null, order_id uuid, tipo_impianto text not null, marca text, modello text, attivo boolean default true, codice text);
    create table contratti_manutenzione(id uuid primary key, company_id uuid, customer_id uuid, impianto_id uuid, stato text);
    create table tickets(id uuid primary key default gen_random_uuid(), company_id uuid, impianto_id uuid, order_id uuid, motivo_gratuito text, status text default 'aperto', subject text, costo_materiale numeric, costo_trasferta numeric, costo_orario_applicato numeric, ore_effettive numeric, durata_ore numeric, created_at timestamptz default clock_timestamp());
    create table company_costs(id uuid primary key default gen_random_uuid(), order_id uuid, ticket_id uuid unique, amount numeric);
    create table campo_rapportini(order_id uuid); create table order_work_phases(order_id uuid); create table purchase_orders(order_id uuid); create table documenti_fiscali(ordine_id uuid);
    create table internal_automation_queue(entity_id uuid, entity_type text, created_at timestamptz default now());
    create table internal_automation_enrollments(entity_id uuid, entity_type text, created_at timestamptz default now());
    alter table orders add column status text default 'confermato', add column assigned_to uuid, add column destination_warehouse_id uuid;
    create function can_see_order(uuid, uuid, uuid) returns boolean language sql as $f$ select true $f$;
    -- Il numero nel nome delle due versioni interne è l'OID della funzione pubblica, diverso in ogni database.
    create function cruscotto_commesse_generali(p uuid) returns bigint language sql as $f$ select 0::bigint $f$;
    do $crea$ declare v text; begin foreach v in array array['raw','rls'] loop
      execute format('create function private.commercial_%s_rpc_%s(p uuid) returns bigint language sql as $f$ select count(*) from public.commesse_generali cg join public.orders o on o.id = cg.order_id where o.company_id = p
       and public.can_see_order(o.id, o.assigned_to, o.destination_warehouse_id) $f$', v, 'public.cruscotto_commesse_generali(uuid)'::regprocedure::oid); end loop; end $crea$;
    -- Il browser legge da qui, colonna per colonna.
    create view orders_visibili with (security_invoker = true, security_barrier = true) as select o.id, o.company_id, p.total_amount from orders o left join lateral (select x.total_amount from orders x where x.id = o.id) p on true where o.id is not null;
    create function bot_report_mattino_dati(p uuid) returns bigint language sql as $f$ select count(*) from public.orders o where o.company_id = p and o.status in ('active','in_corso','confermato') and o.deleted_at is null $f$;
    create table order_statuses(id uuid, company_id uuid, is_support_phase boolean);
    -- Tutto ciò che «parte» quando nasce o cambia una commessa scrive qui.
    create table partito(chi text, ordine uuid);
    grant insert, select on partito to authenticated;
    create function avvisa() returns trigger language plpgsql as $f$ begin insert into partito values(tg_name, new.id); return new; end $f$;
    ${["trigger_automation_on_order", "trigger_internal_automations", "trigger_internal_auto_order_status", "fire_order_automation", "trg_applica_flusso_su_commessa_nuova", "trg_fn_cliente_stato_commessa", "notify_order_status_change", "private.global_webhook_record_event"]
      .map((f) => `create function ${f}() returns trigger language plpgsql as $f$ begin insert into partito values(tg_name, new.id); return new; end $f$;`).join("\n")}
    create function codice() returns trigger language plpgsql as $f$ begin if new.order_code is null then new.order_code := 'O-' || (select count(*) + 1 from orders); end if; return new; end $f$;
    create trigger a_orders_codice_automatico before insert on orders for each row execute function codice();
    create function private.verifica_generale_attiva() returns trigger language plpgsql as $f$ begin
      if tg_op='UPDATE' and old.workflow_kind='generale' and new.deleted_at is not null and old.deleted_at is null
        and exists(select from public.orders where commessa_generale_id=old.id and deleted_at is null) then raise exception 'Scollega le commesse attive prima di eliminare la generale.'; end if;
      if new.deleted_at is null and new.commessa_generale_id is not null then
        perform 1 from public.orders where id=new.commessa_generale_id and company_id=new.company_id and workflow_kind='generale' and deleted_at is null;
        if not found then raise exception 'La commessa generale non è disponibile.'; end if; end if;
      return new; end $f$;
    create trigger verifica_generale_attiva before insert or update on orders for each row execute function private.verifica_generale_attiva();
    create function auto_move_order_to_assistenza() returns trigger language plpgsql as $f$ declare v_order_company_id uuid; v_current_status_id uuid; begin
      select company_id, current_status_id into v_order_company_id, v_current_status_id
      from public.orders where id = new.order_id;
      if v_order_company_id is null then return new; end if;
      update public.orders set current_status_id = '${u(99)}' where id = new.order_id; return new; end $f$;
    create trigger trg_ticket_move_order_to_assistenza after insert on tickets for each row execute function auto_move_order_to_assistenza();
    create function sincronizza_costo_da_ticket() returns trigger language plpgsql as $f$ declare v numeric := coalesce(new.costo_materiale,0)+coalesce(new.costo_trasferta,0)+coalesce(new.ore_effettive,0)*coalesce(new.costo_orario_applicato,0); begin
      if new.order_id is null or v <= 0 then delete from company_costs where ticket_id = new.id; return new; end if;
      insert into company_costs(order_id,ticket_id,amount) values(new.order_id,new.id,v) on conflict (ticket_id) do update set order_id=excluded.order_id, amount=excluded.amount; return new; end $f$;
    create function interne() returns trigger language plpgsql as $f$ begin insert into internal_automation_queue values(new.id,'ticket'); insert into internal_automation_enrollments values(new.id,'ticket'); return new; end $f$;
    create trigger ia_ticket_events after update on tickets for each row execute function interne();
    alter table orders enable row level security; grant select, insert, update on orders to authenticated;
    create policy scrive on orders for all to authenticated using (company_id = '${ALTRA}') with check (company_id = '${ALTRA}');
    create policy orders_lettura_authenticated on orders for select to authenticated using ((customer_id = ( SELECT auth.uid() AS uid)) or company_id = '${ALTRA}');`);
  await db.exec(sql());
  await db.exec(sql()); // idempotente
  await db.exec(`insert into profiles values('${ROSSI}', null, 'Mario', 'Rossi'), ('${BIANCHI}', 'Bianchi Srl', null, null);
    insert into permessi values('${UTENTE}','can_edit_tickets','${AZIENDA}');
    insert into orders(id,company_id,description,customer_id,order_code,work_address) values('${INSTALLAZIONE}','${AZIENDA}','Installazione caldaia','${ROSSI}','O-1','Via Verdi 1');
    insert into impianti_cliente(id,company_id,customer_id,order_id,tipo_impianto,marca,modello,codice) values
      ('${CALDAIA}','${AZIENDA}','${ROSSI}','${INSTALLAZIONE}','caldaia','Baxi','Luna3','MAN-0001'),
      ('${CLIMA}','${AZIENDA}','${BIANCHI}',null,'impianto_elettrico',null,null,'MAN-0003'),
      ('${ESTRANEA}','${ALTRA}','${ROSSI}',null,'caldaia',null,null,'MAN-0001');
    delete from partito; select set_config('test.uid','${UTENTE}',false);`);
}, 30000);
afterAll(() => db.close());

it("spento: le manutenzioni non entrano nelle commesse", async () => {
  await expect(porta([CALDAIA])).rejects.toThrow("Le manutenzioni nelle commesse non sono attive");
  await db.exec(`insert into company_commesse_generali_settings values('${AZIENDA}', array['appalto','manutenzione'])`);
  expect((await righe<{ r: string[] }>("select commesse_generali_impostazioni_salva(array['manutenzione','boh']) r"))[0].r).toEqual(["manutenzione"]);
  expect((await righe<{ r: string }>("select generale_nome_modello('manutenzione') r"))[0].r).toBe("Manutenzioni");
});

it("la prova mostra i gruppi e non lascia niente", async () => {
  const esito = await porta([CALDAIA, CLIMA, ESTRANEA], ", null, true");
  expect(esito).toHaveLength(1); // una cosa ciascuno e nessun contratto: tutte nella macro comune
  expect(esito[0]).toMatchObject({ nome: "Manutenzioni senza contratto", nuova: true, cliente: null });
  expect(esito[0].cose.map((c) => c.nome)).toEqual(["Caldaia — Baxi Luna3", "Impianto elettrico"]);
  expect(await righe("select 1 from orders where di_manutenzione")).toEqual([]);
  expect(await righe("select 1 from impianti_cliente where commessa_manutenzione_id is not null")).toEqual([]);
});

it("portate dentro: nessun messaggio, automazione o fase, e una seconda volta non cambia niente", async () => {
  await porta([CALDAIA, CLIMA, ESTRANEA]);
  expect(await porta([CALDAIA, CLIMA])).toEqual([]);
  expect(await righe("select * from partito")).toEqual([]);
  expect(await righe(`select workflow_kind k, order_code c, client_name n, work_address w, weekly_report_enabled or giornale_auto_enabled r from orders where di_manutenzione order by created_at, workflow_kind desc, order_code`))
    .toEqual([{ k: "generale", c: "O-2", n: null, w: null, r: false }, { k: "commessa", c: "MAN-0001", n: "Mario Rossi", w: "Via Verdi 1", r: false }, { k: "commessa", c: "MAN-0003", n: "Bianchi Srl", w: null, r: false }]);
  expect(await righe(`select 1 from impianti_cliente where id='${ESTRANEA}' and commessa_manutenzione_id is not null`)).toEqual([]);
  // Un cantiere vero, invece, continua ad avvisare come prima.
  await db.exec(`insert into orders(company_id,description,order_code) values('${AZIENDA}','Cantiere','C-9')`);
  expect((await righe<{ chi: string }>("select chi from partito order by chi")).map((r) => r.chi)).toEqual(
    ["automation_on_order_insert", "global_webhook_record_event", "ia_order_created", "trg_fire_order_automation", "trg_flusso_su_commessa_nuova"]);
  await db.exec("delete from partito");
});

it("con la seconda cosa il cliente ha la sua macro e ci passa anche la prima", async () => {
  await db.exec(`insert into impianti_cliente(id,company_id,customer_id,tipo_impianto,codice) values('${CANCELLO}','${AZIENDA}','${ROSSI}','cancello','O-1')`);
  const [macro] = await porta([CANCELLO]);
  expect(macro).toMatchObject({ nome: "Manutenzioni — Mario Rossi", nuova: true });
  expect(macro.cose.map((c) => c.impianto_id).sort()).toEqual([CALDAIA, CANCELLO]);
  expect((await sottoDi(CLIMA)).macro).not.toBe(macro.macro_id);
  // «O-1» è già il codice di una commessa: prende il numero successivo invece di fallire.
  expect((await sottoDi(CANCELLO)).codice).not.toBe("O-1");
  await expect(porta([CLIMA], `, '${macro.macro_id}'`)).rejects.toThrow("di un altro cliente");
});

it("l'intervento va sulla sottocommessa, il costo si conta una volta e lo stato non si sposta", async () => {
  const sotto = await sottoDi(CALDAIA);
  await db.exec(`insert into tickets(id,company_id,impianto_id,order_id,costo_materiale) values('${u(71)}','${AZIENDA}','${CALDAIA}',null,30),('${u(72)}','${AZIENDA}','${CALDAIA}','${INSTALLAZIONE}',20);
    insert into tickets(id,company_id,impianto_id,order_id,motivo_gratuito,costo_materiale) values('${u(73)}','${AZIENDA}','${CALDAIA}','${INSTALLAZIONE}','garanzia',5)`);
  expect(await righe(`select order_id o, sum(amount)::int n from company_costs group by 1 order by 2`)).toEqual([{ o: INSTALLAZIONE, n: 5 }, { o: sotto.id, n: 50 }]);
  expect(await righe(`select current_status_id s from orders where id='${sotto.id}'`)).toEqual([{ s: null }]);
  expect(await righe("select 1 from partito where ordine in (select id from orders where di_manutenzione)")).toEqual([]);
});

it("la garanzia decisa dopo riporta il costo sul cantiere che ha installato, e viceversa", async () => {
  const sotto = await sottoDi(CALDAIA);
  const dove = async () => (await righe<{ t: string; c: string }>(`select t.order_id t, c.order_id c from tickets t join company_costs c on c.ticket_id = t.id where t.id='${u(72)}'`))[0];
  await db.exec(`update tickets set motivo_gratuito='garanzia' where id='${u(72)}'`);
  expect(await dove()).toEqual({ t: INSTALLAZIONE, c: INSTALLAZIONE });
  await db.exec(`update tickets set motivo_gratuito='cortesia' where id='${u(72)}'`);
  expect(await dove()).toEqual({ t: sotto.id, c: sotto.id });
});

it("la garanzia senza commessa scelta va da sola sul cantiere, e un motivo qualunque non sposta niente", async () => {
  await db.exec(`insert into tickets(id,company_id,impianto_id,motivo_gratuito,costo_materiale) values('${u(74)}','${AZIENDA}','${CALDAIA}','garanzia',9);
    alter table tickets disable trigger manutenzione_intervento_sulla_sottocommessa;
    insert into tickets(id,company_id,impianto_id,order_id,costo_materiale) values('${u(75)}','${AZIENDA}','${CALDAIA}','${INSTALLAZIONE}',4);
    alter table tickets enable trigger manutenzione_intervento_sulla_sottocommessa;
    update tickets set motivo_gratuito='cortesia' where id='${u(75)}'`);
  expect(await righe(`select order_id o from company_costs where ticket_id in ('${u(74)}','${u(75)}')`)).toEqual([{ o: INSTALLAZIONE }, { o: INSTALLAZIONE }]);
  await db.exec(`delete from company_costs where ticket_id in ('${u(74)}','${u(75)}'); delete from tickets where id in ('${u(74)}','${u(75)}')`);
});

it("entrano gli interventi aperti, non quelli già chiusi, e nessuno viene avvisato", async () => {
  await db.exec(`insert into tickets(id,company_id,impianto_id,status,costo_materiale) values('${u(81)}','${AZIENDA}','${CONDIZIONATORE}','aperto',7),('${u(82)}','${AZIENDA}','${CONDIZIONATORE}','chiuso',800),('${u(83)}','${AZIENDA}','${CONDIZIONATORE}','preventivo_rifiutato',90);
    insert into tickets(id,company_id,impianto_id,motivo_gratuito) values('${u(84)}','${AZIENDA}','${CONDIZIONATORE}','garanzia');
    insert into orders(id,company_id,description,customer_id,order_code) values('${u(51)}','${AZIENDA}','Posa clima','${BIANCHI}','O-51'); delete from partito;
    insert into impianti_cliente(id,company_id,customer_id,order_id,tipo_impianto,codice) values('${CONDIZIONATORE}','${AZIENDA}','${BIANCHI}','${u(51)}','climatizzatore','MAN-0009');
    delete from internal_automation_queue; delete from internal_automation_enrollments;`);
  await porta([CONDIZIONATORE]);
  const sotto = await sottoDi(CONDIZIONATORE);
  expect(await righe(`select order_id o from tickets where id in ('${u(81)}','${u(82)}','${u(83)}','${u(84)}') order by id`)).toEqual([{ o: sotto.id }, { o: null }, { o: null }, { o: u(51) }]);
  expect(await righe("select 1 from internal_automation_queue union all select 1 from internal_automation_enrollments")).toEqual([]);
});

it("un contratto attivo porta il cliente dalla macro comune alla sua", async () => {
  await db.exec(`insert into profiles values('${NERI}', null, 'Anna', 'Neri');
    insert into impianti_cliente(id,company_id,customer_id,tipo_impianto,codice) values('${CALDAIA_NERI}','${AZIENDA}','${NERI}','caldaia','MAN-0010')`);
  expect((await porta([CALDAIA_NERI]))[0].cliente).toBeNull();
  const nome = async () => (await righe<{ d: string }>(`select description d from orders where id='${(await sottoDi(CALDAIA_NERI)).macro}'`))[0].d;
  await db.exec(`insert into contratti_manutenzione values('${u(91)}','${AZIENDA}','${NERI}','${CALDAIA_NERI}','sospeso')`);
  expect(await nome()).toBe("Manutenzioni senza contratto");
  await db.exec(`update contratti_manutenzione set stato='attivo' where id='${u(91)}'`);
  expect(await nome()).toBe("Manutenzioni — Anna Neri");
});

it("le schede non si contano tra i cantieri e dal browser non si possono marcare", async () => {
  const cantieri = (await righe<{ n: number }>(`select count(*)::int n from orders where company_id='${AZIENDA}' and not di_manutenzione and deleted_at is null`))[0].n;
  const oid = (await righe<{ o: number }>("select 'public.cruscotto_commesse_generali(uuid)'::regprocedure::oid::int o"))[0].o;
  expect(await righe(`select bot_report_mattino_dati('${AZIENDA}')::int b, private.commercial_raw_rpc_${oid}('${AZIENDA}')::int r, private.commercial_rls_rpc_${oid}('${AZIENDA}')::int l`))
    .toEqual([{ b: cantieri, r: 0, l: 0 }]);
  await db.exec("set role authenticated");
  try {
    await db.exec(`insert into orders(company_id,description,order_code) values('${ALTRA}','Cantiere loro','X-1')`);
    await expect(db.exec(`insert into orders(company_id,description,order_code,di_manutenzione) values('${ALTRA}','Finta','X-2',true)`)).rejects.toThrow("si creano da Assistenza");
    await expect(db.exec("update orders set di_manutenzione=true where order_code='X-1'")).rejects.toThrow("si creano da Assistenza");
  } finally { await db.exec("reset role; delete from orders where order_code='X-1'"); }
});

it("il cliente dal portale non vede le schede di manutenzione tra i suoi lavori", async () => {
  await db.exec(`select set_config('test.uid','${ROSSI}',false); set role authenticated`);
  const viste = await righe<{ description: string }>("select description from orders");
  await db.exec(`reset role; select set_config('test.uid','${UTENTE}',false)`);
  expect(viste.map((r) => r.description)).toEqual(["Installazione caldaia"]);
});

it("il collegamento non si può puntare a un cantiere o a un'altra azienda", async () => {
  await expect(db.exec(`update impianti_cliente set commessa_manutenzione_id='${INSTALLAZIONE}' where id='${CLIMA}'`)).rejects.toThrow("non è una scheda di manutenzione");
  const sotto = await sottoDi(CALDAIA);
  await expect(db.exec(`update impianti_cliente set commessa_manutenzione_id='${sotto.id}' where id='${ESTRANEA}'`)).rejects.toThrow("non è una scheda di manutenzione");
});

it("indietro: niente si perde, e riportandola dentro è la stessa di prima", async () => {
  const prima = await sottoDi(CALDAIA);
  await db.exec("delete from internal_automation_queue; delete from internal_automation_enrollments");
  await db.exec(`select public.manutenzione_togli_dalle_commesse('${AZIENDA}', ${lista([CALDAIA, CANCELLO])})`);
  expect((await sottoDi(CALDAIA)).cestino).toBe(true);
  expect(await righe(`select 1 from orders where id='${prima.macro}' and deleted_at is not null`)).toHaveLength(1);
  expect(await righe(`select order_id o, sum(amount)::int n from company_costs where ticket_id in ('${u(71)}','${u(72)}','${u(73)}') group by 1`)).toEqual([{ o: INSTALLAZIONE, n: 5 }]);
  expect(await righe("select 1 from internal_automation_queue union all select 1 from internal_automation_enrollments")).toEqual([]);
  await porta([CALDAIA, CANCELLO]);
  const dopo = await sottoDi(CALDAIA);
  expect(dopo).toMatchObject({ id: prima.id, cestino: false });
  await db.exec(`insert into company_costs(order_id,amount) values('${dopo.id}',10)`);
  await expect(db.exec(`select public.manutenzione_togli_dalle_commesse('${AZIENDA}', ${lista([CALDAIA])})`)).rejects.toThrow("non si può togliere");
});

it("senza permesso, o per un'altra azienda, si rifiuta", async () => {
  await expect(db.exec(`select public.manutenzione_porta_in_commesse('${ALTRA}', ${lista([ESTRANEA])})`)).rejects.toThrow("Non hai il permesso");
  await db.exec("select set_config('test.uid','',false)");
  await expect(porta([CLIMA])).rejects.toThrow("Non hai il permesso");
  await expect(db.exec(`select public.manutenzione_togli_dalle_commesse('${AZIENDA}', ${lista([CLIMA])})`)).rejects.toThrow("Non hai il permesso");
});

it("il browser può leggere il segno dalla vista, e la vista resta com'era protetta", async () => {
  expect(await righe("select has_column_privilege('authenticated','orders_visibili','di_manutenzione','SELECT') ok, (select reloptions::text from pg_class where relname='orders_visibili') opzioni"))
    .toEqual([{ ok: true, opzioni: "{security_invoker=true,security_barrier=true}" }]);
});

it("un solo legame fra impianti e commesse (l'API non deve scegliere), e chi cancella la commessa scioglie il collegamento", async () => {
  expect(await righe("select 1 from pg_constraint where conrelid='impianti_cliente'::regclass and contype='f' and pg_get_constraintdef(oid) like '%commessa_manutenzione_id%'")).toEqual([]);
  await db.exec(`select set_config('test.uid','${UTENTE}',false); insert into impianti_cliente(id,company_id,customer_id,tipo_impianto,codice) values('${u(77)}','${AZIENDA}','${ROSSI}','caldaia','MAN-0077')`);
  await porta([u(77)]);
  const { id } = await sottoDi(u(77));
  await db.exec(`delete from orders where id='${id}'`);
  expect(await righe(`select commessa_manutenzione_id from impianti_cliente where id='${u(77)}'`)).toEqual([{ commessa_manutenzione_id: null }]);
});
