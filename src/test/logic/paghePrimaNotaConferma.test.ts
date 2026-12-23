// @vitest-environment node
// La conferma della prima nota dal prospetto del consulente, con le funzioni vere su uno schema minimo: quote dei contributi
// al centesimo, mese stornato, F24 corretto con uno senza INPS. Importi inventati.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";

vi.setConfig({ testTimeout: 30_000, hookTimeout: 60_000 });

const migrazione = (nome: string) => readFileSync(`supabase/migrations/${nome}.sql`, "utf8");
function pezzo(testo: string, da: string, a: string) {
  const i = testo.indexOf(da), f = testo.indexOf(a, i);
  if (i < 0 || f < 0) throw new Error(`Non trovo «${da}»`);
  return testo.slice(i, f + a.length);
}
const nuova = migrazione("20300118093000_paghe_conferma_prima_nota");
const contributi = migrazione("20290901160000_contributi_datore_da_f24");
// Il ramo dei cedolini del generatore vero: qui intorno c'è solo il salvataggio.
const generatore = readFileSync("src/test/fixtures/bancaQuote/commercial_raw_rpc_1159044.sql", "utf8")
  .split("ELSIF e.tipo = 'cedolini' THEN")[1].split("-- Il mese si registra una volta")[0];

const id = (n: number) => `20000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [AZIENDA, ALTRA, TITOLARE, UFFICIO] = [1, 2, 3, 4].map(id);
const MESE = `md5('cedolini:${AZIENDA}:2026:9')::uuid`;
const FUNZIONI = ["private.stipendio_contributi_datore_ripartisci(uuid,integer,integer)", "private.stipendio_contributi_datore_riallinea(uuid,integer,integer)",
  "public.paghe_registra_f24(uuid,text,jsonb)", "public.paghe_togli_f24(uuid,uuid,boolean)", "public.paghe_conferma_stprim(uuid,uuid,text,jsonb,boolean)"];

let db: PGlite;
const righe = async <T>(sql: string, valori: unknown[] = []) => (await db.query<T>(sql, valori)).rows;
const entra = (chi: string) => db.exec(`set prova.utente = '${chi}'`);
/** Lo storno e la conferma si riconoscono dall'ora: fra un passo e l'altro ne passa un po'. */
const poi = () => new Promise((fatto) => setTimeout(fatto, 5));

type Busta = { lordo: number; dip: number; irpef: number };
const uguali = (n: number): Busta[] => Array.from({ length: n }, () => ({ lordo: 1000, dip: 91.9, irpef: 50 }));
const totale = (b: Busta[], campo: keyof Busta) => Math.round(b.reduce((s, x) => s + x[campo] * 100, 0));

async function buste(elenco: Busta[]) {
  for (const [i, b] of elenco.entries())
    await db.query(`insert into hr_cedolini(company_id, employee_id, anno, mese, lordo, contributi_dipendente, ritenute_irpef, netto) values ('${AZIENDA}', $1, 2026, 9, $2, $3, $4, $5)`,
      [id(100 + i), b.lordo, b.dip, b.irpef, Math.round((b.lordo - b.dip - b.irpef) * 100) / 100]);
}
/** Carica l'F24 del mese: `datore` sono i contributi dell'azienda, che col DM10 si versano insieme a quelli dei dipendenti. */
async function f24(b: Busta[], datore: number | null, sostituisce: string[] = []) {
  const voci = [{ sezione: "erario", codice: "1001", anno: 2026, mese: 9, debito: totale(b, "irpef") / 100, credito: 0 },
    ...(datore === null ? [] : [{ sezione: "inps", codice: "5100", causale: "DM10", anno: 2026, mese: 9, debito: (totale(b, "dip") + datore) / 100, credito: 0 }])];
  const [{ r }] = await righe<{ r: { versamento_id: string } }>(`select paghe_registra_f24('${AZIENDA}', 'f24.pdf', $1) r`, [{ sostituisce, righe: voci }]);
  return r.versamento_id;
}
const quote = async () => (await righe<{ q: string | null }>("select contributi_datore::text q from hr_cedolini order by employee_id")).map((r) => r.q);
const somma = async () => (await righe<{ s: string }>("select sum(contributi_datore)::text s from hr_cedolini"))[0].s;

/** Il prospetto del consulente, in centesimi. */
function prospetto(b: Busta[], datore: number, ratei = 5000) {
  const lordo = totale(b, "lordo"), dip = totale(b, "dip"), irpef = totale(b, "irpef");
  return { anno: 2026, mese: 9, attesi: { DM10: dip + datore, "1001": irpef }, netto: lordo - dip - irpef, ratei, inail: 4200,
    cassa: 0, cassaDipendenti: 0, cassaAzienda: 0, accantonamento: 0,
    contabilita: { stipendi: lordo, compensi: 0, competenze: 0, anticipi: 0, inps: dip, quotaCxx: 0, quotaInail: 0, trattenute: 0, erogazioni: 0 } };
}
type Esito = { risposta?: unknown; codice?: string; motivo?: string; dettaglio?: string };
async function chiama(versamento: string, dati: unknown, conferma: boolean, azienda = AZIENDA): Promise<Esito> {
  await poi();
  try {
    return { risposta: (await righe<{ r: unknown }>("select paghe_conferma_stprim($1, $2, repeat('a', 64), $3, $4) r", [azienda, versamento, dati, conferma]))[0].r };
  } catch (e) {
    const x = e as Error & { code: string; detail?: string };
    return { codice: x.code, motivo: x.message, dettaglio: x.detail };
  }
}
const REGISTRATA = { risposta: { id: expect.any(String) } };
const scritture = async () => (await righe<{ ratei: string }>(`select r.avere::text ratei from contabilita_scritture s join contabilita_righe r on r.scrittura_id = s.id join contabilita_conti c on c.id = r.conto_id and c.codice = '12.01'
  where s.origine = 'cedolini' and not exists (select from contabilita_scritture t where t.storno_di = s.id)`)).map((r) => r.ratei);
/** Lo storno dalla contabilità: la scrittura resta, col suo contrario, e il mese esce dal giornale. */
async function storna() {
  await poi();
  await db.exec(`insert into contabilita_scritture(company_id, origine, storno_di) select company_id, 'storno', id from contabilita_scritture s
      where origine = 'cedolini' and not exists (select from contabilita_scritture t where t.storno_di = s.id);
    insert into contabilita_escluse values ('${AZIENDA}', 'cedolini', ${MESE});`);
}
const riprendi = () => db.exec("delete from contabilita_escluse");
const aggiornamentoAutomatico = () => db.exec(`select contabilita_genera_da_documenti('${AZIENDA}', 2026, ${MESE})`);

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role authenticated; create role anon; create role service_role; create schema auth; create schema private;
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('prova.utente', true), '')::uuid$$;
    create function auth.role() returns text language sql as $$select 'authenticated'$$;
    create function utente_bloccato() returns boolean language sql as $$select false$$;
    create function e_amministratore_di(uuid) returns boolean language sql stable as $$select $1 = '${AZIENDA}' and auth.uid() = '${TITOLARE}'$$;
    create function contabilita_puo_scrivere(uuid) returns boolean language sql stable as $$select $1 = '${AZIENDA}' and auth.uid() = '${TITOLARE}'$$;
    create function contabilita_data_utile(uuid, date) returns date language sql as $$select $2$$;
    create table companies(id uuid primary key); insert into companies values ('${AZIENDA}'), ('${ALTRA}');
    create table scadenze(id uuid primary key);
    create table f24_versamenti(id uuid primary key default gen_random_uuid(), company_id uuid, anno int, mese int, quadra_letto boolean default true, saldo numeric);
    create table f24_versamenti_righe(company_id uuid, versamento_id uuid references f24_versamenti on delete cascade, anno int, mese int, sezione text, codice text, causale text, debito numeric, credito numeric);
    create table hr_paghe_documenti(id uuid primary key default gen_random_uuid(), company_id uuid, cedolino_id uuid, tipo text, sostituito_da uuid, dati jsonb, created_at timestamptz default now());
    create table hr_cedolini(id uuid primary key default gen_random_uuid(), company_id uuid, employee_id uuid, anno int, mese int, mensilita text default 'ordinaria', stato text default 'emesso',
      generation_method text default 'imported', documento_id uuid, lordo numeric, ritenute_irpef numeric, contributi_dipendente numeric, contributi_datore numeric, netto numeric);
    create table contabilita_conti(id uuid default gen_random_uuid(), company_id uuid default '${AZIENDA}', codice_standard text, codice text, movimentabile boolean default true, attivo boolean default true);
    insert into contabilita_conti(codice) select unnest(array['05.20','30.10','30.11','30.12','30.03','30.40','13.12','13.20','13.30','13.31','12.01']);
    create table contabilita_scritture(id uuid default gen_random_uuid(), company_id uuid, origine text, origine_id uuid, storno_di uuid, a_mano boolean default false, data_registrazione date, created_at timestamptz default now());
    create table contabilita_righe(scrittura_id uuid, conto_id uuid, dare numeric, avere numeric);
    create table contabilita_escluse(company_id uuid, origine text, origine_id uuid);
    create table contabilita_revisioni(company_id uuid, operazione text, prima jsonb, created_at timestamptz default now());
    ${migrazione("20290210130000_contabilita_genera_corretta").split("CREATE OR REPLACE FUNCTION public.contabilita_riga(").slice(1).map((s) => `CREATE OR REPLACE FUNCTION public.contabilita_riga(${s.split("REVOKE")[0]}`)[0]}
    create function contabilita_genera_da_documenti(p_company uuid, p_anno int, p_solo uuid) returns jsonb language plpgsql set search_path = public as $$
    declare v_cedolini boolean; k jsonb; e record; r record; dif numeric; v_righe jsonb; sid uuid;
    begin
      if exists (select from contabilita_escluse where origine_id = p_solo) then return '{"errori":[]}'; end if;
      if current_setting('prova.esercizio', true) = 'chiuso' then raise exception 'L''esercizio 2026 è chiuso'; end if;
      select jsonb_object_agg(codice, id) into k from contabilita_conti;
      select p_solo id, make_date(p_anno, 9, 30) data into e;
      ${generatore}
      -- Il mese si registra una volta
      select id into sid from contabilita_scritture s where origine_id = p_solo and not exists (select from contabilita_scritture t where t.storno_di = s.id);
      if sid is null then insert into contabilita_scritture(company_id, origine, origine_id, data_registrazione) values (p_company, 'cedolini', p_solo, e.data) returning id into sid; end if;
      delete from contabilita_righe where scrittura_id = sid;
      insert into contabilita_righe select sid, (j->>'conto_id')::uuid, coalesce((j->>'dare')::numeric, 0), coalesce((j->>'avere')::numeric, 0) from jsonb_array_elements(v_righe) j;
      return '{"errori":[]}';
    exception when others then return jsonb_build_object('errori', jsonb_build_array('cedolini ' || p_solo || ' del 2026-09-30: ' || sqlerrm));
    end $$;
    create function paghe_registra_f24_corpo(p_company uuid, p_file_path text, p_f24 jsonb) returns jsonb language plpgsql as $$
    declare v uuid := gen_random_uuid();
    begin
      delete from f24_versamenti where id in (select x::uuid from jsonb_array_elements_text(p_f24->'sostituisce') x);
      insert into f24_versamenti(id, company_id, anno, mese, saldo) values (v, p_company, 2026, 9, (select sum(debito - credito) from jsonb_to_recordset(p_f24->'righe') as r(debito numeric, credito numeric)));
      insert into f24_versamenti_righe select p_company, v, r.* from jsonb_to_recordset(p_f24->'righe') as r(anno int, mese int, sezione text, codice text, causale text, debito numeric, credito numeric);
      return jsonb_build_object('versamento_id', v);
    end $$;
    ${pezzo(contributi, "create or replace function private.stipendio_contributi_datore_ripartisci(", "end $$;")}
    ${pezzo(contributi, "create or replace function public.paghe_registra_f24(", "end $$;")}
    ${pezzo(migrazione("20300116156100_paghe_f24_togli"), "create or replace function public.paghe_togli_f24(", "end $function$;")}
    ${migrazione("20291214174000_stprim_paghe")}
    begin; ${nuova} commit;`);
});
afterAll(() => db.close());
beforeEach(async () => {
  await db.exec("truncate hr_cedolini, f24_versamenti, f24_versamenti_righe, paghe_prospetti, contabilita_scritture, contabilita_righe, contabilita_escluse, contabilita_revisioni; set prova.esercizio = ''");
  await entra(TITOLARE);
});

it("si può applicare due volte, e togliere un F24 usa la stessa regola di quando si corregge", async () => {
  const testi = () => righe<{ d: string }>("select pg_get_functiondef(f::regprocedure) d from unnest($1::text[]) f", [FUNZIONI]);
  const prima = await testi();
  await db.exec(`begin; ${nuova} commit;`);
  expect(await testi()).toEqual(prima);
  expect(prima[3].d).toContain("perform private.stipendio_contributi_datore_riallinea(p_company, v.anno, v.mese);");
  expect(prima[3].d).not.toContain("stipendio_contributi_datore_ripartisci");
});

it.each([
  [1, ["100.00"]],
  [3, ["33.33", "33.33", "33.34"]],
  [7, ["14.28", "14.28", "14.28", "14.29", "14.29", "14.29", "14.29"]],
])("100,00 € su %i buste uguali: la somma è esatta, si ripete uguale e la conferma riesce subito", async (n, attese) => {
  const b = uguali(n);
  await buste(b);
  const v = await f24(b, 10000);
  const q = await quote();
  expect([...q].sort()).toEqual(attese);
  expect(await somma()).toBe("100.00");
  await db.exec(`select private.stipendio_contributi_datore_ripartisci('${AZIENDA}', 2026, 9)`);
  expect(await quote()).toEqual(q);
  expect(await chiama(v, prospetto(b, 10000), false)).toMatchObject({ risposta: expect.any(Array) });
  expect(await scritture()).toEqual([]);
  expect(await chiama(v, prospetto(b, 10000), true)).toEqual(REGISTRATA);
});

it("buste diverse, e una a zero: nessuna quota è negativa e la somma resta esatta", async () => {
  const b = [{ lordo: 1234.56, dip: 113.46, irpef: 80 }, { lordo: 987.65, dip: 90.76, irpef: 60 }, { lordo: 0, dip: 0, irpef: 0 }, { lordo: 1501.01, dip: 137.94, irpef: 110 }];
  await buste(b);
  const v = await f24(b, 33337);
  expect(await somma()).toBe("333.37");
  expect((await quote())[2]).toBe("0.00");
  expect((await quote()).every((q) => Number(q) >= 0)).toBe(true);
  expect(await chiama(v, prospetto(b, 33337), true)).toEqual(REGISTRATA);
});

it("il controllo resta alla cifra esatta: un centesimo in più nel prospetto o una quota a mano sbagliata si rifiutano", async () => {
  const b = uguali(3), p = prospetto(b, 10000);
  await buste(b);
  const v = await f24(b, 10000);
  expect((await chiama(v, { ...p, contabilita: { ...p.contabilita, inps: p.contabilita.inps + 1 } }, true)).motivo).toBe("Cedolini incompleti o incompatibili");
  await db.exec(`update hr_cedolini set contributi_datore = contributi_datore + 1 where employee_id = '${id(100)}'`);
  const aMano = await quote();
  expect((await chiama(v, p, true)).motivo).toBe("Cedolini incompleti o incompatibili");
  expect(await quote()).toEqual(aMano);
});

it("un mese caricato con l'arrotondamento di prima si sistema alla conferma; le quote a mano che tornano restano", async () => {
  const b = uguali(3), p = prospetto(b, 10000);
  await buste(b);
  const v = await f24(b, 10000);
  await db.exec("update hr_cedolini set contributi_datore = 33.33");
  expect(await chiama(v, p, false)).toMatchObject({ risposta: expect.any(Array) });
  expect(await somma()).toBe("100.00");
  await db.exec(`update hr_cedolini set contributi_datore = case employee_id when '${id(100)}' then 40 when '${id(101)}' then 35 else 25 end`);
  expect(await chiama(v, p, true)).toEqual(REGISTRATA);
  expect(await quote()).toEqual(["40", "35", "25"]);
});

it("mese stornato: dice il passo da fare e non lo riprende da solo; ripreso, si conferma anche un prospetto corretto", async () => {
  const b = uguali(3), p = prospetto(b, 10000), corretto = prospetto(b, 10000, 6000);
  await buste(b);
  const v = await f24(b, 10000);
  expect(await chiama(v, p, true)).toEqual(REGISTRATA);
  // Con la scrittura in piedi un prospetto diverso non entra: prima si storna.
  expect((await chiama(v, corretto, true)).motivo).toBe("Mese già registrato con dati diversi");
  await storna();
  const FUORI = { codice: "P0001", dettaglio: "mese_escluso",
    motivo: "La scrittura delle paghe di 09/2026 è stata stornata o eliminata, quindi il mese è fuori dal giornale. In Contabilità generale premi «Riprendi» accanto ai cedolini di quel mese, poi torna qui e conferma." };
  expect(await chiama(v, corretto, false)).toEqual(FUORI);
  expect(await chiama(v, corretto, true)).toEqual(FUORI);
  expect(await scritture()).toEqual([]);
  await riprendi();
  // Fra «Riprendi» e la conferma può passare l'aggiornamento automatico, che rimette il prospetto di prima.
  await aggiornamentoAutomatico();
  expect(await scritture()).toEqual(["50.00"]);
  expect(await chiama(v, corretto, true)).toEqual(REGISTRATA);
  expect(await scritture()).toEqual(["60.00"]);
  expect((await chiama(v, p, true)).motivo).toBe("Mese già registrato con dati diversi");
});

it("quando il giornale non prende la scrittura si legge il motivo, e un F24 che non c'è più lo dice", async () => {
  const b = uguali(1);
  await buste(b);
  const v = await f24(b, 10000);
  await db.exec("set prova.esercizio = 'chiuso'");
  expect((await chiama(v, prospetto(b, 10000), true)).motivo).toBe("La scrittura non è entrata nel giornale: L'esercizio 2026 è chiuso");
  expect(await righe("select 1 from paghe_prospetti")).toEqual([]);
  await db.exec("update f24_versamenti set quadra_letto = false");
  expect((await chiama(v, prospetto(b, 10000), true)).motivo).toMatch(/^Le righe lette di questo F24 non tornano/);
  expect((await chiama(id(99), prospetto(b, 10000), true)).motivo).toBe("Questo F24 non c'è più: ricarica la pagina");
});

it("un F24 corretto con uno senza INPS non lascia nelle buste i contributi del vecchio", async () => {
  const b = uguali(2);
  await buste(b);
  const primo = await f24(b, 10000);
  expect(await quote()).toEqual(["50.00", "50.00"]);
  const ritenute = await f24(b, null, [primo]);
  expect(await quote()).toEqual([null, null]);
  // Se nessun F24 ha mai portato i contributi, le quote scritte a mano restano anche quando un F24 si corregge.
  await db.exec("update hr_cedolini set contributi_datore = 77");
  await f24(b, null, [ritenute]);
  expect(await quote()).toEqual(["77", "77"]);
  // Con un altro F24 che li porta, invece, si rifanno con quello.
  const secondo = await f24(b, 10000);
  await f24(b, 20000);
  await f24(b, null, [secondo]);
  expect(await quote()).toEqual(["100.00", "100.00"]);
});

it("conferma solo chi amministra l'azienda e ne scrive la contabilità", async () => {
  const b = uguali(1), NO: Esito = { codice: "42501", motivo: "Accesso negato", dettaglio: undefined };
  await buste(b);
  const v = await f24(b, 10000);
  for (const chi of [UFFICIO, ""]) {
    await entra(chi);
    expect(await chiama(v, prospetto(b, 10000), false)).toEqual(NO);
  }
  await entra(TITOLARE);
  expect(await chiama(v, prospetto(b, 10000), false, ALTRA)).toEqual(NO);
  await db.exec(`update f24_versamenti set company_id = '${ALTRA}'`);
  expect((await chiama(v, prospetto(b, 10000), true)).motivo).toBe("Questo F24 non c'è più: ricarica la pagina");
  const puo = await righe("select f, ruolo from unnest($1::text[]) f, unnest(array['anon', 'authenticated']) ruolo where has_function_privilege(ruolo, f, 'execute')", [[FUNZIONI[1], FUNZIONI[4]]]);
  expect(puo).toEqual([{ f: FUNZIONI[4], ruolo: "authenticated" }]);
});
