import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { shouldRetryQuery } from "@/lib/queryRetryPolicy";

describe("Letture automatiche e dati diagnostici", () => {
  it.each([
    { status: 429 },
    Object.assign(new Error("Troppi tentativi"), { status: 429 }),
  ])("non ripete una lettura rifiutata per quota", (error) =>
    expect(shouldRetryQuery(0, error)).toBe(false),
  );
  it.each(["57014", "42501", "PGRST301"])("rispetta il codice %s", (code) => {
    expect(shouldRetryQuery(0, { code })).toBe(false);
  });
  it.each([{ status: 503 }, new Error("rete 4290")])(
    "limita i retry transitori a due",
    (error) => {
      expect([0, 1, 2, 3].map((n) => shouldRetryQuery(n, error))).toEqual([
        true,
        true,
        false,
        false,
      ]);
    },
  );
  it("non allega le chiavi delle cache al reporter globale", () => {
    const source = readFileSync("src/App.tsx", "utf8");
    expect(source).toContain('captureVelocityError("query", error);');
    expect(source).toContain('captureVelocityError("mutation", error);');
    expect(source).not.toMatch(
      /JSON\.stringify\((query\.queryKey|mutation\.options\.mutationKey)/,
    );
  });
});
