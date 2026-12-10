/**
 * Il lettore dei riferimenti scritti dentro una nota di credito ricevuta (30/11/2026),
 * provato sulla migrazione vera in un Postgres in memoria (PGlite).
 *
 * I testi sono quelli veri dei fornitori di Impresa Vulcano, comprese le trappole: le
 * bolle, i contratti, le norme, le misure e le note che citano sé stesse. Un lettore che
 * prende un numero di troppo è peggio del buco che colma, perché riduce un debito che
 * esiste.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";

const pg = new PGlite();

interface Riferimento { numero: string; data: string | null; modo: string; frase: string }

const leggi = async (testo: string, numeroNota: string | null, dataNota: string): Promise<Riferimento[]> =>
  (await pg.query<{ x: Riferimento[] }>(
    "select public.nota_credito_riferimenti_dal_testo($1, $2, $3) as x", [testo, numeroNota, dataNota],
  )).rows[0].x;

beforeAll(async () => {
  await pg.exec("create role anon; create role authenticated; create role service_role;");
  await pg.exec(readFileSync("supabase/migrations/20290709100000_nota_credito_riferimenti_dal_testo.sql", "utf8"));
});

describe("le frasi vere dei fornitori", () => {
  it("CANDIANI: «STORNO TOTALE FATT. NR. 822 DEL 23/06/26», senza raccogliere la norma", async () => {
    const r = await leggi(
      "STORNO TOTALE FATT. NR. 822 DEL 23/06/26  PER ERRATA FATTURAZIONE \n**Nota di accredito emessa in reverse charge art.17 comma 6 lett. A TER DPR 633/72 inversione contabile***",
      "968", "2026-08-03",
    );
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ numero: "822", data: "2026-06-23", modo: "totale" });
    expect(r[0].frase).toContain("822");
  });

  it("GALIMBERTI: «a storno totale ns. ft. n. 650 del 29.05.2026», con i punti nella data", async () => {
    const r = await leggi(
      "NOTA DI ACCREDITO A storno totale ns. ft. n. 650 del 29.05.2026 per errata imputazione IVA  relativa al vs. cantiere in Via 12 Novembre a Castano Primo\nper un totale di",
      "FTV/00681", "2026-05-29",
    );
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ numero: "650", data: "2026-05-29", modo: "totale" });
  });

  it("GALIMBERTI: lo storno parziale si dichiara parziale", async () => {
    const r = await leggi(
      "NOTA DI ACCREDITO  a storno parziale della ns. ft. n. 682 del 29.05.2026  relativa al vs. cantiere in Via 12 Novembre a Castano Primo per quota non dovuta\nper un totale di",
      "FTV/00729", "2026-06-19",
    );
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ numero: "682", data: "2026-05-29", modo: "parziale" });
  });

  it("CRIVELLI: «VEDI NOSTRA FT. I/100050 DEL 26/03/2026», e «FATTURAZIONE» non è una fattura", async () => {
    const r = await leggi(
      "TERRAE BEIGE RETT.120X120 9MM 018090041 NOTA DI CREDITO PER ERRATA FATTURAZIONE VEDI NOSTRA FT. I/100050 DEL 26/03/2026 .\nTERRAE MATTON RETT 120X120 9MM018090044",
      "100052", "2026-03-30",
    );
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ numero: "I/100050", data: "2026-03-26" });
  });

  it("HABITAT: «NOTA DI CREDITO RELATIVA ALLA FATTURA NUMERO 36», senza data", async () => {
    const r = await leggi("NOTA DI CREDITO RELATIVA ALLA FATTURA NUMERO 36", "56/EL", "2026-07-31");
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ numero: "36", data: null, modo: "generico" });
  });

  it("FERRO E METALLI: «Storno parziale fattura 248/A del 31/03/2026», numero con la lettera", async () => {
    const r = await leggi("Storno parziale fattura 248/A del 31/03/2026 per errato riferimento formulario", "4", "2026-03-31");
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ numero: "248/A", data: "2026-03-31", modo: "parziale" });
  });

  it("KLASSE: due fatture citate in due righe, entrambe lette", async () => {
    const r = await leggi(
      "Rif. ns. ft.3310 del 31/07/26\nStorno parziale delle pulizie\ndal 27/07/2026 al 26/08/2026\nRif. ns. ft.3566 del 31/08/26",
      "4252", "2026-10-14",
    );
    expect(r.map((x) => x.numero)).toEqual(["3310", "3566"]);
    expect(r.map((x) => x.data)).toEqual(["2026-07-31", "2026-08-31"]);
  });

  it("KLASSE: «Rif. ft.944 del 12/03/2026» anche senza la parola storno", async () => {
    const r = await leggi(
      "Rif. ft.944 del 12/03/2026\nAccredito per mancata applicazione sconto\nTubo polietil PE100 PN16 rtl 100 ml",
      "1078", "2026-03-24",
    );
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ numero: "944", data: "2026-03-12" });
  });
});

describe("le trappole: un numero che non prova niente non si prende", () => {
  it("le bolle non sono fatture", async () => {
    const r = await leggi(
      "Rif. ddt 3476 del 14/04/2026\nBancale Ytong a rendere se reso - accredito  /cad 3,00 + iva\nRif. ddt 5001 del 25/05/2026",
      "2821", "2026-06-30",
    );
    expect(r).toEqual([]);
  });

  it("una bolla e una fattura nella stessa nota: entra solo la fattura", async () => {
    const r = await leggi(
      "Rif. ns. Ft 949 del 12/03/26\nRif. ns. ddt 1818 del 02/03/2026\nStorno per merce danneggiata\nCunetta all'italiana da 300mm - 300xh100x1000 mm",
      "1063", "2026-03-20",
    );
    expect(r.map((x) => x.numero)).toEqual(["949"]);
  });

  it("rate, contratti e scadenze non sono fatture", async () => {
    const r = await leggi(
      "Rata n. 16 del 01/10/2026 - Contratto n. 5415162 - Competenza dal 01/10/2026 al 31/12/2026\nRimborso spese di incasso - Contratto n. 5415162 - Scadenza 01/10/2026",
      "300203/2026/01", "2026-10-27",
    );
    expect(r).toEqual([]);
  });

  it("misure, codici articolo e taglie non sono fatture", async () => {
    expect(await leggi("BLOCCO POROTHERM 30X24X19  (60)", "FV78-2600767", "2026-11-02")).toEqual([]);
    expect(await leggi(
      "GINGTTO Jeans Skinny Uomo Slim Fit Super Stretch Denim Pantaloni Elasticizzati Casual Nero 34W/30L",
      "IT6V6WABEC", "2026-02-14",
    )).toEqual([]);
  });

  it("una commessa citata con la bolla non è una fattura", async () => {
    const r = await leggi(
      "RESO CON VOSTRO DDT.2 DEL 03/06/2026 CANTIERE MAGNAGO VIA MAZZOLARI - COMMESSA N.25000059 . SAND SQ. 60X60",
      "214", "2026-06-17",
    );
    expect(r).toEqual([]);
  });

  it("una nota che cita sé stessa non storna sé stessa", async () => {
    const testo = "NOTA DI CREDITO a storno della ns. fattura 2602062 del 07/05/2026";
    expect(await leggi(testo, "2602062", "2026-05-07")).toEqual([]);
    // Lo stesso numero di un'altra nota, invece, resta un riferimento da provare.
    expect((await leggi(testo, "999", "2026-05-07")).map((x) => x.numero)).toEqual(["2602062"]);
  });

  it("una data successiva alla nota non è la data della fattura stornata", async () => {
    const r = await leggi("Storno totale fattura 999 del 31/12/2027", "5", "2026-05-07");
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ numero: "999", data: null });
  });

  it("una data impossibile si butta, il numero resta", async () => {
    const r = await leggi("Storno totale fattura 777 del 31/02/2026", "5", "2026-05-07");
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ numero: "777", data: null });
  });

  it("«FATTURAZIONE» da sola non apre nessun riferimento", async () => {
    expect(await leggi("NOTA DI CREDITO PER ERRATA FATTURAZIONE 2026 SENZA ALTRO", "7", "2026-05-07")).toEqual([]);
  });

  it("la parola che lega e la fattura devono stare sulla stessa riga", async () => {
    expect(await leggi("Rif. ns. ordine\nfattura di cortesia allegata", "8", "2026-05-07")).toEqual([]);
  });

  it("un numero nudo, senza la parola fattura, non vale", async () => {
    expect(await leggi("Storno totale 822 del 23/06/26 per errata fatturazione", "9", "2026-08-03")).toEqual([]);
  });

  it("una fattura citata senza niente che la leghi alla nota non vale", async () => {
    expect(await leggi("Fattura 822 del 23/06/26", "9", "2026-08-03")).toEqual([]);
  });

  it("testo vuoto o assente: niente", async () => {
    expect(await leggi("", "9", "2026-08-03")).toEqual([]);
    expect(await leggi("   \n  ", "9", "2026-08-03")).toEqual([]);
  });

  it("lo stesso numero citato due volte si propone una volta sola", async () => {
    const r = await leggi("Storno parziale fattura 100 del 01/02/2026\nRif. ns. ft. 100 del 01/02/2026", "9", "2026-03-01");
    expect(r.map((x) => x.numero)).toEqual(["100"]);
  });
});
