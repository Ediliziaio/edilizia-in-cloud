import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { giaAvvisato, perPersonaECosa, scadutoDaTroppo, type AvvisoMandato } from "../../../supabase/functions/hr-check-scadenze/avvisiScadenza";

const it_ = (d: string) => d.split("-").reverse().join("/");
const piu = (d: string, n: number) => new Date(Date.parse(d + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);

/** Fa girare il controllo ogni mattina, come il cron, e dice in quali giorni parte un avviso. */
function giri(scadenza: string, da: string, giorni: number, testi: { prima: string; dopo: string }, mandati: AvvisoMandato[] = [], alert = 30) {
  const usciti: string[] = [];
  for (let i = 0; i < giorni; i++) {
    const oggi = piu(da, i);
    if (scadenza > piu(oggi, alert) || scadutoDaTroppo(scadenza, oggi)) continue;
    const scaduto = scadenza < oggi;
    if (giaAvvisato(mandati, { scaduto, dataScadenza: scadenza, traguardi: [it_(scadenza)], oggi })) continue;
    usciti.push(oggi);
    mandati.push({ user_id: "u", entity_id: "d", title: scaduto ? testi.dopo : testi.prima, body: `scade il ${it_(scadenza)}`, created_at: `${oggi}T07:34:00Z` });
  }
  return usciti;
}
const TESTI = {
  personale: { prima: "Visita medica in scadenza — Mario Rossi", dopo: "Visita medica scaduto — Mario Rossi" },
  persona: { prima: "Documento in scadenza: Patente", dopo: "Documento scaduto: Patente" },
  azienda: { prima: "In scadenza: DURC", dopo: "Scaduto: DURC" },
  sicurezza: { prima: "In scadenza: PiMUS · Edil Rossi", dopo: "Scaduto: PiMUS · Edil Rossi" },
  mezzi: { prima: "In scadenza: bollo · Ducato", dopo: "Scadenza passata: bollo · Ducato" },
};

describe("scadenze di personale, mezzi, azienda e sicurezza: niente avvisi ripetuti", () => {
  for (const [chi, testi] of Object.entries(TESTI)) {
    it(`${chi}: in quattro mesi tre avvisi, uno per passo`, () => {
      expect(giri("2027-03-31", "2027-02-01", 120, testi)).toEqual(["2027-03-01", "2027-03-24", "2027-04-01"]);
    });
  }

  it("se si scopre nell'ultima settimana, un avviso e poi quello di scaduto", () => {
    expect(giri("2027-03-31", "2027-03-27", 60, TESTI.mezzi)).toEqual(["2027-03-27", "2027-04-01"]);
  });

  it("rinnovato sulla stessa riga: la data cambia e si riparte", () => {
    const mandati: AvvisoMandato[] = [];
    giri("2027-03-31", "2027-02-01", 90, TESTI.mezzi, mandati);
    expect(giri("2028-03-31", "2027-05-02", 400, TESTI.mezzi, mandati)).toEqual(["2028-03-01", "2028-03-24", "2028-04-01"]);
  });

  it("scaduto da più di 30 giorni: silenzio, anche se non è mai stato detto", () => {
    expect(giri("2026-05-16", "2027-01-01", 60, TESTI.personale)).toEqual([]);
    expect(scadutoDaTroppo("2026-12-02", "2027-01-01")).toBe(false);
    expect(scadutoDaTroppo("2026-12-01", "2027-01-01")).toBe(true);
    expect(scadutoDaTroppo(null, "2027-01-01")).toBe(false);
  });

  it("tagliando a chilometri, senza data: uno quando si avvicina, uno quando è passato, e da capo col prossimo", () => {
    const m = (title: string, body: string): AvvisoMandato => ({ user_id: "u", entity_id: "d", title, body, created_at: "2026-10-01T07:34:00Z" });
    const s = (scaduto: boolean, km: string): Parameters<typeof giaAvvisato>[1] => ({ scaduto, dataScadenza: null, traguardi: [`a ${km} km`], oggi: "2027-01-01" });
    const vicino = m("In scadenza: tagliando · Ducato", "a 59.000 km (ora 58.500)");
    expect(giaAvvisato([], s(false, "59.000"))).toBe(false);
    expect(giaAvvisato([vicino], s(false, "59.000"))).toBe(true);
    expect(giaAvvisato([vicino], s(true, "59.000"))).toBe(false);
    expect(giaAvvisato([vicino, m("Scadenza passata: tagliando · Ducato", "a 59.000 km (ora 59.100)")], s(true, "59.000"))).toBe(true);
    expect(giaAvvisato([vicino], s(false, "79.000"))).toBe(false);
  });

  it("ognuno ha il suo storico", () => {
    const r = (user_id: string): AvvisoMandato => ({ user_id, entity_id: "d", title: "", body: "", created_at: "2027-01-01T07:34:00Z" });
    const m = perPersonaECosa([r("a"), r("a"), r("b")]);
    expect([m.get("a|d")?.length, m.get("b|d")?.length, m.get("c|d")]).toEqual([2, 1, undefined]);
  });

  it("la funzione usa la regola per tutte e quattro, e non manda niente se non legge lo storico", () => {
    const f = readFileSync("supabase/functions/hr-check-scadenze/index.ts", "utf8");
    expect(f).toContain('avvisiMandati(admin, ["hr_scadenza", "hr_scadenza_mia"]');
    expect(f).toContain('avvisiMandati(admin, ["mezzo_scadenza"]');
    expect(f).toMatch(/if \(error\) throw new Error\("Avvisi già mandati non letti/);
    expect(f).toContain('avvisiMandati(admin, ["documento_azienda"]');
    expect(f).toContain('avvisiMandati(admin, ["sicurezza_scadenza"]');
    expect(f).not.toMatch(/alreadySent|giaInviate|7 \* 864e5\)\.toISOString/);
  });
});
