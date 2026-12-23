import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { nomeSenzaRotazioni, riepilogoUtilizzo, scadenzaSostituta, statoChiave } from "@/lib/apiKeyStato";
import { ALL_SCOPE_IDS } from "@/types/apiKeys";

const adesso = Date.parse("2026-12-22T10:00:00Z");
const autore = { id: "u", nome: "Marco", bloccato: true };

describe("stato di una chiave", () => {
  it("scaduta vince su ferma, ferma su mai usata", () => {
    const base = { expires_at: null as string | null, last_used_at: null as string | null };
    expect(statoChiave({ ...base, expires_at: "2026-12-01T00:00:00Z" }, { autore, adesso })).toBe("scaduta");
    expect(statoChiave(base, { autore, adesso })).toBe("ferma");
    expect(statoChiave(base, { inPausa: true, adesso })).toBe("ferma");
    expect(statoChiave(base, { adesso })).toBe("mai_usata");
    expect(statoChiave({ ...base, last_used_at: "2026-12-20T00:00:00Z" }, { adesso })).toBe("attiva");
    expect(statoChiave({ ...base, expires_at: "2027-01-01T00:00:00Z" }, { adesso })).toBe("in_scadenza");
  });
});

describe("sostituzione", () => {
  it("la nuova dura quanto la vecchia, da adesso", () => {
    expect(scadenzaSostituta({ created_at: "2026-10-01T00:00:00Z", expires_at: "2026-12-30T00:00:00Z" }, adesso))
      .toBe(new Date(adesso + 90 * 86_400_000).toISOString());
    expect(scadenzaSostituta({ created_at: "2026-10-01T00:00:00Z", expires_at: null }, adesso)).toBeNull();
  });
  it("il nome non accumula «(rotata …)», nemmeno tagliato a metà", () => {
    expect(nomeSenzaRotazioni("Claude (rotata 1/2/2026) (rotata 3/4/2026)")).toBe("Claude");
    expect(nomeSenzaRotazioni("Claude (rotata 1/2/2026) (rotata 3/")).toBe("Claude");
    expect(nomeSenzaRotazioni("Claude (consulente)")).toBe("Claude (consulente)");
  });
});

it("il riepilogo ha un valore per ogni giorno, anche a zero", () => {
  const oggi = new Date(2026, 11, 22, 10);
  const r = riepilogoUtilizzo([
    { id: "1", api_key_id: "k", endpoint: "mcp:agenda", status_code: 200, created_at: oggi.toISOString() },
    { id: "2", api_key_id: "k", endpoint: "mcp:agenda", status_code: 403, created_at: oggi.toISOString() },
  ], 7, oggi);
  expect(r.giorni).toHaveLength(7);
  expect(r.giorni[6]).toEqual({ date: "2026-12-22", riuscite: 1, fallite: 1 });
  expect(r.strumenti).toEqual([{ strumento: "agenda", totale: 2, fallite: 1 }]);
});

it("ogni permesso che si può scegliere apre almeno uno strumento del server", () => {
  const cartella = "supabase/functions/platform-mcp";
  const server = readdirSync(cartella).filter((f) => f.endsWith(".ts")).map((f) => readFileSync(`${cartella}/${f}`, "utf8")).join("\n");
  expect(ALL_SCOPE_IDS.filter((s) => !new RegExp(`scope:\\s*"${s}"`).test(server))).toEqual([]);
});
