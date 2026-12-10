/**
 * L'accordo di pagamento del fornitore: proposto, non inventato (30/11/2026).
 *
 * Le due funzioni girano davvero, su PGlite, con i casi veri di Impresa
 * Vulcano. La guardia che conta è quella di CANDIANI: dai pagamenti registrati
 * si deduceva «90 giorni fine mese», ma le sue fatture dichiarano DUE rate a
 * 60 e 90 giorni — scrivere quell'accordo a macchina avrebbe messo una data
 * finta su 81 mila euro. Qui la proposta, in quel caso, NON si dà.
 */
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const sqlProposte = readFileSync(
  "supabase/migrations/20290710300000_accordi_fornitori_proposte.sql",
  "utf8",
);
const sqlImmediato = readFileSync(
  "supabase/migrations/20290710100000_pagamento_immediato_da_testo.sql",
  "utf8",
);

let db: PGlite;

type Giudizio = {
  prove: number;
  rateizzate: number;
  mediana?: number;
  giorni?: number;
  fine_mese?: boolean;
  azzeccate?: number;
  a_fine_mese?: number;
  concordi: boolean;
  motivo: string;
};
type Osservazione = { data: string; scadenza: string };

async function giudica(oss: Osservazione[], rateizzate = 0): Promise<Giudizio> {
  const r = await db.query<{ esito: Giudizio }>(
    "select public.accordo_da_scadenze($1::jsonb, $2::int) as esito",
    [JSON.stringify(oss), rateizzate],
  );
  return r.rows[0].esito;
}

type Immediato = { scadenza: string; importo: number; gia_pagata: boolean; frase: string };
async function immediato(
  testi: string[],
  dataFattura = "2026-06-17",
  totale: number | null = 32.94,
): Promise<Immediato[]> {
  const r = await db.query<{ rate: Immediato[] }>(
    "select public.pagamento_immediato_da_testo($1::text[], $2::date, $3::numeric) as rate",
    [testi, dataFattura, totale],
  );
  return r.rows[0].rate;
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec("create role anon; create role authenticated; create role service_role;");
  // `accordi_fornitori_proposte` nomina tabelle che qui non ci sono: plpgsql
  // non le risolve alla creazione, quindi il file si applica intero e noi
  // proviamo il giudizio, che di tabelle non sa niente.
  await db.exec(sqlImmediato);
  await db.exec(sqlProposte);
});
afterAll(async () => {
  await db?.close();
});

describe("accordo_da_scadenze: quando la proposta si dà", () => {
  it("cinque fatture a 60 giorni fine mese: propone proprio quella regola", async () => {
    const g = await giudica([
      { data: "2026-01-15", scadenza: "2026-03-31" },
      { data: "2026-02-10", scadenza: "2026-04-30" },
      { data: "2026-03-05", scadenza: "2026-05-31" },
      { data: "2026-04-20", scadenza: "2026-06-30" },
      { data: "2026-05-28", scadenza: "2026-07-31" },
    ]);
    expect(g.concordi).toBe(true);
    expect(g.giorni).toBe(60);
    expect(g.fine_mese).toBe(true);
    expect(g.azzeccate).toBe(5);
    // Il perché, con la mediana e le prove: è quello che legge chi conferma.
    expect(g.motivo).toBe(
      "mediana 75 giorni su 5 fatture, tutte a fine mese — la regola «60 giorni fine mese» azzecca 5 scadenze su 5",
    );
  });

  it("la mediana da sola sbaglierebbe: 46 giorni osservati sono «30 giorni fine mese»", async () => {
    const g = await giudica([
      { data: "2026-01-15", scadenza: "2026-02-28" },
      { data: "2026-02-10", scadenza: "2026-03-31" },
      { data: "2026-03-05", scadenza: "2026-04-30" },
      { data: "2026-04-20", scadenza: "2026-05-31" },
    ]);
    expect(g.mediana).toBe(46);
    expect([g.giorni, g.fine_mese]).toEqual([30, true]);
    expect(g.azzeccate).toBe(4);
    expect(g.concordi).toBe(true);
  });

  it("pagamento contestuale: zero giorni si legge «alla data della fattura», non «0 giorni»", async () => {
    const g = await giudica([
      { data: "2026-03-02", scadenza: "2026-03-02" },
      { data: "2026-05-11", scadenza: "2026-05-11" },
      { data: "2026-09-30", scadenza: "2026-09-30" },
    ]);
    expect(g.concordi).toBe(true);
    expect([g.giorni, g.fine_mese]).toEqual([0, false]);
    expect(g.motivo).toContain("la regola «alla data della fattura» azzecca 3 scadenze su 3");
  });

  it("quattro su cinque bastano: una fattura fuori riga non ferma l'accordo", async () => {
    const g = await giudica([
      { data: "2026-01-15", scadenza: "2026-02-14" },
      { data: "2026-02-10", scadenza: "2026-03-12" },
      { data: "2026-03-05", scadenza: "2026-04-04" },
      { data: "2026-04-20", scadenza: "2026-05-20" },
      { data: "2026-05-28", scadenza: "2026-08-26" },
    ]);
    expect(g.azzeccate).toBe(4);
    expect(g.prove).toBe(5);
    expect(g.concordi).toBe(true);
    expect(g.giorni).toBe(30);
  });
});

describe("accordo_da_scadenze: quando NON si dà (ed è l'esito giusto)", () => {
  it("CANDIANI: una sola fattura a rata unica e ventiquattro a più rate", async () => {
    const g = await giudica([{ data: "2026-11-19", scadenza: "2027-02-28" }], 24);
    expect(g.concordi).toBe(false);
    expect(g.motivo).toContain("24 fatture con più rate");
    expect(g.motivo).toContain("non concordi: chiedi al fornitore");
  });

  it("tutte le fatture a più rate: nessuna prova, e si dice perché", async () => {
    const g = await giudica([], 5);
    expect(g.prove).toBe(0);
    expect(g.concordi).toBe(false);
    expect(g.motivo).toBe(
      "5 fatture, tutte a più rate: il piano cambia da fattura a fattura — non concordi: chiedi al fornitore",
    );
  });

  it("nessuna fattura dichiara una scadenza: niente da proporre", async () => {
    const g = await giudica([]);
    expect(g.prove).toBe(0);
    expect(g.concordi).toBe(false);
    expect(g.motivo).toBe(
      "nessuna fattura dichiara una scadenza — non concordi: chiedi al fornitore",
    );
  });

  it("due fatture concordi non bastano: le prove sono troppo poche", async () => {
    const g = await giudica([
      { data: "2026-01-15", scadenza: "2026-02-14" },
      { data: "2026-02-10", scadenza: "2026-03-12" },
    ]);
    expect(g.azzeccate).toBe(2);
    expect(g.prove).toBe(2);
    expect(g.concordi).toBe(false);
    expect(g.motivo).toContain("mediana 30 giorni su 2 fatture");
  });

  it("tre su quattro sono prove discordi: 0,75 non arriva a 4 su 5", async () => {
    const g = await giudica([
      { data: "2026-01-15", scadenza: "2026-02-14" },
      { data: "2026-02-10", scadenza: "2026-03-12" },
      { data: "2026-03-05", scadenza: "2026-04-04" },
      { data: "2026-04-20", scadenza: "2026-07-19" },
    ]);
    expect(g.azzeccate).toBe(3);
    expect(g.concordi).toBe(false);
  });

  it("una sola fattura a più rate su quattro prove ferma la proposta", async () => {
    const g = await giudica(
      [
        { data: "2026-01-15", scadenza: "2026-02-14" },
        { data: "2026-02-10", scadenza: "2026-03-12" },
        { data: "2026-03-05", scadenza: "2026-04-04" },
        { data: "2026-04-20", scadenza: "2026-05-20" },
      ],
      1,
    );
    expect(g.azzeccate).toBe(4);
    expect(g.concordi).toBe(false);
    expect(g.motivo).toContain("1 fattura con più rate");
  });

  it("scadenze sparse: nessuna regola le spiega, e la proposta non arriva", async () => {
    const g = await giudica([
      { data: "2026-01-15", scadenza: "2026-01-25" },
      { data: "2026-02-10", scadenza: "2026-03-15" },
      { data: "2026-03-05", scadenza: "2026-04-07" },
      { data: "2026-04-20", scadenza: "2026-06-06" },
      { data: "2026-05-28", scadenza: "2026-08-27" },
    ]);
    expect(g.concordi).toBe(false);
    expect(g.azzeccate).toBeLessThan(4);
  });

  it("osservazioni malformate non diventano una proposta", async () => {
    const r = await db.query<{ esito: Giudizio }>(
      "select public.accordo_da_scadenze('{\"non\":\"un array\"}'::jsonb) as esito",
    );
    expect(r.rows[0].esito.prove).toBe(0);
    expect(r.rows[0].esito.concordi).toBe(false);
  });
});

describe("pagamento_immediato_da_testo: le frasi dei fornitori veri", () => {
  it("«Pagamento alla ricezione» (CT Srl, TAICO): scadenza alla data della fattura", async () => {
    const r = await immediato(["Pagamento alla ricezione"], "2026-09-25", 25.73);
    expect(r).toEqual([
      {
        scadenza: "2026-09-25",
        importo: 25.73,
        gia_pagata: false,
        frase: "pagamento alla ricezione",
      },
    ]);
  });

  it("«Rimessa Diretta» (BARLOCCO), scritta dentro una riga del dettaglio", async () => {
    const r = await immediato(
      [
        "N.OL   26C00312",
        "RICERCA GUASTO DIAGNOSI - 5 SUL VEICOLO",
        "Tipo Pagamento   Rimessa Diretta       Scadenza   Rimessa Diretta",
      ],
      "2026-02-18",
      117.12,
    );
    expect(r).toHaveLength(1);
    expect(r[0].scadenza).toBe("2026-02-18");
    expect(r[0].gia_pagata).toBe(false);
  });

  it("«FATTURA GIA' PAGATA» (ARUBA): si segnala, non si registra un pagamento", async () => {
    const r = await immediato(["FATTURA GIA' PAGATA"]);
    expect(r[0].gia_pagata).toBe(true);
    expect(r[0].scadenza).toBe("2026-06-17");
  });

  it("«Scadenza Bonifico» (BARLOCCO D26/00029) non dice niente: nessuna scadenza", async () => {
    expect(
      await immediato(["Tipo Pagamento   Bonifico Bancario       Scadenza   Bonifico"]),
    ).toEqual([]);
  });

  it("un rinvio in giorni o a fine mese non è un pagamento immediato", async () => {
    expect(await immediato(["Pagamento a 30 giorni data fattura"])).toEqual([]);
    expect(await immediato(["Pagamento alla consegna 60 gg fine mese"])).toEqual([]);
  });

  it("una data nel testo lo esclude: quel testo lo legge la causale, non questo", async () => {
    expect(
      await immediato(["Pagamento alla ricezione entro il 31/12/2026"]),
    ).toEqual([]);
    // Le righe dei DDT sono piene di date che non c'entrano niente.
    expect(await immediato(["DDT 19.02.2026 - rimessa diretta"])).toEqual([]);
  });

  it("«non ancora pagata» è il contrario, e non passa", async () => {
    expect(await immediato(["Fattura non ancora pagata"])).toEqual([]);
    expect(await immediato(["Importo da pagare in contanti"])).toEqual([]);
  });

  it("senza la data della fattura o senza il totale non si inventa niente", async () => {
    const senzaData = await db.query<{ rate: Immediato[] }>(
      "select public.pagamento_immediato_da_testo(array['Pagamento alla ricezione'], null, 10) as rate",
    );
    expect(senzaData.rows[0].rate).toEqual([]);
    expect(await immediato(["Pagamento alla ricezione"], "2026-09-25", null)).toEqual([]);
  });

  it("niente testi, nessuna scadenza", async () => {
    expect(await immediato([])).toEqual([]);
    expect(await immediato(["", "   "])).toEqual([]);
  });
});
