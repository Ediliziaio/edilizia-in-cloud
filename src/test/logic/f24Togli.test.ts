// @vitest-environment node
// «Togli questo F24» (paghe_togli_f24) su uno schema minimo: chi può, quando si ferma e che cosa resta. Importi inventati.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

vi.setConfig({ testTimeout: 30_000, hookTimeout: 60_000 });

const txt = (nome: string) => readFileSync(`supabase/migrations/${nome}.sql`, "utf8");
const migrazione = txt("20300116156100_paghe_f24_togli");
// Il punto della registrazione che questa migrazione sostituisce, preso da chi l'ha scritto.
const corretto = txt("20300116155100_paghe_f24_corretto");
const inizio = corretto.indexOf("  update public.scadenze s set status = 'annullata',");
const fine = "and s.status = 'da_pagare';\n";
const annullo = corretto.slice(inizio, corretto.indexOf(fine, inizio) + fine.length);
const tributi = txt("20300116154100_paghe_f24_altri_tributi").match(/create or replace function private\.paghe_tributo_del_personale\([\s\S]*?\n\$f\$;/)![0];

const id = (n: number) => `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [AZIENDA, ALTRA, TITOLARE, UFFICIO, F24, VECCHIO, SCADENZA, VERSAMENTO, SCRITTURA] = [1, 2, 3, 4, 5, 6, 7, 8, 9].map(id);
const MESE = `md5('cedolini:${AZIENDA}:2026:9')::uuid`;

let db: PGlite;
const riga = async <T>(sql: string) => (await db.query<T>(sql)).rows[0];
/** Ogni prova lavora in una transazione annullata: la successiva riparte dagli stessi dati. */
async function prova(chi: string, fatti: () => Promise<void>) {
  await db.exec(`begin; set local prova.utente = '${chi}'`);
  try { await fatti(); } finally { await db.exec("rollback; reset role"); }
}
const togli = async (conferma: boolean, azienda = AZIENDA) =>
  (await riga<{ r: Record<string, unknown> }>(`select public.paghe_togli_f24('${azienda}', '${VERSAMENTO}', ${conferma}) r`)).r;
/** Il rifiuto non deve lasciare niente a metà, e la transazione di prova deve poter proseguire. */
async function rifiutato(azienda = AZIENDA) {
  await db.exec("savepoint prima");
  try { await togli(true, azienda); } catch (e) {
    await db.exec("rollback to savepoint prima");
    return { codice: (e as { code: string }).code, motivo: (e as Error).message };
  }
  return null;
}
const comEra = () => riga<Record<string, unknown>>(`select (select status from scadenze where id = '${SCADENZA}') scadenza,
  (select count(*)::int from f24_versamenti) versamenti, (select count(*)::int from f24_versamenti_righe) righe,
  (select contributi_datore::int from hr_cedolini) contributi, (select count(*)::int from private.paghe_accessi) accessi`);
const INTATTO = { scadenza: "da_pagare", versamenti: 1, righe: 2, contributi: 300, accessi: 0 };

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role authenticated; create role anon; create schema auth; create schema private;
    grant usage on schema private, auth to authenticated;
    create type app_role as enum ('super_admin');
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('prova.utente', true), '')::uuid$$;
    create function has_role(uuid, app_role) returns boolean language sql as $$select false$$;
    create function e_amministratore_di(uuid) returns boolean language sql as $$select $1 = '${AZIENDA}' and auth.uid() = '${TITOLARE}'$$;
    create table profiles(id uuid, first_name text, last_name text, email text);
    create table scadenze(id uuid primary key, company_id uuid, status text, description text, amount numeric, due_date date, notes text);
    create table hr_paghe_documenti(id uuid primary key, company_id uuid, tipo text default 'f24', dati jsonb, sostituito_da uuid);
    create table f24_versamenti(id uuid primary key, company_id uuid, documento_id uuid, scadenza_id uuid, anno int, mese int, saldo numeric);
    create table f24_versamenti_righe(versamento_id uuid references f24_versamenti on delete cascade, sezione text, codice text, causale text, mese int, anno int);
    create table contabilita_scritture(id uuid primary key, company_id uuid, origine text, origine_id uuid, storno_di uuid, causale text, data_registrazione date, esercizio int, numero serial);
    create table paghe_prospetti(company_id uuid, origine_id uuid, versamento_id uuid);
    create table private.paghe_revisioni(azienda uuid, scrittura uuid, dati jsonb);
    create table private.paghe_accessi(azienda uuid, periodo date, autore uuid, azione text);
    create table hr_cedolini(company_id uuid, anno int, mese int, generation_method text, stato text, lordo numeric, contributi_dipendente numeric, contributi_datore numeric);
    create function private.stipendio_contributi_datore_ripartisci(uuid, int, int) returns int language sql as $$
      select count(*)::int from public.f24_versamenti_righe r join public.f24_versamenti v on v.id = r.versamento_id
       where v.company_id = $1 and v.anno = $2 and v.mese = $3 and r.causale = 'DM10'$$;
    ${tributi}
    create function paghe_registra_f24_corpo(p_company uuid, p_file_path text, p_f24 jsonb) returns jsonb language plpgsql as $f$
    declare v_prima uuid[] := array(select x::uuid from jsonb_array_elements_text(p_f24->'sostituisce') x);
    begin
${annullo}      return jsonb_build_object('sostituiti', cardinality(v_prima));
    end $f$;
    insert into profiles values ('${TITOLARE}', 'Persona', 'Prova', 'prova@esempio.test');
    insert into scadenze values ('${SCADENZA}', '${AZIENDA}', 'da_pagare', 'F24 settembre 2026', 520, '2026-10-16', null);
    insert into hr_paghe_documenti values ('${F24}', '${AZIENDA}', 'f24', '{"f24":{"saldoFinale":520},"f24_versamento_id":"${VERSAMENTO}"}', null),
      ('${VECCHIO}', '${AZIENDA}', 'f24', '{"f24":{"saldoFinale":500}}', '${F24}');
    insert into f24_versamenti values ('${VERSAMENTO}', '${AZIENDA}', '${F24}', '${SCADENZA}', 2026, 9, 520);
    insert into f24_versamenti_righe values ('${VERSAMENTO}', 'inps', '5100', 'DM10', 9, 2026), ('${VERSAMENTO}', 'erario', '1001', null, 9, 2026);
    insert into hr_cedolini values ('${AZIENDA}', 2026, 9, 'imported', 'emesso', 1000, 90, 300);
    begin; ${migrazione} commit;`);
});
afterAll(() => db.close());

it("si può applicare due volte: la seconda non cambia niente, e correggere un F24 annulla la scadenza come prima", async () => {
  const corpo = () => riga<{ s: string }>("select prosrc s from pg_proc where proname = 'paghe_registra_f24_corpo'");
  const prima = (await corpo()).s;
  await db.exec(`begin; ${migrazione} commit;`);
  expect((await corpo()).s).toBe(prima);
  expect(prima).toContain("private.paghe_f24_annulla_scadenze(p_company, v_prima");
  expect(prima).not.toContain("update public.scadenze");
  await prova(TITOLARE, async () => {
    await db.query(`select paghe_registra_f24_corpo('${AZIENDA}', 'x', '{"sostituisce":["${VERSAMENTO}"]}')`);
    expect(await riga(`select status, notes ~ '^Annullata: al suo posto c''è l''F24 caricato il \\d\\d/\\d\\d/\\d{4}\\.$' nota from scadenze`)).toEqual({ status: "annullata", nota: true });
  });
});

it("senza conferma risponde che cosa succede e non tocca niente", async () => {
  await prova(TITOLARE, async () => {
    expect(await togli(false)).toEqual({
      tolto: false, anno: 2026, mese: 9, saldo: 520, prima_nota: null, aveva_sostituito: 1,
      scadenza: { descrizione: "F24 settembre 2026", importo: 520, scade: "2026-10-16", pagata: false },
    });
    expect(await comEra()).toEqual(INTATTO);
  });
});

it("da pagare: annulla la scadenza, toglie il versamento e lascia il PDF con chi l'ha tolto", async () => {
  await prova(TITOLARE, async () => {
    expect(await togli(true)).toMatchObject({ tolto: true, scadenza_annullata: true });
    expect(await comEra()).toEqual({ scadenza: "annullata", versamenti: 0, righe: 0, contributi: null, accessi: 1 });
    expect(await riga(`select notes ~ '^Annullata: F24 tolto da Persona Prova il \\d\\d/\\d\\d/\\d{4}\\.$' nota from scadenze`)).toEqual({ nota: true });
    const { dati } = await riga<{ dati: Record<string, unknown> }>(`select dati from hr_paghe_documenti where id = '${F24}'`);
    expect(dati).toMatchObject({ f24: { saldoFinale: 520 }, f24_tolto: { da: TITOLARE, nome: "Persona Prova" } });
    expect(dati).not.toHaveProperty("f24_versamento_id");
    // Il PDF di quello che aveva sostituito torna a vedersi; il versamento no.
    expect(await riga(`select sostituito_da from hr_paghe_documenti where id = '${VECCHIO}'`)).toEqual({ sostituito_da: null });
    expect(await riga("select azienda, periodo::text, autore, azione from private.paghe_accessi")).toEqual({ azienda: AZIENDA, periodo: "2026-09-01", autore: TITOLARE, azione: "F24 tolto" });
    expect((await rifiutato())?.motivo).toBe("Questo F24 non c'è più: ricarica la pagina");
  });
});

it.each(["pagata", "parziale"])("con la scadenza %s si ferma e dice di togliere prima il pagamento", async (status) => {
  await prova(TITOLARE, async () => {
    await db.exec(`update scadenze set status = '${status}'`);
    expect(await togli(false)).toMatchObject({ scadenza: { pagata: true } });
    expect(await rifiutato()).toEqual({ codice: "P0001", motivo: "Questo F24 risulta pagato: togli prima il pagamento dallo Scadenzario" });
    expect(await comEra()).toEqual({ ...INTATTO, scadenza: status });
  });
});

it.each([
  ["dal prospetto delle paghe", `insert into paghe_prospetti values ('${AZIENDA}', ${MESE}, '${VERSAMENTO}')`],
  ["dal mese confermato", `insert into private.paghe_revisioni values ('${AZIENDA}', '${SCRITTURA}', '{"f24":"${VERSAMENTO}"}')`],
  ["dal mese confermato con un F24 poi corretto", `insert into private.paghe_revisioni values ('${AZIENDA}', '${SCRITTURA}', '{"f24":"${id(99)}"}')`],
])("mese già registrato %s: si ferma, e dopo lo storno si toglie", async (_da, legame) => {
  await prova(TITOLARE, async () => {
    await db.exec(`insert into contabilita_scritture values ('${SCRITTURA}', '${AZIENDA}', 'cedolini', ${MESE}, null, 'Prima nota paghe', '2026-09-30', 2026); ${legame}`);
    expect(await togli(false)).toMatchObject({ prima_nota: { causale: "Prima nota paghe", data: "2026-09-30", esercizio: 2026 } });
    expect(await rifiutato()).toEqual({ codice: "P0001", motivo: "La prima nota delle paghe di 09/2026 è registrata con questo F24: storna prima quella scrittura dalla Contabilità" });
    expect(await comEra()).toEqual(INTATTO);
    await db.exec(`insert into contabilita_scritture(id, company_id, origine, storno_di) values ('${id(10)}', '${AZIENDA}', 'storno', '${SCRITTURA}')`);
    expect(await togli(true)).toMatchObject({ tolto: true });
    // Il prospetto della registrazione stornata non resta a bloccare quella nuova.
    expect(await riga("select count(*)::int n from paghe_prospetti")).toEqual({ n: 0 });
  });
});

it("una prima nota registrata senza questo F24 non lo ferma", async () => {
  await prova(TITOLARE, async () => {
    await db.exec(`insert into contabilita_scritture values ('${SCRITTURA}', '${AZIENDA}', 'cedolini', ${MESE}, null, 'Cedolini del mese', '2026-09-30', 2026)`);
    expect(await togli(true)).toMatchObject({ tolto: true });
  });
});

it("lo toglie solo chi lo può caricare, nella sua azienda", async () => {
  const NO = { codice: "P0001", motivo: "Solo il titolare può togliere un F24" };
  await prova(UFFICIO, async () => { expect(await rifiutato()).toEqual(NO); });
  await prova("", async () => { expect(await rifiutato()).toEqual(NO); });
  await prova(TITOLARE, async () => {
    expect(await rifiutato(ALTRA)).toEqual(NO);
    // L'F24 di un'altra azienda, chiesto dal titolare per la propria: per lui non esiste.
    await db.exec(`update f24_versamenti set company_id = '${ALTRA}'`);
    expect((await rifiutato())?.motivo).toBe("Questo F24 non c'è più: ricarica la pagina");
  });
  const puo = (ruolo: string, funzione: string) => riga(`select has_function_privilege('${ruolo}', '${funzione}', 'execute') si`);
  const pubblica = "public.paghe_togli_f24(uuid, uuid, boolean)", interna = "private.paghe_f24_annulla_scadenze(uuid, uuid[], text)";
  expect([await puo("authenticated", pubblica), await puo("anon", pubblica), await puo("authenticated", interna), await puo("anon", interna)])
    .toEqual([{ si: true }, { si: false }, { si: false }, { si: false }]);
});
