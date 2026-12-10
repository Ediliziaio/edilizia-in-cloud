// Le tre regole fiscali degli acquisti, eseguite sul Postgres vero (PGlite) prendendo il
// codice SQL dalle migrazioni, non da una copia: se una migrazione cambia, questa prova
// cambia con lei.
//   L25 aliquota del reverse charge  — 20290723100000
//   L11 termine di detrazione        — 20290723110000
//   L6  regola del 15 del mese dopo  — 20290723120000
// Sono le funzioni PURE, quelle che decidono. Il motore `liquidazione_iva_periodo` non è
// qui: l'impianto PGlite ne monta una versione del 2028, e le migrazioni lo correggono per
// sostituzione testuale sul corpo di produzione. Il motore è stato provato in transazioni
// annullate sui dati veri, ed è scritto nelle migrazioni.
import { PGlite } from "@electric-sql/pglite";
import { describe, it, expect, beforeAll } from "vitest";
import { readFileSync } from "node:fs";

/** Il blocco `CREATE OR REPLACE FUNCTION public.<nome>(…) AS $fn$ … $fn$;` di una migrazione. */
function funzione(migrazione: string, nome: string): string {
  const sql = readFileSync(`supabase/migrations/${migrazione}.sql`, "utf8");
  const inizio = sql.indexOf(`CREATE OR REPLACE FUNCTION public.${nome}(`);
  if (inizio < 0) throw new Error(`${nome} non è in ${migrazione}`);
  const corpo = sql.indexOf("$fn$", inizio);
  const fine = sql.indexOf("$fn$;", corpo + 4);
  if (corpo < 0 || fine < 0) throw new Error(`${nome}: corpo non delimitato da $fn$`);
  return sql.slice(inizio, fine + 5);
}

let db: PGlite;
const uno = async <T>(q: string, p: unknown[] = []) =>
  (await db.query<Record<string, T>>(q, p)).rows[0];

beforeAll(async () => {
  db = new PGlite();
  // iva_codici serve solo a iva_rc_aliquota: le colonne che legge, non una di più.
  await db.exec(`create table iva_codici(
    company_id uuid, codice text, aliquota numeric(5,2), attivo boolean default true)`);
  await db.exec(funzione("20290723100000_iva_reverse_charge_aliquota_non_presunta", "iva_rc_aliquota"));
  await db.exec(funzione("20290723110000_iva_termine_detrazione_due_anni", "iva_detrazione_scadenza"));
  await db.exec(funzione("20290723110000_iva_termine_detrazione_due_anni", "iva_detrazione_stato"));
  await db.exec(funzione("20290723120000_iva_regola_del_quindici_e_movimenti_a_cavallo", "iva_competenza_il"));
  await db.exec(funzione("20290723120000_iva_regola_del_quindici_e_movimenti_a_cavallo", "iva_registrazione_il"));
  await db.exec(funzione("20290723120000_iva_regola_del_quindici_e_movimenti_a_cavallo", "data_detrazione_iva"));
  await db.exec(
    `insert into iva_codici values
       ('10000000-0000-4000-8000-000000000001','4RE',4,true),
       ('10000000-0000-4000-8000-000000000001','10RE',10,true),
       ('10000000-0000-4000-8000-000000000001','22RE',22,false)`,
  );
}, 60000);

const azienda = "10000000-0000-4000-8000-000000000001";
const altra = "20000000-0000-4000-8000-000000000001";
/** L'aliquota come numero, o null quando è ignota: la scala di numeric(5,2) qui non conta. */
const numero = (v: string | null) => (v === null ? null : Number(v));
const rc = async (aliquotaDocumento: number | null, riga: object | null) =>
  numero((await uno<string | null>("select iva_rc_aliquota($1,$2,$3)::text as a", [
    azienda,
    aliquotaDocumento,
    riga && JSON.stringify(riga),
  ])).a);

describe("L25 — l'aliquota del reverse charge si prende, non si presume", () => {
  it("l'aliquota sul documento vince su tutto", async () => {
    expect(await rc(4, { aliquota: "22" })).toBe(4);
  });

  it("senza documento vale l'aliquota della riga, se maggiore di zero", async () => {
    expect(await rc(null, { aliquota: "10" })).toBe(10);
    expect(await rc(null, { aliquota_iva: "4" })).toBe(4);
  });

  it("l'aliquota «0» del riepilogo in reverse charge non è un'aliquota", async () => {
    // È il caso vero: le due fatture di GRASSI VINCENZO, natura N6.3, aliquota «0».
    expect(await rc(null, { natura: "N6.3", aliquota: "0" })).toBeNull();
  });

  it("il codice IVA della riga si risolve sull'anagrafica dell'azienda", async () => {
    expect(await rc(null, { natura: "N6.3", aliquota: "0", codice_iva: "4re" })).toBe(4);
    expect(await rc(null, { natura: "N6.3", codice: "10RE" })).toBe(10);
  });

  it("un codice disattivato, di un'altra azienda o sconosciuto non vale", async () => {
    expect(await rc(null, { codice_iva: "22RE" })).toBeNull();
    expect(
      numero((await uno<string | null>("select iva_rc_aliquota($1,null,$2)::text as a", [
        altra,
        JSON.stringify({ codice_iva: "4RE" }),
      ])).a),
    ).toBeNull();
    expect(await rc(null, { codice_iva: "MAI-VISTO" })).toBeNull();
  });

  it("senza niente da cui prenderla resta ignota: non diventa 22", async () => {
    expect(await rc(null, null)).toBeNull();
    expect(await rc(0, {})).toBeNull();
  });
});

describe("L11 — il termine di detrazione dei due anni", () => {
  const stato = async (anno: number, oggi = "2026-11-30") =>
    (await uno<string>("select iva_detrazione_stato($1,$2::date)::text as s", [anno, oggi])).s;

  it("la scadenza è il 30 aprile del terzo anno dopo", async () => {
    // Diritto 2026 → dichiarazione del 2028 → da presentare entro il 30/04/2029.
    expect((await uno<string>("select iva_detrazione_scadenza(2026)::text as d")).d).toBe("2029-04-30");
  });

  it("scaduto sotto entrambe le regole: fuori termine", async () => {
    expect(await stato(2022)).toBe("fuori_termine");
    expect(await stato(2023)).toBe("fuori_termine");
  });

  it("diritto fino al 2025: termine incerto, perché manca la transitoria", async () => {
    // Il termine vecchio era già scaduto il 12/08/2026 e il D.Lgs. 148/2026 non dice se
    // quello nuovo lo recuperi: non si decide qui.
    expect(await stato(2024)).toBe("termine_incerto");
    expect(await stato(2025)).toBe("termine_incerto");
  });

  it("dal 2026 il dubbio non c'è: il termine nuovo si applica", async () => {
    expect(await stato(2026)).toBe("in_termine");
    expect(await stato(2027)).toBe("in_termine");
  });

  it("negli ultimi novanta giorni avvisa che sta scadendo", async () => {
    expect(await stato(2026, "2029-02-01")).toBe("in_scadenza");
    expect(await stato(2026, "2029-04-30")).toBe("in_scadenza");
    expect(await stato(2026, "2029-05-01")).toBe("fuori_termine");
  });

  it("senza anno non inventa uno stato", async () => {
    expect((await uno<string>("select iva_detrazione_stato(null)::text as s")).s).toBe("da_verificare");
  });
});

describe("L6 — ricevuti E annotati entro il 15 del mese successivo", () => {
  const detrazione = async (competenza: string, ricevuta: string | null, annotata: string | null) =>
    (await uno<string>("select data_detrazione_iva($1::date,$2::timestamptz,$3::date)::text as d", [
      competenza,
      ricevuta,
      annotata,
    ])).d;

  it("annotata entro il 15 del mese dopo: si detrae nel mese dell'operazione", async () => {
    expect(await detrazione("2026-03-31", "2026-04-15T09:00:00+02", "2026-04-15")).toBe("2026-03-31");
  });

  it("annotata il 16: si detrae nel mese in cui è stata annotata", async () => {
    expect(await detrazione("2026-03-31", "2026-04-16T09:00:00+02", "2026-04-16")).toBe("2026-04-16");
  });

  it("ricevere non basta: conta il più tardo dei due momenti", async () => {
    // Ricevuta il 10/04 (dentro la finestra) ma annotata il 20/04 (fuori): aprile.
    expect(await detrazione("2026-03-31", "2026-04-10T09:00:00+02", "2026-04-20")).toBe("2026-04-20");
    // E il contrario, che non deve premiare: annotata «prima» di essere ricevuta.
    expect(await detrazione("2026-03-31", "2026-04-20T09:00:00+02", "2026-04-10")).toBe("2026-04-20");
  });

  it("la finestra non scavalca il 31 dicembre", async () => {
    // «fatta eccezione per i documenti relativi a operazioni effettuate nell'anno precedente»
    expect(await detrazione("2025-12-31", "2026-01-10T09:00:00+01", "2026-01-10")).toBe("2026-01-10");
  });

  it("annotata nel mese stesso dell'operazione: resta lì", async () => {
    expect(await detrazione("2026-03-02", "2026-03-20T09:00:00+01", "2026-03-20")).toBe("2026-03-02");
    expect(await detrazione("2026-03-02", null, "2026-03-31")).toBe("2026-03-02");
  });

  it("mesi più lontani cadono nel mese dell'annotazione", async () => {
    expect(await detrazione("2026-03-31", null, "2026-05-10")).toBe("2026-05-10");
  });

  it("senza nessuna delle due date vale la competenza", async () => {
    expect(await detrazione("2026-03-31", null, null)).toBe("2026-03-31");
  });

  it("competenza e registrazione: confermata se c'è, dedotta se no", async () => {
    expect((await uno<string>("select iva_competenza_il('2026-03-31','2026-02-28')::text as d")).d).toBe("2026-02-28");
    expect((await uno<string>("select iva_competenza_il('2026-03-31',null)::text as d")).d).toBe("2026-03-31");
    // confermata → protocollo → ricezione → data della fattura
    expect((await uno<string>(
      "select iva_registrazione_il('2026-05-01','2026-04-20','2026-04-10T09:00+02','2026-03-31')::text as d")).d)
      .toBe("2026-05-01");
    expect((await uno<string>(
      "select iva_registrazione_il(null,'2026-04-20','2026-04-10T09:00+02','2026-03-31')::text as d")).d)
      .toBe("2026-04-20");
    expect((await uno<string>(
      "select iva_registrazione_il(null,null,'2026-04-10T09:00+02','2026-03-31')::text as d")).d)
      .toBe("2026-04-10");
    expect((await uno<string>(
      "select iva_registrazione_il(null,null,null,'2026-03-31')::text as d")).d).toBe("2026-03-31");
  });
});
