/**
 * Google Drive da capo a fondo: la funzione vera (`google-drive/index.ts`) sul database vero (la migrazione, in memoria),
 * contro un Google finto che controlla chiavi, permessi, cartelle e byte. Nessuna rete e nessun account.
 */
import { existsSync, readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

const CAPO = "10000000-0000-4000-a000-000000000001", AZ = "10000000-0000-4000-a000-000000000002", ALTRO = "10000000-0000-4000-a000-000000000003";
const O1 = "10000000-0000-4000-a000-000000000011", O2 = "10000000-0000-4000-a000-000000000012";
const m = vi.hoisted(() => ({
  gestisci: null as unknown as (r: Request) => Promise<Response>,
  db: null as unknown as import("@electric-sql/pglite").PGlite,
  attivo: "true",
}));
type Dati = Record<string, unknown>;

vi.mock("../../../supabase/functions/_shared/withMetricsRapida.ts", () => ({ serveConMetricheRapida: (_n: string, f: typeof m.gestisci) => { m.gestisci = f; } }));
vi.mock("../../../supabase/functions/_shared/effectiveCompany.ts", () => ({ resolveEffectiveCompanyId: async () => AZ }));
vi.mock("../../../supabase/functions/_shared/getPlatformSetting.ts", () => ({
  getPlatformSetting: async (k: string) => ({ google_drive_client_id: "cliente", google_drive_client_secret: "segreto", google_drive_attivo: m.attivo, google_oauth_callback_base: "https://app.ediliziaincloud.com/oauth" } as Record<string, string>)[k] ?? "",
}));
/** Il poco di PostgREST che la funzione usa, sul database in memoria e col ruolo del server. */
vi.mock("@supabase/supabase-js", () => {
  const esegui = async (sql: string, a: unknown[]) => {
    try { return { data: (await m.db.query<Dati>(sql, a)).rows, error: null as null }; } catch (e) { return { data: null as null, error: { message: (e as Error).message } }; }
  };
  const tabella = (t: string) => {
    let testa = "", coda = "", uno = false; const a: unknown[] = [], dove: string[] = [];
    const p = (v: unknown) => { a.push(v); return `$${a.length}`; };
    const q: Dati = {
      select: (c: string) => { testa = `select ${c} from ${t}`; return q; },
      delete: () => { testa = `delete from ${t}`; return q; },
      update: (o: Dati) => { testa = `update ${t} set ${Object.entries(o).map(([k, v]) => `${k}=${p(v)}`).join(",")}`; return q; },
      upsert: (o: Dati, { onConflict }: { onConflict: string }) => {
        const k = Object.keys(o);
        testa = `insert into ${t}(${k}) values (${k.map((x) => p(o[x]))})`; coda = ` on conflict(${onConflict}) do update set ${k.map((x) => `${x}=excluded.${x}`)}`; return q;
      },
      eq: (c: string, v: unknown) => { dove.push(`${c}=${p(v)}`); return q; },
      in: (c: string, v: unknown[]) => { dove.push(`${c}=any(${p(v)})`); return q; },
      maybeSingle: () => { uno = true; return q; },
      then: (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) => esegui(testa + (dove.length ? ` where ${dove.join(" and ")}` : "") + coda, a)
        .then((r) => (uno && r.data ? { ...r, data: r.data[0] ?? null } : r)).then(ok, ko),
    };
    return q;
  };
  return { createClient: () => ({
    from: tabella,
    rpc: async (n: string, args: Dati) => {
      const r = await esegui(`select * from ${n}(${Object.keys(args).map((k, i) => `${k} => $${i + 1}`)})`, Object.values(args));
      return n === "mcp_e_admin_azienda" && r.data ? { ...r, data: r.data[0][n] } : r;
    },
    auth: { getUser: async (t: string) => ({ data: { user: t === "capo" ? { id: CAPO } : t === "altro" ? { id: ALTRO } : null } }) },
  }) };
});

// ── Google finto ────────────────────────────────────────────────────────────
interface Oggetto { nome: string; madre: string | null; byte: Uint8Array; cartella: boolean; cestino?: boolean }
const google = { file: new Map<string, Oggetto>(), sessioni: new Map<string, { id: string; nome: string; madre: string | null; pezzi: Uint8Array[] }>(), n: 0, accesso: "a1", rinnovo: "r1", scope: "", sub: "utente-google", rinnovi: 0, revocato: false };
const archivio = new Map<string, Uint8Array>();
const j = (o: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(o), { status, headers });
const unisci = (p: Uint8Array[]) => new Uint8Array(Buffer.concat(p));

async function rete(dove: string | URL | Request, init: RequestInit = {}): Promise<Response> {
  const u = new URL(String(dove)), h = new Headers(init.headers), metodo = init.method ?? "GET";
  if (u.hostname === "progetto.supabase.co") {
    const f = archivio.get(decodeURIComponent(u.pathname.split("/authenticated/")[1]));
    const [, da, a] = /bytes=(\d+)-(\d+)/.exec(h.get("range") ?? "")!;
    return f ? new Response(f.slice(+da, +a + 1) as unknown as BodyInit, { status: 206 }) : j({}, 404);
  }
  if (u.hostname === "oauth2.googleapis.com") {
    const c = new URLSearchParams(String(init.body));
    expect(c.get("client_secret")).toBe("segreto");
    if (google.revocato) return j({ error: "invalid_grant" }, 400);
    if (c.get("grant_type") === "authorization_code") {
      expect(c.get("redirect_uri")).toBe("https://app.ediliziaincloud.com/oauth/google-drive?action=callback");
      return c.get("code") === "buono" ? j({ access_token: google.accesso, refresh_token: google.rinnovo, expires_in: 3600, scope: google.scope }) : j({ error: "invalid_grant" }, 400);
    }
    if (c.get("refresh_token") !== google.rinnovo) return j({ error: "invalid_grant" }, 400);
    google.accesso = `a${++google.rinnovi + 1}`;
    return j({ access_token: google.accesso, expires_in: 3600 });
  }
  if (u.hostname !== "www.googleapis.com") throw new Error(`Indirizzo inatteso: ${u.hostname}`);
  const sessione = u.searchParams.get("upload_id");
  if (!sessione && h.get("authorization") !== `Bearer ${google.accesso}`) return j({}, 401);
  if (u.pathname.endsWith("/userinfo")) return j({ sub: google.sub, email: "impresa@esempio.it" });
  if (u.pathname.endsWith("/generateIds")) return j({ ids: Array.from({ length: 20 }, () => `g${++google.n}`) });
  if (sessione) {
    const s = google.sessioni.get(sessione)!, corpo = new Uint8Array(init.body as Uint8Array);
    const [, da, a, tot] = (/bytes (\d+)-(\d+)\/(\d+)/.exec(h.get("content-range") ?? "") ?? []).map(Number);
    if (tot !== undefined) {
      expect(corpo.byteLength).toBe(a - da + 1);
      expect(da).toBe(s.pezzi.reduce((x, y) => x + y.byteLength, 0));
      s.pezzi.push(corpo);
      if (a < tot - 1) { expect(corpo.byteLength % 262144).toBe(0); return new Response(null, { status: 308 }); }
    }
    google.file.set(s.id, { nome: s.nome, madre: s.madre, byte: unisci(s.pezzi), cartella: false });
    return j({ id: s.id });
  }
  const id = /\/files\/([^/]+)$/.exec(u.pathname)?.[1];
  if (metodo === "GET") return google.file.has(id!) ? j({ trashed: nelCestino(google.file.get(id!)!) }) : j({}, 404);
  const meta = JSON.parse(String(init.body)) as { id?: string; name: string; parents?: string[]; mimeType?: string };
  if (metodo === "PATCH") { if (!google.file.has(id!)) return j({}, 404); expect(meta).not.toHaveProperty("parents"); }
  if (metodo === "POST" && google.file.has(meta.id!)) return j({}, 409);
  if (meta.parents && !google.file.get(meta.parents[0])?.cartella) return j({}, 404);
  const chi = id ?? meta.id!, madre = meta.parents?.[0] ?? google.file.get(chi)?.madre ?? null;
  if (u.pathname.startsWith("/upload/")) {
    const k = `s${++google.n}`;
    google.sessioni.set(k, { id: chi, nome: meta.name, madre, pezzi: [] });
    return j({}, 200, { location: `https://www.googleapis.com/upload/drive/v3/files?upload_id=${k}` });
  }
  google.file.set(chi, { nome: meta.name, madre, byte: new Uint8Array(), cartella: meta.mimeType === "application/vnd.google-apps.folder" });
  return j({ id: chi });
}
/** Google dice «nel cestino» anche di ciò che sta dentro una cartella buttata. */
const nelCestino = (o: Oggetto): boolean => !!o.cestino || (!!o.madre && nelCestino(google.file.get(o.madre)!));
const percorso = (o: Oggetto): string => `${o.madre ? `${percorso(google.file.get(o.madre)!)}/` : ""}${o.nome}`;
const albero = () => [...google.file.values()].filter((o) => !o.cartella).map(percorso).sort();

// ── Chi chiama la funzione ──────────────────────────────────────────────────
const BASE = "https://progetto.supabase.co/functions/v1/google-drive";
const avvia = (chi: string) => m.gestisci(new Request(`${BASE}?action=start`, { method: "POST", headers: { Authorization: `Bearer ${chi}`, origin: "https://app.ediliziaincloud.com" } }));
const giro = async (segreto = "cron") => { const r = await m.gestisci(new Request(`${BASE}?action=giro`, { method: "POST", headers: { "x-cron-secret": segreto } })); return { status: r.status, ...(await r.json() as Dati) }; };
async function collega(codice = "buono") {
  const url = new URL(((await (await avvia("capo")).json()) as { url: string }).url);
  const r = await m.gestisci(new Request(`${BASE}?action=callback&code=${codice}&state=${encodeURIComponent(url.searchParams.get("state")!)}`));
  return { url, torna: new URL(r.headers.get("location")!) };
}
const stato = async () => (await m.db.query<{ r: Dati }>("select google_drive_stato($1) r", [AZ])).rows[0].r;
const libera = () => m.db.exec("update google_drive_connessioni set occupato_fino=null, fermo_fino=null");

beforeAll(async () => {
  vi.stubGlobal("Deno", { env: { get: (k: string) => ({ SUPABASE_URL: "https://progetto.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "chiave-del-server-lunga-almeno-32-caratteri", CRON_SECRET: "cron" } as Record<string, string>)[k] } });
  vi.stubGlobal("fetch", rete);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  m.db = new PGlite();
  const nome = "20291231174000_google_drive_copia.sql";
  await m.db.exec(`create role anon; create role authenticated; create role service_role; create schema auth; create schema private; create schema storage;
    create function auth.uid() returns uuid language sql stable as $$ select '${CAPO}'::uuid $$;
    create function get_effective_company_id() returns uuid language sql stable as $$ select '${AZ}'::uuid $$;
    create function mcp_e_admin_azienda(p_user uuid, p_company uuid) returns boolean language sql stable as $$ select p_user='${CAPO}' and p_company='${AZ}' $$;
    create table companies(id uuid primary key); insert into companies values ('${AZ}');
    create table platform_settings(key text, value jsonb); insert into platform_settings values ('google_drive_attivo','"true"');
    create table order_statuses(id uuid, name text);
    create table orders(id uuid, company_id uuid, order_code text, client_company text, client_name text, work_description text, description text, indirizzo_lavori text, work_address text, total_amount numeric, created_at timestamptz default now(), deleted_at timestamptz, current_status_id uuid);
    create table profiles(id uuid, company_id uuid, first_name text, last_name text, business_name text, email text, phone text, address text, postal_code text, city text, province text, fiscal_code text, vat_number text, deleted_at timestamptz);
    create table user_roles(user_id uuid, role text);
    create table quotes(company_id uuid, quote_number text, client_company text, client_name text, status text, total numeric, created_at timestamptz default now(), deleted_at timestamptz);
    create table v_cg_fatture_emesse(company_id uuid, numero text, data date, controparte text, imponibile numeric, iva numeric, segno int, residuo numeric);
    create table fatture_ricevute(company_id uuid, numero_fattura text, data_fattura date, cedente_ragione_sociale text, imponibile_totale numeric, iva_totale numeric, totale_documento numeric);
    create table storage.objects(bucket_id text, name text, metadata jsonb, created_at timestamptz default now(), updated_at timestamptz default now());
    create table doc(id text, company_id uuid, cliente_chiave text, cliente text, order_id uuid, order_code text, commessa text, cartella text, nome text, bucket text, path text);
    create function drive_documenti_clienti() returns table(id text, cliente_chiave text, cliente text, order_id uuid, order_code text, commessa text, cartella text, nome text, bucket text, path text) language sql stable as $f$
      with a as (select public.get_effective_company_id() as z) select o.id,o.cliente_chiave,o.cliente,o.order_id,o.order_code,o.commessa,o.cartella,o.nome,o.bucket,o.path from public.doc o where o.company_id = public.get_effective_company_id() limit 5000;
    $f$;
    create function admin_backup_esclusioni() returns table(tabella text, motivo text) language sql as $f$ select * from (VALUES
      ('x', 'y')
    ) AS v(tabella, motivo) $f$;`);
  await m.db.exec(readFileSync([`supabase/migrations/${nome}`, `supabase/migrations-pending/${nome}`].find(existsSync)!, "utf8"));
  const file = async (id: string, order: string, codice: string, cartella: string, nomeF: string, byte: number) => {
    const path = `${AZ}/${id} à.pdf`;
    archivio.set(`docs/${path}`, Uint8Array.from({ length: byte }, (_, i) => (i * 7 + id.length) % 251));
    await m.db.query("insert into storage.objects(bucket_id,name,metadata) values ('docs',$1,$2)", [path, { size: byte, mimetype: "application/pdf" }]);
    await m.db.query("insert into doc values ($1,$2,'c1','Rossi / Figli',$3,$4,'Tetto',$5,$6,'docs',$7)", [id, AZ, order, codice, cartella, nomeF, path]);
  };
  await file("ddt", O1, "C-1", "ddt", "Bolla.pdf", 1000);
  await file("video", O1, "C-1", "foto_cantiere", "Lungo.pdf", 17 * 1024 * 1024 + 3);
  await file("vuoto", O2, "C-2", "documenti_generali", "Vuoto.pdf", 0);
  await file("pos", O2, "C-2", "sicurezza", "POS.pdf", 10);
  await m.db.exec(`insert into orders(id,company_id,order_code,client_name,total_amount) values ('${O1}','${AZ}','C-1','=Rossi',1234.5)`);
  await import("../../../supabase/functions/google-drive/index");
}, 60_000);
afterAll(async () => { vi.unstubAllGlobals(); await m.db.close(); });

it("chi non è amministratore non collega, e finché è spento non parte niente", async () => {
  expect((await avvia("nessuno")).status).toBe(401);
  expect((await avvia("altro")).status).toBe(403);
  m.attivo = "false";
  expect((await avvia("capo")).status).toBe(409);
  m.attivo = "true";
  expect((await giro("sbagliato")).status).toBe(401);
});

it("consenso: chiede solo i file creati da noi, e senza la spunta o con uno state falso non collega", async () => {
  google.scope = "openid email";
  const { url, torna } = await collega();
  expect(url.searchParams.get("scope")).toBe("openid email https://www.googleapis.com/auth/drive.file");
  expect(url.searchParams.get("access_type")).toBe("offline");
  expect(torna.searchParams.get("status")).toBe("error");
  expect(torna.searchParams.get("message")).toContain("lascia la spunta");
  const falso = await m.gestisci(new Request(`${BASE}?action=callback&code=buono&state=abc.def`));
  expect(falso.headers.get("location")).toContain("status=error");
  expect(await stato()).toEqual({ disponibile: true, collegato: false });
});

it("collega, salva le chiavi cifrate e copia tutto al posto giusto, byte per byte", async () => {
  google.scope = "openid email https://www.googleapis.com/auth/drive.file";
  const { torna } = await collega();
  expect(`${torna.origin}${torna.pathname}`).toBe("https://app.ediliziaincloud.com/azienda/impostazioni/integrazioni/gbp-callback");
  expect(torna.searchParams.get("status")).toBe("ok");
  const c = (await m.db.query<Dati>("select accesso_cifrato, rinnovo_cifrato from google_drive_connessioni")).rows[0];
  expect(String(c.rinnovo_cifrato)).toMatch(/^aes:/);
  expect(JSON.stringify(c)).not.toContain('"r1"');

  expect(await giro()).toMatchObject({ aziende: 1, copiati: 3, con_errore: 0 });
  expect(albero()).toEqual([
    "Edilizia in Cloud/Copia dei dati/Clienti.csv", "Edilizia in Cloud/Copia dei dati/Commesse.csv", "Edilizia in Cloud/Copia dei dati/Fatture emesse.csv",
    "Edilizia in Cloud/Copia dei dati/Fatture ricevute.csv", "Edilizia in Cloud/Copia dei dati/Preventivi.csv",
    "Edilizia in Cloud/Rossi Figli/C-1 · Tetto/DDT/Bolla.pdf", "Edilizia in Cloud/Rossi Figli/C-1 · Tetto/Foto cantiere/Lungo.pdf", "Edilizia in Cloud/Rossi Figli/C-2 · Tetto/Documenti generali/Vuoto.pdf",
  ].sort());
  for (const [nome, id] of [["Bolla.pdf", "ddt"], ["Lungo.pdf", "video"], ["Vuoto.pdf", "vuoto"]]) {
    expect(Buffer.compare([...google.file.values()].find((o) => o.nome === nome)!.byte, archivio.get(`docs/${AZ}/${id} à.pdf`)!), nome).toBe(0);
  }
  const csv = new TextDecoder("utf-8", { ignoreBOM: true }).decode([...google.file.values()].find((o) => o.nome === "Commesse.csv")!.byte);
  expect(csv.startsWith("\ufeff\"Codice\";")).toBe(true);
  expect(csv).toContain("\"'=Rossi\"");
  expect(csv).toContain("\"1234,5\"");
  expect(await stato()).toMatchObject({ collegato: true, stato: "collegato", email: "impresa@esempio.it", totale: 3, copiati: 3, con_errore: 0, errore: null });
});

it("il giro dopo non ricopia niente; un documento cambiato riscrive lo stesso file; una cartella scelta dopo si aggiunge", async () => {
  const quanti = google.file.size;
  expect(await giro()).toMatchObject({ copiati: 0, con_errore: 0 });
  archivio.set(`docs/${AZ}/ddt à.pdf`, new Uint8Array([1, 2, 3]));
  await m.db.exec(`update storage.objects set metadata='{"size":3,"mimetype":"application/pdf"}', updated_at=now()+interval '1 second' where name like '%ddt%'`);
  expect(await giro()).toMatchObject({ copiati: 1 });
  expect(google.file.size).toBe(quanti);
  expect([...[...google.file.values()].find((o) => o.nome === "Bolla.pdf")!.byte]).toEqual([1, 2, 3]);
  await m.db.query("select google_drive_scegli($1, array[]::text[])", [AZ]);
  expect(await giro()).toMatchObject({ copiati: 1 });
  expect(albero()).toContain("Edilizia in Cloud/Rossi Figli/C-2 · Tetto/Sicurezza/POS.pdf");
});

it("chiave scaduta: si rinnova da sola; revocata da Google: lo dice e smette", async () => {
  await m.db.exec("update google_drive_connessioni set accesso_scade=now()");
  expect(await giro()).toMatchObject({ con_errore: 0 });
  expect(google.rinnovi).toBe(1);
  await m.db.exec("update google_drive_connessioni set accesso_scade=now()");
  google.revocato = true;
  expect(await giro()).toMatchObject({ con_errore: 1 });
  expect(await stato()).toMatchObject({ stato: "da_ricollegare", errore: expect.stringContaining("ricollegato") });
  expect(await giro()).toMatchObject({ aziende: 0 });
  google.revocato = false;
});

it("cartella del cliente nel cestino: i documenti nuovi vanno in una cartella nuova, non in quella buttata", async () => {
  await collega();
  [...google.file.values()].find((o) => o.nome === "Rossi Figli")!.cestino = true;
  await m.db.exec("update storage.objects set updated_at=now()+interval '2 seconds' where name like '%ddt%'; delete from google_drive_elementi where chiave='file:ddt'");
  expect(await giro()).toMatchObject({ copiati: 1, con_errore: 0 });
  expect([...google.file.values()].filter((o) => o.nome === "Bolla.pdf" && !nelCestino(o))).toHaveLength(1);
});

it("file dei dati cancellato su Google: torna al giro dopo, non dopo una settimana", async () => {
  const chi = [...google.file].find(([, o]) => o.nome === "Commesse.csv")![0];
  google.file.delete(chi);
  await m.db.exec("update google_drive_connessioni set ultima_copia_dati=null");
  await giro(); await giro();
  expect([...google.file.values()].filter((o) => o.nome === "Commesse.csv")).toHaveLength(1);
});

it("ricollegato lo stesso account non duplica; un account diverso riparte da capo", async () => {
  const quanti = google.file.size;
  await collega();
  expect(await giro()).toMatchObject({ copiati: 0, con_errore: 0 });
  expect(google.file.size).toBe(quanti);
  google.sub = "altro-utente"; google.file.clear();
  await collega();
  await libera();
  expect(await giro()).toMatchObject({ copiati: 4, con_errore: 0 });
  expect(albero().filter((x) => x.endsWith("Commesse.csv"))).toHaveLength(1);
});

it("scollegato: le chiavi spariscono, i file restano su Google", async () => {
  const quanti = google.file.size;
  await m.db.query("select google_drive_scollega($1)", [AZ]);
  expect((await m.db.query("select accesso_cifrato a, rinnovo_cifrato r from google_drive_connessioni")).rows).toEqual([{ a: null, r: null }]);
  expect(await giro()).toMatchObject({ aziende: 0 });
  expect(google.file.size).toBe(quanti);
  expect(await stato()).toEqual({ disponibile: true, collegato: false });
});
