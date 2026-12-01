/**
 * Le scadenze scritte a parole nella causale di una fattura ricevuta (30/11/2026).
 *
 * Il lettore gira davvero, su PGlite, con le causali vere dei fornitori di
 * Impresa Vulcano: quelle di CANDIANI, che scrive le Ri.Ba. nella causale, e le
 * trappole degli altri, dove una data vicino alla parola «scadenza» è la
 * polizza, la licenza o un DDT. Una data sbagliata è peggio di nessuna data.
 */
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { linkFonteScadenza, scadenzaDaFatturaDaRegistrare, scadenzaDaFonte } from "@/lib/finance/fontiScadenzario";
import type { Scadenza } from "@/hooks/useScadenzario";

const sql = readFileSync("supabase/migrations/20290706100000_scadenze_da_causale_lettore.sql", "utf8");

let db: PGlite;
type Rata = { scadenza: string; importo: number };

async function leggi(causale: string, dataFattura: string, totale: number | null): Promise<Rata[]> {
  const r = await db.query<{ rate: Rata[] }>(
    "select public.scadenze_da_causale($1, $2::date, $3::numeric) as rate",
    [causale, dataFattura, totale],
  );
  return r.rows[0].rate;
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec("create role anon; create role authenticated; create role service_role;");
  await db.exec(sql);
});
afterAll(async () => { await db?.close(); });

describe("scadenze_da_causale: quello che legge", () => {
  it("due Ri.Ba. a metà, come le scrive CANDIANI", async () => {
    expect(await leggi(
      "Pagamento tramite RI.BA  con scadenza 31/01/27  per euro 8800,00 con scadenza 28/02/27 per euro 8800,00",
      "2026-11-19", 17600,
    )).toEqual([
      { scadenza: "2027-01-31", importo: 8800 },
      { scadenza: "2027-02-28", importo: 8800 },
    ]);
  });

  it("legge anche con gli errori di battitura del fornitore («scandente», «scandenza»)", async () => {
    expect(await leggi(
      "Pagamento tramite  ri.ba      euro  3155,00   scandente il  31/05/26    ed   euro  3155,00 scadente il 30/04/26",
      "2026-01-22", 6310,
    )).toEqual([
      { scadenza: "2026-05-31", importo: 3155 },
      { scadenza: "2026-04-30", importo: 3155 },
    ]);
  });

  it("l'anno che manca lo deduce dalla data della fattura", async () => {
    expect(await leggi(
      "Pagamento tramite RI.BA  con scadenza 30/09  euro 1495,00  e scadenza 31/10  EURO 1495,00",
      "2026-07-24", 2990,
    )).toEqual([
      { scadenza: "2026-09-30", importo: 1495 },
      { scadenza: "2026-10-31", importo: 1495 },
    ]);
  });

  it("un importo senza decimali va bene, e i due importi possono essere diversi", async () => {
    expect(await leggi(
      "Pagamento tramite RIBA con scadenza 11/01/27  euro 2025    e   con scadenza  31/01/27   euro 2025,00",
      "2026-10-12", 4050,
    )).toEqual([
      { scadenza: "2027-01-11", importo: 2025 },
      { scadenza: "2027-01-31", importo: 2025 },
    ]);
    expect(await leggi(
      "Pagamento tramite RI.BA con scadenza 31/12/26  per euro 4514,00   con scadenza 31/01/27 per euro 4515,00",
      "2026-10-30", 9029,
    )).toEqual([
      { scadenza: "2026-12-31", importo: 4514 },
      { scadenza: "2027-01-31", importo: 4515 },
    ]);
  });

  it("una data sola senza importi vale per la rata intera", async () => {
    expect(await leggi("Pagamento tramite RI.BA  con scadenza 31/05/26", "2026-03-09", 141))
      .toEqual([{ scadenza: "2026-05-31", importo: 141 }]);
  });
});

describe("scadenze_da_causale: quello che rifiuta", () => {
  const vuoto: Rata[] = [];

  it("la scadenza della polizza non è la scadenza del pagamento", async () => {
    expect(await leggi(
      "PRESTAZIONE DI INTERMEDIAZIONE ASSICURATIVA 30/223557231 HE749NF - SCADENZA PERIODO ASSICURATIVO: 30/04/2027",
      "2026-11-09", 125,
    )).toEqual(vuoto);
  });

  it("«Scadenza Rimessa Diretta» non ha nessuna data", async () => {
    expect(await leggi("Tipo Pagamento   Rimessa Diretta       Scadenza   Rimessa Diretta", "2026-04-07", 369.29))
      .toEqual(vuoto);
  });

  it("le date dei DDT nelle descrizioni non sono scadenze", async () => {
    expect(await leggi("Pagamento lavori da documento di trasporto del 23.10.2026 con scadenza 23.10.2026", "2026-10-30", 4000))
      .toEqual(vuoto);
  });

  it("la licenza che scade non c'entra col pagamento", async () => {
    expect(await leggi("Pagamento abbonamento con scadenza licenza 06/09/2027", "2026-09-07", 242.78)).toEqual(vuoto);
  });

  it("se la somma degli importi non fa il totale, non si scrive niente", async () => {
    expect(await leggi(
      "Pagamento tramite RI.BA con scadenza 31/01/27 per euro 1000,00 con scadenza 28/02/27 per euro 1000,00",
      "2026-11-19", 17600,
    )).toEqual(vuoto);
  });

  it("una scadenza non può precedere la fattura", async () => {
    expect(await leggi("Pagamento con scadenza 31/01/26 per euro 100,00", "2026-11-19", 100)).toEqual(vuoto);
  });

  it("tre date e due importi non si accoppiano", async () => {
    expect(await leggi(
      "Pagamento con scadenza 31/01/27 euro 50,00 scadenza 28/02/27 euro 50,00 scadenza 31/03/27",
      "2026-11-19", 100,
    )).toEqual(vuoto);
  });

  it("senza il totale del documento non c'è prova, quindi non si legge", async () => {
    expect(await leggi("Pagamento tramite RI.BA con scadenza 31/01/27", "2026-11-19", null)).toEqual(vuoto);
  });

  it("un testo che non parla di pagamento non si guarda nemmeno", async () => {
    expect(await leggi("Rep. 61464 del 19/02/2026 - Estratto certificato con scadenza 19/02/2027", "2026-02-23", 101.67))
      .toEqual(vuoto);
  });

  it("una data impossibile ferma tutto, non si corregge a caso", async () => {
    expect(await leggi("Pagamento con scadenza 31/13/27 per euro 100,00", "2026-11-19", 100)).toEqual(vuoto);
  });
});

describe("le fatture non registrate nello scadenzario", () => {
  const riga = (p: Partial<Scadenza>) => ({ auto_source: null, cost_id: null, order_id: null, fattura_ricevuta_id: null, ...p }) as Scadenza;

  it("una riga che viene da una fattura è una fonte, come il costo e la commessa", () => {
    expect(scadenzaDaFonte(riga({ auto_source: "fonte_fattura" }))).toBe(true);
    expect(scadenzaDaFonte(riga({ auto_source: "fonte_costo" }))).toBe(true);
    expect(scadenzaDaFonte(riga({ auto_source: null }))).toBe(false);
  });

  it("si apre sulla fattura ricevuta, dove si registra o si mette la data", () => {
    const s = riga({ auto_source: "fonte_fattura", fattura_ricevuta_id: "0f2a1b3c-0000-4000-a000-000000000001" });
    expect(scadenzaDaFatturaDaRegistrare(s)).toBe(true);
    expect(linkFonteScadenza(s)).toBe(
      "/azienda/documenti/fatture-ricevute?fattura=0f2a1b3c-0000-4000-a000-000000000001");
  });

  it("senza l'id della fattura non si inventa un link", () => {
    const s = riga({ auto_source: "fonte_fattura" });
    expect(scadenzaDaFatturaDaRegistrare(s)).toBe(false);
    expect(linkFonteScadenza(s)).toBeNull();
  });

  it("il costo e la commessa continuano a portare dove portavano", () => {
    expect(linkFonteScadenza(riga({ auto_source: "fonte_costo", cost_id: "c1" }))).toBe("/azienda/costi?costo=c1");
    expect(linkFonteScadenza(riga({ auto_source: "fonte_commessa", order_id: "o1" }))).toBe("/azienda/ordini/o1");
  });
});
