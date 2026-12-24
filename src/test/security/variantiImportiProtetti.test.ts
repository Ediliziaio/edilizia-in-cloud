/**
 * Gli importi delle varianti arrivano solo a chi ha «Venduto e importi» (24/12/2026).
 *
 * Le due migrazioni vere, su un database in memoria: la prima crea la vista e ci sposta chi legge da utente, la seconda
 * toglie la lettura diretta. Si guarda persona per persona che cosa arriva prima e dopo. Chi vede la commessa continua a
 * vedere tutte le varianti; importo, prezzi scritti nel testo e link di firma arrivano solo col permesso, e bozze e
 * documenti non li dà più il database. Se la protezione sparisce (una colonna riaperta, un lettore tornato sulla
 * tabella, la regola del testo cambiata da una parte sola) qui diventa rosso.
 */
import { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { testoSenzaImporti, varianteSenzaImporti } from "@/lib/orders/variationImporti";

// Postgres dentro il test: su una macchina carica i 5 secondi predefiniti non bastano.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const CARTELLE = ["supabase/migrations-pending", "supabase/migrations"];
const FILE = CARTELLE.flatMap(cartella => readdirSync(cartella).map(file => `${cartella}/${file}`));
/** Si cercano per nome: quando il titolare dà il sì cambiano cartella, e forse numero, e la prova deve valere lo stesso. */
const file = (nome: string) => {
  const trovati = FILE.filter(f => f.endsWith(`/${nome}.sql`) || f.endsWith(`_${nome}.sql`));
  if (trovati.length !== 1) throw new Error(`Migrazione ${nome}: ${trovati.length} file invece di uno`);
  return trovati[0];
};
const migrazione = (nome: string) => readFileSync(file(nome), "utf8");
const versione = (nome: string) => file(nome).match(/\/(\d{14})_/)?.[1] ?? "";
const PRIMA_PARTE = migrazione("importi_varianti_protetti");
const SECONDA_PARTE = migrazione("importi_varianti_colonne");
/** Un pezzo di una migrazione vera: se cambia forma la prova si ferma, invece di provare un testo inventato. */
function pezzo(nome: string, motivo: RegExp) {
  const trovato = migrazione(nome).match(motivo)?.[0];
  if (!trovato) throw new Error(`Testo non trovato in ${nome}`);
  return trovato;
}

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [AZIENDA, ALTRA, GENERALE, UNITA, FIRMATA, BOZZA, DOCUMENTO, CLIENTE] = [1, 2, 10, 11, 12, 13, 14, 29].map(id);

const VEDE = "can_view_orders", MODIFICA = "can_edit_orders", COSTI = "can_view_costs", MARGINI = "can_view_margins", IMPORTI = "can_view_order_amounts";
interface Persona { id: string; permessi: string[]; importi: boolean; azienda?: string; cliente?: boolean }
const persone: Record<string, Persona> = {
  Operativo: { id: id(21), permessi: [VEDE, MODIFICA], importi: false },
  Commerciale: { id: id(22), permessi: [VEDE, MODIFICA, IMPORTI], importi: true },
  Pieno: { id: id(23), permessi: [VEDE, MODIFICA, IMPORTI, COSTI, MARGINI], importi: true },
  "solo Costi": { id: id(24), permessi: [VEDE, MODIFICA, COSTI], importi: false },
  "Importi e Margini": { id: id(25), permessi: [VEDE, MODIFICA, IMPORTI, MARGINI], importi: true },
  "cliente della commessa": { id: CLIENTE, permessi: [], importi: true, cliente: true },
  "persona di un'altra azienda": { id: id(30), permessi: [VEDE, MODIFICA, IMPORTI, COSTI, MARGINI], importi: false, azienda: ALTRA },
};
const nomi = Object.keys(persone);
const interni = nomi.filter(nome => !persone[nome].azienda && !persone[nome].cliente);

const DESCRIZIONE = "1. Punto luce - 2 pz x 85,00\u00a0€ = 170,00\u00a0€\n2. Massetto - 28 mq x 45,00 EUR\nPosa a 100 mm";
const SENZA_CIFRE = "1. Punto luce - 2 pz x — = —\n2. Massetto - 28 mq x —\nPosa a 100 mm";

const BASE = `
  create role anon; create role authenticated; create role service_role bypassrls;
  create schema auth; create schema private;
  grant usage on schema auth, private to authenticated, service_role;
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create function auth.role() returns text language sql stable as $$ select nullif(current_setting('request.jwt.claim.role', true), '') $$;

  create table private.persone (id uuid primary key, azienda uuid, permessi text[], cliente boolean);
  create function private.azienda_di(uuid) returns uuid language sql stable security definer as $$ select azienda from private.persone where id = $1 $$;
  create function public.utente_e_cliente_esterno() returns boolean language sql stable security definer as
    $$ select coalesce((select cliente from private.persone where id = auth.uid()), false) $$;
  create function public.utente_sola_lettura(uuid) returns boolean language sql stable as $$ select false $$;
  create function public.has_permission_for_company(_user_id uuid, _permission text, _company_id uuid) returns boolean
    language sql stable security definer as
    $$ select exists (select 1 from private.persone p where p.id = _user_id and p.azienda = _company_id and _permission = any (p.permessi)) $$;
  -- Fuori dalla propria azienda, e senza nessuno collegato, la risposta vera è vuota.
  create function private.office_company_rights(p_company uuid) returns jsonb language sql stable security definer as $$
    select case when auth.role() = 'service_role' then '{"amounts":true,"payments":true,"costs":true,"margins":true,"personal":true}'::jsonb
      else (select jsonb_build_object('amounts', '${IMPORTI}' = any (permessi), 'costs', '${COSTI}' = any (permessi), 'margins', '${MARGINI}' = any (permessi))
              from private.persone where id = auth.uid() and azienda = p_company) end $$;
  create function private.commercial_rpc_restricted() returns boolean language sql stable as $$ select current_setting('t.regole', true) = 'si' $$;
  create table private.commessa_importi_lettori_verificati(funzione text primary key, motivo text, verificato_il date, body_md5 text);

  create table public.orders (id uuid primary key, company_id uuid not null, customer_id uuid, commessa_generale_id uuid, deleted_at timestamptz, total_amount numeric);
  create view public.orders_visibili with (security_invoker = true) as select * from public.orders;
  create table public.commesse_generali (order_id uuid primary key);
  create function public.get_order_company_id(uuid) returns uuid language sql stable security definer as $$ select company_id from public.orders where id = $1 $$;
  create table public.generale_varianti_acquirente (variazione_id uuid primary key, scadenza_scelte date);
  grant select on public.orders, public.orders_visibili, public.commesse_generali, public.generale_varianti_acquirente to authenticated;

  create table public.ordini_variazione (id uuid primary key, company_id uuid not null, order_id uuid not null, numero_odv int not null, titolo text not null,
    descrizione text not null, motivazione text, impatto_economico numeric not null default 0, impatto_giorni int, status text not null default 'bozza',
    richiesto_da text, richiesto_il date, firma_cliente text, firmato_da text, firmato_il timestamptz, firma_token text, note_interne text, created_by uuid,
    created_at timestamptz not null default '2026-12-24T08:00:00Z', current_document_id uuid, link_expires_at timestamptz, link_revoked_at timestamptz,
    approval_channel text, approved_document_hash text, approval_recorded_at timestamptz, offline_signed_on date, work_phase_id uuid, day_unit text,
    approval_evidence_id uuid, avvisato_at timestamptz);
  alter table public.ordini_variazione enable row level security;
  create policy company_access_odv on public.ordini_variazione using (company_id = private.azienda_di((select auth.uid())) and not public.utente_e_cliente_esterno());
  create policy ordini_variazione_cliente_select on public.ordini_variazione for select to authenticated
    using (exists (select 1 from public.orders_visibili o where o.id = ordini_variazione.order_id and o.customer_id = (select auth.uid())));
  create policy variation_update_permission on public.ordini_variazione as restrictive for update to authenticated
    using (public.has_permission_for_company((select auth.uid()), '${MODIFICA}', company_id));
  grant select, insert, update, delete on public.ordini_variazione to authenticated, service_role;

  create table public.order_variation_workspaces (variation_id uuid primary key references public.ordini_variazione(id), company_id uuid not null,
    order_id uuid not null, revision int not null default 1, content jsonb not null, context jsonb not null, current_document_id uuid,
    updated_at timestamptz not null default '2026-12-24T08:00:00Z');
  create table public.order_variation_documents (id uuid primary key, variation_id uuid not null references public.ordini_variazione(id), company_id uuid not null,
    order_id uuid not null, source_revision int not null, pdf_path text not null, pdf_name text not null, pdf_size int not null, document_hash text not null,
    public_terms jsonb not null, context jsonb not null, attachments jsonb not null default '[]', created_by uuid, created_at timestamptz not null default '2026-12-24T08:00:00Z');
  alter table public.order_variation_workspaces enable row level security;
  alter table public.order_variation_documents enable row level security;
  create policy variation_workspace_read on public.order_variation_workspaces for select to authenticated
    using (public.has_permission_for_company((select auth.uid()), '${MODIFICA}', company_id) and (private.office_company_rights(company_id) ->> 'costs')::boolean);
  create policy variation_document_read on public.order_variation_documents for select to authenticated
    using (public.has_permission_for_company((select auth.uid()), '${VEDE}', company_id));
  grant select on public.order_variation_workspaces, public.order_variation_documents to authenticated;
  grant select on public.order_variation_workspaces, public.order_variation_documents to service_role;`;

/** Chi legge le varianti: `legge` è il pezzo vero che la migrazione sposta sulla vista; il resto della funzione non conta per la prova. */
interface Lettore { nome: string; da: string; legge: string; numero?: number; tipi: string; corpo: string }
const somma = (nome: string, da: string, legge: string, numero?: number): Lettore =>
  ({ nome, da, legge, numero, tipi: "(uuid)", corpo: `select to_jsonb(coalesce((select ${legge} where order_id = $1 and status = 'approvato'), 0))` });
const LETTORI: Lettore[] = [
  somma("commessa_iva", "20281202100000_iva_commessa_con_varianti", "sum(ov.impatto_economico) from public.ordini_variazione ov"),
  somma("commessa_generale_riepilogo", "20290313155500_commesse_storico_dipendenze", "sum(v.impatto_economico) from public.ordini_variazione v", 7001),
  somma("cruscotto_trend_12m", "20290108110000_trend_cassa_senza_cestino", "sum(coalesce(v.impatto_economico, 0)) from public.ordini_variazione v", 7002),
  somma("cliente_rate_commesse", "20281107090000_crea_commessa_preventivo_alias_famiglia", "sum(coalesce(v.impatto_economico, 0)) from public.ordini_variazione v", 7003),
  somma("cruscotto_indicatori", "20290323120000_cruscotto_indicatori_senza_vista_margini", "sum(coalesce(v.impatto_economico, 0)) from ordini_variazione v", 7004),
  { nome: "scheda_commessa", da: "20291231180100_letture_insieme_senza_costi", legge: "from public.ordini_variazione v where", tipi: "(uuid,uuid,boolean,boolean)",
    corpo: "select coalesce((select jsonb_agg(to_jsonb(v) order by v.numero_odv) from public.ordini_variazione v where v.order_id = $1 and v.company_id = $2), '[]'::jsonb)" },
];
const ELENCO = 7005;

/** Dietro il controllo commerciale: la copia ufficiale gira da proprietario, l'altra coi permessi di chi chiama. */
function dietroIlControllo(nome: string, numero: number, tipi: string, crea: (nome: string, chi: string) => string) {
  const quanti = tipi.split(",").map((_, i) => `$${i + 1}`).join(", ");
  return `${crea(`private.commercial_raw_rpc_${numero}`, "security definer")}
  ${crea(`private.commercial_rls_rpc_${numero}`, "security invoker")}
  create function public.${nome}${tipi} returns jsonb language sql stable set search_path to '' as $$
    select case when private.commercial_rpc_restricted() then private.commercial_rls_rpc_${numero}(${quanti}) else private.commercial_raw_rpc_${numero}(${quanti}) end $$;
  grant execute on function private.commercial_raw_rpc_${numero}${tipi}, private.commercial_rls_rpc_${numero}${tipi} to authenticated;`;
}
const elencoVero = (nome: string, chi: string) => pezzo("20281105120000_generale_subappalti_varianti", /create or replace function public\.generale_varianti_elenco[\s\S]*?\n\$\$;/)
  .replace("function public.generale_varianti_elenco", `function ${nome}`).replace("stable security definer", `stable ${chi}`);

type Esito = Record<string, unknown>[] | string;
let db: PGlite;

/** Le righe che la persona ottiene, o il codice e il testo dell'errore. Ogni comando sta in una transazione annullata. */
async function chiede(ruolo: string, chi: string, sql: string, su = db, regole = "no"): Promise<Esito> {
  await su.exec("begin");
  try {
    if (ruolo !== "interno") {
      await su.query("select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claim.role', $2, true), set_config('t.regole', $3, true)", [chi, ruolo, regole]);
      await su.exec(`set local role ${ruolo}`);
    }
    return (await su.query<Record<string, unknown>>(sql)).rows;
  } catch (errore) {
    return `${(errore as { code?: string }).code} ${(errore as Error).message}`;
  } finally {
    await su.exec("rollback");
  }
}
const come = (nome: string, sql: string, su = db, regole = "no") => chiede("authenticated", persone[nome].id, sql, su, regole);
const servizio = (sql: string, su = db) => chiede("service_role", "", sql, su);

const TABELLA = "select * from public.ordini_variazione order by numero_odv";
const VISTA = "select * from public.ordini_variazione_visibili order by numero_odv";
const CHIUSE: Record<string, string[]> = {
  ordini_variazione: ["impatto_economico", "descrizione", "firma_token"],
  order_variation_workspaces: ["content", "context"],
  order_variation_documents: ["public_terms", "context"],
};
const colonneDi = async (tabella: string, su = db) => (await su.query<{ n: string }>(
  "select attname as n from pg_attribute where attrelid = $1::regclass and attnum > 0 and not attisdropped order by attnum", [`public.${tabella}`])).rows.map(r => r.n);

/** Le letture passate dalle funzioni, con e senza le regole commerciali: con le regole girano coi permessi di chi chiama. */
const CHIAMATE = [
  ...LETTORI.map(f => `select public.${f.nome}(${f.tipi.includes("boolean") ? `'${UNITA}', '${AZIENDA}', false, false` : `'${UNITA}'`}) as v`),
  `select public.generale_varianti_elenco('${GENERALE}') as v`,
];
const TOTALE = `select public.commessa_varianti_approvate('${UNITA}') as v`;
async function dalleFunzioni(su = db) {
  const esiti: Record<string, Esito> = {};
  for (const nome of nomi) for (const regole of ["no", "si"]) for (const sql of [...CHIAMATE, TOTALE]) esiti[`${nome} · regole ${regole} · ${sql}`] = await come(nome, sql, su, regole);
  return esiti;
}
const applica = async (testo: string, su = db) => {
  await su.exec("begin");
  try { await su.exec(testo); await su.exec("commit"); } catch (errore) { await su.exec("rollback"); throw errore; }
};
/** Funzioni, viste e permessi: due fotografie uguali vogliono dire che non è cambiato niente. */
const strutture = async (su = db) => (await su.query<{ riga: string }>(`
  select p.oid::regprocedure || ' ' || md5(p.prosrc) || ' ' || p.prosecdef || ' ' || coalesce(p.proacl::text, '') as riga from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public', 'private')
  union all select c.relname || ' ' || coalesce(c.relacl::text, '') || ' ' || coalesce(c.reloptions::text, '') || ' ' || coalesce(pg_get_viewdef(c.oid), '') from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind in ('r', 'v')
  union all select attrelid::regclass || '.' || attname || ' ' || attacl::text from pg_attribute where attacl is not null and attrelid::regclass::text not like 'pg_%'
  union all select table_name || '.' || column_name || ' ' || right_name from private.office_projection_fields
  union all select funzione || ' ' || body_md5 from private.commessa_importi_lettori_verificati order by 1`)).rows.map(r => r.riga);

async function nuovo(): Promise<PGlite> {
  const su = new PGlite();
  await su.exec(BASE);
  await su.exec(pezzo("20290327110000_fasi_voci_importi_protetti", /create or replace function private\.diritti_economici_azienda[\s\S]*?end \$f\$;/));
  await su.exec(pezzo("20290314000002_protezione_economia_collaboratori_ufficio", /create table if not exists private\.office_projection_fields\([\s\S]*?\);/));
  await su.exec(pezzo("20290314000002_protezione_economia_collaboratori_ufficio", /create or replace function private\.office_log_values[\s\S]*?end \$f\$;/));
  for (const f of LETTORI) {
    if (!migrazione(f.da).includes(f.legge)) throw new Error(`${f.nome}: la lettura delle varianti è cambiata`);
    const crea = (nome: string, chi: string) => `create function ${nome}${f.tipi} returns jsonb language sql stable ${chi} set search_path to 'public' as $corpo$${f.corpo}$corpo$;`;
    await su.exec(f.numero ? dietroIlControllo(f.nome, f.numero, f.tipi, crea) : crea(`public.${f.nome}`, "security invoker"));
  }
  await su.exec(dietroIlControllo("generale_varianti_elenco", ELENCO, "(uuid)", elencoVero));
  await su.exec(`insert into private.commessa_importi_lettori_verificati
    select n.nspname || '.' || p.proname, 'verificata', date '2026-01-01', md5(p.prosrc) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where p.proname in ('commessa_iva', 'scheda_commessa') or p.proname like 'commercial_rls_rpc_%';
    create function public.commessa_varianti_approvate(p_order uuid) returns numeric language sql stable as $$
      select coalesce(sum(coalesce(impatto_economico, 0)), 0) from public.ordini_variazione where order_id = p_order and status = 'approvato' $$;`);

  for (const p of Object.values(persone)) await su.query("insert into private.persone values ($1, $2, $3, $4)", [p.id, p.azienda ?? AZIENDA, p.permessi, !!p.cliente]);
  await su.exec(`
    insert into public.orders values ('${GENERALE}', '${AZIENDA}', null, null, null, 0), ('${UNITA}', '${AZIENDA}', '${CLIENTE}', '${GENERALE}', null, 10000);
    insert into public.commesse_generali values ('${GENERALE}');`);
  await su.query(`insert into public.ordini_variazione(id, company_id, order_id, numero_odv, titolo, descrizione, motivazione, impatto_economico, impatto_giorni, status,
      firma_token, note_interne, firmato_il, approval_channel, day_unit, current_document_id)
    values ($1, $2, $3, 1, 'Impianto e massetto', $4, 'Richiesta del cliente', 2150.5, 3, 'approvato', 'link-uno', 'Sentito per telefono', '2026-12-20T10:00:00Z', 'link', 'lavorativi', $5),
           ($6, $2, $3, 2, 'Bagno', 'Solo posa', null, -300, null, 'bozza', null, null, null, null, null, null)`, [FIRMATA, AZIENDA, UNITA, DESCRIZIONE, DOCUMENTO, BOZZA]);
  await su.query("insert into public.order_variation_workspaces(variation_id, company_id, order_id, content, context) values ($1, $2, $3, $4, $5)",
    [FIRMATA, AZIENDA, UNITA, { amount: "2150,50", estimatedCost: "900", lines: [{ price: "85", cost: "40" }] }, { currentNet: 10000 }]);
  await su.query(`insert into public.order_variation_documents(id, variation_id, company_id, order_id, source_revision, pdf_path, pdf_name, pdf_size, document_hash, public_terms, context)
    values ($1, $2, $3, $4, 1, 'a/proposal.pdf', 'Variante.pdf', 10, 'impronta', $5, $6)`, [DOCUMENTO, FIRMATA, AZIENDA, UNITA, { impatto_economico: 2150.5 }, { currentNet: 10000 }]);
  return su;
}

let prima: Record<string, Esito>, funzioniPrima: Record<string, Esito>, funzioniDopoLaPrima: Record<string, Esito>, tabellaDopoLaPrima: Record<string, Esito>;
let dopoTutto: string[];
const tuttiLeggono = async (sql: string, su = db) => Object.fromEntries(await (async () => {
  const esiti: [string, Esito][] = [];
  for (const nome of nomi) esiti.push([nome, await come(nome, sql, su)]);
  return esiti;
})());

beforeAll(async () => {
  db = await nuovo();
  prima = await tuttiLeggono(TABELLA);
  funzioniPrima = await dalleFunzioni();
  await applica(PRIMA_PARTE);
  tabellaDopoLaPrima = await tuttiLeggono(TABELLA);
  funzioniDopoLaPrima = await dalleFunzioni();
  await applica(SECONDA_PARTE);
  dopoTutto = await strutture();
});
afterAll(() => db?.close());

describe("il registro delle varianti", () => {
  it("prima l'Operativo riceveva importo, prezzi nel testo e link di firma", () => {
    expect(prima.Operativo).toMatchObject([{ impatto_economico: "2150.5", descrizione: DESCRIZIONE, firma_token: "link-uno" }, { impatto_economico: "-300" }]);
    expect(prima["persona di un'altra azienda"]).toEqual([]);
  });

  it.each(nomi)("%s: stesse righe di prima, con gli importi solo se può vederli", async nome => {
    const righe = prima[nome] as Record<string, unknown>[];
    const attese = persone[nome].importi ? righe
      : righe.map(riga => ({ ...riga, impatto_economico: null as null, firma_token: null as null, descrizione: riga.id === FIRMATA ? SENZA_CIFRE : riga.descrizione }));
    expect(await come(nome, VISTA)).toEqual(attese);
    // L'app filtra le risposte della funzione con la stessa regola: devono dire la stessa cosa.
    if (!persone[nome].importi) expect(righe.map(riga => varianteSenzaImporti(riga))).toEqual(attese);
  });

  it("neanche cercando per importo si scopre qualcosa", async () => {
    const cerca = "select id from public.ordini_variazione_visibili where impatto_economico > 0 or firma_token is not null or descrizione like '%85,00%'";
    expect(await come("Operativo", cerca)).toEqual([]);
    expect(await come("Commerciale", cerca)).toEqual([{ id: FIRMATA }]);
  });

  it("chi non è collegato non legge niente e il servizio legge tutto", async () => {
    expect(await chiede("anon", "", VISTA)).toMatch(/^42501 /);
    expect(await servizio(VISTA)).toEqual(prima.Pieno);
    expect(await servizio(TABELLA)).toEqual(prima.Pieno);
  });
});

describe("le tabelle", () => {
  it.each(Object.keys(CHIUSE))("%s: le colonne chiuse non si leggono, col permesso o senza; le altre sì", async tabella => {
    const colonne = await colonneDi(tabella), aperte = colonne.filter(c => !CHIUSE[tabella].includes(c));
    expect(colonne).toEqual(expect.arrayContaining(CHIUSE[tabella]));
    for (const nome of nomi) {
      for (const chiuse of ["*", ...CHIUSE[tabella]]) expect(await come(nome, `select ${chiuse} from public.${tabella}`), `${nome}: ${chiuse}`).toMatch(/^42501 permission denied/);
      expect(typeof await come(nome, `select ${aperte.join(", ")} from public.${tabella}`), nome).toBe("object");
    }
    expect(await servizio(`select * from public.${tabella}`)).not.toEqual([]);
    expect(await chiede("anon", "", `select ${aperte[0]} from public.${tabella}`)).toMatch(/^42501 /);
  });

  it("le colonne della prova sono quelle vere", async () => {
    const tipi = readFileSync("src/integrations/supabase/types.ts", "utf8");
    for (const tabella of Object.keys(CHIUSE)) {
      const riga = tipi.match(new RegExp(`\\n      ${tabella}: \\{\\n        Row: \\{([\\s\\S]*?)\\n        \\}`))?.[1] ?? "";
      const vere = [...riga.matchAll(/^\s+(\w+)\??:/gm)].map(m => m[1]);
      expect(vere.length, tabella).toBeGreaterThan(5);
      expect(await colonneDi(tabella), tabella).toEqual(expect.arrayContaining(vere));
    }
  });

  it.each(interni)("%s scrive come prima: la riga nuova e quella cambiata tornano con le colonne aperte", async nome => {
    const nuova = `insert into public.ordini_variazione(id, company_id, order_id, numero_odv, titolo, descrizione, impatto_economico) values ('${id(50)}', '${AZIENDA}', '${UNITA}', 3, 'Nuova', 'Extra', 10)`;
    const cambia = `update public.ordini_variazione set titolo = 'Altro' where id = '${BOZZA}'`;
    expect(await come(nome, `${nuova} returning id, titolo`)).toEqual([{ id: id(50), titolo: "Nuova" }]);
    expect(await come(nome, `${cambia} returning id, status`)).toEqual([{ id: BOZZA, status: "bozza" }]);
    for (const sql of [nuova, cambia]) expect(await come(nome, `${sql} returning *`)).toMatch(/^42501 /);
  });
});

describe("le funzioni che leggono le varianti", () => {
  const soloChi = (vede: boolean, esiti: Record<string, Esito>) => Object.fromEntries(Object.entries(esiti).filter(([chiave]) => persone[chiave.split(" · ")[0]].importi === vede));
  const di = (nome: string, regole: string, funzione: string) => dopo[Object.keys(dopo).find(c => c.startsWith(`${nome} · regole ${regole} ·`) && c.includes(`public.${funzione}(`))!] as { v: unknown }[];
  let dopo: Record<string, Esito>;
  beforeAll(async () => { dopo = await dalleFunzioni(); });

  it("chi vede gli importi riceve le stesse risposte di prima, dopo la prima parte e dopo la seconda", () => {
    expect(soloChi(true, funzioniDopoLaPrima)).toEqual(soloChi(true, funzioniPrima));
    expect(soloChi(true, dopo)).toEqual(soloChi(true, funzioniPrima));
    // Prima i numeri c'erano davvero: senza, il confronto non dimostrerebbe niente.
    for (const f of LETTORI) expect(JSON.stringify(di("Commerciale", "si", f.nome)), f.nome).toContain("2150.5");
  });

  it("chi non li vede riceve le varianti senza importo, e nessuna funzione si ferma", () => {
    for (const nome of ["Operativo", "solo Costi"]) {
      const elenco = di(nome, "si", "generale_varianti_elenco")[0].v as { varianti: Record<string, unknown>[] };
      expect(elenco.varianti.map(v => [v.numero, v.titolo, v.importo, v.costo_previsto])).toEqual([[1, "Impianto e massetto", null, nome === "solo Costi" ? "900" : null], [2, "Bagno", null, null]]);
      const scheda = di(nome, "no", "scheda_commessa")[0].v as Record<string, unknown>[];
      expect(scheda.map(v => [v.numero_odv, v.titolo, v.status, v.impatto_giorni, v.impatto_economico, v.firma_token])).toEqual([[1, "Impianto e massetto", "approvato", 3, null, null], [2, "Bagno", "bozza", null, null, null]]);
      for (const f of LETTORI) expect(JSON.stringify(di(nome, "si", f.nome)), f.nome).not.toMatch(/2150|85,00/);
      expect(di(nome, "no", "commessa_varianti_approvate")).toEqual([{ v: "0" }]);
    }
    for (const [chiave, esito] of Object.entries(dopo)) if (!chiave.startsWith("persona di un'altra") && !chiave.startsWith("cliente")) expect(typeof esito, `${chiave}: ${esito}`).toBe("object");
  });

  it("i conti interni e la copia ufficiale continuano ad avere il numero vero", async () => {
    expect(await chiede("interno", "", TOTALE)).toEqual([{ v: "2150.5" }]);
    for (const f of LETTORI.filter(l => l.numero)) expect(await chiede("interno", "", `select private.commercial_raw_rpc_${f.numero}('${UNITA}') as v`), f.nome).toEqual([{ v: 2150.5 }]);
  });

  it("senza spostarle sulla vista si fermerebbero per tutti, amministratori compresi", async () => {
    const su = await nuovo();
    try {
      await applica(PRIMA_PARTE.replace(/do \$lettori\$[\s\S]*?\$lettori\$;/, ""), su);
      await applica(SECONDA_PARTE, su);
      for (const f of LETTORI) expect(await come("Pieno", CHIAMATE.find(sql => sql.includes(f.nome))!, su, "si"), f.nome).toMatch(/^42501 permission denied for table ordini_variazione/);
    } finally { await su.close(); }
  });

  it("il registro della commessa dice che il campo è cambiato, il valore solo a chi può vederlo", async () => {
    const registro = async (diritti: object) => (await db.query<{ v: unknown }>("select private.office_log_values('ordini_variazione', $1, $2) as v",
      [{ titolo: "Bagno", impatto_economico: 300, descrizione: DESCRIZIONE }, diritti])).rows[0].v;
    expect(await registro({ amounts: false })).toEqual({ titolo: "Bagno" });
    expect(await registro({ amounts: true })).toEqual({ titolo: "Bagno", impatto_economico: 300, descrizione: DESCRIZIONE });
  });
});

describe("le due migrazioni", () => {
  it("la prima viene prima", () => { expect(versione("importi_varianti_protetti") < versione("importi_varianti_colonne")).toBe(true); });

  it("la prima da sola non toglie niente a nessuno", () => { expect(tabellaDopoLaPrima).toEqual(prima); });

  it("si possono rilanciare: non cambia altro", async () => {
    await applica(PRIMA_PARTE); await applica(SECONDA_PARTE);
    expect(await strutture()).toEqual(dopoTutto);
  });

  it("la seconda senza la prima si ferma, e una funzione diversa da quella attesa ferma la prima", async () => {
    const su = await nuovo();
    try {
      const comera = await strutture(su);
      await expect(applica(SECONDA_PARTE, su)).rejects.toThrow(/applicare prima importi_varianti_protetti/);
      await su.exec("create or replace function public.commessa_iva(uuid) returns jsonb language sql stable as $$ select '1'::jsonb $$");
      const conAltra = await strutture(su);
      await expect(applica(PRIMA_PARTE, su)).rejects.toThrow(/Versione inattesa di commessa_iva/);
      expect(await strutture(su)).toEqual(conAltra);
      expect(comera).not.toEqual(conAltra);
    } finally { await su.close(); }
  });

  it("una colonna nuova arriva al browser rilanciandole tutte e due", async () => {
    const su = await nuovo();
    try {
      await applica(PRIMA_PARTE, su); await applica(SECONDA_PARTE, su);
      await su.exec("alter table public.ordini_variazione add column luogo text");
      expect(await come("Pieno", "select luogo from public.ordini_variazione", su)).toMatch(/^42501 /);
      await applica(PRIMA_PARTE, su); await applica(SECONDA_PARTE, su);
      for (const da of ["ordini_variazione", "ordini_variazione_visibili"]) expect(await come("Operativo", `select luogo from public.${da}`, su), da).toEqual([{ luogo: null }, { luogo: null }]);
      expect(await come("Operativo", VISTA, su)).toMatchObject([{ impatto_economico: null }, { impatto_economico: null }]);
    } finally { await su.close(); }
  });

  it("si torna indietro col comando scritto in testa alla seconda", async () => {
    const su = await nuovo();
    try {
      await applica(PRIMA_PARTE, su); await applica(SECONDA_PARTE, su);
      expect(await come("Pieno", TABELLA, su)).toMatch(/^42501 /);
      const comando = SECONDA_PARTE.match(/^--\s+(grant select on .* to authenticated;)$/m)?.[1] ?? "";
      await su.exec(comando);
      expect(await tuttiLeggono(TABELLA, su)).toEqual(prima);
      for (const tabella of Object.keys(CHIUSE)) expect(await come("Pieno", `select ${CHIUSE[tabella].join(", ")} from public.${tabella}`, su), tabella).toBeInstanceOf(Array);
    } finally { await su.close(); }
  });

  it("la vista legge coi permessi di chi la usa", async () => {
    const { rows } = await db.query("select reloptions::text as o from pg_class where oid = 'public.ordini_variazione_visibili'::regclass");
    expect(rows).toEqual([{ o: "{security_invoker=true}" }]);
  });
});

describe("la regola del testo", () => {
  const TESTI = [
    DESCRIZIONE, "Aggiunta di due punti luce a 85 euro l'uno e una presa a 40 euro. Tolto il controsoffitto da 600 euro.", "Prezzo € 1.250,00 + IVA", "€1250", "EUR 600.",
    "Euro 85, poi altri", "euro: 1200,50", "€/mq 45,00", "45 €/mq per 12 mq", "45,50€/mq", "12mila euro", "12 mila euro", "10k€", "1,5 milioni di euro", "1.000,- €", "1.000.-- €",
    "1'250,00 €", "1 250,00 €", "1\u202f250,00\u00a0€", "1250.50 €", "1,250.00 €", "85 € 40 € 30 €", "Euro 85,00 €", "sconto −600,00 €", "Classe Euroclasse A1 e pannelli 120 mm",
    "UNI EN 1090, 28 mq, 3 pz, 50%", "euroclasse 100", "neuro 85", "85 euroclasse", "5 giorni calendario", "", "€", "euro", "Posa a 100", "100€200", "€ 1.000/€ 2.000", "da 100 a 200 €",
    "100-200 €", "tra € 100 e 200", "a 85 Euro.", "5 €, 6 €; 7 €", "Costo 3 €/h x 4 h", "€ 3 150", "n. 2 100 € cad", "città€ 5", "è 5€è", "85eur", "eur85", "IVA 22%: € 220,00", "€ -30,00", "£ 5",
  ];
  it("è la stessa nel database e nell'app", async () => {
    const { rows } = await db.query<{ t: string; v: string }>("select t, private.testo_senza_importi(t) as v from unnest($1::text[]) t", [TESTI]);
    expect(rows).toHaveLength(TESTI.length);
    for (const { t, v } of rows) expect(testoSenzaImporti(t), t).toBe(v);
    expect((await db.query("select private.testo_senza_importi(null) as v")).rows).toEqual([{ v: null }]);
  });
  it("toglie i prezzi e lascia le misure", () => {
    expect(testoSenzaImporti("28 mq x 42,00 EUR = 1.176,00 EUR")).toBe("28 mq x — = —");
    expect(testoSenzaImporti("UNI EN 1090, 28 mq, 3 pz, 50%, 5 giorni")).toBe("UNI EN 1090, 28 mq, 3 pz, 50%, 5 giorni");
  });
});

describe("le migrazioni che verranno", () => {
  const VERSIONE = versione("importi_varianti_colonne");
  const dopoDiQueste = readdirSync("supabase/migrations").filter(f => f.endsWith(".sql") && f.slice(0, 14) > VERSIONE);
  const codice = (testo: string) => testo.replace(/--.*$/gm, "");
  /** Che cosa riapre un testo: la lettura intera di una delle tre tabelle, la vista senza i filtri, un lettore da utente sulla tabella. */
  function riapre(testo: string): string[] {
    const sql = codice(testo), tabelle = Object.keys(CHIUSE).join("|"), trovati: string[] = [];
    for (const m of sql.matchAll(/grant\s+([\s\S]*?)\s+on\s+(?:table\s+)?([\s\S]*?)\s+to\s+([^;]*);/gi)) {
      if (!new RegExp(`\\b(?:${tabelle})\\b(?!_)`, "i").test(m[2]) || !/\b(authenticated|anon|public)\b/i.test(m[3])) continue;
      const senzaElenchi = m[1].replace(/\([^)]*\)/g, "()");
      if (/\ball\b/i.test(senzaElenchi) || /\bselect\b(?!\s*\()/i.test(senzaElenchi)) trovati.push(m[0]);
      else if (/\bselect\s*\(/i.test(senzaElenchi) && Object.entries(CHIUSE).some(([t, c]) => new RegExp(`\\b${t}\\b(?!_)`, "i").test(m[2]) && new RegExp(`\\b(${c.join("|")})\\b`, "i").test(m[1]))) trovati.push(m[0]);
    }
    if (/create\s+(?:or\s+replace\s+)?view\s+(?:public\.)?ordini_variazione_visibili\b/i.test(sql)
      && !["variante_importo", "variante_descrizione", "variante_token_firma", "security_invoker"].every(f => sql.includes(f))) trovati.push("vista senza i filtri");
    for (const m of sql.matchAll(/create\s+(?:or\s+replace\s+)?function\s+([\w.]+)\s*\(([\s\S]*?)\bas\s+(\$\w*\$)([\s\S]*?)\3/gi))
      // Chi, come `commessa_varianti_approvate`, distingue da sé chi chiama e all'utente legge la vista, va bene.
      if (!/security\s+definer/i.test(m[2]) && !/current_user[\s\S]*ordini_variazione_visibili/i.test(m[4])
        && /\bordini_variazione\b(?!_)/i.test(m[4]) && /impatto_economico|descrizione|firma_token|to_jsonb|\*/i.test(m[4])) trovati.push(m[1]);
    return trovati;
  }

  it("nessuna riapre gli importi", () => {
    for (const file of dopoDiQueste) expect(riapre(readFileSync(`supabase/migrations/${file}`, "utf8")), file).toEqual([]);
  });
  it("il controllo riconosce chi li riaprirebbe, e non chi lavora bene", () => {
    for (const male of ["grant select on public.ordini_variazione to authenticated;", "grant all on table public.order_variation_workspaces to authenticated, service_role;",
      "grant select (id, impatto_economico) on public.ordini_variazione to authenticated;", "grant select, insert on public.orders, public.order_variation_documents to authenticated;",
      "create or replace view public.ordini_variazione_visibili with (security_invoker = true) as select * from public.ordini_variazione;",
      "create or replace function public.totale(uuid) returns numeric language sql stable as $$ select sum(impatto_economico) from public.ordini_variazione $$;"])
      expect(riapre(male), male).not.toEqual([]);
    for (const bene of [PRIMA_PARTE, SECONDA_PARTE,
      "grant select (id, titolo) on public.ordini_variazione to authenticated;", "grant select on public.ordini_variazione_visibili to authenticated;",
      "grant insert, update on public.ordini_variazione to authenticated;", "grant select on public.ordini_variazione to service_role;",
      "create or replace function public.quante(uuid) returns bigint language sql stable security definer as $$ select sum(impatto_economico) from public.ordini_variazione $$;"])
      expect(riapre(bene), bene.slice(0, 80)).toEqual([]);
  });
});
