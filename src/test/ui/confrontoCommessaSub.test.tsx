import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi, beforeEach } from "vitest";
import { ConfrontoSubappalto } from "@/components/orders/ConfrontoSubappalto";
import { PrevisioneFineLavori } from "@/components/orders/PrevisioneFineLavori";
const stato = vi.hoisted(() => ({ mutate: vi.fn(), errore: false }));
vi.mock("@/hooks/useConfrontoSubappalto", () => ({
  useConfrontoSubappalto: () => ({
    query: {
      isError: stato.errore,
      data: {
        contratto: { importo_contrattuale: 18000, elenco_lavori: [] as never[] },
        sal: [] as never[],
        misure: [] as never[],
        fatture: [] as never[],
        ritenute: [] as never[],
        varianti: [] as never[],
        quadri: [] as never[],
        storico: [] as never[],
      },
    },
    salva: { mutate: stato.mutate },
  }),
}));
vi.mock("@/hooks/usePermissions", () => ({
  usePermissions: () => ({ canViewCosts: true, canEditOrders: true }),
}));
vi.mock("@/hooks/useStimeAFinire", () => ({
  useStimeAFinire: () => ({
    isSuccess: true,
    data: { companyId: "A", stime: { materiali: 30000 }, quando: {} },
  }),
  useSalvaStimeAFinire: () => ({ mutate: stato.mutate }),
}));
const props = {
  companyId: "A",
  orderId: "O",
  contrattoId: "C",
  titolo: "Posa",
  chiudi: () => {},
};
beforeEach(() => {
  stato.errore = false;
  stato.mutate.mockClear();
});
it("solo lettura, nessuna misura equivale a informazione assente", () => {
  render(<ConfrontoSubappalto {...props} modifica={false} />);
  expect(screen.queryByText("Salva versione")).toBeNull();
  expect(screen.getByText(/Quadro misure assente/)).toBeTruthy();
});
it("salva solo una revisione manuale, conserva zero e consente la virgola", () => {
  render(<ConfrontoSubappalto {...props} modifica />);
  fireEvent.change(screen.getByLabelText("Budget interno (€)"), {
    target: { value: "0" },
  });
  fireEvent.change(screen.getByLabelText("Offerta ditta (€)"), {
    target: { value: "17200,50" },
  });
  fireEvent.change(screen.getByLabelText(/Documento di riferimento/), {
    target: { value: "Offerta 123" },
  });
  fireEvent.click(screen.getByText("Salva versione"));
  expect(stato.mutate).toHaveBeenCalledExactlyOnceWith({
    budget: 0,
    offerta: 17200.5,
    motivo: "Offerta 123",
    versione: 1,
  });
});
it("un errore non diventa un saldo a zero", () => {
  stato.errore = true;
  render(<ConfrontoSubappalto {...props} modifica />);
  expect(screen.getByRole("alert")).toBeTruthy();
  expect(screen.queryByText("Fatturato netto")).toBeNull();
});
it("ritardo di un mese, 11000 diventano 8000, azzerabile e senza salvataggio", () => {
  const view = render(
    <PrevisioneFineLavori
      orderId="C"
      mostraMargini
      maturatoStimato={false}
      impegniOda={19000}
      subappaltiDaMaturare={0}
      quotaMensile={3000}
      ricavi={{ budget: 120000, maturati: 60000, finali: 120000 }}
      struttura={{ budget: 12000, maturata: 6000, futura: 6000 }}
      righe={[
        {
          key: "materiali",
          label: "Materiali",
          preventivo: 90000,
          consuntivo: 67000,
          gruppo: "diretti",
        },
      ]}
    />,
  );
  expect(view.container.textContent).toContain("11.000,00");
  const select = screen.getByRole("combobox", { name: /Simula un ritardo/ });
  fireEvent.change(select, { target: { value: "1" } });
  expect(view.container.textContent).toContain("8.000,00");
  expect(view.container.textContent).toContain("6,67%");
  fireEvent.change(select, { target: { value: "0" } });
  expect(view.container.textContent).toContain("11.000,00");
  expect(stato.mutate).not.toHaveBeenCalled();
});
