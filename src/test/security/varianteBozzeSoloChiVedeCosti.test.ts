// Le bozze dei lavori extra contengono i nostri costi: interrogando il database le legge solo chi può vederli
// (20300117204700, 23/12/2026). La regola di prima chiedeva soltanto «Modifica commesse».
// Si applica la migrazione vera su un database in memoria e si guarda, persona per persona, chi legge la tabella e
// che cosa risponde l'elenco delle varianti della commessa generale: è l'unico lettore che usa i permessi di chi
// chiama (il ramo ristretto, private.commercial_rls_rpc_<oid>), quindi l'unico che la regola può rompere.
// Si prova anche a modificare una variante scavalcando l'app: il controllo che lo vieta cercava la bozza coi permessi
// di chi modifica, e restringere la lettura glielo avrebbe spento.
import { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const pg = new PGlite();
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [AZIENDA, ALTRA, GENERALE, UNITA, VARIANTE, SENZA_BOZZA] = [1, 2, 10, 11, 12, 13].map(id);
const migrazione = (nome: string) => readFileSync(`supabase/migrations/${nome}.sql`, "utf8");
const NOME = "20300117204700_bozze_lavori_extra_solo_chi_vede_i_costi";

/** Un pezzo di una migrazione vera: se cambia forma la prova si ferma, invece di provare un testo inventato. */
function pezzo(nome: string, motivo: RegExp) {
  const trovato = migrazione(nome).match(motivo)?.[0];
  if (!trovato) throw new Error(`Testo non trovato in ${nome}`);
  return trovato;
}

const VEDE = "can_view_orders", MODIFICA = "can_edit_orders", COSTI = "can_view_costs", ACQUISTI = "can_manage_purchasing",
  MARGINI = "can_view_margins", IMPORTI = "can_view_order_amounts";
const TUTTI = [VEDE, MODIFICA, COSTI, ACQUISTI, MARGINI, IMPORTI];
interface Persona { id: string; permessi: string[]; azienda?: string; bloccata?: boolean; cliente?: boolean; legge: boolean }
const persone: Record<string, Persona> = {
  "solo Modifica commesse": { id: id(21), permessi: [VEDE, MODIFICA], legge: false },
  "Modifica e Importi": { id: id(22), permessi: [VEDE, MODIFICA, IMPORTI], legge: false },
  "Modifica e Margini": { id: id(23), permessi: [VEDE, MODIFICA, MARGINI], legge: false },
  "Modifica e Costi": { id: id(24), permessi: [VEDE, MODIFICA, COSTI], legge: true },
  "Modifica e Acquisti": { id: id(25), permessi: [VEDE, MODIFICA, ACQUISTI], legge: true },
  "Modifica, Margini e Importi": { id: id(26), permessi: [VEDE, MODIFICA, MARGINI, IMPORTI], legge: true },
  "Costi senza Modifica": { id: id(27), permessi: [VEDE, COSTI], legge: false },
  "persona bloccata": { id: id(28), permessi: TUTTI, bloccata: true, legge: false },
  "cliente esterno": { id: id(29), permessi: TUTTI, cliente: true, legge: false },
  "persona di un'altra azienda": { id: id(30), permessi: TUTTI, azienda: ALTRA, legge: false },
};
const nomi = Object.keys(persone);

async function come<T>(persona: string, sql: string, ruolo = "authenticated") {
  return pg.transaction(async tx => {
    await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [persona]);
    await tx.exec(`set local role ${ruolo}`);
    return (await tx.query<T>(sql)).rows;
  });
}
const bozza = (persona: Persona) =>
  come<{ previsto: string; voce: string }>(persona.id,
    "select content->>'estimatedCost' as previsto, content->'lines'->0->>'cost' as voce from public.order_variation_workspaces");
/** L'elenco, oppure il motivo del rifiuto: anche i rifiuti devono restare quelli di prima. */
const elenco = (persona: Persona) =>
  come<{ dati: { permessi: { costi: boolean }; varianti: { costo_previsto: string | null }[] } }>(persona.id,
    `select private.elenco_ristretto('${GENERALE}') as dati`).then(r => r[0].dati, (e: Error) => e.message);
/** Una modifica dal database, senza passare dall'app: quante righe ha cambiato, oppure il motivo del rifiuto. */
const modifica = (persona: Persona, variante: string) =>
  come(persona.id, `update public.ordini_variazione set titolo = titolo where id = '${variante}' returning id`)
    .then(r => r.length, (e: Error) => e.message);
const fotografa = async () => {
  const una = async (p: Persona) => ({
    bozza: await bozza(p), elenco: await elenco(p), conBozza: await modifica(p, VARIANTE), senzaBozza: await modifica(p, SENZA_BOZZA),
  });
  const foto: Record<string, Awaited<ReturnType<typeof una>>> = {};
  for (const nome of nomi) foto[nome] = await una(persone[nome]);
  return foto;
};
const applica = () => pg.transaction(tx => tx.exec(migrazione(NOME)));
const regola = async () => (await pg.query<{ q: string }>(
  "select pg_get_expr(polqual, polrelid) as q from pg_policy where polname = 'variation_workspace_read'")).rows[0].q;

let prima: Awaited<ReturnType<typeof fotografa>>;
let dopo: Awaited<ReturnType<typeof fotografa>>;

beforeAll(async () => {
  await pg.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth; create schema private;
    grant usage on schema auth, private to authenticated;
    create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;

    create table private.persone (id uuid primary key, azienda uuid, permessi text[], bloccata boolean, cliente boolean);
    create function public.utente_bloccato() returns boolean language sql stable security definer as
    $$ select coalesce((select bloccata from private.persone where id = auth.uid()), true) $$;
    create function public.utente_e_cliente_esterno() returns boolean language sql stable security definer as
    $$ select coalesce((select cliente from private.persone where id = auth.uid()), false) $$;
    create function public.utente_sola_lettura(uuid) returns boolean language sql stable as $$ select false $$;
    create function public.has_permission_for_company(_user_id uuid, _permission text, _company_id uuid) returns boolean
    language sql stable security definer as
    $$ select exists (select 1 from private.persone p where p.id = _user_id and not p.bloccata and p.azienda = _company_id and _permission = any (p.permessi)) $$;

    create function private.azienda_di(uuid) returns uuid language sql stable security definer as
    $$ select azienda from private.persone where id = $1 $$;

    create table public.orders (id uuid primary key, company_id uuid not null, commessa_generale_id uuid, deleted_at timestamptz);
    create view public.orders_visibili with (security_invoker = true) as select * from public.orders;
    create table public.commesse_generali (order_id uuid primary key);
    create function public.get_order_company_id(uuid) returns uuid language sql stable security definer as
    $$ select company_id from public.orders where id = $1 $$;
    create table public.ordini_variazione (id uuid primary key, order_id uuid, company_id uuid, numero_odv int, titolo text, status text,
      impatto_economico numeric, richiesto_da text, created_at timestamptz default '2026-12-23T08:00:00Z', offline_signed_on date,
      firmato_il timestamptz, approval_channel text, current_document_id uuid, descrizione text, motivazione text, impatto_giorni int,
      work_phase_id uuid, day_unit text, note_interne text, firma_token text, firma_cliente text, firmato_da text, approval_evidence_id uuid,
      link_expires_at timestamptz, link_revoked_at timestamptz, approved_document_hash text, approval_recorded_at timestamptz);
    create table public.generale_varianti_acquirente (variazione_id uuid primary key, scadenza_scelte date);
    grant select on public.orders, public.orders_visibili, public.commesse_generali, public.ordini_variazione,
      public.generale_varianti_acquirente to authenticated;
    grant update on public.ordini_variazione to authenticated;
    alter table public.ordini_variazione enable row level security;
    create policy company_access_odv on public.ordini_variazione
      using (company_id = private.azienda_di((select auth.uid())) and not public.utente_e_cliente_esterno());

    create table public.order_variation_workspaces (variation_id uuid primary key references public.ordini_variazione (id),
      company_id uuid not null, order_id uuid not null, revision int not null default 1, content jsonb not null, context jsonb not null);
    alter table public.order_variation_workspaces enable row level security;
    revoke all on public.order_variation_workspaces from public, anon, authenticated;
    grant select on public.order_variation_workspaces to authenticated;
    create policy blocco_utente_bloccato on public.order_variation_workspaces as restrictive for all to authenticated
      using (not (select public.utente_bloccato()));
  `);
  await pg.exec(pezzo("20290417140000_regola_unica_costi_funzioni", /create or replace function public\.puo_vedere_costi\(p_user uuid[\s\S]*?\n\$fn\$;/));
  // La regola di prima: quella del 14/10, che dal 14/11 guarda orders_visibili.
  await pg.exec(pezzo("20281014113913_order_variation_workflow", /CREATE POLICY variation_workspace_read[\s\S]*?\n\);/)
    .replace("public.orders o", "public.orders_visibili o"));
  for (const testo of [/CREATE POLICY variation_update_permission[\s\S]*?;/, /CREATE OR REPLACE FUNCTION public\.variation_frozen_guard[\s\S]*?\nEND \$\$;/])
    await pg.exec(pezzo("20281014113913_order_variation_workflow", testo));
  await pg.exec("create trigger variation_frozen_guard before insert or update on public.ordini_variazione for each row execute function public.variation_frozen_guard()");
  // Il ramo ristretto è lo stesso corpo dell'elenco, eseguito coi permessi di chi chiama.
  await pg.exec(pezzo("20281105120000_generale_subappalti_varianti", /create or replace function public\.generale_varianti_elenco[\s\S]*?\n\$\$;/)
    .replace("function public.generale_varianti_elenco", "function private.elenco_ristretto")
    .replace("stable security definer", "stable security invoker")
    .replace("public.has_permission_for_company(auth.uid(), 'can_view_costs', v_azienda)", "public.puo_vedere_costi(auth.uid(), v_azienda)"));

  for (const p of Object.values(persone))
    await pg.query("insert into private.persone values ($1, $2, $3, $4, $5)", [p.id, p.azienda ?? AZIENDA, p.permessi, !!p.bloccata, !!p.cliente]);
  await pg.query("insert into public.orders (id, company_id, commessa_generale_id) values ($1, $2, null), ($3, $2, $1)", [GENERALE, AZIENDA, UNITA]);
  await pg.query("insert into public.commesse_generali values ($1)", [GENERALE]);
  await pg.query(`insert into public.ordini_variazione (id, order_id, company_id, numero_odv, titolo, status, impatto_economico)
    values ($1, $2, $3, 1, 'Bagno in più', 'bozza', 900), ($4, $5, $3, 1, 'Senza bozza', 'bozza', 100)`, [VARIANTE, UNITA, AZIENDA, SENZA_BOZZA, GENERALE]);
  await pg.query("insert into public.order_variation_workspaces (variation_id, company_id, order_id, content, context) values ($1, $2, $3, $4, '{}')",
    [VARIANTE, AZIENDA, UNITA, JSON.stringify({ estimatedCost: "540,00", lines: [{ price: "90", cost: "54" }] })]);

  prima = await fotografa();
  await applica();
  dopo = await fotografa();
}, 60_000);
afterAll(() => pg.close());

describe("bozze dei lavori extra lette direttamente dal database", () => {
  it("prima bastava «Modifica commesse» per leggere i costi", () => {
    expect(prima["solo Modifica commesse"].bozza).toEqual([{ previsto: "540,00", voce: "54" }]);
  });

  it.each(nomi)("%s", nome => {
    expect(dopo[nome].bozza).toEqual(persone[nome].legge ? [{ previsto: "540,00", voce: "54" }] : []);
  });

  it("nessuno legge più di prima", () => {
    for (const nome of nomi) if (dopo[nome].bozza.length) expect(prima[nome].bozza, nome).toEqual(dopo[nome].bozza);
  });

  it("senza accesso non si legge e dal browser non si scrive", async () => {
    await expect(come(id(24), "select 1 from public.order_variation_workspaces", "anon")).rejects.toThrow(/permission denied/);
    for (const sql of ["update public.order_variation_workspaces set revision = 2", "delete from public.order_variation_workspaces"])
      await expect(come(id(24), sql), sql).rejects.toThrow(/permission denied/);
  });
});

describe("elenco delle varianti della commessa generale", () => {
  it.each(nomi)("risponde come prima: %s", nome => {
    expect(dopo[nome].elenco).toEqual(prima[nome].elenco);
  });

  it("il costo previsto arriva ancora a chi può vederlo, e solo a lui", () => {
    const costo = (nome: string) => {
      const dati = dopo[nome].elenco;
      return typeof dati === "string" ? dati : dati.varianti.map(v => v.costo_previsto);
    };
    for (const nome of ["Modifica e Costi", "Modifica e Acquisti", "Modifica, Margini e Importi"]) expect(costo(nome), nome).toEqual(["540,00"]);
    for (const nome of ["solo Modifica commesse", "Modifica e Importi", "Modifica e Margini"]) expect(costo(nome), nome).toEqual([null]);
  });

  it("togliere del tutto la lettura lo fermerebbe: per questo la migrazione cambia la regola", async () => {
    await expect(pg.transaction(async tx => {
      await tx.exec("revoke select on public.order_variation_workspaces from authenticated");
      await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [persone["Modifica e Costi"].id]);
      await tx.exec("set local role authenticated");
      await tx.query("select private.elenco_ristretto($1)", [GENERALE]);
    })).rejects.toThrow(/permission denied for table order_variation_workspaces/);
  });
});

describe("una variante con la bozza si modifica solo dall'app", () => {
  it.each(nomi)("il divieto resta quello di prima: %s", nome => {
    expect(dopo[nome].conBozza).toEqual(prima[nome].conBozza);
    expect(dopo[nome].senzaBozza).toEqual(prima[nome].senzaBozza);
  });

  it("chi può modificare le commesse viene fermato, anche se la bozza non la legge", () => {
    for (const nome of nomi.filter(n => n.startsWith("Modifica") || n.startsWith("solo Modifica"))) {
      expect(dopo[nome].conBozza, nome).toMatch(/flusso di approvazione verificato/);
      expect(dopo[nome].senzaBozza, nome).toBe(1);
    }
  });
});

describe("la migrazione", () => {
  it("si può rilanciare e lascia la stessa regola", async () => {
    const una = await regola();
    await applica();
    expect(await regola()).toBe(una);
  });

  it("si annulla se un'altra regola riaprirebbe la lettura", async () => {
    await expect(pg.transaction(async tx => {
      await tx.exec("create policy larga on public.order_variation_workspaces for select to authenticated using (true)");
      await tx.exec(migrazione(NOME));
    })).rejects.toThrow(/altre regole aprono la lettura senza guardare i costi: larga/);
  });

  it("nelle migrazioni l'ultima versione della regola e del controllo resta questa", () => {
    const testi = readdirSync("supabase/migrations").filter(f => f.endsWith(".sql")).sort().map(f => readFileSync(`supabase/migrations/${f}`, "utf8"));
    const ultimo = (motivo: RegExp) => testi.filter(t => motivo.test(t)).at(-1);
    expect(ultimo(/policy\s+(if exists\s+)?variation_workspace_read\b/i)).toMatch(/policy\s+variation_workspace_read\b[\s\S]*?puo_vedere_costi/i);
    expect(ultimo(/function\s+public\.variation_frozen_guard\b/i)).toMatch(/function\s+public\.variation_frozen_guard\b[\s\S]*?private\.variante_ha_bozza\(OLD\.id\)/i);
  });
});
