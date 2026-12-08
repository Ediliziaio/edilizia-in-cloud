// La testata del rendiconto agli investitori e del dossier: chiedere a `companies` colonne che non
// ha (address, city, postal_code, province) faceva fallire tutta la lettura con un 400, e il PDF
// usciva col solo nome dell'azienda (08/12/2026).
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

const richieste: Array<{ tabella: string; colonne: string }> = [];
let righe: Record<string, Record<string, unknown> | null> = {};

vi.mock("@/integrations/supabase/client", () => {
  const from = (tabella: string) => {
    const q = {
      select: (colonne: string) => { richieste.push({ tabella, colonne }); return q; },
      eq: () => q,
      maybeSingle: async () => ({ data: righe[tabella] ?? null, error: null as unknown }),
    };
    return q;
  };
  return { supabase: { from } };
});

const { caricaAziendaDocumento } = await import("@/hooks/useGeneraleRendiconto");

/** Le colonne vere di `companies`, dai tipi generati dal database. */
function colonneCompanies(): Set<string> {
  const tipi = readFileSync("src/integrations/supabase/types.ts", "utf8");
  const inizio = tipi.indexOf("      companies: {");
  const row = tipi.slice(tipi.indexOf("Row: {", inizio), tipi.indexOf("Insert: {", inizio));
  return new Set([...row.matchAll(/^\s{10}(\w+)\??:/gm)].map((m) => m[1]));
}

describe("testata dei documenti della commessa generale", () => {
  beforeEach(() => { richieste.length = 0; righe = {}; });

  it("a companies chiede solo colonne che esistono", async () => {
    await caricaAziendaDocumento("azienda-1", "Impresa");
    const vere = colonneCompanies();
    const chieste = richieste
      .filter((r) => r.tabella === "companies")
      .flatMap((r) => r.colonne.split(",").map((c) => c.trim()));
    expect(chieste.length).toBeGreaterThan(0);
    expect(chieste.filter((c) => !vere.has(c))).toEqual([]);
  });

  it("porta in testata sede, partita IVA, contatti e logo", async () => {
    righe = {
      companies: {
        name: "Impresa Rossi", business_name: null, phone: "02 123", email: "info@rossi.it", logo_url: "logo-azienda.png",
        legal_address: "Via Roma 1", legal_city: "Milano", legal_postal_code: "20100", legal_province: "MI", vat_number: "12345678901",
      },
      anagrafica_azienda: { ragione_sociale: "Impresa Rossi S.r.l.", logo_url: "logo-anagrafica.png" },
    };
    const a = await caricaAziendaDocumento("azienda-1", "Impresa");
    expect(a.partitaIva).toBe("12345678901");
    expect(a.indirizzo).toContain("Milano");
    expect(a.email).toBe("info@rossi.it");
    expect(a.telefono).toBe("02 123");
    expect(a.logo).toBe("logo-anagrafica.png");
  });

  it("senza dati resta il nome, senza inventare niente", async () => {
    const a = await caricaAziendaDocumento("azienda-1", "Impresa Bianchi");
    expect(a).toEqual({ nome: "Impresa Bianchi", partitaIva: null, indirizzo: null, email: null, telefono: null, logo: null });
  });
});
