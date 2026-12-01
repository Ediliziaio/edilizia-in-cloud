/**
 * Il classificatore delle differenze di una distinta Ri.Ba. (01/12/2026).
 *
 * Un caso per famiglia, con i numeri veri del caso che ha scritto il lotto:
 * CAME ft 101 da 43.871,20 € che il fornitore incassa in tre Ri.Ba. da
 * 14.623,73 (×3 fa 43.871,19: un centesimo di arrotondamento, e la prova deve
 * tenerne conto), FERRO E METALLI ft 808/A da 307,44 € presentata un mese
 * dopo, «galmberti» da 4.350 € che è GALIMBERTI scritto male.
 *
 * `distinta_proposta` qui è un sostituto: prende le rate Ri.Ba. che cadono
 * nella finestra di ritiro e le serve nella forma che il classificatore si
 * aspetta. Quella vera legge mezzo schema (costi, scadenze, riconciliazioni) e
 * ha il suo test; qui si prova il classificatore, e il suo ingresso è la
 * proposta.
 */
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { beforeAll, afterAll, describe, expect, it } from "vitest";

const AZIENDA = "a0000000-0000-4000-a000-000000000001";
const UTENTE = "b0000000-0000-4000-a000-000000000002";

const sqlDocumenti = readFileSync("supabase/migrations/20290715150000_distinta_riba_documenti.sql", "utf8");
const sqlClassificatore = readFileSync("supabase/migrations/20290715151000_distinta_riba_classificatore.sql", "utf8");
const sqlCorrezioni = readFileSync("supabase/migrations/20290715152000_distinta_riba_correzioni.sql", "utf8");
const sqlNotaCredito = readFileSync("supabase/migrations/20290715153000_distinta_riba_nota_credito.sql", "utf8");

let db: PGlite;
/** Il movimento della distinta: 30/09, 100.000 € tondi per far quadrare i conti del test. */
let movimento: string;

type Riga = {
  chiave: string;
  stato: "abbinata" | "spiegata" | "da_decidere";
  famiglia: string | null;
  azione: string | null;
  automatica: boolean;
  nostro: { rata_id?: string; fornitore?: string; numero_fattura?: string; importo?: number } | null;
  loro: { effetto_id?: string; numero?: string; fornitore?: string; importo?: number } | null;
  scarto: number;
  prova: string;
  proposta?: { pezzi?: number; importo_pezzo?: number } | null;
};
type Confronto = {
  strumento: string | null;
  importo_banca: number;
  residuo: number;
  nostro: number;
  loro: number;
  scarto_banca: number;
  scarto_documenti: number;
  da_decidere: number;
  righe: Riga[];
};

async function confronto(): Promise<Confronto> {
  const r = await db.query<{ v: Confronto }>(`select public.distinta_confronto($1) as v`, [movimento]);
  return r.rows[0].v;
}

function riga(c: Confronto, fornitore: string): Riga | undefined {
  return c.righe.find((x) => x.nostro?.fornitore === fornitore || x.loro?.fornitore === fornitore);
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth; create schema private;
    create function auth.uid() returns uuid language sql as $$select '${UTENTE}'::uuid$$;
    create type app_role as enum ('super_admin');
    create function ai_is_service_role() returns boolean language sql as $$select true$$;
    create function has_role(uuid, app_role) returns boolean language sql as $$select false$$;
    create function puo_vedere_costi(uuid) returns boolean language sql as $$select true$$;
    create function utente_sola_lettura(uuid) returns boolean language sql as $$select false$$;
    create function utente_bloccato() returns boolean language sql as $$select false$$;
    create function get_my_company_id() returns uuid language sql as $$select '${AZIENDA}'::uuid$$;
    create table companies(id uuid primary key, name text);
    create table profiles(id uuid primary key);
    create table suppliers(id uuid primary key default gen_random_uuid(), company_id uuid, name text,
      termini_giorni integer, termini_fine_mese boolean default false, payment_method text);
    create table company_costs(id uuid primary key default gen_random_uuid(), company_id uuid,
      supplier_id uuid, is_paid boolean default false, annullato_il timestamptz);
    create table fatture_ricevute(id uuid primary key default gen_random_uuid(), company_id uuid,
      fornitore_id uuid, numero_fattura text, cedente_ragione_sociale text, data_fattura date,
      tipo_documento text default 'TD01', stato text, imponibile_totale numeric, iva_totale numeric,
      ritenuta_importo numeric, bollo_importo numeric, netto_a_pagare numeric, totale_documento numeric);
    create table rate_fornitori(id uuid primary key default gen_random_uuid(), company_id uuid,
      company_cost_id uuid, fattura_ricevuta_id uuid, numero integer not null default 1,
      metodo text, stato text default 'da_pagare', scadenza date, pagata_il date,
      importo numeric, iban text, origine text default 'fattura', nota text,
      created_at timestamptz default now(), updated_at timestamptz default now());
    create function e_nota_credito_ricevuta(p text) returns boolean language sql
      as $$select coalesce(p, '') in ('TD04', 'TD08')$$;
    create table note_credito_storni(id uuid primary key default gen_random_uuid(),
      company_id uuid, nota_id uuid, fattura_id uuid, importo numeric);
    create table bank_transactions(id uuid primary key default gen_random_uuid(), company_id uuid,
      booking_date date, amount numeric, description text, reconciliation_status text);
    insert into companies values ('${AZIENDA}', 'Prova'); insert into profiles values ('${UTENTE}');
  `);

  // Il sostituto della proposta: le rate Ri.Ba. ritirate da questo addebito.
  await db.exec(`
    create function distinta_proposta(p_movimento uuid) returns jsonb language sql stable as $$
      with t as (select * from public.bank_transactions where id = p_movimento)
      select jsonb_build_object(
        'strumento', 'riba', 'data', (select booking_date from t),
        'importo_banca', (select round(abs(amount), 2) from t),
        'residuo', (select round(abs(amount), 2) from t),
        'riconciliato', false, 'altri_addebiti_quel_giorno', 0,
        'rate', coalesce((
          select jsonb_agg(jsonb_build_object(
            'rata_id', r.id, 'fornitore', coalesce(s.name, f.cedente_ragione_sociale),
            'numero_fattura', f.numero_fattura, 'numero_rata', r.numero,
            'scadenza', r.scadenza, 'importo', round(r.importo, 2), 'stato', r.stato,
            'importo_proposto', round(r.importo, 2), 'via', 'pagamento', 'motivo', null,
            'fattura_ricevuta_id', r.fattura_ricevuta_id) order by r.id)
          from public.rate_fornitori r
          left join public.fatture_ricevute f on f.id = r.fattura_ricevuta_id
          left join public.company_costs c on c.id = r.company_cost_id
          left join public.suppliers s on s.id = coalesce(c.supplier_id, f.fornitore_id)
          cross join t
          where r.company_id = t.company_id and r.metodo = 'riba'
            and r.stato not in ('stornata', 'pagata')
            and t.booking_date between r.scadenza and r.scadenza + 7), '[]'::jsonb));
    $$;
  `);

  await db.exec(sqlDocumenti);
  await db.exec(sqlClassificatore);
  await db.exec(sqlCorrezioni);
  await db.exec(sqlNotaCredito);

  // ---- i dati ------------------------------------------------------------
  const fornitore = async (nome: string) =>
    (await db.query<{ id: string }>(
      `insert into suppliers(company_id, name) values ($1, $2) returning id`, [AZIENDA, nome])).rows[0].id;
  const fattura = async (
    forn: string, numero: string, totale: number,
    extra: { ritenuta?: number; bollo?: number } = {},
  ) =>
    (await db.query<{ id: string }>(
      `insert into fatture_ricevute(company_id, fornitore_id, numero_fattura, totale_documento,
         netto_a_pagare, ritenuta_importo, bollo_importo, data_fattura)
       values ($1, $2, $3, $4, $4, $5, $6, '2026-06-30') returning id`,
      [AZIENDA, forn, numero, totale, extra.ritenuta ?? 0, extra.bollo ?? 0])).rows[0].id;
  const costo = async (forn: string) =>
    (await db.query<{ id: string }>(
      `insert into company_costs(company_id, supplier_id) values ($1, $2) returning id`,
      [AZIENDA, forn])).rows[0].id;
  const rata = async (
    forn: string, fatt: string | null, importo: number, scadenza: string,
    metodo = "riba", stato = "da_pagare",
  ) => {
    const c = await costo(forn);
    return (await db.query<{ id: string }>(
      `insert into rate_fornitori(company_id, company_cost_id, fattura_ricevuta_id, numero,
         metodo, stato, scadenza, importo) values ($1, $2, $3, 1, $4, $5, $6, $7) returning id`,
      [AZIENDA, c, fatt, metodo, stato, scadenza, importo])).rows[0].id;
  };

  const came = await fornitore("CAME SRL");
  const ferro = await fornitore("Ferro e Metalli s.n.c.");
  const galimberti = await fornitore("GALIMBERTI SRL");
  const candiani = await fornitore("CANDIANI SRL");
  const habitat = await fornitore("HABITAT SRL");
  const paserio = await fornitore("PASERIO & PARTNERS DI PASERIO SANDRA E VIGNATI GIULIA");
  const klasse = await fornitore("KLASSE SRL");
  const blemar = await fornitore("BLEMAR SRL");

  const ftCame = await fattura(came, "101", 43871.2);
  const ftFerro = await fattura(ferro, "808/A", 307.44);
  const ftGal = await fattura(galimberti, "FTV/00862", 6000);
  const ftCandiani = await fattura(candiani, "838", 10580);
  const ftHabitat = await fattura(habitat, "61", 5850);
  const ftPaserio = await fattura(paserio, "1400", 580.91, { ritenuta: 100 });
  const ftKlasse = await fattura(klasse, "2388", 464.45);
  const ftBlemar = await fattura(blemar, "13126", 180.01);
  // La nota di credito di KLASSE: la banca la scala dentro la distinta.
  await db.query(
    `insert into fatture_ricevute(company_id, fornitore_id, numero_fattura, tipo_documento,
       totale_documento, netto_a_pagare, data_fattura, ritenuta_importo, bollo_importo)
     values ($1, $2, 'NC/9', 'TD04', 226.84, 226.84, '2026-09-15', 0, 0)`,
    [AZIENDA, klasse]);

  const addebito = await db.query<{ id: string }>(
    `insert into bank_transactions(company_id, booking_date, amount, description, reconciliation_status)
     values ($1, '2026-09-30', -100000, 'RITIRO DISPOSIZIONE ELETTRONICA RIBA PER N. 0043 DEL 30/09/26', 'pending')
     returning id`, [AZIENDA]);
  movimento = addebito.rows[0].id;
  // L'insoluto che la banca ha restituito due giorni dopo.
  await db.query(
    `insert into bank_transactions(company_id, booking_date, amount, description)
     values ($1, '2026-10-02', -1107.15, 'INSOLUTO RIBA INSOLUTO RIBA PER NR. 2 EFFETTI')`, [AZIENDA]);

  // Dentro la distinta (scadenza 30/09, ritirate quel giorno).
  const rateCame = await rata(came, ftCame, 43871.2, "2026-09-30");
  await rata(galimberti, ftGal, 6000, "2026-09-30");                 // abbinata per numero
  await rata(candiani, ftCandiani, 10580, "2026-09-30");             // abbinata per numero
  await rata(paserio, ftPaserio, 580.91, "2026-09-30");              // ritenuta: loro 480,91
  await rata(habitat, ftHabitat, 5850, "2026-09-30");                // sconto di 180 €
  await rata(klasse, ftKlasse, 464.45, "2026-09-30", "riba", "da_pagare"); // insoluta? no: in più
  await rata(blemar, ftBlemar, 180.01, "2026-09-30");                // arrotondamento di un centesimo
  const rateInsoluta = await rata(
    await fornitore("IBO SRL"), await fattura(await fornitore("IBO 2"), "702", 1107.15),
    1107.15, "2026-09-30");

  // Fuori dalla distinta: la rata che la banca ha ritirato ma da noi è bonifico,
  // e quella con la scadenza spostata di un mese.
  await rata(ferro, ftFerro, 307.44, "2026-08-31");
  const ftCandiani2 = await fattura(candiani, "844", 4655);
  await rata(candiani, ftCandiani2, 4655, "2026-09-25", "bonifico");
  // Il caso che vale l'83% del buco: UNA rata vecchia a bonifico, che il
  // fornitore incassa in tre Ri.Ba. — e la rata non è nella distinta.
  const ftGal843 = await fattura(galimberti, "FTV/00843", 13050);
  await rata(galimberti, ftGal843, 13050, "2026-06-30", "bonifico");
  // Lo sconto concordato a voce, col numero di fattura scritto in due modi:
  // da noi «700/EL», sul foglio dell'ufficio «700». Per numero non si
  // incontrano, per fornitore sì.
  const rogora = await fornitore("ROGORA S.R.L.");
  const ftRogora = await fattura(rogora, "700/EL", 1000);
  await rata(rogora, ftRogora, 1000, "2026-09-30");

  void rateCame; void rateInsoluta;

  // ---- il documento dell'ufficio ----------------------------------------
  const effetti = [
    { numero: "101", fornitore: "CAME SRL", importo: 14623.73, riga: 2 },      // 1 da spezzare in tre
    { numero: "844", fornitore: "CANDIANI SRL", importo: 4655, riga: 3 },      // 2 metodo sbagliato
    { numero: "808/A", fornitore: "Ferro e Metalli s.n.c.", importo: 307.44, riga: 4 }, // 3 data spostata
    { numero: "1400", fornitore: "PASERIO", importo: 480.91, riga: 5 },        // 4 ritenuta
    { numero: "61", fornitore: "HABITAT SRL", importo: 5670, riga: 6 },        // 5 sconto
    { numero: "13126", fornitore: "BLEMAR SRL", importo: 180, riga: 7 },       // 5 arrotondamento
    { numero: "FTV/00862", fornitore: "GALIMBERTI SRL", importo: 6000, riga: 8 }, // abbinata
    { numero: "838", fornitore: "CANDIANI SRL", importo: 10580, riga: 9 },     // abbinata
    { numero: null, fornitore: "galmberti", importo: 4350, riga: 10 },         // 1 fuori distinta
    { numero: "700", fornitore: "ROGORA S.R.L.", importo: 950, riga: 11 },     // 5 sconto per fornitore
    { numero: "NC/9", fornitore: "KLASSE SRL", importo: -226.84, riga: 13 },   // 9 nota di credito
    { numero: "999", fornitore: "SCONOSCIUTA SRL", importo: 2500, riga: 12 },  // 8 fattura mancante
  ];
  await db.query(
    `select public.distinta_documento_registra($1, 'RIBA 30-09.xlsx', 'excel', $2::jsonb, 'distinta', $3)`,
    [movimento, JSON.stringify(effetti), "a".repeat(64)]);
});

afterAll(async () => { await db?.close(); });

describe("il confronto di una distinta Ri.Ba.", () => {
  it("somma i due lati e dice i due scarti", async () => {
    const c = await confronto();
    expect(c.strumento).toBe("riba");
    expect(c.importo_banca).toBe(100000);
    // Le nostre rate della distinta: 43871,20 + 6000 + 10580 + 580,91 + 5850
    // + 464,45 + 180,01 + 1107,15 + 1000.
    expect(Number(c.nostro)).toBeCloseTo(69633.72, 2);
    expect(Number(c.loro)).toBeCloseTo(50070.24, 2);
    expect(Number(c.scarto_banca)).toBeCloseTo(30366.28, 2);
    expect(Number(c.scarto_documenti)).toBeCloseTo(49929.76, 2);
  });

  it("abbina per numero di fattura e importo, e non inventa la fattura", async () => {
    const c = await confronto();
    const g = c.righe.find((r) => r.nostro?.numero_fattura === "FTV/00862");
    expect(g?.stato).toBe("abbinata");
    expect(g?.prova).toBe("Stessa fattura, stesso importo");
    expect(c.righe.find((r) => r.nostro?.numero_fattura === "838")?.stato).toBe("abbinata");
  });

  it("1 · rata non spezzata: la nostra rata è tre volte il loro effetto", async () => {
    const c = await confronto();
    const r = riga(c, "CAME SRL");
    expect(r?.famiglia).toBe("rata_non_spezzata");
    expect(r?.azione).toBe("spezza_rata");
    expect(r?.stato).toBe("da_decidere");
    // 14.623,73 × 3 = 43.871,19 contro 43.871,20: il centesimo
    // dell'arrotondamento non deve far cadere la prova.
    expect(r?.proposta?.pezzi).toBe(3);
    expect(Number(r?.proposta?.importo_pezzo)).toBeCloseTo(14623.73, 2);
    expect(r?.prova).toContain("3 volte");
  });

  it("2 · metodo sbagliato: la banca l'ha ritirata e da noi è bonifico", async () => {
    const c = await confronto();
    const r = c.righe.find((x) => x.loro?.numero === "844");
    expect(r?.famiglia).toBe("metodo_sbagliato");
    expect(r?.azione).toBe("correggi_metodo");
    expect(r?.prova).toContain("bonifico");
    expect(r?.stato).toBe("da_decidere");
  });

  it("3 · data spostata: stessa fattura e stesso importo, scadenza diversa", async () => {
    const c = await confronto();
    const r = c.righe.find((x) => x.loro?.numero === "808/A");
    expect(r?.famiglia).toBe("data_spostata");
    expect(r?.azione).toBe("sposta_scadenza");
    expect(r?.prova).toContain("31/08/2026");
  });

  it("4 · ritenuta: la differenza è esattamente la ritenuta, e si chiude da sé", async () => {
    const c = await confronto();
    const r = riga(c, "PASERIO & PARTNERS DI PASERIO SANDRA E VIGNATI GIULIA");
    expect(r?.famiglia).toBe("ritenuta_o_bollo");
    expect(r?.automatica).toBe(true);
    expect(r?.stato).toBe("spiegata");
    expect(r?.prova).toContain("ritenuta");
    expect(Number(r?.scarto)).toBeCloseTo(-100, 2);
  });

  it("5 · sotto l'euro è arrotondamento e si scrive; i 180 € di sconto no", async () => {
    const c = await confronto();
    const centesimo = c.righe.find((x) => x.nostro?.numero_fattura === "13126");
    expect(centesimo?.famiglia).toBe("sconto_o_arrotondamento");
    expect(centesimo?.automatica).toBe(true);
    expect(centesimo?.prova).toContain("Arrotondamento");

    const sconto = c.righe.find((x) => x.nostro?.numero_fattura === "61");
    expect(sconto?.famiglia).toBe("sconto_o_arrotondamento");
    expect(sconto?.automatica).toBe(false);
    expect(sconto?.stato).toBe("da_decidere");
    expect(sconto?.prova).toContain("180,00");
  });

  it("5 · lo sconto si vede anche quando il numero di fattura è scritto diverso", async () => {
    const c = await confronto();
    const r = c.righe.find((x) => x.nostro?.numero_fattura === "700/EL");
    expect(r?.famiglia).toBe("sconto_o_arrotondamento");
    expect(r?.stato).toBe("da_decidere");
    expect(r?.prova).toContain("Stesso fornitore");
    expect(r?.prova).toContain("50,00");
    expect(Number(r?.scarto)).toBeCloseTo(-50, 2);
  });

  it("6 · insoluto: un movimento INSOLUTO dello stesso importo copre la rata", async () => {
    const c = await confronto();
    const r = riga(c, "IBO SRL");
    expect(r?.famiglia).toBe("insoluto");
    expect(r?.azione).toBe("riapri_insoluto");
    expect(r?.prova).toContain("1.107,15");
  });

  it("7 · nostra rata in più: risulta a noi e in nessun documento", async () => {
    const c = await confronto();
    const r = riga(c, "KLASSE SRL");
    expect(r?.famiglia).toBe("nostra_rata_in_piu");
    expect(r?.prova).toContain("nessun documento");
  });

  it("1 · la rata da spezzare sta FUORI dalla distinta, e il nome è scritto male", async () => {
    const c = await confronto();
    // «galmberti» da 4.350 €: lo scheletro di consonanti lo porta a GALIMBERTI,
    // e 13.050 ÷ 3 fa esattamente 4.350. La rata è al 30/06 e dice «bonifico».
    const r = c.righe.find((x) => x.loro?.fornitore === "galmberti");
    expect(r?.famiglia).toBe("rata_non_spezzata");
    expect(r?.azione).toBe("spezza_rata");
    expect(r?.nostro?.numero_fattura).toBe("FTV/00843");
    expect(r?.prova).toContain("3 Ri.Ba.");
    expect(r?.prova).toContain("bonifico");
  });

  it("9 · la nota di credito che la banca scala dentro la distinta", async () => {
    const c = await confronto();
    const r = c.righe.find((x) => x.loro?.numero === "NC/9");
    expect(r?.famiglia).toBe("nota_credito");
    expect(r?.azione).toBe("collega_nota_credito");
    expect(r?.stato).toBe("da_decidere");
    expect(r?.prova).toContain("collegala alla fattura");
    expect(Number(r?.scarto)).toBeCloseTo(-226.84, 2);
    // Il classificatore non storna niente: manda al flusso che esiste, con i
    // dati che quel dialogo si aspetta.
    const nota = (r?.proposta as { nota?: { id: string; numero_fattura: string } } | null)?.nota;
    expect(nota?.numero_fattura).toBe("NC/9");

    // Collegata, la riga si spiega da sé: il debito è davvero sceso.
    await db.query(
      `insert into note_credito_storni(company_id, nota_id, fattura_id, importo)
       values ($1, (select id from fatture_ricevute where numero_fattura = 'NC/9'),
               (select id from fatture_ricevute where numero_fattura = '2388'), 226.84)`,
      [AZIENDA]);
    const dopo = await confronto();
    const uguale = dopo.righe.find((x) => x.loro?.numero === "NC/9");
    expect(uguale?.stato).toBe("spiegata");
    expect(uguale?.prova).toContain("ha ridotto il debito");
    await db.query(`delete from note_credito_storni`);
  });

  it("8 · fattura mancante: nessuna nostra fattura, né per numero né per importo", async () => {
    const c = await confronto();
    const r = c.righe.find((x) => x.loro?.fornitore === "SCONOSCIUTA SRL");
    expect(r?.famiglia).toBe("fattura_mancante");
    expect(r?.stato).toBe("da_decidere");
  });

  it("niente si assorbe in silenzio: ogni riga ha uno stato e una prova", async () => {
    const c = await confronto();
    expect(c.righe.length).toBeGreaterThan(8);
    for (const r of c.righe) {
      expect(["abbinata", "spiegata", "da_decidere"]).toContain(r.stato);
      expect(r.prova?.length ?? 0).toBeGreaterThan(5);
      if (r.stato !== "abbinata") expect(r.famiglia).toBeTruthy();
    }
    expect(c.da_decidere).toBeGreaterThan(0);
  });
});

describe("la correzione", () => {
  it("spezza la rata in tre, lascia traccia e si disfa", async () => {
    const c = await confronto();
    const r = riga(c, "CAME SRL")!;
    const rataId = r.nostro!.rata_id!;
    const effetto = await db.query<{ id: string }>(
      `select id from distinta_effetti_documento where numero = '101'`);

    const fatta = await db.query<{ v: { correzione_id: string } }>(
      `select public.distinta_correggi($1, 'rata_non_spezzata', 'spezza_rata', $2::jsonb) as v`,
      [movimento, JSON.stringify({
        rata_id: rataId,
        importi: [14623.73, 14623.73, 14623.74],
        scadenze: ["2026-09-30", "2026-10-31", "2026-11-30"],
        effetti: [{ id: effetto.rows[0].id }],
      })]);
    const correzione = fatta.rows[0].v.correzione_id;

    const rate = await db.query<{ n: number; somma: number }>(
      `select count(*)::int n, sum(importo) somma from rate_fornitori
        where company_cost_id = (select company_cost_id from rate_fornitori where id = $1)`, [rataId]);
    expect(rate.rows[0].n).toBe(3);
    expect(Number(rate.rows[0].somma)).toBeCloseTo(43871.2, 2);

    const traccia = await db.query<{ famiglia: string; fatta_da: string; effetti: unknown[] }>(
      `select famiglia, fatta_da, effetti from distinta_correzioni where id = $1`, [correzione]);
    expect(traccia.rows[0].famiglia).toBe("rata_non_spezzata");
    expect(traccia.rows[0].fatta_da).toBe(UTENTE);
    expect(traccia.rows[0].effetti).toHaveLength(1);

    await db.query(`select public.distinta_correzione_disfa($1)`, [correzione]);
    const dopo = await db.query<{ n: number; importo: number }>(
      `select count(*)::int n, max(importo) importo from rate_fornitori
        where company_cost_id = (select company_cost_id from rate_fornitori where id = $1)`, [rataId]);
    expect(dopo.rows[0].n).toBe(1);
    expect(Number(dopo.rows[0].importo)).toBeCloseTo(43871.2, 2);
  });

  it("spezzando, propone l'accordo del fornitore — ma non lo scrive", async () => {
    const c = await confronto();
    const r = riga(c, "CAME SRL")!;
    const fatta = await db.query<{ v: { correzione_id: string; accordo: {
      fornitore: string; rate: number; giorni: number | null; metodo: string; da_scrivere: boolean } | null } }>(
      `select public.distinta_correggi($1, 'rata_non_spezzata', 'spezza_rata', $2::jsonb) as v`,
      [movimento, JSON.stringify({
        rata_id: r.nostro!.rata_id,
        importi: [14623.73, 14623.73, 14623.74],
        scadenze: ["2026-09-30", "2026-10-31", "2026-11-30"],
      })]);
    const accordo = fatta.rows[0].v.accordo!;
    expect(accordo.fornitore).toBe("CAME SRL");
    expect(accordo.rate).toBe(3);
    // 30/06 → 30/09: 92 giorni. È il solo numero che si può dedurre.
    expect(accordo.giorni).toBe(92);
    expect(accordo.metodo).toBe("riba");
    expect(accordo.da_scrivere).toBe(true);
    // Proposto, non scritto: la scheda del fornitore non è stata toccata.
    const forn = await db.query<{ termini_giorni: number | null; payment_method: string | null }>(
      `select termini_giorni, payment_method from suppliers where name = 'CAME SRL'`);
    expect(forn.rows[0].termini_giorni).toBeNull();
    expect(forn.rows[0].payment_method).toBeNull();
    await db.query(`select public.distinta_correzione_disfa($1)`, [fatta.rows[0].v.correzione_id]);
  });

  it("non cambia il totale del debito: gli importi devono fare la rata", async () => {
    const c = await confronto();
    const rataId = riga(c, "CAME SRL")!.nostro!.rata_id!;
    await expect(db.query(
      `select public.distinta_correggi($1, 'rata_non_spezzata', 'spezza_rata', $2::jsonb)`,
      [movimento, JSON.stringify({
        rata_id: rataId, importi: [10000, 10000],
        scadenze: ["2026-09-30", "2026-10-31"],
      })])).rejects.toThrow(/il totale non può cambiare/);
  });

  it("una scadenza inventata non passa: ne serve una per rata", async () => {
    const c = await confronto();
    const rataId = riga(c, "CAME SRL")!.nostro!.rata_id!;
    await expect(db.query(
      `select public.distinta_correggi($1, 'rata_non_spezzata', 'spezza_rata', $2::jsonb)`,
      [movimento, JSON.stringify({
        rata_id: rataId, importi: [14623.73, 14623.73, 14623.74], scadenze: ["2026-09-30"],
      })])).rejects.toThrow(/tante scadenze quante sono le rate/);
  });

  it("corregge il metodo, e la rata entra nella distinta", async () => {
    const prima = await confronto();
    const r = prima.righe.find((x) => x.loro?.numero === "844")!;
    expect(r.famiglia).toBe("metodo_sbagliato");
    const rataId = (r.nostro as { rata_id: string }).rata_id;
    await db.query(
      `select public.distinta_correggi($1, 'metodo_sbagliato', 'correggi_metodo', $2::jsonb)`,
      [movimento, JSON.stringify({ rata_id: rataId, metodo: "riba" })]);
    const metodo = await db.query<{ metodo: string }>(
      `select metodo from rate_fornitori where id = $1`, [rataId]);
    expect(metodo.rows[0].metodo).toBe("riba");
    // La scadenza del 25/09 cade nella finestra del 30/09: adesso la rata è
    // nella distinta e l'effetto si abbina.
    const dopo = await confronto();
    expect(dopo.righe.find((x) => x.loro?.numero === "844")?.stato).toBe("abbinata");
  });

  it("una differenza accettata esce da «da decidere» ma resta scritta", async () => {
    const prima = await confronto();
    const r = riga(prima, "KLASSE SRL")!;
    await db.query(
      `select public.distinta_correggi($1, 'nostra_rata_in_piu', 'accetta_senza_modifica', $2::jsonb)`,
      [movimento, JSON.stringify({
        rata_id: r.nostro!.rata_id, nota: "Non è partita: la presentiamo il mese prossimo",
      })]);
    const dopo = await confronto();
    const uguale = riga(dopo, "KLASSE SRL")!;
    expect(uguale.stato).toBe("spiegata");
    expect(uguale.prova).toContain("Non è partita");
    expect(dopo.da_decidere).toBeLessThan(prima.da_decidere);
  });

  it("senza il perché scritto non si accetta niente", async () => {
    const c = await confronto();
    await expect(db.query(
      `select public.distinta_correggi($1, 'fattura_mancante', 'accetta_senza_modifica', $2::jsonb)`,
      [movimento, JSON.stringify({ rata_id: riga(c, "CAME SRL")!.nostro!.rata_id })],
    )).rejects.toThrow(/con il perché scritto/);
  });

  it("la distinta non si chiude finché resta qualcosa da decidere", async () => {
    await expect(db.query(`select public.distinta_chiudi($1)`, [movimento]))
      .rejects.toThrow(/da decidere/);
  });

  it("la ritenuta si scrive da sé alla chiusura, con la sua traccia", async () => {
    // Un addebito tutto suo: una rata da 1.000 €, ritenuta 100, e la banca ne
    // ritira 900. Niente da decidere, quindi la chiusura può scrivere il netto.
    const forn = (await db.query<{ id: string }>(
      `insert into suppliers(company_id, name) values ($1, 'NETTO SRL') returning id`, [AZIENDA])).rows[0].id;
    const fatt = (await db.query<{ id: string }>(
      `insert into fatture_ricevute(company_id, fornitore_id, numero_fattura, totale_documento,
         netto_a_pagare, ritenuta_importo, bollo_importo, data_fattura)
       values ($1, $2, '900/R', 1000, 1000, 100, 0, '2026-08-31') returning id`,
      [AZIENDA, forn])).rows[0].id;
    const costo = (await db.query<{ id: string }>(
      `insert into company_costs(company_id, supplier_id) values ($1, $2) returning id`,
      [AZIENDA, forn])).rows[0].id;
    const rata = (await db.query<{ id: string }>(
      `insert into rate_fornitori(company_id, company_cost_id, fattura_ricevuta_id, numero,
         metodo, stato, scadenza, importo) values ($1, $2, $3, 1, 'riba', 'da_pagare', '2026-12-31', 1000)
       returning id`, [AZIENDA, costo, fatt])).rows[0].id;
    const mov = (await db.query<{ id: string }>(
      `insert into bank_transactions(company_id, booking_date, amount, description)
       values ($1, '2026-12-31', -900, 'RITIRO DISPOSIZIONE ELETTRONICA RIBA PER N. 0099') returning id`,
      [AZIENDA])).rows[0].id;
    // `distinta_abbina` legge mezzo schema (riconciliazioni, scadenze, prima
    // nota): qui si prova che la chiusura ci arrivi con le rate giuste.
    await db.exec(`create table prova_abbinate(movimento uuid, rate uuid[]);`);
    await db.exec(`
      -- Qualificata: la chiamante gira con search_path vuoto.
      create function distinta_abbina(p_movimento uuid, p_rate uuid[]) returns jsonb
        language sql as $$
          insert into public.prova_abbinate values (p_movimento, p_rate)
          returning jsonb_build_object('rate', cardinality(p_rate), 'importo', 900);
        $$;
    `);
    await db.query(
      `select public.distinta_documento_registra($1, 'contabile.pdf', 'pdf_visione', $2::jsonb, 'distinta', $3)`,
      [mov, JSON.stringify([{ numero: "900/R", fornitore: "NETTO SRL", importo: 900 }]), "9".repeat(64)]);

    const prima = await db.query<{ v: { da_decidere: number; righe: Riga[] } }>(
      `select public.distinta_confronto($1) as v`, [mov]);
    expect(prima.rows[0].v.da_decidere).toBe(0);
    expect(prima.rows[0].v.righe[0].famiglia).toBe("ritenuta_o_bollo");

    const esito = await db.query<{ v: { rate: number; correzioni_automatiche: number } }>(
      `select public.distinta_chiudi($1) as v`, [mov]);
    expect(esito.rows[0].v.correzioni_automatiche).toBe(1);
    expect(esito.rows[0].v.rate).toBe(1);

    const dopo = await db.query<{ importo: number; nota: string }>(
      `select importo, nota from rate_fornitori where id = $1`, [rata]);
    expect(Number(dopo.rows[0].importo)).toBeCloseTo(900, 2);
    expect(dopo.rows[0].nota).toContain("Netto a pagare");
    const traccia = await db.query<{ n: number }>(
      `select count(*)::int n from distinta_correzioni
        where movimento_id = $1 and azione = 'scrivi_netto' and disfatta_il is null`, [mov]);
    expect(traccia.rows[0].n).toBe(1);
    const passate = await db.query<{ n: number }>(`select count(*)::int n from prova_abbinate`);
    expect(passate.rows[0].n).toBe(1);
  });

  it("un effetto di un altro addebito non entra nella traccia", async () => {
    const altro = await db.query<{ id: string }>(
      `insert into bank_transactions(company_id, booking_date, amount, description)
       values ($1, '2026-11-02', -500, 'RITIRO DISPOSIZIONE ELETTRONICA RIBA PER N. 0030') returning id`,
      [AZIENDA]);
    const c = await confronto();
    await expect(db.query(
      `select public.distinta_correggi($1, 'nostra_rata_in_piu', 'accetta_senza_modifica', $2::jsonb)`,
      [altro.rows[0].id, JSON.stringify({
        rata_id: riga(c, "CAME SRL")!.nostro!.rata_id, nota: "prova",
        effetti: [{ id: (await db.query<{ id: string }>(
          `select id from distinta_effetti_documento limit 1`)).rows[0].id }],
      })])).rejects.toThrow(/non appartiene a questo addebito/);
  });
});
