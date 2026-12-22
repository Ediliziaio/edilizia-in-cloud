import "@testing-library/jest-dom/vitest";
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { SalespersonDialog } from "@/components/salespeople/SalespersonDialog";
import { CommissionRulesDialog } from "@/components/salespeople/CommissionRulesDialog";

vi.mock("@/lib/campo/lingua/LinguaCampo", () => {
  const t = (s: string, values?: Record<string, unknown>) =>
    s.replace(/\{(\w+)\}/g, (_, k: string) => String(values?.[k] ?? k));
  return { useT: () => t };
});
vi.mock("@/components/ui/confirm-dialog", () => ({ useConfirm: () => async () => true }));
afterEach(() => { cleanup(); localStorage.clear(); });

const venditore = {
  id: "v1", first_name: "Mario", last_name: "Rossi", email: null as string | null, phone: null as string | null,
  compensation_mode: "fixed_plus_commission" as const, fixed_monthly_eur: 0,
  commission_type: "fixed" as const, commission_value: 0, is_active: true,
};

// 21/12/2026: scrivendo nel fisso o nell'importo la simulazione chiamava .toFixed()
// su un testo («2») e la pagina cadeva su «Errore nel caricamento della pagina».
it("Modifica venditore: scrivere i numeri non fa cadere la simulazione e salva numeri", async () => {
  const onSave = vi.fn();
  render(<SalespersonDialog open onOpenChange={() => {}} salesperson={venditore} onSave={onSave} isLoading={false} />);

  fireEvent.change(screen.getByPlaceholderText("1500.00"), { target: { value: "1200" } });
  fireEvent.change(screen.getByPlaceholderText("500.00"), { target: { value: "2" } });
  expect(screen.getByText(/Provvigione per preventivo: €2\.00/)).toBeInTheDocument();
  expect(screen.getByText(/\+ fisso €1200\.00\/mese/)).toBeInTheDocument();

  fireEvent.change(screen.getByPlaceholderText("500.00"), { target: { value: "" } });
  expect(screen.getByText(/Provvigione per preventivo: €0\.00/)).toBeInTheDocument();
  fireEvent.change(screen.getByPlaceholderText("500.00"), { target: { value: "350" } });

  fireEvent.click(screen.getByRole("button", { name: "Salva" }));
  await vi.waitFor(() => expect(onSave).toHaveBeenCalledOnce());
  expect(onSave.mock.calls[0][0]).toMatchObject({ id: "v1", fixed_monthly_eur: 1200, commission_value: 350 });
});

it("Regole provvigioni: i campi numerici accettano i decimali e il campo vuoto", () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <CommissionRulesDialog open onOpenChange={() => {}} companyId="azienda-prova" />
    </QueryClientProvider>,
  );
  const percentuale = screen.getByLabelText("Percentuale") as HTMLInputElement;
  fireEvent.change(percentuale, { target: { value: "4.5" } });
  expect(percentuale.value).toBe("4.5");
  fireEvent.change(percentuale, { target: { value: "" } });
  expect(percentuale.value).toBe("");
});

it("Regole provvigioni: una regola salvata male (tipo sconosciuto, condizioni nulle) non fa cadere la finestra", async () => {
  localStorage.setItem("commission_rules:azienda-prova", JSON.stringify([{
    id: "r1", company_id: "azienda-prova", name: null, trigger_type: "boh", basis: "altro",
    condition: null, action: [], is_active: true, priority: "x", created_at: "2026-12-21",
  }]));
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <CommissionRulesDialog open onOpenChange={() => {}} companyId="azienda-prova" />
    </QueryClientProvider>,
  );
  expect(await screen.findByText("Regola provvigionale")).toBeInTheDocument();
  expect(screen.getByText("1 attive su 1")).toBeInTheDocument();
});
