/**
 * Chi legge i documenti di commessa registrati dal server (24/12/2026): la bozza di Silvio (commessa_bozza_allega) e la
 * variante (variation_workflow_commit). Il valore di partenza di access_scope è «riservato», solo amministratori: tutte
 * e due lo lasciavano così. Qui le funzioni vere e le regole vere, lette dalle migrazioni, con la migrazione
 * …_ambito_documenti_dal_server.sql applicata sopra come in produzione (due copie della RPC e un registro).
 */
import { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ambitoConsentito, type AmbitoDocumento } from "@/lib/commesse/ambitoDocumento";

type Persona = "titolare" | "costi" | "importi" | "acquisti" | "commesse";
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const AZIENDA = uuid(1), COMMESSA = uuid(2);
const PERSONE: Record<Persona, { id: string; bozza: string; permessi: string[] }> = {
  titolare: { id: uuid(11), bozza: uuid(21), permessi: [] },
  costi: { id: uuid(12), bozza: uuid(22), permessi: ["can_edit_orders", "can_view_costs", "can_view_order_amounts"] },
  importi: { id: uuid(13), bozza: uuid(23), permessi: ["can_edit_orders", "can_view_order_amounts"] },
  acquisti: { id: uuid(14), bozza: uuid(24), permessi: ["can_edit_orders", "can_manage_purchasing"] },
  commesse: { id: uuid(15), bozza: uuid(25), permessi: ["can_edit_orders"] },
};
const CHI = Object.keys(PERSONE) as Persona[];
const AMBITI: AmbitoDocumento[] = ["operativo", "vendita", "costi", "riservato"];
const RAW = "private.commercial_raw_rpc_4242", RLS = "private.commercial_rls_rpc_4242";

const sql = (file: string) => readFileSync(`supabase/migrations/${file}`, "utf8");
const cerca = (testo: string, regola: RegExp) => {
  const trovata = testo.match(regola)?.at(-1);
  if (!trovata) throw new Error(`Non trovato nelle migrazioni: ${regola}`);
  return trovata;
};
/** In attesa del sì sta in migrations-pending; pubblicata, passa in migrations con un'altra versione. */
const MIGRAZIONE = ["supabase/migrations", "supabase/migrations-pending"]
  .flatMap((d) => readdirSync(d).filter((f) => f.endsWith("_ambito_documenti_dal_server.sql")).map((f) => `${d}/${f}`)).map((f) => readFileSync(f, "utf8"))[0];

const pg = new PGlite();
const ALLEGA = cerca(sql("20281112100000_commessa_bozze_silvio.sql"), /create or replace function public\.commessa_bozza_allega[\s\S]*?\n\$\$;/);
const RAW_VECCHIA = ALLEGA.replace("public.commessa_bozza_allega", RAW);
const RLS_VECCHIA = ALLEGA.replace("public.commessa_bozza_allega", RLS).replace("security definer", "security invoker");
const VARIANTE = cerca(sql("20290701090000_lavoro_extra_accettato_senza_documento.sql"), /CREATE OR REPLACE FUNCTION public\.variation_workflow_commit[\s\S]*?END \$\$;/);

async function come<T>(persona: Persona, q: string, args: unknown[] = []): Promise<T[]> {
  return pg.transaction(async (tx) => {
    await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [PERSONE[persona].id]);
    await tx.exec("set local role authenticated");
    return (await tx.query<T>(q, args)).rows;
  });
}
const uno = async <T>(q: string): Promise<T> => (await pg.query<T>(q)).rows[0];
const allegato = (ambito?: string, nome = "x.pdf") => ({ path: `orders/${COMMESSA}/${nome}`, nome, dimensione: 1, ...(ambito ? { ambito } : {}) });
const allega = (persona: Persona, elenco: unknown[], funzione = "public.commessa_bozza_allega") =>
  come(persona, `select ${funzione}($1, $2)`, [PERSONE[persona].bozza, JSON.stringify(elenco)])
    .then((): null => null, (e: { code: string; message: string }) => e);
const ambiti = async () => (await pg.query<{ a: string }>("select access_scope a from public.order_attachments order by file_name")).rows.map((r) => r.a);
const chiLegge = async () => {
  const chi: Persona[] = [];
  for (const p of CHI) if ((await come(p, "select id from public.order_attachments")).length) chi.push(p);
  return chi;
};

beforeAll(async () => {
  const uffici = sql("20290314000003_uffici_commesse_crm_separati.sql");
  const economia = sql("20290314000002_protezione_economia_collaboratori_ufficio.sql");
  await pg.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth; create schema private;
    grant usage on schema private, auth to authenticated;
    create type public.app_role as enum ('super_admin', 'company_admin', 'company_staff', 'customer');
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    create function auth.role() returns text language sql stable as $$ select 'authenticated'::text $$;
    create table public.utenti(id uuid primary key, permessi text[], amministra boolean);
    create table public.profiles(id uuid primary key, is_blocked boolean);
    create table public.user_roles(user_id uuid, role public.app_role);
    create table public.orders(id uuid primary key, company_id uuid, total_amount numeric);
    create table public.order_attachments(id uuid primary key default gen_random_uuid(), order_id uuid not null, file_name text not null, file_url text not null,
      file_type text not null, file_size bigint, uploaded_by uuid not null, visible_to_customer boolean not null default false);
    alter table public.order_attachments enable row level security;
    grant select, insert on public.order_attachments to authenticated;
    create function public.utente_bloccato() returns boolean language sql stable as $$ select false $$;
    create function public.utente_e_cliente_esterno() returns boolean language sql stable as $$ select false $$;
    create function public.user_can_read_accountant_company(uuid) returns boolean language sql stable as $$ select false $$;
    create function public.has_role(uuid, public.app_role) returns boolean language sql stable as $$ select false $$;
    create function public.user_can_access_company(c uuid) returns boolean language sql stable security definer as $$ select c = '${AZIENDA}' and exists(select 1 from public.utenti where id = auth.uid()) $$;
    create function public.utente_sola_lettura(uuid) returns boolean language sql stable as $$ select false $$;
    create function public.e_amministratore_di(uuid) returns boolean language sql stable security definer as $$ select coalesce((select amministra from public.utenti where id = auth.uid()), false) $$;
    create function public.has_permission_for_company(u uuid, p text, c uuid) returns boolean language sql stable security definer as $$ select exists(select 1 from public.utenti where id = u and (amministra or p = any(permessi))) $$;
    create function public.get_order_company_id(o uuid) returns uuid language sql stable security definer as $$ select company_id from public.orders where id = o $$;
    create function private.office_visible_order(o uuid) returns boolean language sql stable security definer as $$ select public.user_can_access_company(public.get_order_company_id(o)) $$;
    insert into public.orders values ('${COMMESSA}', '${AZIENDA}', 1000);

    create table public.commessa_bozze(id uuid primary key, company_id uuid, created_by uuid, order_id uuid, stato text);
    create function public._silvio_bozza(p uuid) returns public.commessa_bozze language plpgsql security definer as $$ declare b public.commessa_bozze; begin
      select * into b from public.commessa_bozze where id = p; if not found or b.created_by is distinct from auth.uid() then raise exception 'Bozza non trovata' using errcode = '42501'; end if; return b; end $$;
    create function public._silvio_registra_nuove(uuid, uuid, uuid) returns void language sql as $$ select $$;
    create function public._silvio_imprimi(uuid) returns void language sql as $$ select $$;

    create table public.ordini_variazione(id uuid primary key, order_id uuid, company_id uuid, numero_odv integer, titolo text, descrizione text, motivazione text, impatto_economico numeric,
      impatto_giorni integer, richiesto_da text, richiesto_il timestamptz, work_phase_id uuid, day_unit text, note_interne text, status text, created_by uuid, current_document_id uuid,
      firma_token text, link_expires_at timestamptz, link_revoked_at timestamptz, approval_channel text, approval_evidence_id uuid, approved_document_hash text, firmato_da text, offline_signed_on date, approval_recorded_at timestamptz);
    create table public.order_variation_workspaces(variation_id uuid primary key, order_id uuid, company_id uuid, revision integer, content jsonb, context jsonb, current_document_id uuid, updated_at timestamptz);
    create table public.order_variation_documents(id uuid primary key, variation_id uuid, company_id uuid, order_id uuid, source_revision integer, pdf_path text, pdf_name text, pdf_size integer,
      document_hash text, public_terms jsonb, context jsonb, attachments jsonb, created_by uuid, unique(variation_id, source_revision));
    create table public.order_variation_evidence(id uuid primary key, variation_id uuid, document_id uuid, company_id uuid, order_id uuid, pdf_path text, file_name text, file_size integer, document_hash text, uploaded_by uuid);
    create table public.order_work_phases(id uuid, order_id uuid, company_id uuid);
    create table public.user_action_log(company_id uuid, user_id uuid, azione text, tabella text, record_id text, etichetta text, campi_modificati text[]);
  `);
  for (const p of CHI) {
    await pg.query("insert into public.utenti values ($1, $2, $3)", [PERSONE[p].id, PERSONE[p].permessi, p === "titolare"]);
    await pg.query("insert into public.commessa_bozze values ($1, $2, $3, $4, 'creata')", [PERSONE[p].bozza, AZIENDA, PERSONE[p].id, COMMESSA]);
  }
  await pg.exec(cerca(economia, /create or replace function private\.office_company_rights[\s\S]*?\$f\$;/));
  await pg.exec(cerca(economia, /create or replace function private\.office_order_rights[\s\S]*?\$f\$;/));
  await pg.exec(cerca(uffici, /alter table public\.order_attachments add column if not exists access_scope .*;/));
  await pg.exec(cerca(uffici, /create or replace function private\.office_attachment_allowed[\s\S]*?\$\$ select [\s\S]*?\$\$;/));
  for (const regola of ["read", "scope", "insert", "write_guard"]) await pg.exec(cerca(uffici, new RegExp(`create policy office_attachment_${regola} on public\\.order_attachments .*;`, "g")));
  // Come in produzione: l'ingresso pubblico manda a una copia numerata, e un registro conserva il testo di partenza.
  await pg.exec(`${RAW_VECCHIA}\n${RLS_VECCHIA}\n${VARIANTE}
    create table private.commercial_rpc_versions(signature text primary key, original_definition text);
    insert into private.commercial_rpc_versions select 'commessa_bozza_allega(uuid,jsonb)', pg_get_functiondef('${RAW}(uuid,jsonb)'::regprocedure);
    create function public.commessa_bozza_allega(p_bozza_id uuid, p_allegati jsonb) returns integer language sql security definer as $$ select ${RAW}($1, $2) $$;
    grant execute on all functions in schema private, public, auth to authenticated;
    revoke all on function public.variation_workflow_commit(text,uuid,uuid,uuid,integer,jsonb) from public, anon, authenticated;`);
}, 60_000);
beforeEach(() => pg.exec("delete from public.order_attachments"));
afterAll(() => pg.close());

const variante = async (n: number) => {
  const id = uuid(n), doc = uuid(n + 1), all = uuid(n + 2), prova = uuid(n + 3), cartella = `${AZIENDA}/${COMMESSA}/${id}/`;
  const passo = (azione: string, revisione: number, dati: unknown) =>
    pg.query("select public.variation_workflow_commit($1, $2, $3, $4, $5, $6)", [azione, PERSONE.titolare.id, COMMESSA, id, revisione, JSON.stringify(dati)]);
  const terms = { titolo: "Lavoro in più", descrizione: "Prova", impatto_economico: 50, impatto_giorni: 0 };
  await passo("save", 0, { content: { dayUnit: "calendario" }, context: { currentNet: 1000 }, terms });
  const documento = { id: doc, pdf_path: `${cartella}${doc}/proposal.pdf`, pdf_name: "a.pdf", pdf_size: 1, document_hash: "h", public_terms: terms, attachments: [{ id: all, name: "b.pdf", path: `${cartella}${doc}/${all}.pdf`, size: 1 }] };
  await passo("document", 1, documento);
  await passo("document", 1, documento); // una ripetizione non cambia niente
  await passo("evidence", 1, { id: prova, pdf_path: `${cartella}evidence/${prova}.pdf`, file_name: "c.pdf", file_size: 1, document_hash: "k", proposal_hash: "h" });
};

it("il difetto: bozza e variante registrano «riservato», e legge solo il titolare", async () => {
  expect(await allega("titolare", [allegato()])).toBeNull();
  await variante(100);
  expect(await ambiti()).toEqual(["riservato", "riservato", "riservato", "riservato"]);
  expect(await chiLegge()).toEqual(["titolare"]);
});

describe("con la migrazione", () => {
  let dopo: unknown;
  const stato = () => pg.query("select p.oid::regprocedure::text nome, p.prosrc, p.prosecdef, p.proacl::text, p.proconfig from pg_proc p where p.proname in ('commercial_raw_rpc_4242','commercial_rls_rpc_4242','variation_workflow_commit','ambito_documento_consentito') order by 1").then((r) => r.rows);
  beforeAll(async () => {
    await pg.exec(`begin; ${MIGRAZIONE} commit;`);
    dopo = await stato();
  });

  it("1. la variante: PDF, allegato e copia caricata li legge chi vede gli importi", async () => {
    await variante(200);
    expect(await ambiti()).toEqual(["vendita", "vendita", "vendita"]);
    expect(await chiLegge()).toEqual(["titolare", "costi", "importi"]);
  });

  describe.each([["raw", RAW], ["rls", RLS], ["ingresso", "public.commessa_bozza_allega"]])("2. la bozza di Silvio, copia %s", (_n, funzione) => {
    it.each(CHI)("%s: l'ambito chiesto, nei limiti di quello che vede, come nell'app", async (persona) => {
      const p = PERSONE[persona].permessi;
      const chi = { isAdmin: persona === "titolare", canViewCosts: p.includes("can_view_costs") || p.includes("can_manage_purchasing"), canViewOrderAmounts: p.includes("can_view_order_amounts") };
      for (const voluto of AMBITI) {
        await pg.exec("delete from public.order_attachments");
        const errore = await allega(persona, [allegato(voluto)], funzione);
        const giusto = ambitoConsentito(voluto, chi);
        if (voluto === "riservato" && !chi.isAdmin && !chi.canViewCosts) {
          expect(errore?.code, voluto).toBe("42501");
          expect(errore?.message).toContain("chi vede i costi, o un amministratore");
          expect(await ambiti()).toEqual([]);
        } else {
          expect(errore, voluto).toBeNull();
          expect(await ambiti(), voluto).toEqual([giusto]);
          // Chi l'ha caricato lo rivede sempre.
          expect(await chiLegge(), voluto).toContain(persona);
        }
      }
    });
    it("senza ambito (app vecchia) vale «vendita»; un ambito inventato si rifiuta", async () => {
      expect(await allega("importi", [allegato()], funzione)).toBeNull();
      expect(await ambiti()).toEqual(["vendita"]);
      expect((await allega("titolare", [allegato("tutti", "y.pdf")], funzione))?.code).toBe("22023");
    });
  });

  it("3. il registro ha il corpo corretto, e un secondo lancio non cambia niente", async () => {
    const registro = "select original_definition d from private.commercial_rpc_versions";
    const { d } = await uno<{ d: string }>(registro);
    expect(d).toContain("private.ambito_documento_consentito(b.order_id, a->>'ambito')");
    await pg.exec(`begin; ${MIGRAZIONE} commit;`);
    expect(await stato()).toEqual(dopo);
    expect((await uno<{ d: string }>(registro)).d).toBe(d);
    // Il testo del registro si può rilanciare: ricostruirebbe la funzione corretta.
    await pg.exec(`begin; ${d.replace(/;?\s*$/, ";")} rollback;`);
  });

  it("4. chiusa ad anon, e la variante resta del solo server", async () => {
    const { a, v } = await uno<{ a: boolean; v: boolean }>(`select has_function_privilege('anon', 'private.ambito_documento_consentito(uuid,text)', 'execute') a,
      has_function_privilege('authenticated', 'public.variation_workflow_commit(text,uuid,uuid,uuid,integer,jsonb)', 'execute') v`);
    expect([a, v]).toEqual([false, false]);
  });

  it("5. se la funzione in produzione non è quella attesa si ferma, senza cambiare niente", async () => {
    await pg.exec(RAW_VECCHIA.replace("auth.uid(), false);", "auth.uid(), true);"));
    await expect(pg.exec(`begin; ${MIGRAZIONE} commit;`)).rejects.toThrow("Versione inattesa");
    await pg.exec("rollback");
    await pg.exec(RAW_VECCHIA);
  });
});
