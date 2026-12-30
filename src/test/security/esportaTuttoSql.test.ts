// @vitest-environment node
/**
 * La migrazione di «Tutto, ma proprio tutto» eseguita per intero su un Postgres vero (PGlite).
 * Difende: chi può chiederla, cosa non esce mai, che esca solo la propria azienda.
 */
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const FILE = ["20291229200000_esporta_tutto", "20291229200100_esporta_tutto_passi", "20291229200300_esporta_tutto_ordine_file", "20300131070000_esporta_tutto_identita"].map((f) => `supabase/migrations/${f}.sql`);
const A = "aaaaaaaa-0000-4000-8000-000000000001", B = "bbbbbbbb-0000-4000-8000-000000000001";
const u = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const [CAPO, IMPIEGATO, CAPO_B, BLOCCATO, SOCIO, SUPER] = [1, 2, 3, 4, 5, 6].map(u);
const COMMESSA = "cccccccc-0000-4000-8000-000000000001";
let db: PGlite;
const uno = async <T>(q: string, p: unknown[] = []) => Object.values((await db.query<Record<string, T>>(q, p)).rows[0])[0];

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema private; create schema storage;
    grant usage on schema private, public to anon, authenticated, service_role;
    create type public.app_role as enum ('super_admin','company_admin','employee');
    create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint);
    create table storage.objects(bucket_id text, name text, metadata jsonb, created_at timestamptz default now() - interval '1 hour');
    create table public.companies(id uuid primary key, name text);
    create table public.profiles(id uuid primary key, company_id uuid, first_name text, last_name text, is_blocked boolean);
    create table public.user_roles(user_id uuid, role public.app_role);
    create function public.has_role(p uuid, r public.app_role) returns boolean language sql stable as $$ select exists(select 1 from public.user_roles where user_id=p and role=r) $$;
    create table public.multi_company_access(user_id uuid, company_id uuid, access_role text, status text, expires_at timestamptz);
    create table public.user_audit_log(id uuid primary key default gen_random_uuid(), company_id uuid, actor_id uuid, action text, details jsonb, is_impersonated boolean);
    create table public.company_activity_log(id uuid primary key default gen_random_uuid(), company_id uuid, testo text);
    create table public.notifications(id uuid default gen_random_uuid(), company_id uuid not null, user_id uuid not null, type text not null, title text not null, body text, action_url text);
    create table public.orders(id uuid primary key, company_id uuid, order_code text, client_name text);
    create table public.tickets(id uuid primary key, company_id uuid);
    create table public.costi(id uuid primary key default gen_random_uuid(), company_id uuid, nota text, importo numeric, access_token text, max_tokens integer, dati jsonb, quando timestamptz default '2026-07-01 10:00+00');
    create table public.righe(costo_id uuid, voce text);
    create table public.api_keys(id uuid primary key, company_id uuid);
    create table public.email_inbox(id uuid primary key default gen_random_uuid(), company_id uuid, user_id uuid, is_personale boolean, oggetto text);
    create function public.admin_catalogo_backup() returns table(tabella text, filtro text) language sql as $$
      values ('costi','t.company_id = $1'), ('righe','t.costo_id in (select id from public.costi where company_id = $1)'),
             ('api_keys','t.company_id = $1'), ('email_inbox','t.company_id = $1'), ('orders','t.company_id = $1') $$;
    insert into public.companies values ('${A}','Alfa'),('${B}','Beta');
    insert into public.profiles values ('${CAPO}','${A}','Anna','Capo',false),('${IMPIEGATO}','${A}','I','I',false),('${CAPO_B}','${B}','B','B',false),
      ('${BLOCCATO}','${A}','X','X',true),('${SOCIO}','${B}','S','S',false),('${SUPER}',null,'P','P',false);
    insert into public.user_roles values ('${CAPO}','company_admin'),('${IMPIEGATO}','employee'),('${CAPO_B}','company_admin'),('${BLOCCATO}','company_admin'),('${SUPER}','super_admin');
    insert into public.multi_company_access values ('${SOCIO}','${A}','company_admin','active',null);
    insert into public.orders values ('${COMMESSA}','${A}','COM-1','Rossi');
    insert into public.costi(company_id,nota,importo,access_token,max_tokens,dati) values
      ('${A}','=SOMMA(A1); "x"',-12.5,'SEGRETISSIMO',7,'{"api_key":"CHIAVE\\"X","nome":"ok","url":"https://h/f?token=eyJabc.def"}'),('${B}','di beta',1,'z',1,null);
    insert into public.costi(company_id,nota) select '${A}','n'||g from generate_series(1,24) g;
    insert into public.righe select id,'riga' from public.costi;
    insert into public.email_inbox(company_id,user_id,is_personale,oggetto) values ('${A}',null,false,'condivisa'),('${A}','${IMPIEGATO}',false,'PRIVATA'),('${A}',null,true,'PERSONALE');
    insert into storage.objects(bucket_id,name,metadata) values
      ('documenti','${A}/a.pdf','{"size":10}'),('documenti','${B}/b.pdf','{"size":10}'),('order-files','orders/${COMMESSA}/c.pdf','{"size":5}'),
      ('order-files','${COMMESSA}/${A}/d.pdf','{"size":5}'),('company-exports','${A}/backup.gz','{"size":99}'),('silvio-uploads','${A}/chat.png','{"size":9}'),
      ('campo-foto','${IMPIEGATO}/e.jpg','{"size":1}');
  `);
  const sql = FILE.map((f) => readFileSync(f, "utf8")).join("\n");
  await db.exec(sql);
  await db.exec(sql); // idempotente
});
afterAll(() => db?.close());

const avvia = (azienda: string, utente: string) => uno<string>("select public.esporta_tutto_avvia($1,$2)", [azienda, utente]);

const comando = (azienda: string, utente: string, azione: string, atteso: string | null) =>
  uno<string | null>("select public.esporta_tutto_comando($1,$2,$3,$4)", [azienda, utente, azione, atteso]);
const stato = (id: string) => uno<string>("select stato from public.esportazioni_azienda where id=$1", [id]);

describe("chi", () => {
  it("solo un amministratore attivo di quell'azienda (o la piattaforma)", async () => {
    const puo = (x: string) => uno<boolean>("select public.esporta_tutto_consentita($1,$2)", [A, x]);
    expect(await Promise.all([CAPO, SOCIO, SUPER, IMPIEGATO, CAPO_B, BLOCCATO, u(9)].map(puo))).toEqual([true, true, true, false, false, false, false]);
    for (const x of [IMPIEGATO, CAPO_B, BLOCCATO]) await expect(avvia(A, x)).rejects.toThrow(/amministratore/);
  });

  it("dal browser non si tocca niente", async () => {
    for (const ruolo of ["anon", "authenticated"]) {
      const aperte = await db.query(`select p.proname from pg_proc p where p.proname like 'esporta_tutto%' and has_function_privilege('${ruolo}', p.oid, 'execute')`);
      expect(aperte.rows).toEqual([]);
      expect(await uno(`select has_table_privilege('${ruolo}','public.esportazioni_azienda','select')`)).toBe(false);
    }
  });
});

describe("il lavoro", () => {
  let id: string;
  it("una alla volta, scritta nel registro, con avviso agli altri amministratori", async () => {
    id = await avvia(A, CAPO);
    expect(await avvia(A, SOCIO)).toBe(id);
    expect(await uno("select count(*)::int from public.user_audit_log where action='crm_exported'")).toBe(1);
    const avvisi = await db.query<{ user_id: string }>("select user_id from public.notifications");
    expect(avvisi.rows.map((r) => r.user_id)).toEqual([SOCIO]);
  });

  it("chiavi fuori dal piano, registri dentro", async () => {
    const piano = await uno<Array<{ tabella: string }>>("select piano from public.esportazioni_azienda where id=$1", [id]);
    expect(piano.map((p) => p.tabella)).toEqual(["company_activity_log", "costi", "email_inbox", "orders", "righe", "user_audit_log"]);
    await expect(db.query("select public.esporta_tutto_blocco($1,'api_keys',null,10)", [id])).rejects.toThrow(/fuori dal piano/);
  });

  it("i blocchi danno ogni riga una volta, solo di quell'azienda, senza segreti né formule", async () => {
    let dopo: string | null = null, testo = "", n = 0, testa = "", attese = 0;
    for (let i = 0; i < 20; i++) {
      const r: { testo: string; n: number; finito: boolean; ultimo: string; testa: string; attese: number | null } =
        await uno("select public.esporta_tutto_blocco($1,'costi',$2,10)", [id, dopo]);
      testo += r.testo ?? ""; n += r.n; testa = r.testa; attese ||= r.attese ?? 0; dopo = r.ultimo;
      if (r.finito) break;
    }
    expect([n, attese]).toEqual([25, 25]);
    expect(testa).toBe("id;company_id;nota;importo;max_tokens;dati;quando");
    expect(testo).toContain(`"'=SOMMA(A1); ""x""";-12.5;7;`);
    expect(testo).toContain("riservato");
    expect(testo).toContain("2026-07-01 12:00:00+02");
    expect(testo).not.toMatch(/SEGRETISSIMO|CHIAVE|eyJabc|di beta/);
    expect(testo.trimEnd().split("\r\n")).toHaveLength(25);
  });

  it("tabella figlia senza id e posta: solo le caselle condivise", async () => {
    const righe = await uno<{ n: number; finito: boolean }>("select public.esporta_tutto_blocco($1,'righe',null,10)", [id]);
    expect(righe).toMatchObject({ n: 25, finito: true });
    const posta = await uno<{ testo: string; n: number }>("select public.esporta_tutto_blocco($1,'email_inbox',null,10)", [id]);
    expect(posta.n).toBe(1);
    expect(posta.testo).toContain("condivisa");
  });

  it("i file: suoi, delle sue commesse e del suo personale; mai backup e chat", async () => {
    expect(Number(await uno("select public.esporta_tutto_conta_file($1)", [id]))).toBe(4);
    const primi = await uno<Array<{ chiave: string; nome: string; commessa: string | null }>>("select public.esporta_tutto_file($1,null,3)", [id]);
    const altri = await uno<typeof primi>("select public.esporta_tutto_file($1,$2,3)", [id, primi[2].chiave]);
    const tutti = [...primi, ...altri];
    expect(tutti.map((f) => f.nome).sort()).toEqual([`${A}/a.pdf`, `${COMMESSA}/${A}/d.pdf`, `${IMPIEGATO}/e.jpg`, `orders/${COMMESSA}/c.pdf`].sort());
    expect(tutti.filter((f) => f.commessa === "COM-1 - Rossi")).toHaveLength(2);
  });

  it("l'elenco dei file è nello stesso ordine con cui si riprende", () => {
    // PGlite ordina già a byte: la differenza si vede solo in produzione, quindi si guarda il testo.
    const sql = FILE.map((f) => readFileSync(f, "utf8")).join("\n");
    const ultima = sql.slice(sql.lastIndexOf("function public.esporta_tutto_file("));
    const corpo = ultima.slice(0, ultima.indexOf("$f$;"));
    expect(corpo).toContain('x.chiave > p_dopo collate "C" order by x.chiave collate "C"');
    expect(corpo).toContain('order by f.chiave collate "C"');
  });

  it("due giri non lavorano insieme; chi ha perso la presa non salva", async () => {
    const presa = await uno<{ presa: string; tabelle: string[] }>("select public.esporta_tutto_prendi($1)", [id]);
    expect(presa.tabelle).toHaveLength(6);
    expect(await uno("select public.esporta_tutto_prendi($1)", [id])).toBeNull();
    const salva = (p: string, finita: boolean) => uno<boolean>(
      `select public.esporta_tutto_salva($1,$2,'{"fase":"fine"}','{"nome":"Dati 1.zip"}','{"costi":{"attese":25,"righe":25}}','[]',$3)`, [id, p, finita]);
    expect(await salva(u(9), false)).toBe(false);
    expect(await salva(presa.presa, false)).toBe(true);
    const seconda = await uno<{ presa: string }>("select public.esporta_tutto_prendi($1)", [id]);
    expect(await salva(seconda.presa, true)).toBe(true);
    expect(await uno("select stato from public.esportazioni_azienda where id=$1", [id])).toBe("pronta");
    expect(await uno("select count(*)::int from public.notifications where user_id=$1 and title='Archivio completo pronto'", [CAPO])).toBe(1);
  });

  it("scaduta o sostituita: i file si tolgono; dopo cinque tentativi si ferma con un avviso", async () => {
    await expect(avvia(A, CAPO)).rejects.toThrow(/Archivio cambiato/);
    const nuova = await comando(A, CAPO, "avvia", id);
    expect(nuova).toBeTruthy();
    expect(nuova).not.toBe(id);
    const giro = await uno<{ riprendere: string[]; togliere: Array<{ id: string }> }>("select public.esporta_tutto_da_fare()");
    expect(giro.riprendere).toEqual([nuova]);
    expect(giro.togliere.map((x) => x.id)).toEqual([id]);
    for (let i = 0; i < 6; i++) {
      await uno("select public.esporta_tutto_prendi($1)", [nuova]);
      await db.query("update public.esportazioni_azienda set presa_fino = now() - interval '1 minute' where id=$1 and presa_fino is not null", [nuova]);
    }
    expect(await uno("select stato from public.esportazioni_azienda where id=$1", [nuova])).toBe("errore");
  });
});

describe("Identità dell’archivio aziendale", () => {
  const tracce = () => uno<string>(`select json_build_array(
    (select count(*) from public.esportazioni_azienda),
    (select count(*) from public.user_audit_log),
    (select count(*) from public.notifications)
  )::text`);

  it("una pagina rimasta aperta non ferma o sostituisce il lavoro di un collega", async () => {
    const primo = await comando(A, CAPO, "avvia", null);
    expect(primo).toBeTruthy();
    await expect(comando(A, IMPIEGATO, "annulla", primo)).rejects.toThrow(/amministratore/);
    expect(await comando(B, CAPO_B, "annulla", primo)).toBeNull();
    expect(await comando(A, CAPO, "annulla", null)).toBeNull();
    // Una vecchia Edge provava a fermare qualsiasi lavoro dell'azienda.
    await expect(db.query("update public.esportazioni_azienda set stato='annullata' where company_id=$1 and stato='in_corso'", [A]))
      .rejects.toThrow(/Archivio cambiato/);
    expect(await stato(primo!)).toBe("in_corso");
    const finisci = (id: string) => db.query("update public.esportazioni_azienda set stato='pronta', scade_il=now()+interval '7 days' where id=$1", [id]);
    await finisci(primo!);
    expect(await comando(A, CAPO, "annulla", primo)).toBeNull();
    const secondo = await comando(A, SOCIO, "avvia", primo);
    expect(secondo).toBeTruthy();
    expect(await stato(primo!)).toBe("scaduta");
    const prima = await tracce();
    expect(await comando(A, CAPO, "annulla", primo)).toBeNull();
    expect(await comando(A, CAPO, "avvia", primo)).toBeNull();
    expect(await stato(secondo!)).toBe("in_corso");
    await finisci(secondo!);
    expect(await comando(A, CAPO, "avvia", primo)).toBeNull();
    expect(await comando(A, CAPO, "avvia", null)).toBeNull();
    await expect(avvia(A, SOCIO)).rejects.toThrow(/Archivio cambiato/);
    expect(await stato(secondo!)).toBe("pronta");
    expect(await tracce()).toBe(prima);

    const terzo = await comando(A, CAPO, "avvia", secondo);
    expect(terzo).toBeTruthy();
    expect(await comando(A, CAPO, "annulla", terzo)).toBe(terzo);
    expect(await stato(terzo!)).toBe("annullata");
    expect(await comando(A, CAPO, "annulla", terzo)).toBeNull();
  });

  it("lo stesso ID non autorizza due sostituzioni e la scadenza naturale continua a funzionare", async () => {
    const id = await comando(B, CAPO_B, "avvia", null);
    await db.query("update public.esportazioni_azienda set stato='pronta', scade_il=now()+interval '1 day' where id=$1", [id]);
    const risultati = await Promise.all([comando(B, CAPO_B, "avvia", id), comando(B, SUPER, "avvia", id)]);
    expect(risultati.filter(Boolean)).toHaveLength(1);
    const nuova = risultati.find(Boolean)!;
    await db.query("update public.esportazioni_azienda set stato='pronta', scade_il=now()-interval '1 minute' where id=$1", [nuova]);
    await uno("select public.esporta_tutto_da_fare()");
    expect(await stato(nuova)).toBe("scaduta");
  });
});
