/// <reference types="node" />
/**
 * P0-3 dell'audit del 30/11/2026: la conferma manuale deve rifiutare
 * l'impossibile.
 *
 * L'audit ha confermato in produzione, in transazione annullata,
 * `{"totali_registro":true,"vp2":-999999,"vp3":-888888,"vp4":-7,"vp5":-3}`: il
 * segno non era vincolato da nulla e il file LIPE che ne usciva superava anche
 * la validazione XSD.
 *
 * Qui si prova la regola dei segni dove vive — `public.lipe_rigo_motivo`, la
 * funzione SQL vera letta dalla migrazione — e che sia LA STESSA del generatore
 * del file (`lipeXml.ts`), non una seconda.
 */
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { RIGHI_FIRMATI, RIGHI_POSITIVI, controlliLipe, type RighiLipe } from "@/lib/contabilita/lipeXml";

const MIGRAZIONE = "supabase/migrations/20290725100200_lipe_righi_manuali_plausibili.sql";
let db: PGlite;

/** Solo la funzione pura: il blocco `DO $patch$` tocca liquidazione_iva_righi,
 *  che vive nel database e non in un file (P1 «B7» dell'audit). */
const soloLaFunzione = () => {
  const sql = readFileSync(MIGRAZIONE, "utf8");
  return sql.slice(0, sql.indexOf("DO $patch$"));
};

const motivo = async (rigo: string, valore: number | null): Promise<string | null> =>
  (await db.query<{ m: string | null }>("select lipe_rigo_motivo($1, $2) as m", [rigo, valore])).rows[0].m;

beforeAll(async () => {
  db = new PGlite();
  await db.waitReady;
  await db.exec(`do $$ begin
    if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
    if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
    if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role; end if;
  end $$;`);
  // Idempotente: si applica due volte, come in produzione.
  await db.exec(soloLaFunzione());
  await db.exec(soloLaFunzione());
}, 60000);

afterAll(async () => {
  await db?.close();
});

describe("i righi impossibili dell'audit", () => {
  it("rifiuta tutti e quattro, dicendo quale rigo e perché", async () => {
    for (const [rigo, valore, parola] of [
      ["vp2", -999999, "operazioni attive"],
      ["vp3", -888888, "operazioni passive"],
      ["vp4", -7, "IVA esigibile"],
      ["vp5", -3, "IVA detratta"],
    ] as const) {
      const m = await motivo(rigo, valore);
      expect(m, `${rigo} passa ancora`).not.toBeNull();
      expect(m).toContain(rigo.toUpperCase());
      expect(m).toContain(parola);
      expect(m).toContain("non ammette un importo negativo");
    }
  });

  it("un importo fuori dal tracciato è fuori norma anche se positivo", async () => {
    expect(await motivo("vp2", 1_000_000_000_000)).toMatch(/fuori dal tracciato/);
    expect(await motivo("vp9", -1_000_000_000_000)).toMatch(/fuori dal tracciato/);
  });
});

describe("la strada opposta: i valori legittimi passano", () => {
  it("i numeri veri di ottobre 2026 di Edilizia Scavolo", async () => {
    for (const [rigo, valore] of [
      ["vp2", 385250], ["vp3", 222116.11], ["vp4", 26695.76], ["vp5", 42197.36],
    ] as const) {
      expect(await motivo(rigo, valore), rigo).toBeNull();
    }
  });

  it("lo zero è un importo, e un rigo non compilato non è un errore", async () => {
    expect(await motivo("vp3", 0)).toBeNull();
    expect(await motivo("vp3", null)).toBeNull();
  });

  it("VP9 negativo resta ammesso: il credito dell'anno si può estromettere", async () => {
    expect(await motivo("vp9", -5000)).toBeNull();
  });

  it("un rigo che non conosce non lo inventa fuori norma", async () => {
    expect(await motivo("vp99", -1)).toBeNull();
  });
});

describe("una nozione sola dei segni, senza contraddizioni", () => {
  it("ogni rigo che il tracciato vuole positivo è positivo anche qui", async () => {
    for (const rigo of RIGHI_POSITIVI) {
      expect(await motivo(rigo, -1), rigo).not.toBeNull();
    }
  });

  it("VP9 è firmato in entrambi i posti", async () => {
    expect([...RIGHI_FIRMATI]).toContain("vp9");
    expect(await motivo("vp9", -1)).toBeNull();
  });

  it("su VP2–VP5 la via manuale è più stretta del tracciato, e si sa perché", async () => {
    // Il tracciato ammette il segno su questi quattro (`RIGHI_FIRMATI`, e
    // `lipeSchema` lo prova contro lo XSD ufficiale). Chi li scrive a mano
    // però li copia dal registro IVA, dove sono ammontari: lì un negativo è
    // un errore di trascrizione, e la conferma lo rifiuta.
    for (const rigo of ["vp2", "vp3", "vp4", "vp5"] as const) {
      expect([...RIGHI_FIRMATI], rigo).toContain(rigo);
      expect(await motivo(rigo, -1), rigo).not.toBeNull();
    }
    // Il generatore del file, invece, non li rifiuta: il file resta producibile
    // per i casi che la norma ammette.
    const errori = controlliLipe({
      anno: 2026, codiceFiscale: "RSSMRA80A01H501U", partitaIva: "50000010152",
      moduli: [{ trimestre: 3, righi: {
        vp2: -20, vp3: 5000, vp4: 0, vp5: 0, vp6_debito: 0, vp6_credito: 0,
        vp7: 0, vp8: 0, vp9: 0, vp10: 0, vp11: 0, vp12: 0, vp13: 0, vp13_metodo: null,
        vp14_debito: 0, vp14_credito: 0,
      } satisfies RighiLipe }],
    }, new Date("2026-11-20T10:00:00Z"));
    expect(errori).toEqual([]);
  });
});
