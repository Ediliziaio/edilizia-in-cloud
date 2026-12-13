import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { DDTRigheCard } from "@/components/ddt/DDTRigheCard";
import type { DDTRiga } from "@/hooks/useDDTRicezione";

const mocks = vi.hoisted(() => ({
  righe: [] as DDTRiga[],
  aggiornaRiga: vi.fn().mockResolvedValue(undefined),
  aggiungiRighe: vi.fn().mockResolvedValue(undefined),
  eliminaRiga: vi.fn(),
}));

vi.mock("@/hooks/useDDTRicezione", async (importOriginal) => {
  const mod = await importOriginal<typeof import("@/hooks/useDDTRicezione")>();
  return {
    ...mod,
    useDDTRighe: () => ({ data: mocks.righe, isLoading: false, isError: false, refetch: vi.fn() }),
    useDDTRigheMutations: () => ({
      aggiungiRighe: { mutateAsync: mocks.aggiungiRighe },
      aggiornaRiga: { mutateAsync: mocks.aggiornaRiga },
      eliminaRiga: { mutate: mocks.eliminaRiga },
    }),
  };
});

vi.mock("@/hooks/useAbbinamentoBolla", () => ({
  useAbbinamentoBolla: () => ({
    ordine: [] as unknown[],
    abbina: { mutate: vi.fn(), isPending: false },
    registraArrivo: { mutate: vi.fn(), isPending: false },
    nonInBolla: [] as unknown[],
    ordiniToccati: [] as unknown[],
  }),
}));

afterEach(() => { cleanup(); vi.clearAllMocks(); mocks.righe = []; });

function rigaDiProva(overrides: Partial<DDTRiga> = {}): DDTRiga {
  return {
    id: "r1",
    company_id: "az",
    ddt_ricezione_id: "ddt1",
    posizione: 1,
    codice_articolo: null,
    descrizione: "Mattoni forati",
    unita_misura: "pz",
    quantita: 100,
    prezzo_unitario: 1,
    importo: 100,
    iva_percentuale: 22,
    order_item_id: null,
    origine: "manuale",
    testo_grezzo: null,
    note: null,
    created_at: "2026-01-01",
    updated_at: "2026-01-01",
    ...overrides,
  };
}

it("la descrizione della riga in modifica è una textarea e salva il testo con l'a capo scritto con Invio", async () => {
  mocks.righe = [rigaDiProva()];
  render(<DDTRigheCard ddtId="ddt1" />);

  fireEvent.click(screen.getByTitle("Correggi la riga"));
  const campo = screen.getByPlaceholderText("descrizione") as HTMLTextAreaElement;
  expect(campo.tagName).toBe("TEXTAREA");
  fireEvent.change(campo, { target: { value: "Mattoni forati\nbancale 1/2" } });
  expect(campo.value).toBe("Mattoni forati\nbancale 1/2");

  const salvaBtn = screen.getAllByRole("button").find((b) => b.querySelector("svg.lucide-check"));
  expect(salvaBtn).toBeTruthy();
  fireEvent.click(salvaBtn!);

  await waitFor(() => expect(mocks.aggiornaRiga).toHaveBeenCalledWith(
    expect.objectContaining({ id: "r1", updates: expect.objectContaining({ descrizione: "Mattoni forati\nbancale 1/2" }) }),
  ));
});

it("la riga nuova ha una descrizione multi-riga", () => {
  mocks.righe = [];
  render(<DDTRigheCard ddtId="ddt1" />);

  fireEvent.click(screen.getByRole("button", { name: /Aggiungi riga/i }));
  const campo = screen.getByPlaceholderText("descrizione della merce");
  expect(campo.tagName).toBe("TEXTAREA");
  fireEvent.change(campo, { target: { value: "Prima riga\nSeconda riga" } });
  expect((campo as HTMLTextAreaElement).value).toBe("Prima riga\nSeconda riga");
});
