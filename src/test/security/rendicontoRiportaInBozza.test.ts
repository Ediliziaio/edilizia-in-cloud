// «Riporta in bozza», «Annulla accettazione» e «Aggiungi giornate»: le funzioni vere, in un Postgres isolato e senza dati cliente.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

const leggi = (f: string) => readFileSync(`supabase/migrations/${f}`, "utf8");
const funzione = (sql: string, nome: string) => {
  const i = sql.indexOf(`create or replace function public.${nome}(`);
  const segno = /\$\w*\$/.exec(sql.slice(i))![0];
  return sql.slice(i, sql.indexOf(`${segno};`, sql.indexOf(segno, i) + segno.length) + segno.length + 1);
};
const C = "aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa", K = "bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb";
const U = "cccccccc-cccc-4ccc-cccc-cccccccccccc", S = "dddddddd-dddd-4ddd-dddd-dddddddddddd";
const db = new PGlite();

beforeAll(async () => {
  await db.exec(`
    create role anon; create role authenticated; create role service_role; create schema auth;
    create table ctx(modifica boolean, admin boolean);
    insert into ctx values (true, true);
    create function auth.uid() returns uuid language sql stable as $$select '${U}'::uuid$$;
    create function public.utente_bloccato() returns boolean language sql stable as $$select false$$;
    create function public.e_amministratore_di(uuid) returns boolean language sql stable security definer as $$select admin from public.ctx$$;
    create function public.puo_modificare() returns boolean language sql stable security definer as $$select modifica from public.ctx$$;
    create table companies(id uuid primary key);
    create table profiles(id uuid primary key, first_name text, last_name text, business_name text);
    create table documenti_fiscali(id uuid primary key, stato text);
    create table appalto_sal(id uuid primary key default gen_random_uuid(), company_id uuid, committente_id uuid, order_id uuid,
      contratto_id uuid, periodo_dal date, periodo_al date, righe_contate int, ritenuta_pct numeric default 0,
      numero int, stato text, totale numeric, ritenuta numeric default 0, netto numeric, documento_fiscale_id uuid,
      inviato_at timestamptz, approvato_da uuid, approvato_at timestamptz, accettato_da_nome text, accettato_il date,
      accettato_come text, accettato_nota text, accettato_allegato_path text, firma_richiesta_id uuid, updated_at timestamptz);
    create table signature_requests(id uuid default gen_random_uuid(), appalto_sal_id uuid, status text, updated_at timestamptz);
    create table appalto_rendiconto_righe(id uuid default gen_random_uuid(), sal_id uuid references appalto_sal(id) on delete set null, stato text,
      order_id uuid, company_id uuid, data date, importo numeric, prezzo_unitario numeric, prezzo_a_mano boolean default false);
    create table orders(id uuid primary key, company_id uuid, customer_id uuid, order_code text, appalto_contratto_id uuid, deleted_at timestamptz);
    create schema private;
    create function private.commercial_rpc_restricted(uuid, uuid[]) returns boolean language sql stable as $$select false$$;
    create function public.get_effective_company_id() returns uuid language sql stable as $$select '${C}'::uuid$$;
    create function public.utente_e_cliente_esterno() returns boolean language sql stable as $$select false$$;
    create function public.utente_sola_lettura(uuid) returns boolean language sql stable as $$select false$$;
    create function public.has_permission_for_company(uuid, text, uuid) returns boolean language sql stable as $$select public.puo_modificare()$$;
    create function public.puo_modificare_commessa(uuid) returns boolean language sql stable as $$select public.puo_modificare()$$;
    create table ritenute_garanzia(id uuid primary key default gen_random_uuid(), company_id uuid, contratto_id uuid, order_id uuid,
      appalto_sal_id uuid references appalto_sal(id) on delete set null, direzione text, stato text, importo numeric, note text,
      constraint ritenute_garanzia_riferimento_check check (direzione = 'attiva' and (order_id is not null or appalto_sal_id is not null)));
    -- Come il registro vero: niente cancellazioni, e un cambio di stato vuole una nota nuova.
    create function guardia() returns trigger language plpgsql as $$begin
      if tg_op = 'DELETE' then raise exception 'non cancellabile'; end if;
      if new.stato is distinct from old.stato and new.note is not distinct from old.note then raise exception 'serve motivo'; end if;
      return new; end$$;
    create trigger guardia before update or delete on ritenute_garanzia for each row execute function guardia();
  `);
  await db.exec(funzione(leggi("20290116200000_rendiconto_accettazione_e_firma.sql"), "appalto_sal_stato"));
  await db.exec(funzione(leggi("20281028150000_appalto_sal_rendiconto_al_committente.sql"), "appalto_sal_annulla"));
  await db.exec(`
    create trigger trg_appalto_sal_stato before update on appalto_sal for each row execute function appalto_sal_stato();
    create trigger trg_appalto_sal_annulla before delete on appalto_sal for each row execute function appalto_sal_annulla();
    alter table appalto_sal enable row level security;
    create policy lettura on appalto_sal for select to authenticated using (true);
    create policy modifica on appalto_sal for update to authenticated using (public.puo_modificare());
    create policy annulla on appalto_sal for delete to authenticated using (public.puo_modificare());
    grant select, update, delete on appalto_sal to authenticated;
    grant usage on schema auth, private to authenticated;
    grant select on orders, appalto_rendiconto_righe to authenticated;
  `);
  for (const f of ["20291231170000_rendiconto_riporta_in_bozza.sql", "20291231171000_rendiconto_annulla_accettazione.sql", "20291231172000_rendiconto_aggiungi_giornate.sql"]) {
    await db.exec(leggi(f));
    await db.exec(leggi(f)); // rilanciabile
  }
}, 60_000);
afterAll(() => db.close());

beforeEach(async () => {
  await db.exec(`reset role; alter table ritenute_garanzia disable trigger guardia;
    truncate ctx, companies, profiles, orders, appalto_sal, signature_requests, appalto_rendiconto_righe, ritenute_garanzia, appalto_sal_riaperture cascade;
    alter table ritenute_garanzia enable trigger guardia;
    insert into ctx values (true, true);
    insert into companies values ('${C}');
    insert into profiles values ('${U}', 'Ada', 'Prova', null), ('${K}', null, null, 'Committente');
    insert into appalto_sal(id, company_id, committente_id, numero, stato, totale, netto, inviato_at)
      values ('${S}', '${C}', '${K}', 1, 'inviato', 100, 100, now());
    insert into appalto_rendiconto_righe(sal_id, stato) values ('${S}', 'in_sal'), ('${S}', 'in_sal');`);
});

const comeUtente = async (sql: string) => {
  await db.exec("set role authenticated");
  try { return await db.query<Record<string, unknown>>(sql); } finally { await db.exec("reset role"); }
};
const riporta = (motivo = "manca una giornata") => comeUtente(`select public.appalto_sal_riporta_in_bozza('${S}', '${motivo}')`);
const sal = async () => (await db.query<{ stato: string; inviato_at: string | null }>("select stato, inviato_at from appalto_sal")).rows[0];

describe("Riporta in bozza", () => {
  it("torna in bozza con le sue righe, e resta scritto chi, quando e perché", async () => {
    await riporta();
    expect(await sal()).toEqual({ stato: "bozza", inviato_at: null });
    expect((await db.query("select 1 from appalto_rendiconto_righe where sal_id is not null and stato = 'in_sal'")).rows).toHaveLength(2);
    expect((await comeUtente("select numero, motivo, riaperto_da_nome, mandato_il is not null as mandato from public.appalto_sal_riaperture")).rows)
      .toEqual([{ numero: 1, motivo: "manca una giornata", riaperto_da_nome: "Ada Prova", mandato: true }]);
  });

  it("poi si annulla: le righe tornano libere e la traccia resta all'amministratore", async () => {
    await riporta();
    await comeUtente(`delete from public.appalto_sal where id = '${S}'`);
    expect((await db.query("select distinct stato, sal_id from appalto_rendiconto_righe")).rows).toEqual([{ stato: "confermata", sal_id: null }]);
    expect((await comeUtente("select numero, appalto_sal_id from public.appalto_sal_riaperture")).rows).toEqual([{ numero: 1, appalto_sal_id: null }]);
    await db.exec("update ctx set admin = false");
    expect((await comeUtente("select 1 from public.appalto_sal_riaperture")).rows).toEqual([]);
  });

  it("si può rimandare: prende una data di invio nuova", async () => {
    await riporta();
    await comeUtente(`update public.appalto_sal set stato = 'inviato' where id = '${S}'`);
    expect((await sal()).inviato_at).not.toBeNull();
  });

  it("senza motivo, senza passare dalla funzione o senza permesso non si torna indietro", async () => {
    await expect(riporta("  ")).rejects.toThrow(/motivo/);
    await expect(comeUtente(`update public.appalto_sal set stato = 'bozza' where id = '${S}'`)).rejects.toThrow(/motivo/);
    await db.exec("update ctx set modifica = false");
    await expect(riporta()).rejects.toThrow(/permesso/);
    expect((await sal()).stato).toBe("inviato");
  });

  it("il permesso dato a un rendiconto non vale per un altro nella stessa transazione", async () => {
    await db.exec(`insert into appalto_sal(id, company_id, committente_id, numero, stato, totale, netto) values ('${K}', '${C}', '${K}', 2, 'inviato', 1, 1)`);
    await expect(db.exec(`begin; set local role authenticated;
      select public.appalto_sal_riporta_in_bozza('${S}', 'prova');
      update public.appalto_sal set stato = 'bozza' where id = '${K}'; commit;`)).rejects.toThrow(/motivo/);
    await db.exec("rollback; reset role");
  });

  it("accettato, in firma o con una fattura collegata resta com'è", async () => {
    await db.exec(`insert into signature_requests(appalto_sal_id, status) values ('${S}', 'pending')`);
    await expect(riporta()).rejects.toThrow(/in firma/);
    await db.exec("update signature_requests set status = 'cancelled'");
    await db.exec(`update appalto_sal set documento_fiscale_id = '${K}'`);
    await expect(riporta()).rejects.toThrow(/fattura collegata/);
    await db.exec("update appalto_sal set documento_fiscale_id = null, stato = 'approvato', accettato_da_nome = 'Tizio', accettato_il = '2026-12-22', accettato_come = 'voce'");
    await expect(riporta()).rejects.toThrow(/non ancora accettato/);
  });

  it("la ritenuta si annulla col motivo e si sgancia, anche se il rendiconto è di più commesse", async () => {
    const metti = (stato: string) => db.exec(`insert into ritenute_garanzia(company_id, appalto_sal_id, direzione, stato, importo, note) values ('${C}', '${S}', 'attiva', '${stato}', 5, 'Ritenuta n. 1')`);
    await metti("trattenuta");
    await db.exec("update ctx set admin = false");
    await expect(riporta()).rejects.toThrow(/solo un amministratore/);
    await db.exec("update ctx set admin = true");
    await riporta();
    expect((await db.query("select stato, appalto_sal_id, note from ritenute_garanzia")).rows).toEqual([
      { stato: "annullata", appalto_sal_id: null, note: "Ritenuta n. 1 · Annullata: rendiconto riportato in bozza (manca una giornata)" }]);
  });

  it("con la ritenuta già svincolata non si torna indietro", async () => {
    await db.exec(`insert into ritenute_garanzia(company_id, appalto_sal_id, direzione, stato, importo) values ('${C}', '${S}', 'attiva', 'svincolata', 5)`);
    await expect(riporta()).rejects.toThrow(/già chiusa/);
  });
});

describe("Annulla accettazione", () => {
  const annulla = (motivo = "segnato per sbaglio") => comeUtente(`select public.appalto_sal_annulla_accettazione('${S}', '${motivo}')`);
  const accetta = (come: string) => comeUtente(`update public.appalto_sal set stato = 'approvato', accettato_da_nome = 'Tizio', accettato_il = '2026-12-22', accettato_come = '${come}' where id = '${S}'`);

  it("torna mandato, si può riportare in bozza, e chi aveva accettato resta scritto", async () => {
    await accetta("voce");
    await annulla();
    expect((await db.query("select stato, accettato_da_nome, approvato_at from appalto_sal")).rows).toEqual([{ stato: "inviato", accettato_da_nome: null, approvato_at: null }]);
    await riporta();
    expect((await db.query("select evento, accettazione->>'da' as da from appalto_sal_riaperture order by evento")).rows)
      .toEqual([{ evento: "accettazione", da: "Tizio" }, { evento: "bozza", da: null }]);
  });

  it("firmato dal committente, con una fattura, senza motivo o senza la funzione: resta accettato", async () => {
    await accetta("firma_elettronica");
    await expect(annulla()).rejects.toThrow(/ha firmato/);
    await db.exec("update appalto_sal set accettato_nota = null");
    await db.exec(`alter table appalto_sal disable trigger trg_appalto_sal_stato; update appalto_sal set accettato_come = 'voce', documento_fiscale_id = '${K}'; alter table appalto_sal enable trigger trg_appalto_sal_stato`);
    await expect(annulla()).rejects.toThrow(/fattura collegata/);
    await db.exec("update appalto_sal set documento_fiscale_id = null");
    await expect(annulla(" ")).rejects.toThrow(/motivo/);
    await expect(comeUtente(`update public.appalto_sal set stato = 'inviato' where id = '${S}'`)).rejects.toThrow(/non torna indietro/);
    expect((await sal()).stato).toBe("approvato");
  });

  it("fatturando, il link di firma rimasto aperto si chiude", async () => {
    await db.exec(`insert into signature_requests(appalto_sal_id, status) values ('${S}', 'pending')`);
    await comeUtente(`update public.appalto_sal set stato = 'fatturato' where id = '${S}'`);
    expect((await db.query("select status from signature_requests")).rows).toEqual([{ status: "cancelled" }]);
  });
});

describe("Aggiungi giornate", () => {
  const O = "11111111-1111-4111-8111-111111111111", ALTRA = "22222222-2222-4222-8222-222222222222", CONTRATTO = "33333333-3333-4333-8333-333333333333";
  const aggiungi = (giorni: string[], righe: number, importo: number) =>
    comeUtente(`select public.appalto_sal_aggiungi_giornate('${S}', array[${giorni.map((g) => `'${g}'`).join(",")}]::date[], ${righe}, ${importo})`);
  beforeEach(() => db.exec(`
    delete from appalto_rendiconto_righe;
    insert into orders values ('${O}', '${C}', '${K}', 'C-1', null, null), ('${ALTRA}', '${C}', '${K}', 'C-2', '${CONTRATTO}', null);
    alter table appalto_sal disable trigger user;
    update appalto_sal set stato = 'bozza', order_id = '${O}', periodo_dal = '2026-12-01', periodo_al = '2026-12-15', ritenuta_pct = 5, ritenuta = 5, netto = 95, righe_contate = 1;
    alter table appalto_sal enable trigger user;
    insert into appalto_rendiconto_righe(sal_id, stato, order_id, company_id, data, importo, prezzo_unitario) values
      ('${S}', 'in_sal', '${O}', '${C}', '2026-12-10', 100, 10),
      (null, 'confermata', '${O}', '${C}', '2026-12-17', 60, 10), (null, 'confermata', '${O}', '${C}', '2026-12-17', 40, 10),
      (null, 'bozza', '${O}', '${C}', '2026-12-17', 7, 10), (null, 'confermata', '${O}', '${C}', '2026-12-18', 0, null),
      (null, 'confermata', '${ALTRA}', '${C}', '2026-12-17', 999, 10);`));

  it("elenca solo le giornate libere di quel cantiere", async () => {
    expect((await comeUtente(`select giorno::text, righe, importo::float, senza_prezzo, bozze, codici from public.appalto_sal_giornate_aggiungibili('${S}', '2026-12-01', '2026-12-31')`)).rows).toEqual([
      { giorno: "2026-12-17", righe: 2, importo: 100, senza_prezzo: 0, bozze: 1, codici: ["C-1"] },
      { giorno: "2026-12-18", righe: 1, importo: 0, senza_prezzo: 1, bozze: 0, codici: ["C-1"] }]);
  });

  it("la giornata entra: stesso numero, totale, ritenuta e periodo giusti", async () => {
    await aggiungi(["2026-12-17"], 2, 100);
    expect((await db.query("select numero, stato, totale::float, ritenuta::float, netto::float, righe_contate, periodo_dal::text, periodo_al::text from appalto_sal")).rows).toEqual([
      { numero: 1, stato: "bozza", totale: 200, ritenuta: 10, netto: 190, righe_contate: 3, periodo_dal: "2026-12-01", periodo_al: "2026-12-17" }]);
    expect((await db.query("select importo::float from appalto_rendiconto_righe where sal_id is null order by importo")).rows).toEqual([{ importo: 0 }, { importo: 7 }, { importo: 999 }]);
  });

  it("un cumulativo prende solo le commesse del suo contratto", async () => {
    await db.exec(`update appalto_sal set order_id = null, contratto_id = '${CONTRATTO}'`);
    await expect(aggiungi(["2026-12-17"], 2, 100)).rejects.toThrow(/sono cambiate/);
    await aggiungi(["2026-12-17"], 1, 999);
    expect((await db.query("select count(*)::int as n from appalto_rendiconto_righe where sal_id is not null and importo = 60")).rows).toEqual([{ n: 0 }]);
  });

  it("non entra niente se i dati sono cambiati, manca un prezzo, manca il permesso o non è in bozza", async () => {
    await expect(aggiungi(["2026-12-17"], 2, 99)).rejects.toThrow(/sono cambiate/);
    await expect(aggiungi(["2026-12-18"], 1, 0)).rejects.toThrow(/Completa i prezzi/);
    await db.exec("update ctx set modifica = false");
    await expect(aggiungi(["2026-12-17"], 2, 100)).rejects.toThrow(/permesso/);
    await db.exec("update ctx set modifica = true; update appalto_sal set stato = 'inviato'");
    await expect(aggiungi(["2026-12-17"], 2, 100)).rejects.toThrow(/solo a un rendiconto in bozza/);
    expect((await db.query("select totale::float from appalto_sal")).rows).toEqual([{ totale: 100 }]);
  });
});
