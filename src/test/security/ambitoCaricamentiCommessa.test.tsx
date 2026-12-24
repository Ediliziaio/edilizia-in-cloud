import { PGlite } from "@electric-sql/pglite";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import type { ReactNode } from "react";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ambitoFileInCoda } from "@/lib/commesse/ambitoDocumento";

/**
 * order_attachments.access_scope nasce «riservato»: quattro caricamenti non lo indicavano, e chi non
 * amministra si vedeva rifiutare il documento (42501), oppure lo caricava un amministratore e nessun
 * altro lo vedeva (24/12/2026). Qui i caricamenti veri scrivono in una tabella con le regole vere,
 * lette dalle migrazioni, una volta per ogni tipo di persona.
 */
type Persona = "titolare" | "costi" | "importi" | "commesse" | "sola_lettura";
interface Riga { file_name: string; file_url: string; access_scope: string; visible_to_customer: boolean }

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const AZIENDA = uuid(1), COMMESSA = uuid(2), VERSIONE = uuid(3);
const PERSONE: Record<Persona, { id: string; permessi: string[]; admin?: boolean; lettura?: boolean }> = {
  titolare: { id: uuid(11), admin: true, permessi: ["can_edit_orders", "can_view_order_amounts", "can_view_costs", "can_view_margins"] },
  costi: { id: uuid(12), permessi: ["can_edit_orders", "can_view_order_amounts", "can_view_costs", "can_view_margins"] },
  importi: { id: uuid(13), permessi: ["can_edit_orders", "can_view_order_amounts"] },
  commesse: { id: uuid(14), permessi: ["can_edit_orders"] },
  sola_lettura: { id: uuid(15), lettura: true, permessi: ["can_edit_orders", "can_view_order_amounts", "can_view_costs"] },
};

const m = vi.hoisted(() => ({
  chi: "titolare" as string,
  inserisci: (_r: Record<string, unknown>): Promise<{ data: { id: string } | null; error: { code: string; message: string } | null }> => Promise.reject(new Error("non pronto")),
  file: new Set<string>(),
  altre: [] as string[],
}));

vi.mock("@/lib/commercial/storage", () => ({ stageCommercialUpload: async (): Promise<string> => "stage" }));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: PERSONE[m.chi as Persona].id }, effectiveCompany: { id: AZIENDA } }),
}));
vi.mock("@/hooks/usePermissions", () => ({
  usePermissions: () => {
    const p = PERSONE[m.chi as Persona], ha = (k: string) => Boolean(p.admin) || p.permessi.includes(k);
    return { isLoading: false, isAdmin: Boolean(p.admin), canViewCosts: ha("can_view_costs"), canViewOrderAmounts: ha("can_view_order_amounts"), canViewMargins: ha("can_view_margins"), canEditOrders: ha("can_edit_orders") };
  },
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    storage: {
      from: () => ({
        upload: async (percorso: string) => { m.file.add(percorso); return { error: null as null }; },
        remove: async (percorsi: string[]) => { percorsi.forEach((x) => m.file.delete(x)); return { error: null as null }; },
      }),
    },
    from: (tabella: string) => {
      let esito: Promise<unknown> = Promise.resolve({ data: [] as unknown[], error: null });
      const q = {
        select: () => q, eq: () => q, in: () => q, order: () => q, range: () => q, limit: () => q,
        insert: (riga: Record<string, unknown> | Record<string, unknown>[]) => {
          if (tabella === "order_attachments") esito = m.inserisci(riga as Record<string, unknown>);
          else {
            m.altre.push(tabella);
            const righe = [riga].flat().map((_, i) => ({ id: `r-${i}` }));
            esito = Promise.resolve({ data: Array.isArray(riga) ? righe : righe[0], error: null });
          }
          return q;
        },
        single: () => esito,
        maybeSingle: async (): Promise<{ data: null; error: null }> => ({ data: null, error: null }),
        then: (ok: (v: unknown) => unknown, ko?: (e: unknown) => unknown) => esito.then(ok, ko),
      };
      return q;
    },
  },
}));

import { useCaricaDocumentoVoce } from "@/hooks/useGeneraleDocumenti";
import { useImportaBusinessPlanPiano } from "@/hooks/useGeneralePiano";
import { useSalvaAtto, useSalvaGaranzia } from "@/hooks/useGeneraleContratto";

const pg = new PGlite();
const cerca = (sql: string, regola: RegExp) => {
  const trovata = sql.match(regola)?.at(-1);
  if (!trovata) throw new Error(`Regola non trovata nelle migrazioni: ${regola}`);
  return trovata;
};

async function come<T>(persona: Persona, sql: string, args: unknown[] = []): Promise<T[]> {
  return pg.transaction(async (tx) => {
    await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [PERSONE[persona].id]);
    await tx.exec("set local role authenticated");
    return (await tx.query<T>(sql, args)).rows;
  });
}
/** Chi, fra le persone dell'ufficio, vede i documenti salvati. */
async function chiLegge(): Promise<Persona[]> {
  const chi: Persona[] = [];
  for (const p of Object.keys(PERSONE) as Persona[]) if ((await come(p, "select id from public.order_attachments")).length) chi.push(p);
  return chi;
}
const righe = async () => (await pg.query<Riga>("select file_name, file_url, access_scope, visible_to_customer from public.order_attachments order by file_name")).rows;

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { mutations: { retry: false }, queries: { retry: false } } })}>{children}</QueryClientProvider>
);
/** Esegue la mutazione di un hook come una certa persona; restituisce l'errore, se c'è. */
async function esegui<A>(persona: Persona, hook: () => { mutateAsync: (a: A) => Promise<unknown> }, argomenti: A): Promise<unknown> {
  m.chi = persona;
  const { result } = renderHook(hook, { wrapper });
  let errore: unknown = null;
  await act(async () => { errore = await result.current.mutateAsync(argomenti).then((): null => null, (e: unknown) => e); });
  return errore;
}
const pdf = (nome: string) => new File(["prova"], nome, { type: "application/pdf" });

beforeAll(async () => {
  const uffici = readFileSync("supabase/migrations/20290314000003_uffici_commesse_crm_separati.sql", "utf8");
  const economia = readFileSync("supabase/migrations/20290314000002_protezione_economia_collaboratori_ufficio.sql", "utf8");
  await pg.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth; create schema private;
    grant usage on schema private, auth to authenticated;
    create type public.app_role as enum ('super_admin');
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    create function auth.role() returns text language sql stable as $$ select 'authenticated'::text $$;
    create table public.utenti(id uuid primary key, permessi text[], amministra boolean, sola_lettura boolean);
    create table public.orders(id uuid primary key, company_id uuid);
    create table public.order_attachments(id uuid primary key default gen_random_uuid(), order_id uuid not null, file_name text not null, file_url text not null,
      file_type text, file_size bigint, uploaded_by uuid, visible_to_customer boolean not null default false, folder_id uuid, thumb_path text);
    alter table public.order_attachments enable row level security;
    grant select, insert on public.order_attachments to authenticated;
    create function public.utente_bloccato() returns boolean language sql stable as $$ select false $$;
    create function public.utente_e_cliente_esterno() returns boolean language sql stable as $$ select false $$;
    create function public.user_can_read_accountant_company(uuid) returns boolean language sql stable as $$ select false $$;
    create function public.has_role(uuid, public.app_role) returns boolean language sql stable as $$ select false $$;
    create function public.user_can_access_company(c uuid) returns boolean language sql stable security definer as $$ select c = '${AZIENDA}' and exists(select 1 from public.utenti where id = auth.uid()) $$;
    create function public.utente_sola_lettura(uuid) returns boolean language sql stable security definer as $$ select coalesce((select sola_lettura from public.utenti where id = auth.uid()), false) $$;
    create function public.e_amministratore_di(uuid) returns boolean language sql stable security definer as $$ select coalesce((select amministra from public.utenti where id = auth.uid()), false) $$;
    create function public.has_permission_for_company(u uuid, p text, c uuid) returns boolean language sql stable security definer as $$ select exists(select 1 from public.utenti where id = u and (amministra or p = any(permessi))) $$;
    create function public.get_order_company_id(o uuid) returns uuid language sql stable security definer as $$ select company_id from public.orders where id = o $$;
    create function private.office_visible_order(o uuid) returns boolean language sql stable security definer as $$ select public.user_can_access_company(public.get_order_company_id(o)) $$;
    insert into public.orders values ('${COMMESSA}', '${AZIENDA}');
  `);
  for (const p of Object.values(PERSONE)) await pg.query("insert into public.utenti values ($1, $2, $3, $4)", [p.id, p.permessi, Boolean(p.admin), Boolean(p.lettura)]);
  // Da qui in poi il testo vero delle migrazioni: diritti, ambiti, valore di partenza e regole.
  await pg.exec(cerca(economia, /create or replace function private\.office_company_rights[\s\S]*?\$f\$;/));
  await pg.exec(cerca(economia, /create or replace function private\.office_order_rights[\s\S]*?\$f\$;/));
  await pg.exec(cerca(uffici, /alter table public\.order_attachments add column if not exists access_scope .*;/));
  await pg.exec(cerca(uffici, /create or replace function private\.office_attachment_allowed[\s\S]*?\$\$ select [\s\S]*?\$\$;/));
  await pg.exec("grant execute on all functions in schema private, public, auth to authenticated");
  for (const regola of ["read", "scope", "insert", "write_guard"]) await pg.exec(cerca(uffici, new RegExp(`create policy office_attachment_${regola} on public\\.order_attachments .*;`, "g")));

  m.inserisci = async (riga) => {
    const colonne = Object.keys(riga);
    try {
      const r = await come<{ id: string }>(m.chi as Persona,
        `insert into public.order_attachments(${colonne.join(",")}) values (${colonne.map((_, i) => `$${i + 1}`).join(",")}) returning id`,
        Object.values(riga));
      return { data: r[0], error: null };
    } catch (e) {
      return { data: null, error: { code: (e as { code: string }).code, message: (e as Error).message } };
    }
  };
}, 60_000);
beforeEach(async () => { await pg.exec("delete from public.order_attachments"); m.file.clear(); m.altre = []; });
afterAll(() => pg.close());

it("il difetto: senza ambito rifiuta chi non amministra, e quello del titolare non lo vede nessuno", async () => {
  const senza = { order_id: COMMESSA, file_name: "x.pdf", file_url: `orders/${COMMESSA}/x.pdf` };
  m.chi = "costi";
  expect((await m.inserisci(senza)).error?.code).toBe("42501");
  m.chi = "titolare";
  expect((await m.inserisci(senza)).error).toBeNull();
  expect(await chiLegge()).toEqual(["titolare"]);
});

describe("1. file scelti creando la commessa", () => {
  const cartelle = [{ id: uuid(21), nome: "Contratti" }];
  const carica = (persona: Persona, nome: string, cartella: string | null = null, visibleToCustomer = false) => {
    m.chi = persona;
    const p = PERSONE[persona], ha = (k: string) => Boolean(p.admin) || p.permessi.includes(k);
    const access_scope = ambitoFileInCoda({ file: { name: nome }, visibleToCustomer }, cartella, cartelle,
      { isAdmin: Boolean(p.admin), canViewCosts: ha("can_view_costs"), canViewOrderAmounts: ha("can_view_order_amounts") });
    return m.inserisci({ order_id: COMMESSA, file_name: nome, file_url: `orders/${COMMESSA}/${nome}`, visible_to_customer: visibleToCustomer, folder_id: cartella, access_scope });
  };
  it.each<Persona>(["titolare", "costi", "importi", "commesse"])("%s carica qualunque documento", async (persona) => {
    for (const nome of ["planimetria.pdf", "contratto.pdf", "preventivo fornitore.pdf"]) expect((await carica(persona, nome)).error, nome).toBeNull();
    expect((await carica(persona, "scan.pdf", uuid(21))).error).toBeNull();
  });
  it("chi non può modificare le commesse resta fuori", async () => {
    expect((await carica("sola_lettura", "planimetria.pdf")).error?.code).toBe("42501");
  });
  it("la planimetria caricata dal titolare la legge tutto l'ufficio, il contratto chi vede gli importi", async () => {
    await carica("titolare", "planimetria.pdf");
    expect(await chiLegge()).toEqual(["titolare", "costi", "importi", "commesse", "sola_lettura"]);
    await pg.exec("delete from public.order_attachments");
    await carica("titolare", "contratto.pdf");
    expect(await chiLegge()).toEqual(["titolare", "costi", "importi", "sola_lettura"]);
    await pg.exec("delete from public.order_attachments");
    await carica("titolare", "preventivo fornitore.pdf");
    expect(await chiLegge()).toEqual(["titolare", "costi", "sola_lettura"]);
  });
  it("la pagina usa proprio questa regola, senza toccare la visibilità al cliente", () => {
    const pagina = readFileSync("src/pages/azienda/CreateOrder.tsx", "utf8");
    const inizio = pagina.indexOf("// Upload pending files");
    const blocco = pagina.slice(inizio, pagina.indexOf("setPendingFiles([]);", inizio));
    expect(blocco).toContain("access_scope: ambitoFileInCoda(pf, cartellaId, cartelleDocumenti, permessi)");
    expect(blocco).toContain("visible_to_customer: pf.visibleToCustomer");
    expect(pagina).toContain("const permessi = usePermissions();");
  });
});

describe("2. documenti richiesti della commessa generale", () => {
  const carica = (persona: Persona, id: string, nome: string, file: string) =>
    esegui(persona, () => useCaricaDocumentoVoce(COMMESSA), { orderId: COMMESSA, voce: { id, nome }, file: pdf(file), scadenza: null });
  it.each<[Persona, string[]]>([
    ["titolare", ["operativo", "vendita", "costi"]],
    ["costi", ["operativo", "vendita", "costi"]],
    ["importi", ["operativo", "vendita", "vendita"]],
    ["commesse", ["operativo", "operativo", "operativo"]],
  ])("%s carica DURC, cauzione e atto di acquisto", async (persona, attesi) => {
    expect(await carica(persona, "durc", "DURC", "1-durc.pdf")).toBeNull();
    expect(await carica(persona, "cauzione_definitiva", "Cauzione definitiva", "2-cauzione.pdf")).toBeNull();
    expect(await carica(persona, "atto_acquisto", "Atto di acquisto", "3-atto.pdf")).toBeNull();
    const salvate = await righe();
    expect(salvate.map((r) => r.access_scope)).toEqual(attesi);
    expect(salvate.every((r) => r.visible_to_customer === false)).toBe(true);
    expect(m.altre.filter((t) => t === "commesse_generali_documenti")).toHaveLength(3);
  });
  it("il business plan resta riservato per il titolare e non si apre a chi non vede i costi", async () => {
    expect(await carica("titolare", "business_plan", "Business plan approvato", "bp.pdf")).toBeNull();
    expect((await righe())[0].access_scope).toBe("riservato");
    expect(await chiLegge()).toEqual(["titolare"]);
    m.file.clear();
    expect(await carica("importi", "business_plan", "Business plan approvato", "bp2.pdf")).toMatchObject({ code: "42501" });
    expect(await righe()).toHaveLength(1);
    expect(m.file.size, "il file rifiutato si toglie dallo storage").toBe(0);
  });
  it("chi non può modificare le commesse resta fuori", async () => {
    expect(await carica("sola_lettura", "durc", "DURC", "durc.pdf")).toMatchObject({ code: "42501" });
  });
});

describe("3. originale del business plan", () => {
  const hash = "a".repeat(64);
  const richiesta = () => ({
    voci: [{ tipo: "costo" as const, categoria: "costruzione" as const, descrizione: "Costruzione", importo: 10, mese: null as string | null, durataMesi: 1 }],
    origine: { file: new File(["x"], "Piano.xlsx"), hash, foglio: "Realistico" },
  });
  const importa = (persona: Persona) => esegui(persona, () => useImportaBusinessPlanPiano(COMMESSA, VERSIONE), richiesta());
  it.each<[Persona, string, Persona[]]>([
    ["titolare", "riservato", ["titolare"]],
    ["costi", "costi", ["titolare", "costi", "sola_lettura"]],
  ])("%s lo archivia in «%s»", async (persona, ambito, leggono) => {
    expect(await importa(persona)).toBeNull();
    // Lo storage accetta solo orders/<commessa>/…: con la commessa come prima cartella lo rifiutava a tutti.
    expect(await righe()).toEqual([{ file_name: "Piano.xlsx", file_url: `orders/${COMMESSA}/business-plan/${VERSIONE}/${hash}.xlsx`, access_scope: ambito, visible_to_customer: false }]);
    expect(await chiLegge()).toEqual(leggono);
    expect(m.altre).toContain("generale_piano_voci");
  });
  it.each<Persona>(["importi", "commesse", "sola_lettura"])("%s: rifiutato, e nessuna voce importata", async (persona) => {
    expect(await importa(persona)).toMatchObject({ message: expect.stringContaining("nessuna voce importata"), cause: { code: "42501" } });
    expect(await righe()).toEqual([]);
    expect(m.altre).toEqual([]);
  });
  it("lo storico trova gli originali nuovi e quelli del percorso vecchio", () => {
    expect(readFileSync("src/components/orders/generali/piano/StoricoBusinessPlan.tsx", "utf8")).toContain('.like("file_url", `%${generaleId}/business-plan/%`)');
  });
});

describe("4. atti e garanzie del contratto", () => {
  const atto = { tipo: "atto_aggiuntivo" as const, numero: "1", data: "2026-12-24", descrizione: "Variante", importo: 100, giorniProroga: 0 };
  const garanzia = { tipo: "definitiva" as const, garante: null as string | null, numero: null as string | null, importo: 10, dataEmissione: null as string | null, scadenza: null as string | null, svincolataIl: null as string | null, note: null as string | null };
  const salvaAtto = (p: Persona) => esegui(p, () => useSalvaAtto(COMMESSA), { ...atto, file: pdf("atto.pdf") } as never);
  const salvaGaranzia = (p: Persona) => esegui(p, () => useSalvaGaranzia(COMMESSA), { ...garanzia, file: pdf("polizza.pdf") } as never);
  it.each<Persona>(["titolare", "costi", "importi"])("%s li archivia in «vendita», come il contratto", async (persona) => {
    expect(await salvaAtto(persona)).toBeNull();
    expect(await salvaGaranzia(persona)).toBeNull();
    expect((await righe()).map((r) => [r.file_name, r.access_scope])).toEqual([["atto.pdf", "vendita"], ["polizza.pdf", "vendita"]]);
    expect(await chiLegge()).toEqual(["titolare", "costi", "importi", "sola_lettura"]);
  });
  it("chi non vede gli importi non li archivia: né atto né garanzia, e nessun file orfano", async () => {
    expect(await salvaAtto("commesse")).toMatchObject({ code: "42501" });
    expect(await salvaGaranzia("commesse")).toMatchObject({ code: "42501" });
    expect(m.altre).toEqual([]);
    expect(m.file.size).toBe(0);
  });
});

it("ogni inserimento dell'app in order_attachments indica l'ambito", () => {
  // La bolla dell'arrivo merce è corretta su un altro ramo (1b345f62b4): alla riunione dei rami togliere l'eccezione.
  const altrove = ["src/lib/warehousePhotoUpload.ts"];
  const senza: string[] = [];
  let trovati = 0;
  const elenco = execFileSync("git", ["grep", "--untracked", "-l", "order_attachments", "--", "src/*.ts", "src/*.tsx"], { encoding: "utf8" });
  for (const file of elenco.trim().split("\n")) {
    if (file.startsWith("src/test/") || file.startsWith("src/integrations/") || altrove.includes(file)) continue;
    const testo = readFileSync(file, "utf8");
    for (const x of testo.matchAll(/from\("order_attachments"(?: as never)?\)\s*\.(?:insert|upsert)\(/g)) {
      trovati++;
      // Fino alla fine dell'istruzione: la riga da inserire non contiene «;».
      if (!/\baccess_scope:/.test(testo.slice(x.index, testo.indexOf(";", x.index)))) senza.push(file);
    }
  }
  expect(trovati).toBeGreaterThanOrEqual(9);
  expect(senza).toEqual([]);
});
