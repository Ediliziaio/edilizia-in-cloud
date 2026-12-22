import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { HrKpiBlock } from "@/components/hr/HrKpiBlock";

const stato = vi.hoisted(() => ({ valori: undefined as unknown[] | undefined, errore: false, riprova: vi.fn() }));
vi.mock("@/hooks/useHrKpi", () => {
  const kpis = [{ id: "k", nome: "Preventivi chiusi", tipo: "manuale", unita: "num", target: 10, direzione: "su", periodo: "mensile" }];
  return {
    useHrKpi: () => ({ data: stato.errore ? undefined : kpis, isLoading: false, isError: stato.errore, refetch: stato.riprova }),
    useHrKpiValori: () => ({ data: stato.valori, isLoading: !stato.valori, isError: false, refetch: vi.fn() }),
    useHrKpiAuto: () => ({ data: undefined as unknown, isLoading: false, isError: false, refetch: vi.fn() }),
    useHrKpiMutations: () => ({ create: { isPending: false }, remove: {}, setValore: { isPending: false } }),
  };
});
vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({
  useT: () => (s: string, p?: Record<string, string>) => s.replace(/\{([^}]+)\}/g, (_, k: string) => p?.[k] ?? k),
}));

const oggi = new Date();
const periodo = `${oggi.getFullYear()}-${String(oggi.getMonth() + 1).padStart(2, "0")}`;
const valore = (v: number) => [{ id: "v", kpi_id: "k", periodo_label: periodo, valore: v }];

beforeEach(() => { stato.valori = undefined; stato.errore = false; stato.riprova.mockReset(); });
afterEach(cleanup);

it("mostra il valore salvato quando arriva dopo, senza cancellare ciò che si sta scrivendo", () => {
  const vista = render(<HrKpiBlock profiloId="p" companyId="c" />);
  const campo = () => screen.getByRole("spinbutton");
  expect(campo()).toHaveValue(null);
  stato.valori = valore(7);
  vista.rerender(<HrKpiBlock profiloId="p" companyId="c" />);
  expect(campo()).toHaveValue(7);
  fireEvent.change(campo(), { target: { value: "9" } });
  stato.valori = valore(8);
  vista.rerender(<HrKpiBlock profiloId="p" companyId="c" />);
  expect(campo()).toHaveValue(9);
});

it("un errore di caricamento non sembra un elenco vuoto e si può riprovare", () => {
  stato.errore = true;
  render(<HrKpiBlock profiloId="p" companyId="c" />);
  expect(screen.getByRole("alert")).toHaveTextContent("KPI non disponibili");
  expect(screen.queryByText(/Nessun KPI/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
  expect(stato.riprova).toHaveBeenCalledOnce();
});
