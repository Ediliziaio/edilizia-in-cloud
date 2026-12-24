/**
 * I costi d'acquisto arrivano solo a chi ha «Costi» o «Acquisti» (24/12/2026).
 *
 * Alcune funzioni leggono i dati al posto di chi le chiama e davano i prezzi pagati ai fornitori a chiunque.
 * 20300126100000 fa tre cose, e qui si tengono ferme:
 *  - Previsionale, «Acquisti da ordinare» e storico prezzi di Silvio danno le stesse righe, col costo vuoto (mai zero)
 *    a chi non lo vede;
 *  - le funzioni che nessuna pagina chiama restano al servizio;
 *  - il rientro dei materiali funziona ancora dove ci sono regole commerciali, e lì gira coi permessi di chi lo fa.
 */
import { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// Postgres dentro il test: su una macchina carica i 5 secondi predefiniti non bastano.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const CARTELLA = "supabase/migrations";
const MIGRAZIONE = "20300126100000_costi_acquisto_solo_con_permesso.sql";
const migrazione = readFileSync(`${CARTELLA}/${MIGRAZIONE}`, "utf8");
const previsionaleDiPrima = readFileSync(`${CARTELLA}/20291215172501_previsionale_letture_uniche.sql`, "utf8");

const AZIENDA = "a0000000-0000-4000-a000-000000000001";
const COMMESSA = "10000000-0000-4000-a000-000000000001";
const RIGA = "20000000-0000-4000-a000-000000000001";
const SENZA_PREZZO = "20000000-0000-4000-a000-000000000002";
const FORNITORE = "30000000-0000-4000-a000-000000000001";
const UTENTE = "90000000-0000-4000-a000-000000000001";

const BASE = `
  create role anon; create role authenticated; create role service_role bypassrls;
  create schema auth; create schema private;
  grant usage on schema auth, private to authenticated, service_role;
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('t.utente', true), '')::uuid $$;
  create table public.orders(id uuid primary key, company_id uuid, order_code text, deleted_at timestamptz, client_name text,
    client_company text, assigned_to uuid, destination_warehouse_id uuid);
  create table public.suppliers(id uuid primary key, name text, vat_rate numeric);
  create table public.order_items(id uuid primary key, order_id uuid, name text, supplier_id uuid, stock_item_id uuid, quantity numeric,
    purchase_price numeric, sale_price numeric, vat_rate numeric, phase_id uuid, unita_misura text, specifiche text, payment_method text,
    deposit_amount numeric, balance_amount numeric, deposit_paid boolean, balance_paid boolean, deposit_expected_date date,
    balance_expected_date date, is_paid boolean);
  create table public.purchase_order_items(order_item_id uuid, quantity numeric, unit_price numeric);
  create table public.movimenti(riga uuid, quantita numeric, costo numeric);
  insert into public.orders(id, company_id, order_code) values ('${COMMESSA}', '${AZIENDA}', 'C-1');
  insert into public.suppliers values ('${FORNITORE}', 'Fornitore', 22);
  insert into public.order_items(id, order_id, name, supplier_id, quantity, purchase_price, sale_price, vat_rate, deposit_amount, balance_amount)
    values ('${RIGA}', '${COMMESSA}', 'Pannello', '${FORNITORE}', 4, 12.5, 20, 22, 10, 40), ('${SENZA_PREZZO}', '${COMMESSA}', 'Rete', '${FORNITORE}', 1, null, 5, 22, null, null);
  insert into public.purchase_order_items values ('${RIGA}', 4, 11);
  create view public.orders_visibili as select * from public.orders;
  grant select on public.orders, public.orders_visibili, public.order_items, public.suppliers to authenticated;
  grant insert on public.movimenti to authenticated;
  create function public.assert_company_access(uuid) returns void language plpgsql stable as $$
    begin if auth.uid() is null and current_user <> 'service_role' then raise exception 'non autorizzato' using errcode = '42501'; end if; end $$;
  create function public.has_permission_for_company(uuid, text, uuid) returns boolean language sql stable
    as $$ select current_setting('t.modifica', true) = 'si' $$;
  create function public.can_see_order(uuid, uuid, uuid) returns boolean language sql stable as $$ select true $$;
  -- Senza accesso all'azienda la risposta vera è vuota, non falsa.
  create function private.office_diritti_commessa_visibile(uuid) returns jsonb language sql stable security definer set search_path to '' as $$
    select case current_setting('t.costi', true) when 'si' then '{"costs": true}'::jsonb when 'no' then '{"costs": false}'::jsonb end $$;
  create function private.commercial_rpc_restricted() returns boolean language sql stable as $$ select current_setting('t.regole', true) = 'si' $$;
  create table private.commercial_rpc_versions(signature text primary key, original_definition text);
  create table private.commessa_importi_lettori_verificati(funzione text primary key, motivo text, verificato_il date, body_md5 text);`;

/** `duePercorsi`: con le regole commerciali accese l'ingresso usa la copia coi permessi di chi chiama; le altre usano sempre l'ufficiale. */
type Funzione = { nome: string; firma: string; tipi: string; ritorno: string; lingua: string; corpo: string; n: string; duePercorsi?: boolean };
const ACQUISTI: Funzione = {
  nome: "acquisti_materiali_da_ordinare", firma: "p_company uuid", tipi: "(uuid)", lingua: "sql stable", n: "7001", duePercorsi: true,
  ritorno: "table(id uuid, name text, purchase_price numeric, vat_rate numeric, phase_id uuid, unita_misura text, specifiche text, quantity numeric)",
  corpo: `
  select oi.id, oi.name,
           oi.purchase_price, oi.vat_rate, oi.phase_id, oi.unita_misura, oi.specifiche,
           oi.quantity
    from public.order_items oi join public.orders o on o.id = oi.order_id
   where o.company_id = p_company and auth.uid() is not null order by oi.id
`,
};
const SILVIO: Funzione = {
  nome: "silvio_pricing_history", firma: "p_company_id uuid, p_item_name text", tipi: "(uuid,text)", lingua: "plpgsql stable", n: "7002", ritorno: "jsonb",
  corpo: `
DECLARE
  v_result jsonb;
BEGIN
  PERFORM public.assert_company_access(p_company_id);
  SELECT jsonb_build_object('occorrenze', count(*), 'prezzo_medio_eur', avg(i.sale_price), 'costo_medio_eur', avg(i.purchase_price),
    'margine_medio_eur', avg(i.sale_price - i.purchase_price), 'markup_medio_pct', 60) INTO v_result
    FROM public.order_items i WHERE i.name ILIKE p_item_name || '%' HAVING count(*) > 0;
  RETURN COALESCE(v_result, '{}'::jsonb);
END;
`,
};
const RIENTRO: Funzione = {
  nome: "materiale_rientro_magazzino", firma: "p_riga uuid, p_quantita numeric, p_magazzino uuid, p_gia_rientrati numeric", tipi: "(uuid,numeric,uuid,numeric)",
  lingua: "plpgsql", n: "7003", ritorno: "jsonb", duePercorsi: true,
  corpo: `
declare
  r public.order_items;
  o public.orders;
  v_coperta numeric;
  v_valore numeric;
begin
  select * into r from public.order_items where id = p_riga;
  select * into o from public.orders where id = r.order_id;
  if auth.uid() is null or not coalesce(public.has_permission_for_company(auth.uid(), 'can_edit_orders', o.company_id), false) then
    raise exception 'Non puoi modificare i materiali di questa commessa.' using errcode = '42501';
  end if;
  select c.coperta, c.valore_oda into v_coperta, v_valore
    from public.oda_copertura_righe(o.id) c where c.order_item_id = r.id;
  if coalesce(v_coperta, 0) <= 0 then raise exception 'Non passa da un ordine.' using errcode = '22023'; end if;
  insert into public.movimenti values (r.id, p_quantita, round(v_valore / v_coperta, 4));
  return jsonb_build_object('quantita', p_quantita, 'costo_unitario',
    case when coalesce((private.office_diritti_commessa_visibile(o.company_id)->>'costs')::boolean, false) then round(v_valore / v_coperta, 4) end);
end
`,
};
const COPERTURA = "select p.order_item_id, sum(p.quantity), sum(p.quantity * p.unit_price) from public.purchase_order_items p join public.order_items i on i.id = p.order_item_id";
const righeCoperte = "table(order_item_id uuid, coperta numeric, valore_oda numeric)";
const copertura = (nome: string, firma: string, tipi: string, n: string, dove: string): Funzione =>
  ({ nome, firma, tipi, n, lingua: "sql stable", ritorno: righeCoperte, corpo: ` ${COPERTURA} ${dove} group by 1 ` });
/** Le cinque funzioni da chiudere che stanno dietro il controllo commerciale. Conta chi le può eseguire, non cosa calcolano. */
const CHIUSE = [
  copertura("oda_copertura_righe", "p_order_id uuid", "(uuid)", "7004", "where i.order_id = p_order_id"),
  copertura("oda_copertura_righe", "", "()", "7005", ""),
  copertura("magazzino_quadratura", "p_company_id uuid", "(uuid)", "7006", ""),
  copertura("get_cashflow_summary", "p_company_id uuid, p_months_ahead integer", "(uuid,integer)", "7007", ""),
  copertura("ddt_find_purchase_order_candidates", "p_company_id uuid, p_supplier_id uuid, p_ddt_total_eur numeric, p_ddt_date date", "(uuid,uuid,numeric,date)", "7008", ""),
];
const CATEGORIE = `create function public.silvio_fattura_categorie_summary(p_company_id uuid) returns ${righeCoperte} language sql stable security definer
    set search_path to '' as $$ ${COPERTURA} group by 1 $$;
  revoke all on function public.silvio_fattura_categorie_summary(uuid) from public;
  grant execute on function public.silvio_fattura_categorie_summary(uuid) to authenticated, service_role;`;

/** I quattro pezzi del controllo commerciale, con gli stessi permessi che hanno in produzione. */
function smistatore(f: Funzione): string {
  const quanti = f.firma ? f.firma.split(",").map((_, i) => `$${i + 1}`).join(", ") : "";
  const leggi = (da: string) => (f.ritorno === "jsonb" ? `return ${da}(${quanti});` : `return query select * from ${da}(${quanti});`);
  const crea = (nome: string, chi: string) =>
    `create function ${nome}(${f.firma}) returns ${f.ritorno} language ${f.lingua} ${chi} set search_path to '' as $function$${f.corpo}$function$;`;
  return `
  ${crea(`private.commercial_raw_rpc_${f.n}`, "security definer")}
  ${crea(`private.commercial_rls_rpc_${f.n}`, "security invoker")}
  create function public.commercial_guard_rpc_${f.n}(${f.firma}) returns ${f.ritorno} language plpgsql security definer set search_path to '' as $$
    begin
      if private.commercial_rpc_restricted() then raise exception 'riservata' using errcode = '42501'; end if;
      ${leggi(`private.commercial_raw_rpc_${f.n}`)}
    end $$;
  create function public.${f.nome}(${f.firma}) returns ${f.ritorno} language plpgsql set search_path to '' as $$
    begin
      if private.commercial_rpc_restricted() then
        if current_user <> 'authenticated' or auth.uid() is null then raise exception 'riservata' using errcode = '42501'; end if;
        ${leggi(`private.commercial_${f.duePercorsi ? "rls" : "raw"}_rpc_${f.n}`)}
      else
        ${leggi(`public.commercial_guard_rpc_${f.n}`)}
      end if;
    end $$;
  revoke all on function private.commercial_raw_rpc_${f.n}${f.tipi}, private.commercial_rls_rpc_${f.n}${f.tipi},
    public.commercial_guard_rpc_${f.n}${f.tipi}, public.${f.nome}${f.tipi} from public;
  ${f.duePercorsi ? "" : `grant execute on function private.commercial_raw_rpc_${f.n}${f.tipi} to authenticated;`}
  grant execute on function private.commercial_rls_rpc_${f.n}${f.tipi}, public.commercial_guard_rpc_${f.n}${f.tipi}, public.${f.nome}${f.tipi}
    to authenticated, service_role;
  insert into private.commercial_rpc_versions
    select '${f.nome}${f.tipi}', replace(pg_get_functiondef('private.commercial_raw_rpc_${f.n}${f.tipi}'::regprocedure), 'private.commercial_raw_rpc_${f.n}', 'public.${f.nome}');`;
}
const REGISTRO_LETTORI = [ACQUISTI, RIENTRO].map((f) =>
  `insert into private.commessa_importi_lettori_verificati
     select 'private.commercial_rls_rpc_${f.n}', 'verificata', date '2026-01-01', md5(prosrc) from pg_proc where proname = 'commercial_rls_rpc_${f.n}';`).join("\n");

const PREVISIONALE = `select public.previsionale_letture_uniche('${AZIENDA}', 'items') as v`;
const DA_ORDINARE = `select * from public.acquisti_materiali_da_ordinare('${AZIENDA}')`;
const STORICO = `select public.silvio_pricing_history('${AZIENDA}', 'Pannello') as v`;
const STORICO_VUOTO = `select public.silvio_pricing_history('${AZIENDA}', 'nessuno') as v`;
const FA_RIENTRARE = `select public.materiale_rientro_magazzino('${RIGA}', 2, null, 0) as v`;
const argomenti = (tipi: string) => tipi.replace("(uuid,uuid,numeric,date)", `('${AZIENDA}', '${FORNITORE}', 1, current_date)`)
  .replace("(uuid,integer)", `('${AZIENDA}', 3)`).replace("(uuid)", `('${COMMESSA}')`);
const PORTE_CHIUSE = [
  "select * from public.silvio_fattura_categorie_summary('" + AZIENDA + "')",
  ...CHIUSE.flatMap((f) => [`public.${f.nome}`, `public.commercial_guard_rpc_${f.n}`, `private.commercial_raw_rpc_${f.n}`]
    .map((nome) => `select * from ${nome}${argomenti(f.tipi)}`)),
];

const COI_COSTI = { utente: UTENTE, costi: "si", modifica: "si" };
const SENZA_COSTI = { utente: UTENTE, costi: "no", modifica: "si" };
const SENZA_ACCESSO = { utente: UTENTE };

let db: PGlite;

/** Le righe che il ruolo ottiene, o il codice e il testo dell'errore. Ogni lettura sta in una transazione annullata. */
async function legge(ruolo: string, lettura: string, impostazioni: Record<string, string> = {}, su = db): Promise<unknown> {
  await su.exec("begin");
  try {
    for (const [nome, v] of Object.entries(impostazioni)) await su.query("select set_config($1, $2, true)", [`t.${nome}`, v]);
    if (ruolo !== "interno") await su.exec(`set local role ${ruolo}`);
    return (await su.query(lettura)).rows;
  } catch (errore) {
    return `${(errore as { code?: string }).code} ${(errore as Error).message}`;
  } finally {
    await su.exec("rollback");
  }
}
/** Il rientro vero: cosa risponde e che movimento scrive. */
async function rientro(impostazioni: Record<string, string>, su = db) {
  await su.exec("begin");
  try {
    for (const [nome, v] of Object.entries(impostazioni)) await su.query("select set_config($1, $2, true)", [`t.${nome}`, v]);
    await su.exec("set local role authenticated");
    const risposta = (await su.query<{ v: unknown }>(FA_RIENTRARE)).rows[0].v;
    await su.exec("reset role");
    return { risposta, movimenti: (await su.query("select * from public.movimenti")).rows };
  } catch (errore) {
    return `${(errore as { code?: string }).code} ${(errore as Error).message}`;
  } finally {
    await su.exec("rollback");
  }
}
const permessi = async (su = db) =>
  (await su.query<{ riga: string }>(`select p.oid::regprocedure || ' ' || md5(p.prosrc) || ' ' || coalesce(
       (select string_agg(a.grantee::regrole::text, ',' order by a.grantee::regrole::text) from aclexplode(p.proacl) a where a.grantee <> 0), 'predefiniti') as riga
     from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public', 'private') order by 1`)).rows.map((r) => r.riga);
/** La migrazione dentro una transazione, come la applica il server. */
const applica = async (su = db, testo = migrazione) => {
  await su.exec("begin");
  try { await su.exec(testo); await su.exec("commit"); } catch (errore) { await su.exec("rollback"); throw errore; }
};
async function nuovo(): Promise<PGlite> {
  const su = new PGlite();
  await su.exec(BASE);
  await su.exec(previsionaleDiPrima);
  await su.exec([...CHIUSE, ACQUISTI, SILVIO, RIENTRO].map(smistatore).join("\n") + CATEGORIE + REGISTRO_LETTORI);
  return su;
}

type Esiti = Record<string, unknown>;
/** Tutte le letture di chi ha il permesso, del servizio e dei conti interni: devono restare identiche. */
async function letture(su = db): Promise<Esiti> {
  const esiti: Esiti = {};
  for (const regole of ["no", "si"]) {
    for (const lettura of [PREVISIONALE, DA_ORDINARE, STORICO, STORICO_VUOTO]) {
      esiti[`coi costi, regole ${regole}: ${lettura}`] = await legge("authenticated", lettura, { ...COI_COSTI, regole }, su);
    }
    esiti[`rientro coi costi, regole ${regole}`] = await rientro({ ...COI_COSTI, regole }, su);
    esiti[`rientro senza costi, regole ${regole}`] = await rientro({ ...SENZA_COSTI, regole }, su);
    esiti[`rientro di chi non può modificare, regole ${regole}`] = await rientro({ utente: UTENTE, costi: "si", modifica: "no", regole }, su);
  }
  for (const lettura of [STORICO, STORICO_VUOTO, ...PORTE_CHIUSE.filter((p) => !p.includes("raw_rpc"))]) {
    esiti[`servizio: ${lettura}`] = await legge("service_role", lettura, { costi: "si" }, su);
  }
  for (const lettura of PORTE_CHIUSE) esiti[`interno: ${lettura}`] = await legge("interno", lettura, {}, su);
  return esiti;
}

let prima: Esiti;
let permessiPrima: string[];
let senzaCostiPrima: unknown[];
const DI_CHI_NON_VEDE = [PREVISIONALE, DA_ORDINARE, STORICO];
const chiNonVede = async () => {
  const esiti: unknown[] = [];
  for (const regole of ["no", "si"]) for (const chi of [SENZA_COSTI, SENZA_ACCESSO]) for (const lettura of DI_CHI_NON_VEDE) {
    esiti.push(await legge("authenticated", lettura, { ...chi, regole }));
  }
  return esiti;
};

beforeAll(async () => {
  db = await nuovo();
  prima = await letture();
  permessiPrima = await permessi();
  senzaCostiPrima = await chiNonVede();
  await applica();
});
afterAll(() => db?.close());

/** I campi che sono un costo d'acquisto, svuotati dentro la risposta di prima. */
const CAMPI = ["purchase_price", "deposit_amount", "balance_amount", "costo_medio_eur", "margine_medio_eur", "markup_medio_pct"];
const senzaCosti = (v: unknown): unknown => Array.isArray(v) ? v.map(senzaCosti)
  : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, CAMPI.includes(k) ? null : senzaCosti(x)])) : v;

describe("Il costo d'acquisto segue il permesso", () => {
  it("chi non vede i costi riceve le stesse righe col costo vuoto, mai a zero", async () => {
    const dopo = await chiNonVede();
    expect(dopo).toEqual(senzaCosti(senzaCostiPrima));
    // Prima i costi c'erano davvero: senza, il confronto non dimostrerebbe niente.
    expect(JSON.stringify(senzaCostiPrima)).toContain("12.5");
    expect(JSON.stringify(dopo)).not.toMatch(/"(purchase_price|deposit_amount|balance_amount|costo_medio_eur|margine_medio_eur|markup_medio_pct)":[^n]/);
    expect((dopo[0] as { v: unknown[] }[])[0].v).toHaveLength(2);
  });

  it("chi li vede, il servizio, i conti interni e il rientro dei materiali hanno le risposte di prima", async () => {
    expect(await letture()).toEqual(prima);
    expect(prima[`coi costi, regole si: ${DA_ORDINARE}`]).toMatchObject([{ purchase_price: "12.5" }, { purchase_price: null }]);
    // Dove ci sono regole commerciali il rientro gira coi permessi di chi lo fa: prezzo dell'ordine e movimento ci sono ancora.
    expect(prima["rientro senza costi, regole si"]).toEqual({
      risposta: { quantita: 2, costo_unitario: null }, movimenti: [{ riga: RIGA, quantita: "2", costo: "11.0000" }],
    });
    expect(prima["rientro di chi non può modificare, regole si"]).toBe("42501 Non puoi modificare i materiali di questa commessa.");
  });

  it("chiudere la copertura senza cambiare il rientro lo fermerebbe", async () => {
    const su = await nuovo();
    try {
      await applica(su, migrazione.slice(migrazione.indexOf("do $chiudi$")));
      expect(await rientro({ ...COI_COSTI, regole: "si" }, su)).toBe("42501 permission denied for function oda_copertura_righe");
      expect(await rientro({ ...COI_COSTI, regole: "no" }, su)).toEqual(prima["rientro coi costi, regole no"]);
    } finally {
      await su.close();
    }
  });
});

describe("Le funzioni che nessuna pagina chiama restano al servizio", () => {
  it("chi è collegato non le chiama più da nessuna porta, neanche col permesso", async () => {
    for (const lettura of PORTE_CHIUSE) {
      for (const regole of ["no", "si"]) expect(await legge("authenticated", lettura, { ...COI_COSTI, regole }), lettura).toMatch(/^42501 permission denied/);
      expect(await legge("anon", lettura), lettura).toMatch(/^42501 /);
      expect(await legge("interno", lettura), lettura).toHaveLength(1);
    }
  });

  it("la copertura di una riga la legge solo chi può modificare quella commessa", async () => {
    const lettura = `select * from private.copertura_oda_della_riga('${RIGA}')`;
    expect(await legge("authenticated", lettura, SENZA_COSTI)).toEqual([{ coperta: "4", valore_oda: "44" }]);
    expect(await legge("authenticated", lettura, { utente: UTENTE, modifica: "no" })).toEqual([]);
    expect(await legge("anon", lettura)).toMatch(/^42501 /);
  });
});

describe("La migrazione", () => {
  it("cambia solo le funzioni previste, e applicata due volte non cambia altro", async () => {
    const dopo = await permessi();
    const cambiate = dopo.filter((riga) => !permessiPrima.includes(riga)).map((riga) => riga.split("(")[0]);
    expect(cambiate.sort()).toEqual([
      ...CHIUSE.flatMap((f) => [f.nome, `commercial_guard_rpc_${f.n}`, `private.commercial_raw_rpc_${f.n}`]),
      ...["raw", "rls"].flatMap((p) => [`private.commercial_${p}_rpc_${ACQUISTI.n}`, `private.commercial_${p}_rpc_${SILVIO.n}`]),
      `private.commercial_rls_rpc_${RIENTRO.n}`, "private.copertura_oda_della_riga", "previsionale_letture_uniche", "silvio_fattura_categorie_summary",
    ].sort());
    await applica();
    expect(await permessi()).toEqual(dopo);
    expect(migrazione).not.toMatch(/rpc_\d/);
  });

  it("aggiorna i due registri del controllo commerciale", async () => {
    const fuori = await db.query(`select v.funzione from private.commessa_importi_lettori_verificati v
      join pg_proc p on 'private.' || p.proname = v.funzione where v.body_md5 <> md5(p.prosrc)`);
    expect(fuori.rows).toEqual([]);
    const vecchi = await db.query(`select v.signature from private.commercial_rpc_versions v where v.signature in ('acquisti_materiali_da_ordinare(uuid)', 'silvio_pricing_history(uuid,text)')
      and strpos(v.original_definition, (select p.prosrc from pg_proc p where p.proname = case when v.signature like 'acq%' then 'commercial_raw_rpc_${ACQUISTI.n}' else 'commercial_raw_rpc_${SILVIO.n}' end)) = 0`);
    expect(vecchi.rows).toEqual([]);
  });

  it("si ferma senza toccare niente se il testo da correggere non è quello atteso", async () => {
    const su = await nuovo();
    try {
      await su.exec(`create or replace function private.commercial_rls_rpc_${SILVIO.n}(${SILVIO.firma}) returns jsonb language sql stable set search_path to '' as $$ select '{}'::jsonb $$;`);
      const stato = await permessi(su);
      await expect(applica(su)).rejects.toThrow(/Versione inattesa/);
      expect(await permessi(su)).toEqual(stato);
    } finally {
      await su.close();
    }
  });

  it("vale anche dove il controllo commerciale non è mai stato acceso", async () => {
    const su = new PGlite();
    const semplice = (f: Funzione) => `create function public.${f.nome}(${f.firma}) returns ${f.ritorno} language ${f.lingua} security definer set search_path to '' as $function$${f.corpo}$function$;`;
    try {
      await su.exec(BASE);
      await su.exec(previsionaleDiPrima);
      await su.exec([...CHIUSE, ACQUISTI, SILVIO, RIENTRO].map(semplice).join("\n") + CATEGORIE);
      const rientroPrima = await rientro(COI_COSTI, su);
      await applica(su);
      for (const lettura of DI_CHI_NON_VEDE) {
        expect(JSON.stringify(await legge("authenticated", lettura, SENZA_COSTI, su)), lettura).not.toContain("12.5");
        expect(JSON.stringify(await legge("authenticated", lettura, COI_COSTI, su)), lettura).toContain("12.5");
      }
      expect(await rientro(COI_COSTI, su)).toEqual(rientroPrima);
      for (const f of CHIUSE) {
        expect(await legge("authenticated", `select * from public.${f.nome}${argomenti(f.tipi)}`, COI_COSTI, su), f.nome).toMatch(/^42501 /);
        expect(await legge("service_role", `select * from public.${f.nome}${argomenti(f.tipi)}`, {}, su), f.nome).toHaveLength(1);
      }
    } finally {
      await su.close();
    }
  });
});

describe("Resta chiuso", () => {
  /** Il testo senza i commenti: una frase che nomina la funzione non la riapre. */
  const pulito = (sql: string) => sql.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/--[^\n]*/g, " ");
  const successive = readdirSync(CARTELLA)
    .filter((f) => /^\d{14}_.+\.sql$/.test(f) && f > MIGRAZIONE)
    .map((nome) => ({ nome, testo: pulito(readFileSync(join(CARTELLA, nome), "utf8")) }));
  const NOMI = ["ddt_find_purchase_order_candidates", "magazzino_quadratura", "get_cashflow_summary", "silvio_fattura_categorie_summary", "oda_copertura_righe"];
  const riapre = (testo: string) => NOMI.filter((nome) =>
    new RegExp(`grant\\s[^;]*\\b${nome}\\s*\\([^;]*\\bto\\b[^;]*\\b(authenticated|anon|public)\\b`, "i").test(testo) ||
    // Rifatta da capo prende i permessi predefiniti: chi lo fa li toglie di nuovo nella stessa migrazione.
    (new RegExp(`drop\\s+function\\s+(if\\s+exists\\s+)?(public\\.)?${nome}\\s*\\(`, "i").test(testo) &&
      !new RegExp(`revoke\\s[^;]*\\b${nome}\\s*\\([^;]*\\bfrom\\b[^;]*\\bauthenticated\\b`, "i").test(testo)));
  /** Chi riscrive per intero una delle tre funzioni usate deve tenere la condizione sul permesso. */
  const riscriveSenzaPermesso = (testo: string) => ["previsionale_letture_uniche", ACQUISTI.nome, SILVIO.nome].filter((nome) =>
    new RegExp(`create\\s+(or\\s+replace\\s+)?function\\s+(public\\.)?${nome}\\s*\\(`, "i").test(testo) && !/office_diritti_commessa_visibile|utente_senza_costi_ufficio/.test(testo));

  it("nessuna migrazione successiva riapre una funzione chiusa o rimette il costo a tutti", () => {
    expect(successive.flatMap(({ nome, testo }) => [...riapre(testo), ...riscriveSenzaPermesso(testo)].map((f) => `${nome}: ${f}`))).toEqual([]);
  });

  it("il controllo riconosce chi lo farebbe", () => {
    expect(riapre("grant execute on function public.oda_copertura_righe(uuid) to authenticated, service_role;")).toEqual(["oda_copertura_righe"]);
    expect(riapre("drop function if exists public.get_cashflow_summary(uuid, integer); create function public.get_cashflow_summary(uuid, integer) returns int;")).toEqual(["get_cashflow_summary"]);
    expect(riapre("grant execute on function public.magazzino_quadratura(uuid) to service_role;")).toEqual([]);
    expect(riscriveSenzaPermesso("create or replace function public.previsionale_letture_uniche(p_company_id uuid, p_fonte text) returns jsonb")).toEqual(["previsionale_letture_uniche"]);
    expect(riscriveSenzaPermesso(pulito(migrazione))).toEqual([]);
  });
});
