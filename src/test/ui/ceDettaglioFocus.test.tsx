import { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { DettaglioVoceMeseSheet } from "@/components/controllo-gestione/ui/DettaglioVoceMeseSheet";
import type { DettaglioRaggruppamento, DettaglioRiga } from "@/hooks/controlloGestione/useDettaglioVoceMese";

const dettaglio = vi.hoisted(() => ({ righe: [] as DettaglioRiga[] }));
vi.mock("@/hooks/controlloGestione/useDettaglioVoceMese", () => ({
  useDettaglioVoceMese: () => ({
    data: { meta: { label: "Ricavi", totale: 0 }, righe: dettaglio.righe, raggruppamento: [] as DettaglioRaggruppamento[] },
    isLoading: false, isError: false, refetch: vi.fn(),
  }),
}));

afterEach(() => {
  cleanup();
  dettaglio.righe = [];
  vi.restoreAllMocks();
});
it("descrive il mese e restituisce il focus al valore che ha aperto il dettaglio", async () => {
  function Harness() {
    const [open, setOpen] = useState(false);
    return <><button onClick={() => setOpen(true)}>Apri ricavi gennaio</button><DettaglioVoceMeseSheet open={open} onOpenChange={setOpen} anno={2026} mese={1} codice="01" /></>;
  }
  render(<Harness />);
  const origin = screen.getByRole("button", { name: "Apri ricavi gennaio" });
  origin.focus();
  fireEvent.click(origin);
  expect(await screen.findByRole("dialog")).toHaveAccessibleDescription("Gennaio 2026");
  fireEvent.click(screen.getByRole("button", { name: /Chiudi|Close/ }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  await waitFor(() => expect(origin).toHaveFocus());
});

it("mostra entrambe le fatture distinte anche se condividono l'UUID", () => {
  const fattura: Omit<DettaglioRiga, "descrizione"> = {
    id: "00000000-0000-4000-a000-000000000001",
    source_table: "invoices" as const,
    data: "2026-01-03",
    controparte: null,
    voce_chiave: "invoice",
    categoria: null,
    importo: 100,
  };
  dettaglio.righe = [
    { ...fattura, descrizione: "Fattura nativa" },
    { ...fattura, descrizione: "Fattura importata" },
  ];
  const erroriReact = vi.spyOn(console, "error").mockImplementation(() => {});
  render(<DettaglioVoceMeseSheet open onOpenChange={vi.fn()} anno={2026} mese={1} codice="01" />);
  expect(screen.getAllByRole("listitem")).toHaveLength(2);
  expect(screen.getByText("Fattura nativa")).toBeVisible();
  expect(screen.getByText("Fattura importata")).toBeVisible();
  expect(erroriReact.mock.calls.filter(([messaggio]) => String(messaggio).includes("same key"))).toHaveLength(0);
});
