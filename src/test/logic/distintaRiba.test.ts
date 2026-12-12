/**
 * La distinta della banca chiude le sue rate, in un comando (30/11/2026).
 *
 * Due cose si provano qui, e sono le due che possono far male:
 *   · LA SOMMA AL CENTESIMO. Se il comando si accendesse «più o meno», su
 *     Vulcano avrebbe chiuso la distinta del 2 novembre (94.198,27 € addebitati
 *     contro 86.655,71 € di rate) coprendo 7.542 € che mancano davvero.
 *   · COME SI CHIUDE una rata. Una rata attesa diventa un pagamento registrato
 *     (`rata_fornitore`); una già segnata pagata diventa una prova sulla sua
 *     fattura (`prova_ricevuta`), e due rate pagate della stessa fattura fanno
 *     UNA riga, perché la prova è una per fattura e per movimento. Sbagliare
 *     qui vuol dire o pagare due volte, o il difetto noto di questo progetto:
 *     segnato pagato senza nessun pagamento registrato.
 *
 * `riconcilia_movimento_su_documenti` è finta: qui interessa che le righe che
 * le arrivano siano quelle giuste. Il giro vero è stato collaudato sui dati di
 * produzione, in una transazione annullata.
 */
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import {
  differenza, impedimento, rateAbbinabili, sceltePredefinite, sommaScelte,
  type PropostaDistinta, type RataDistinta,
} from "@/lib/finance/distintaRiba";

const AZIENDA = "a0000000-0000-4000-a000-000000000001";
const DISTINTA = "b0000000-0000-4000-a000-0000000000d1";
const COSTO = "c0000000-0000-4000-a000-00000000c001";
const FATTURA = "f0000000-0000-4000-a000-00000000f001";
const sqlA = readFileSync("supabase/migrations/20290707810000_quadratura_riba_e_rid.sql", "utf8")
  .split("create or replace function public.scadenzario_quadratura")[0];
const sqlB = readFileSync("supabase/migrations/20290707820000_distinta_chiude_le_sue_rate.sql", "utf8");
// La correzione dei RID rifà l'accoppiamento e `distinta_proposta`: va dopo, come
// in produzione.
const sqlC = readFileSync("supabase/migrations/20290707830000_rid_accoppiati_per_importo.sql", "utf8");
const SDD = "b0000000-0000-4000-a000-0000000000d2";

let db: PGlite;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth; create schema private;
    create function auth.uid() returns uuid language sql as $$select '${AZIENDA}'::uuid$$;
    create type app_role as enum ('super_admin');
    create function ai_is_service_role() returns boolean language sql as $$select true$$;
    create function has_role(uuid, app_role) returns boolean language sql as $$select false$$;
    create function puo_vedere_costi(uuid) returns boolean language sql as $$select false$$;
    create table bank_transactions(id uuid primary key default gen_random_uuid(), company_id uuid,
      booking_date date, amount numeric, description text, reconciliation_status text);
    create table bank_reconciliations(id uuid primary key default gen_random_uuid(), company_id uuid,
      transaction_id uuid, matched_amount numeric, unmatched_at timestamptz, ripartita boolean,
      matched_at timestamptz default now());
    create table rate_fornitori(id uuid primary key default gen_random_uuid(), company_id uuid,
      metodo text, stato text, scadenza date, pagata_il date, importo numeric, numero int,
      company_cost_id uuid, fattura_ricevuta_id uuid);
    create table company_costs(id uuid primary key, company_id uuid, supplier_id uuid,
      is_paid boolean default false, annullato_il timestamptz);
    create table fatture_ricevute(id uuid primary key, company_id uuid, numero_fattura text,
      cedente_ragione_sociale text, fornitore_id uuid);
    create table suppliers(id uuid primary key, company_id uuid, name text);
    create table scadenze(id uuid primary key default gen_random_uuid(), company_id uuid, cost_id uuid,
      direction text, status text, is_previsionale boolean default false);
    -- Il residuo vero: qui è l'importo della rata, che basta per queste prove.
    create function private.fornitore_residuo_rata(r public.rate_fornitori)
      returns numeric language sql stable as $$select round(r.importo, 2)$$;
    -- Le righe che il comando costruisce finiscono qui, invece di diventare pagamenti.
    create table prova_chiamate(id serial primary key, movimento uuid, righe jsonb, nota text);
    create function riconcilia_movimento_su_documenti(p_t uuid, p_righe jsonb, p_nota text default null)
      returns jsonb language sql as $$
        insert into public.prova_chiamate(movimento, righe, nota) values (p_t, p_righe, p_nota)
        returning jsonb_build_object('resto', 0)
      $$;
    create table prova_scollegate(id serial primary key, riconciliazione uuid);
    create function scollega_riga_ripartita(p_r uuid) returns jsonb language sql as $$
      insert into public.prova_scollegate(riconciliazione) values (p_r)
      returning jsonb_build_object('tipo', 'quota_fornitore')
    $$;
  `);
  await db.exec(sqlA);
  await db.exec(sqlB);
  await db.exec(sqlC);
  await db.exec(`
    insert into suppliers(id, company_id, name)
      values ('d0000000-0000-4000-a000-00000000d001', '${AZIENDA}', 'Lonati Cave');
    insert into company_costs(id, company_id, supplier_id)
      values ('${COSTO}', '${AZIENDA}', 'd0000000-0000-4000-a000-00000000d001');
    insert into fatture_ricevute(id, company_id, numero_fattura)
      values ('${FATTURA}', '${AZIENDA}', '300520/2026/01');
    -- La distinta: la banca ha ritirato 1.000 € il 2 novembre.
    insert into bank_transactions(id, company_id, booking_date, amount, description, reconciliation_status)
      values ('${DISTINTA}', '${AZIENDA}', '2026-11-02', -1000,
              'RITIRO DISPOSIZIONE ELETTRONICA RIBA PER N. 0030', 'pending'),
      -- Un RID: un mandato, un addebito, una rata dello stesso importo.
             ('${SDD}', '${AZIENDA}', '2026-11-02', -253.35,
              'SDD Core - Richiesta Incasso SEPA RID 1517064 CTR 1', 'pending');
  `);
});
afterAll(async () => { await db?.close(); });

/** Una rata Ri.Ba. del 31/10, che la distinta del 2 novembre ritira. */
async function rata(id: string, importo: number, extra: Partial<{
  stato: string; costo: string | null; fattura: string | null; numero: number;
}> = {}) {
  await db.query(
    `insert into rate_fornitori(id, company_id, metodo, stato, scadenza, importo, numero,
                                company_cost_id, fattura_ricevuta_id, pagata_il)
     values ($1, $2, 'riba', $3, '2026-10-31', $4, $5, $6, $7, case when $3 = 'pagata' then date '2026-11-02' end)`,
    [id, AZIENDA, extra.stato ?? "da_pagare", importo, extra.numero ?? 1,
     extra.costo === undefined ? COSTO : extra.costo,
     extra.fattura === undefined ? FATTURA : extra.fattura]);
}

async function proposta(): Promise<PropostaDistinta> {
  const r = await db.query<{ distinta_proposta: PropostaDistinta }>(
    "select public.distinta_proposta($1) as distinta_proposta", [DISTINTA]);
  return r.rows[0].distinta_proposta;
}
const perId = (p: PropostaDistinta) =>
  Object.fromEntries(p.rate.map((r) => [r.rata_id.slice(-5), r])) as Record<string, RataDistinta>;

beforeEach(async () => {
  await db.exec(`delete from rate_fornitori; delete from prova_chiamate; delete from prova_scollegate;
                 delete from bank_reconciliations; delete from scadenze;
                 update company_costs set is_paid = false, annullato_il = null;`);
});

describe("distinta_proposta: che cosa si può chiudere, e perché no", () => {
  it("una rata attesa si chiude come pagamento, per il suo residuo", async () => {
    await rata("e0000000-0000-4000-a000-0000000a0001", 1000);
    const r = perId(await proposta()).a0001;
    expect(r.via).toBe("pagamento");
    expect(Number(r.importo_proposto)).toBe(1000);
    expect(r.motivo).toBeNull();
    expect(r.fornitore).toBe("Lonati Cave");
  });

  it("una rata già segnata pagata diventa una prova sulla sua fattura", async () => {
    await rata("e0000000-0000-4000-a000-0000000a0002", 400, { stato: "pagata" });
    const r = perId(await proposta()).a0002;
    expect(r.via).toBe("prova");
    expect(Number(r.importo_proposto)).toBe(400);
    expect(r.motivo).toMatch(/prova/i);
  });

  it("una rata pagata senza fattura non si può collegare, e lo dice", async () => {
    await rata("e0000000-0000-4000-a000-0000000a0003", 400, { stato: "pagata", fattura: null });
    const r = perId(await proposta()).a0003;
    expect(r.via).toBeNull();
    expect(r.motivo).toMatch(/senza fattura/i);
  });

  it("una scadenza aperta sul costo manda il pagamento da un'altra parte", async () => {
    await rata("e0000000-0000-4000-a000-0000000a0004", 1000);
    await db.exec(`insert into scadenze(company_id, cost_id, direction, status)
                   values ('${AZIENDA}', '${COSTO}', 'uscita', 'da_pagare')`);
    const r = perId(await proposta()).a0004;
    expect(r.via).toBeNull();
    expect(r.motivo).toMatch(/scadenza aperta/i);
  });

  it("un costo già pagato o annullato non si ripaga", async () => {
    await rata("e0000000-0000-4000-a000-0000000a0005", 1000);
    await db.exec(`update company_costs set is_paid = true where id = '${COSTO}'`);
    expect(perId(await proposta()).a0005.motivo).toMatch(/già pagato/i);
    await db.exec(`update company_costs set is_paid = false, annullato_il = now() where id = '${COSTO}'`);
    expect(perId(await proposta()).a0005.motivo).toMatch(/annullato/i);
  });

  it("una da bloccare o richiamata resta fuori", async () => {
    await rata("e0000000-0000-4000-a000-0000000a0006", 500, { stato: "da_bloccare" });
    await rata("e0000000-0000-4000-a000-0000000a0007", 500, { stato: "richiamata", numero: 2 });
    const r = perId(await proposta());
    expect(r.a0006.via).toBeNull();
    expect(r.a0007.via).toBeNull();
  });

  it("il residuo è quello che resta sul movimento, non l'addebito intero", async () => {
    await rata("e0000000-0000-4000-a000-0000000a0008", 1000);
    await db.exec(`insert into bank_reconciliations(company_id, transaction_id, matched_amount, ripartita)
                   values ('${AZIENDA}', '${DISTINTA}', 300, true)`);
    const p = await proposta();
    expect(Number(p.importo_banca)).toBe(1000);
    expect(Number(p.residuo)).toBe(700);
  });
});

describe("distinta_proposta su un RID: la sola rata accoppiata per importo", () => {
  it("propone la rata dello stesso importo, e non quelle che passano di lì", async () => {
    await rata("e0000000-0000-4000-a000-0000000d0001", 253.35);
    // Stessa finestra, importo diverso: non è di questo addebito.
    await rata("e0000000-0000-4000-a000-0000000d0002", 900, { numero: 2 });
    await db.exec(`update rate_fornitori set metodo = 'rid'`);
    const r = await db.query<{ p: PropostaDistinta }>(
      "select public.distinta_proposta($1) as p", [SDD]);
    const p = r.rows[0].p;
    expect(p.strumento).toBe("rid");
    expect(Number(p.residuo)).toBe(253.35);
    expect(p.rate).toHaveLength(1);
    expect(Number(p.rate[0].importo_proposto)).toBe(253.35);
    // Un RID è un addebito per sé: non c'è niente «altro, quel giorno».
    expect(p.altri_addebiti_quel_giorno).toBe(0);
    // E la somma coincide subito: il comando è acceso.
    expect(impedimento(p, new Set([p.rate[0].rata_id]))).toBeNull();
  });

  it("senza nessuna rata dello stesso importo non propone niente", async () => {
    await rata("e0000000-0000-4000-a000-0000000d0003", 900);
    await db.exec(`update rate_fornitori set metodo = 'rid'`);
    const r = await db.query<{ p: PropostaDistinta }>(
      "select public.distinta_proposta($1) as p", [SDD]);
    expect(r.rows[0].p.rate).toHaveLength(0);
    expect(impedimento(r.rows[0].p, new Set())).toBe("nessuna_scelta");
  });
});

describe("distinta_abbina: la somma al centesimo", () => {
  const abbina = (rate: string[]) =>
    db.query("select public.distinta_abbina($1, $2::uuid[]) as esito", [DISTINTA, rate]);

  it("rifiuta quando manca anche un centesimo", async () => {
    await rata("e0000000-0000-4000-a000-0000000b0001", 999.99);
    await expect(abbina(["e0000000-0000-4000-a000-0000000b0001"])).rejects.toThrow(/al centesimo/);
    const n = await db.query("select count(*)::int c from prova_chiamate");
    expect((n.rows[0] as { c: number }).c).toBe(0);
  });

  it("rifiuta quando le rate superano l'addebito", async () => {
    await rata("e0000000-0000-4000-a000-0000000b0002", 1000.01);
    await expect(abbina(["e0000000-0000-4000-a000-0000000b0002"])).rejects.toThrow(/al centesimo/);
  });

  it("rifiuta una rata che non appartiene a questa distinta", async () => {
    // Scadenza a maggio: fuori dalla finestra di sette giorni.
    await db.query(
      `insert into rate_fornitori(id, company_id, metodo, stato, scadenza, importo, numero, company_cost_id)
       values ($1, $2, 'riba', 'da_pagare', '2026-05-31', 1000, 1, $3)`,
      ["e0000000-0000-4000-a000-0000000b0003", AZIENDA, COSTO]);
    await expect(abbina(["e0000000-0000-4000-a000-0000000b0003"])).rejects.toThrow(/non appartiene/);
  });

  it("rifiuta una rata che c'è ma adesso non si può chiudere", async () => {
    await rata("e0000000-0000-4000-a000-0000000b0004", 1000, { stato: "da_bloccare" });
    await expect(abbina(["e0000000-0000-4000-a000-0000000b0004"])).rejects.toThrow(/non si può chiudere/);
  });

  it("rifiuta una scelta vuota", async () => {
    await expect(abbina([])).rejects.toThrow(/almeno una rata/);
  });

  it("con la somma esatta manda le righe giuste: pagamenti uno per uno", async () => {
    await rata("e0000000-0000-4000-a000-0000000b0005", 600);
    await rata("e0000000-0000-4000-a000-0000000b0006", 400, { numero: 2 });
    const esito = await abbina([
      "e0000000-0000-4000-a000-0000000b0005", "e0000000-0000-4000-a000-0000000b0006"]);
    expect((esito.rows[0] as { esito: { rate: number; righe: number } }).esito)
      .toMatchObject({ rate: 2, righe: 2 });
    const c = await db.query<{ righe: { tipo: string; id: string; importo: number }[]; nota: string }>(
      "select righe, nota from prova_chiamate");
    expect(c.rows[0].righe.map((r) => r.tipo)).toEqual(["rata_fornitore", "rata_fornitore"]);
    expect(c.rows[0].righe.reduce((s, r) => s + Number(r.importo), 0)).toBe(1000);
    // La traccia dice da dove viene, e si legge nelle righe di riconciliazione.
    expect(c.rows[0].nota).toBe("Distinta RIBA del 02/11/2026");
  });

  it("due rate pagate della stessa fattura fanno UNA prova, con la somma", async () => {
    await rata("e0000000-0000-4000-a000-0000000b0007", 300, { stato: "pagata" });
    await rata("e0000000-0000-4000-a000-0000000b0008", 200, { stato: "pagata", numero: 2 });
    await rata("e0000000-0000-4000-a000-0000000b0009", 500, { numero: 3 });
    const esito = await abbina([
      "e0000000-0000-4000-a000-0000000b0007", "e0000000-0000-4000-a000-0000000b0008",
      "e0000000-0000-4000-a000-0000000b0009"]);
    // Tre rate, due righe: le due prove della stessa fattura si fondono.
    expect((esito.rows[0] as { esito: { rate: number; righe: number } }).esito)
      .toMatchObject({ rate: 3, righe: 2 });
    const c = await db.query<{ righe: { tipo: string; id: string; importo: number }[] }>(
      "select righe from prova_chiamate");
    const prova = c.rows[0].righe.filter((r) => r.tipo === "prova_ricevuta");
    expect(prova).toHaveLength(1);
    expect(prova[0].id).toBe(FATTURA);
    expect(Number(prova[0].importo)).toBe(500);
  });

  it("un sottoinsieme che quadra si chiude, anche se il resto non c'entra", async () => {
    await rata("e0000000-0000-4000-a000-0000000b0010", 1000);
    await rata("e0000000-0000-4000-a000-0000000b0011", 250, { numero: 2 });
    // Tutte insieme farebbero 1.250: si scelgono le 1.000 che quadrano.
    await abbina(["e0000000-0000-4000-a000-0000000b0010"]);
    const c = await db.query<{ righe: { id: string }[] }>("select righe from prova_chiamate");
    expect(c.rows[0].righe).toHaveLength(1);
    expect(c.rows[0].righe[0].id).toBe("e0000000-0000-4000-a000-0000000b0010");
  });
});

describe("distinta_disfa: la via di ritorno", () => {
  it("scollega tutte le righe aperte del movimento, e non quelle già scollegate", async () => {
    await db.exec(`
      insert into bank_reconciliations(id, company_id, transaction_id, matched_amount, ripartita)
        values ('e1000000-0000-4000-a000-0000000c0001', '${AZIENDA}', '${DISTINTA}', 600, true),
               ('e1000000-0000-4000-a000-0000000c0002', '${AZIENDA}', '${DISTINTA}', 400, true);
      -- Una riga già scollegata non si scollega due volte.
      insert into bank_reconciliations(id, company_id, transaction_id, matched_amount, ripartita, unmatched_at)
        values ('e1000000-0000-4000-a000-0000000c0003', '${AZIENDA}', '${DISTINTA}', 100, true, now());`);
    const r = await db.query<{ esito: { righe: number } }>(
      "select public.distinta_disfa($1) as esito", [DISTINTA]);
    expect(r.rows[0].esito.righe).toBe(2);
    const s = await db.query("select count(*)::int c from prova_scollegate");
    expect((s.rows[0] as { c: number }).c).toBe(2);
  });
});

describe("la regola che accende il comando (logica pura)", () => {
  const rata = (id: string, importo: number, via: "pagamento" | "prova" | null = "pagamento"): RataDistinta => ({
    rata_id: id, fornitore: "Lonati", numero_fattura: "1/2026", numero_rata: 1,
    scadenza: "2026-10-31", importo, stato: "da_pagare",
    importo_proposto: via ? importo : null, via, motivo: null, fattura_ricevuta_id: FATTURA,
  });
  const p = (residuo: number, rate: RataDistinta[]): PropostaDistinta => ({
    strumento: "riba", data: "2026-11-02", importo_banca: residuo, residuo,
    riconciliato: false, altri_addebiti_quel_giorno: 0, rate,
  });

  it("la scelta di partenza sono tutte le abbinabili, non le altre", () => {
    const x = p(1000, [rata("a", 600), rata("b", 400), rata("c", 300, null)]);
    expect(sceltePredefinite(x)).toEqual(["a", "b"]);
    expect(rateAbbinabili(x)).toHaveLength(2);
  });

  it("a somma esatta il comando si accende", () => {
    const x = p(1000, [rata("a", 600), rata("b", 400)]);
    const scelte = new Set(["a", "b"]);
    expect(sommaScelte(x, scelte)).toBe(1000);
    expect(differenza(x, scelte)).toBe(0);
    expect(impedimento(x, scelte)).toBeNull();
  });

  it("i centesimi non si perdono per strada", () => {
    // 0,1 + 0,2 in virgola mobile non fa 0,3: in centesimi sì.
    const x = p(0.3, [rata("a", 0.1), rata("b", 0.2)]);
    expect(impedimento(x, new Set(["a", "b"]))).toBeNull();
  });

  it("per un centesimo in meno resta spento, e dice quanto manca", () => {
    const x = p(1000, [rata("a", 999.99)]);
    expect(impedimento(x, new Set(["a"]))).toBe("non_quadra");
    expect(differenza(x, new Set(["a"]))).toBe(0.01);
  });

  it("niente scelto, niente da chiudere", () => {
    const x = p(1000, [rata("a", 1000)]);
    expect(impedimento(x, new Set())).toBe("nessuna_scelta");
    // Una rata non abbinabile spuntata non conta come scelta.
    const y = p(1000, [rata("a", 1000, null)]);
    expect(impedimento(y, new Set(["a"]))).toBe("nessuna_scelta");
  });

  it("un addebito già abbinato per intero non si tocca", () => {
    expect(impedimento(p(0, [rata("a", 1000)]), new Set(["a"]))).toBe("gia_abbinata");
  });

  it("un movimento che non è una distinta non ha comando", () => {
    expect(impedimento(undefined, new Set())).toBe("non_e_una_distinta");
    expect(impedimento({ ...p(1000, []), strumento: null }, new Set())).toBe("non_e_una_distinta");
  });
});

import { mancanti as mancantiDi, type Confronto as ConfrontoT, type RigaConfronto as RigaT } from "@/lib/finance/distintaRibaConfronto";
describe("mancanti: cosa non si è incontrato", () => {
  const riga = (chiave: string, nostro: number | null, loro: number | null): RigaT => ({
    chiave, stato: nostro != null && loro != null ? "abbinata" : "da_decidere", famiglia: null, azione: null, automatica: false,
    nostro: nostro != null ? ({ importo: nostro } as RigaT["nostro"]) : null,
    loro: loro != null ? ({ importo: loro } as RigaT["loro"]) : null,
    scarto: 0, prova: "",
  });
  it("separa gli effetti senza nostra rata dalle nostre rate senza documento, con gli importi", () => {
    const c = { righe: [riga("a", 100, 100), riga("b", null, 40.1), riga("c", null, 0.2), riga("d", 70, null)] } as unknown as ConfrontoT;
    const m = mancantiDi(c);
    expect(m.soloLoro).toHaveLength(2);
    expect(m.importoSoloLoro).toBe(40.3);
    expect(m.soloNostre).toHaveLength(1);
    expect(m.importoSoloNostre).toBe(70);
    expect(m.qualcosaManca).toBe(true);
  });
  it("se tutto è abbinato, o non c'è confronto, non manca niente", () => {
    expect(mancantiDi({ righe: [riga("a", 1, 1)] } as unknown as ConfrontoT).qualcosaManca).toBe(false);
    expect(mancantiDi(undefined).qualcosaManca).toBe(false);
  });
});
