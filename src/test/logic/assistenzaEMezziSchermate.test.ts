import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("Nuovo ticket e viaggi dei mezzi", () => {
  it("il cliente si cerca scrivendo, con la tendina che nasconde le email tecniche (difetto 93)", () => {
    const form = readFileSync("src/components/tickets/NuovoTicketForm.tsx", "utf8");
    expect(form).toContain("<ClienteCombobox");
    expect(form).not.toContain("— ${c.email}");
  });
  it("salvato il viaggio si rilegge anche il mezzo (difetto 94)", () => {
    const hook = readFileSync("src/hooks/useMezziViaggi.ts", "utf8");
    const salva = hook.slice(hook.indexOf("export function useSalvaViaggio"), hook.indexOf("export function useViaggioStorico"));
    expect(salva).toContain('queryKey: ["mezzi"]');
  });
});
