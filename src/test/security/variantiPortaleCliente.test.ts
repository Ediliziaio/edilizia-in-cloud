/**
 * Che cosa riceve il cliente, nel portale, delle varianti della sua commessa (24/12/2026).
 *
 * La regola del cliente guardava solo che la commessa fosse sua: col portale attivo gli arrivavano anche le bozze e le
 * varianti annullate prima di mandarle, con le note interne. Qui c'è una variante per ogni caso e si guarda che cosa arriva
 * a lui e a chi lavora nell'azienda, con le migrazioni vere e in qualunque ordine si applichino.
 *
 * Diventa rosso se una bozza o una nota torna al cliente, se gli manca una variante che gli è stata mandata, o se una
 * migrazione successiva rimette la regola di prima.
 */
import type { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { STATI_VARIANTE, type StatoVariante } from "@/lib/orders/statiVariante";
import { AZIENDA, CLIENTE, PRIMA_PARTE, SECONDA_PARTE, UNITA, applica, chiede, come, id, interni, migrazione, nuovo, pezzo, servizio, strutture, versione } from "./variantiDbProva";

// Postgres dentro il test: su una macchina carica i 5 secondi predefiniti non bastano.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 90_000 });

const REGOLA = migrazione("varianti_portale_cliente");
const IL_CLIENTE = "cliente della commessa";

/** Una variante per caso. `mandata`: ha il link di firma, che nasce quando l'impresa la manda. Le prime due ci sono già. */
const CASI: { n: number; stato: StatoVariante; mandata: boolean; nota: string | null; arriva: boolean }[] = [
  { n: 1, stato: "approvato", mandata: true, nota: "Sentito per telefono", arriva: true },
  { n: 2, stato: "bozza", mandata: false, nota: null, arriva: false },
  { n: 3, stato: "bozza", mandata: false, nota: "Prima chiedere il prezzo al fornitore", arriva: false },
  { n: 4, stato: "in_attesa", mandata: true, nota: "Se insiste, togliere il trasporto", arriva: true },
  { n: 5, stato: "rifiutato", mandata: true, nota: "Riproporla a gennaio", arriva: true },
  { n: 6, stato: "annullato", mandata: true, nota: "Prezzo sbagliato", arriva: true },
  { n: 7, stato: "annullato", mandata: false, nota: "Mai mandata", arriva: false },
  { n: 8, stato: "approvato", mandata: false, nota: "Accettata dal cantiere", arriva: true },
];
const TUTTE = CASI.map(c => c.n), SUE = CASI.filter(c => c.arriva).map(c => c.n);
const NOTE = CASI.map(c => c.nota);

const DALLA_TABELLA = "select numero_odv, status, note_interne from public.ordini_variazione order by numero_odv";
const DALLA_VISTA = DALLA_TABELLA.replace("ordini_variazione ", "ordini_variazione_visibili ");
const SENZA_NOTE = "select numero_odv, status from public.ordini_variazione order by numero_odv";
const SCHEDA = `select numero_odv, status, note_interne from jsonb_to_recordset(public.scheda_commessa('${UNITA}', '${AZIENDA}', false, false))
  as v(numero_odv int, status text, note_interne text) order by 1`;
const RICHIESTE = "select odv_id, token from public.signature_requests order by token";

type Riga = { numero_odv: number; note_interne?: string | null };
/** Le righe, se la lettura è riuscita: un errore si vede nel confronto, non sparisce. */
const righe = (esito: unknown) => (Array.isArray(esito) ? esito as Riga[] : [{ numero_odv: -1, note_interne: String(esito) }]);
const numeri = (esito: unknown) => righe(esito).map(r => r.numero_odv);
const note = (esito: unknown) => righe(esito).map(r => r.note_interne);

/** La commessa con tutti i casi, il vincolo vero sugli stati e le richieste di firma col codice. */
async function commessa(): Promise<PGlite> {
  const su = await nuovo();
  await su.exec(pezzo("20281014113913_order_variation_workflow", /ALTER TABLE public\.ordini_variazione ADD CONSTRAINT ordini_variazione_status_check CHECK[^;]*;/));
  for (const c of CASI.slice(2)) {
    await su.query(`insert into public.ordini_variazione(id, company_id, order_id, numero_odv, titolo, descrizione, impatto_economico, status, firma_token, note_interne)
      values ($1, $2, $3, $4, 'Extra', 'Lavori in più', 100, $5, $6, $7)`, [id(100 + c.n), AZIENDA, UNITA, c.n, c.stato, c.mandata ? `link-${c.n}` : null, c.nota]);
  }
  // Come la tabella vera: si legge per colonna, il cliente vede le sue richieste e l'azienda le proprie.
  await su.exec(`
    create table public.signature_requests (id uuid primary key default gen_random_uuid(), company_id uuid not null, odv_id uuid, token text not null, status text not null,
      firmatario uuid, otp_hash text, expires_at timestamptz, created_at timestamptz not null default now());
    alter table public.signature_requests enable row level security;
    create policy dell_azienda on public.signature_requests for select to authenticated using (company_id = public.get_my_company_id() and not public.utente_e_cliente_esterno());
    create policy del_cliente on public.signature_requests for select to authenticated using (firmatario = (select auth.uid()));
    grant select (id, company_id, token, status, expires_at, created_at) on public.signature_requests to authenticated;
    insert into public.signature_requests(company_id, odv_id, token, status, firmatario, otp_hash) values
      ('${AZIENDA}', '${id(104)}', 'a-sua', 'pending', '${CLIENTE}', 'segreto'), ('${AZIENDA}', '${id(105)}', 'b-di-altri', 'pending', '${id(77)}', 'segreto');`);
  return su;
}

/** Il cliente riceve le sue varianti e nessuna nota; chi lavora nell'azienda, tutto. Da ogni strada che resta aperta. */
async function controlla(su: PGlite) {
  for (const da of [DALLA_VISTA, SCHEDA]) {
    const sue = await come(IL_CLIENTE, da, su);
    expect(numeri(sue), da).toEqual(SUE);
    expect(note(sue), da).toEqual(SUE.map((): null => null));
    for (const nome of interni) {
      const loro = await come(nome, da, su);
      expect(numeri(loro), `${nome}: ${da}`).toEqual(TUTTE);
      expect(note(loro), `${nome}: ${da}`).toEqual(NOTE);
    }
  }
  expect(numeri(await come(IL_CLIENTE, SENZA_NOTE, su))).toEqual(SUE);
  for (const nome of [IL_CLIENTE, ...interni]) expect(await come(nome, DALLA_TABELLA, su), nome).toMatch(/^42501 permission denied/);
}

let db: PGlite;
let finale: string[];
const passi: Record<string, unknown> = {};

beforeAll(async () => {
  db = await commessa();
  passi.prima = await come(IL_CLIENTE, DALLA_TABELLA, db);
  passi.primaScheda = await come(IL_CLIENTE, SCHEDA, db);
  passi.primaRichieste = await come(IL_CLIENTE, RICHIESTE, db);
  passi.primaUfficio = await come("Operativo", DALLA_TABELLA, db);
  // La regola da sola, con le pagine di oggi ancora online.
  await applica(REGOLA, db);
  passi.regola = await come(IL_CLIENTE, "select * from public.ordini_variazione order by numero_odv", db);
  passi.regolaUfficio = await come("Operativo", DALLA_TABELLA, db);
  await applica(PRIMA_PARTE, db);
  await applica(SECONDA_PARTE, db);
  finale = await strutture(db);
});
afterAll(() => db?.close());

describe("le varianti che arrivano al cliente", () => {
  it("i casi coprono tutti gli stati che il database ammette", () => {
    expect([...new Set(CASI.map(c => c.stato))].sort()).toEqual([...STATI_VARIANTE].sort());
  });

  it("prima riceveva anche le bozze, le annullate mai mandate e le note interne", () => {
    for (const da of [passi.prima, passi.primaScheda]) {
      expect(numeri(da)).toEqual(TUTTE);
      expect(note(da)).toEqual(NOTE);
    }
  });

  it("la regola da sola toglie le varianti non mandate, e le pagine di prima leggono ancora", () => {
    expect(numeri(passi.regola)).toEqual(SUE);
    expect(passi.regolaUfficio).toEqual(passi.primaUfficio);
  });

  it("alla fine riceve solo quelle mandate o approvate, senza note; l'azienda riceve tutto come prima", () => controlla(db));

  it("cercando per nota o per stato non scopre niente", async () => {
    for (const filtro of ["note_interne is not null", "note_interne like '%fornitore%'", "status = 'bozza'", "status = 'annullato' and firma_token is null"])
      expect(await come(IL_CLIENTE, `select numero_odv from public.ordini_variazione_visibili where ${filtro}`, db), filtro).toEqual([]);
  });

  it("chi non è collegato non legge niente, il servizio legge tutto, il cliente non scrive", async () => {
    expect(await chiede("anon", "", DALLA_VISTA, db)).toMatch(/^42501 /);
    expect(note(await servizio(DALLA_VISTA, db))).toEqual(NOTE);
    expect(await come(IL_CLIENTE, `update public.ordini_variazione set status = 'approvato' where id = '${id(104)}' returning id`, db)).toEqual([]);
    const nuova = `insert into public.ordini_variazione(id, company_id, order_id, numero_odv, titolo, descrizione, status) values ('${id(200)}', '${AZIENDA}', '${UNITA}', 9, 'Nuova', 'Extra', 'bozza') returning id`;
    expect(await come(IL_CLIENTE, nuova, db)).toMatch(/^42501 /);
    expect(await come("Operativo", nuova, db)).toEqual([{ id: id(200) }]);
  });
});

describe("la richiesta di firma col codice", () => {
  it("il cliente ritrova la sua dalla variante; prima la colonna non si leggeva", async () => {
    expect(passi.primaRichieste).toMatch(/^42501 permission denied/);
    expect(await come(IL_CLIENTE, RICHIESTE, db)).toEqual([{ odv_id: id(104), token: "a-sua" }]);
    expect(await come("Operativo", RICHIESTE, db)).toHaveLength(2);
    expect(await come(IL_CLIENTE, "select otp_hash from public.signature_requests", db)).toMatch(/^42501 /);
  });
});

describe("la migrazione", () => {
  it("in un altro ordine si arriva allo stesso punto, e rilanciarle non cambia niente", async () => {
    for (const testo of [PRIMA_PARTE, SECONDA_PARTE, REGOLA]) await applica(testo, db);
    expect(await strutture(db)).toEqual(finale);
    const su = await commessa();
    try {
      for (const testo of [PRIMA_PARTE, REGOLA, SECONDA_PARTE]) await applica(testo, su);
      expect(await strutture(su)).toEqual(finale);
    } finally { await su.close(); }
  });

  it("se le altre due fossero già online nella versione che lasciava passare le note, le copre lei", async () => {
    const senzaNote = [PRIMA_PARTE.replace(',"note_interne":"private.variante_note_interne"', ""), SECONDA_PARTE.replace(", 'note_interne'", "")];
    expect(senzaNote).not.toContain(PRIMA_PARTE);
    expect(senzaNote).not.toContain(SECONDA_PARTE);
    const su = await commessa();
    try {
      for (const testo of senzaNote) await applica(testo, su);
      for (const da of [DALLA_VISTA, DALLA_TABELLA]) expect(note(await come(IL_CLIENTE, da, su)), da).toEqual(NOTE);
      await applica(REGOLA, su);
      await controlla(su);
      expect(await strutture(su)).toEqual(finale);
    } finally { await su.close(); }
  });
});

describe("le migrazioni che verranno", () => {
  const VERSIONE = versione("varianti_portale_cliente");
  /** Le regole che fanno leggere le varianti al cliente senza guardare che cosa gli è stato mandato. */
  const larghe = (testo: string) => [...testo.replace(/--.*$/gm, "").matchAll(/(?:create|alter)\s+policy\s+[\w"]+\s+on\s+(?:public\.)?ordini_variazione\s[^;]*;/gi)]
    .map(m => m[0]).filter(regola => /customer_id|ordini_variazione_cliente_select/i.test(regola)
      && !(/'in_attesa'/.test(regola) && /'annullato'\s+and\s+(?:\w+\.)?firma_token\s+is\s+not\s+null/i.test(regola) && !/'bozza'/.test(regola)));

  it("nessuna rimette la regola di prima", () => {
    const dopo = readdirSync("supabase/migrations").filter(f => f.endsWith(".sql") && f.slice(0, 14) > VERSIONE);
    for (const file of dopo) expect(larghe(readFileSync(`supabase/migrations/${file}`, "utf8")), file).toEqual([]);
  });

  it("il controllo riconosce quella di prima, e non questa", () => {
    const mia = "exists (select 1 from public.orders_visibili o where o.id = ordini_variazione.order_id and o.customer_id = (select auth.uid()))";
    expect(larghe(`create policy ordini_variazione_cliente_select on public.ordini_variazione for select to authenticated using (${mia});`)).toHaveLength(1);
    expect(larghe(`alter policy ordini_variazione_cliente_select on ordini_variazione using (status <> 'bozza' and ${mia});`)).toHaveLength(1);
    expect(larghe(`create policy altra on public.ordini_variazione for select using (${mia});`)).toHaveLength(1);
    expect(larghe(REGOLA)).toEqual([]);
    expect(larghe("create policy company_access_odv on public.ordini_variazione using (company_id = public.get_my_company_id());")).toEqual([]);
  });
});
