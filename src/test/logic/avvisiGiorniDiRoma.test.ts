import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { romaVersoUtc } from "../../../supabase/functions/_shared/appuntamentiPubblici";

const promemoria = readFileSync("supabase/functions/check-scheduled-triggers/index.ts", "utf8");
const prova = readFileSync("supabase/functions/check-lifecycle-events/index.ts", "utf8");

describe("avvisi che dicono «domani» o «tra poco»: contano i giorni e le ore italiane", () => {
  it("l'orario dell'appuntamento non si legge come ora del server", () => {
    expect(promemoria).not.toMatch(/aptDate\.setHours\(/);
    expect(promemoria.match(/const aptDate = romaVersoUtc\(/g)).toHaveLength(2);
    // Alle 8:02 di Roma, un appuntamento delle 8:00 è già cominciato: prima risultava «tra 1 ora».
    const adesso = new Date("2026-12-28T07:02:00Z").getTime();
    const ore = (ora: string) => (romaVersoUtc("2026-12-28", ora).getTime() - adesso) / 3_600_000;
    expect(ore("08:00")).toBeLessThan(0);
    expect(ore("09:00")).toBeCloseTo(0.97, 1);
  });

  it("la fine della prova dice «oggi» quando scade oggi", () => {
    const corpo = prova.slice(prova.indexOf("      if (trialEnd <= now) continue;"), prova.indexOf("      if (daysLeft > 1 && daysLeft <= 3)"));
    const giorni = (fine: string, adesso: string) => new Function("trialEnd", "now", "today",
      `for (const _ of [0]) { ${corpo} return daysLeft; } return null;`)(
      new Date(fine), new Date(adesso), new Date(adesso).toLocaleDateString("en-CA", { timeZone: "Europe/Rome" }));
    expect(giorni("2026-12-29T18:00:00Z", "2026-12-29T07:00:00Z")).toBe(0);
    expect(giorni("2026-12-30T18:00:00Z", "2026-12-29T07:00:00Z")).toBe(1);
    expect(giorni("2026-12-29T23:30:00Z", "2026-12-29T07:00:00Z")).toBe(1); // le 00:30 italiane di domani
    expect(giorni("2026-12-29T06:00:00Z", "2026-12-29T07:00:00Z")).toBeNull();
    expect(prova).toContain('daysLeft === 0 ? "oggi" : "domani"');
  });
});
