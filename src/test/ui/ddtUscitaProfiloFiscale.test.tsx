import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { act, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { messaggioErrore } from "@/lib/messaggioErrore";

// Il primo documento dell'azienda è il DDT di un'uscita: il profilo fiscale non esiste ancora.
const db = vi.hoisted(() => ({
  profilo: null as Record<string, unknown> | null,
  rpc: 0,
  letture: [] as string[],
  altroErrore: null as { message: string; code: string } | null,
  rifiutaProfilo: false,
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: vi.fn(async (nome: string) => {
      if (nome !== "create_ddt_from_uscita") return { data: null, error: null };
      db.rpc += 1;
      if (db.altroErrore) return { data: null, error: db.altroErrore };
      if (!db.profilo) return { data: null, error: { code: "P0001", message: "Anagrafica azienda non trovata per company_id: d2000000-0000-4000-a000-000000000002" } };
      return { data: [{ documento_id: "doc-1", numero_ddt: "DDT-2026-0001" }], error: null };
    }),
    from: vi.fn((tabella: string) => {
      const senzaErrore = null as unknown;
      db.letture.push(tabella);
      const lettura = {
        select: () => lettura,
        eq: () => lettura,
        maybeSingle: async () => tabella === "companies"
          ? { data: { name: "Impresa Demo", vat_number: "IT 01234567890", legal_city: "Bergamo", legal_province: "bg", legal_postal_code: "24100" }, error: senzaErrore }
          : { data: db.profilo ? { id: "a1" } : null, error: senzaErrore },
        insert: async (riga: Record<string, unknown>) => {
          if (db.rifiutaProfilo) return { error: { code: "42501", message: "new row violates row-level security policy" } };
          db.profilo = riga;
          return { error: null };
        },
      };
      return lettura;
    }),
  },
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "u1" } }) }));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "azienda-1" }));

import { useCreateDdtFromUscita } from "@/hooks/warehouse/useWarehouseUscita";

const creaDdt = async () => {
  const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  const { result } = renderHook(() => useCreateDdtFromUscita(), {
    wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>,
  });
  let esito: unknown;
  await act(async () => { esito = await result.current.mutateAsync({ uscitaId: "u1" }).catch((e: unknown) => e); });
  return esito;
};

beforeEach(() => {
  db.profilo = null;
  db.rpc = 0;
  db.letture.length = 0;
  db.altroErrore = null;
  db.rifiutaProfilo = false;
});

describe("DDT di un'uscita e profilo fiscale dell'azienda", () => {
  it("se manca il profilo lo crea dai dati dell'azienda e il DDT nasce lo stesso", async () => {
    expect(await creaDdt()).toEqual({ documento_id: "doc-1", numero_ddt: "DDT-2026-0001" });
    expect(db.rpc).toBe(2);
    expect(db.profilo).toMatchObject({ ragione_sociale: "Impresa Demo", partita_iva: "01234567890", indirizzo_comune: "Bergamo", indirizzo_provincia: "BG", indirizzo_cap: "24100" });
  });

  it("col profilo già presente non legge e non scrive niente in più", async () => {
    db.profilo = { id: "a1" };
    await creaDdt();
    expect(db.rpc).toBe(1);
    expect(db.letture).toEqual([]);
  });

  it("un altro errore resta quello, senza un secondo tentativo", async () => {
    db.altroErrore = { code: "42501", message: "Non hai il permesso di creare DDT." };
    expect(messaggioErrore(await creaDdt())).toBe("Non hai il permesso di creare DDT.");
    expect(db.rpc).toBe(1);
    expect(db.profilo).toBeNull();
  });

  it("se il profilo non si può creare si ferma e non riprova", async () => {
    db.rifiutaProfilo = true;
    expect(await creaDdt()).toBeInstanceOf(Error);
    expect(db.rpc).toBe(1);
  });
});
