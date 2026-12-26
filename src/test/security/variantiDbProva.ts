/**
 * Database di prova per le varianti: le tabelle della commessa ridotte a quello che serve, le persone coi loro permessi, chi
 * legge le varianti, e il modo di chiedere qualcosa come una di quelle persone. Le migrazioni sono quelle vere e le applica
 * la prova. Niente dati veri: tutto nasce e muore in memoria.
 */
import { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync } from "node:fs";

const CARTELLE = ["supabase/migrations-pending", "supabase/migrations"];
const FILE = CARTELLE.flatMap(cartella => readdirSync(cartella).map(file => `${cartella}/${file}`));
/** Si cercano per nome: quando il titolare dà il sì cambiano cartella, e forse numero, e la prova deve valere lo stesso. */
const file = (nome: string) => {
  const trovati = FILE.filter(f => f.endsWith(`/${nome}.sql`) || f.endsWith(`_${nome}.sql`));
  if (trovati.length !== 1) throw new Error(`Migrazione ${nome}: ${trovati.length} file invece di uno`);
  return trovati[0];
};
export const migrazione = (nome: string) => readFileSync(file(nome), "utf8");
export const versione = (nome: string) => file(nome).match(/\/(\d{14})_/)?.[1] ?? "";
export const PRIMA_PARTE = migrazione("importi_varianti_protetti");
export const SECONDA_PARTE = migrazione("importi_varianti_colonne");
/** Un pezzo di una migrazione vera: se cambia forma la prova si ferma, invece di provare un testo inventato. */
export function pezzo(nome: string, motivo: RegExp) {
  const trovato = migrazione(nome).match(motivo)?.[0];
  if (!trovato) throw new Error(`Testo non trovato in ${nome}`);
  return trovato;
}

export const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
export const [AZIENDA, ALTRA, GENERALE, UNITA, FIRMATA, BOZZA, DOCUMENTO, CLIENTE] = [1, 2, 10, 11, 12, 13, 14, 29].map(id);

const VEDE = "can_view_orders", MODIFICA = "can_edit_orders", COSTI = "can_view_costs", MARGINI = "can_view_margins", IMPORTI = "can_view_order_amounts";
export interface Persona { id: string; permessi: string[]; importi: boolean; azienda?: string; cliente?: boolean }
export const persone: Record<string, Persona> = {
  Operativo: { id: id(21), permessi: [VEDE, MODIFICA], importi: false },
  Commerciale: { id: id(22), permessi: [VEDE, MODIFICA, IMPORTI], importi: true },
  Pieno: { id: id(23), permessi: [VEDE, MODIFICA, IMPORTI, COSTI, MARGINI], importi: true },
  "solo Costi": { id: id(24), permessi: [VEDE, MODIFICA, COSTI], importi: false },
  "Importi e Margini": { id: id(25), permessi: [VEDE, MODIFICA, IMPORTI, MARGINI], importi: true },
  "cliente della commessa": { id: CLIENTE, permessi: [], importi: true, cliente: true },
  "persona di un'altra azienda": { id: id(30), permessi: [VEDE, MODIFICA, IMPORTI, COSTI, MARGINI], importi: false, azienda: ALTRA },
};
export const nomi = Object.keys(persone);
export const interni = nomi.filter(nome => !persone[nome].azienda && !persone[nome].cliente);

export const DESCRIZIONE = "1. Punto luce - 2 pz x 85,00\u00a0€ = 170,00\u00a0€\n2. Massetto - 28 mq x 45,00 EUR\nPosa a 100 mm";
export const SENZA_CIFRE = "1. Punto luce - 2 pz x — = —\n2. Massetto - 28 mq x —\nPosa a 100 mm";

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
  create function public.get_my_company_id() returns uuid language sql stable security definer as $$ select private.azienda_di(auth.uid()) $$;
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
export const LETTORI: Lettore[] = [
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

export type Esito = Record<string, unknown>[] | string;

/** Le righe che la persona ottiene, o il codice e il testo dell'errore. Ogni comando sta in una transazione annullata. */
export async function chiede(ruolo: string, chi: string, sql: string, su: PGlite, regole = "no"): Promise<Esito> {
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
export const come = (nome: string, sql: string, su: PGlite, regole = "no") => chiede("authenticated", persone[nome].id, sql, su, regole);
export const servizio = (sql: string, su: PGlite) => chiede("service_role", "", sql, su);
export const colonneDi = async (tabella: string, su: PGlite) => (await su.query<{ n: string }>(
  "select attname as n from pg_attribute where attrelid = $1::regclass and attnum > 0 and not attisdropped order by attnum", [`public.${tabella}`])).rows.map(r => r.n);
export const applica = async (testo: string, su: PGlite) => {
  await su.exec("begin");
  try { await su.exec(testo); await su.exec("commit"); } catch (errore) { await su.exec("rollback"); throw errore; }
};
/** Funzioni, viste, permessi e regole: due fotografie uguali vogliono dire che non è cambiato niente. */
export const strutture = async (su: PGlite) => (await su.query<{ riga: string }>(`
  select p.oid::regprocedure || ' ' || md5(p.prosrc) || ' ' || p.prosecdef || ' ' || coalesce(p.proacl::text, '') as riga from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public', 'private')
  union all select c.relname || ' ' || coalesce(c.relacl::text, '') || ' ' || coalesce(c.reloptions::text, '') || ' ' || coalesce(pg_get_viewdef(c.oid), '') from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind in ('r', 'v')
  union all select attrelid::regclass || '.' || attname || ' ' || attacl::text from pg_attribute where attacl is not null and attrelid::regclass::text not like 'pg_%'
  union all select polrelid::regclass || ' ' || polname || ' ' || coalesce(pg_get_expr(polqual, polrelid), '') || ' ' || coalesce(pg_get_expr(polwithcheck, polrelid), '') from pg_policy
  union all select table_name || '.' || column_name || ' ' || right_name from private.office_projection_fields
  union all select funzione || ' ' || body_md5 from private.commessa_importi_lettori_verificati order by 1`)).rows.map(r => r.riga);

/** Un database nuovo, com'è la produzione prima delle migrazioni sulle varianti: una approvata e una bozza sulla stessa commessa. */
export async function nuovo(): Promise<PGlite> {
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
