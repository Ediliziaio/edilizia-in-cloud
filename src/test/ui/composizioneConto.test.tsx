import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { OperaiConto } from "@/components/orders/OperaiConto";
import { ComposizioneConto } from "@/components/orders/ComposizioneConto";
import { previsioneAFinire } from "@/lib/orders/previsioneAFinire";

vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({ useT: () => (s: string) => s }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: vi.fn() } }));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => {
    throw Error("Query HR non autorizzata");
  },
}));
afterEach(cleanup);
const p = previsioneAFinire({
  ricavi: { budget: 100, maturati: 75, finali: 110 },
  struttura: { budget: 18, maturata: 10, futura: 5 },
  voci: [
    { key: "materiali", label: "Acquisti", budget: 40, maturato: 20, coperto: 8, libero: 12 },
    { key: "cantiere", label: "Rettifica", budget: null, maturato: -2, coperto: 0, libero: 0 },
  ],
});
it("separa ordini aperti e rettifiche secondo la colonna scelta", () => {
  const apri = vi.fn();
  const { rerender } = render(<ComposizioneConto tipo="costi" periodo="consuntivo" p={p} apri={apri} />);
  expect(screen.getByText(/18,00/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "− Rettifica" }));
  expect(apri).toHaveBeenCalledWith("cantiere");
  rerender(<ComposizioneConto tipo="costi" periodo="finale" p={p} apri={apri} />);
  expect(screen.getByText(/38,00/)).toBeInTheDocument();
});
it("distingue il riparto maturato dalla previsione futura e non mostra somme di dettaglio incoerenti", () => {
  const { rerender } = render(
    <ComposizioneConto
      tipo="margineDopo"
      periodo="finale"
      p={p}
      riparto={new Map([["Ufficio", 10]])}
      apri={vi.fn()}
    />,
  );
  expect(screen.getByText("Ufficio")).toBeInTheDocument();
  expect(screen.getByText(/57,00/)).toBeInTheDocument();
  rerender(
    <ComposizioneConto
      tipo="margineDopo"
      periodo="consuntivo"
      p={p}
      riparto={new Map([["Ufficio", 9]])}
      apri={vi.fn()}
    />,
  );
  expect(screen.queryByText("Ufficio")).toBeNull();
  expect(screen.getByText(/Riparto per categoria da verificare/)).toBeInTheDocument();
  expect(screen.getByText(/47,00/)).toBeInTheDocument();
});
it("il dettaglio di un operaio senza accesso amministrativo esclude il modulo cedolini", () => {
  const fonti = {
    phases: [{ id: "f", name: "Posa", start_date: "2026-03-01", end_date: "2026-03-15", position: 1 }],
    allAssignments: [
      {
        id: "a",
        source: "employee",
        phase_id: "f",
        employee_id: "e",
        executor_label: "Andrea",
        cost_consuntivo: 60,
        cost_preventivo: 40,
        hours: 3,
        planned_hours: 2,
      },
    ],
  } as unknown as Parameters<typeof OperaiConto>[0]["fonti"];
  render(<OperaiConto fonti={fonti} totale={65} personale={0} mostraCedolini={false} />);
  expect(screen.getByRole("alert")).toHaveTextContent("5,00");
  fireEvent.click(screen.getByRole("button", { name: "Posa" }));
  expect(screen.getByRole("dialog")).toHaveTextContent("Andrea");
  expect(screen.getByRole("dialog")).not.toHaveTextContent(/Fornitore|Cedolini/);
});

it("distingue otto ore senza valorizzazione da uno scarto sul piano", () => {
  const fonti = {
    phases: [],
    allAssignments: [{ id: "x", source: "employee", employee_id: "e", executor_label: "Operaio demo",
      cost_consuntivo: 0, cost_preventivo: 0, hours: 8, planned_hours: null, phase_id: null }],
  } as unknown as Parameters<typeof OperaiConto>[0]["fonti"];
  render(<OperaiConto fonti={fonti} totale={0} personale={0} mostraCedolini={false} />);
  fireEvent.click(screen.getByRole("button", { name: "Operaio demo" }));
  expect(screen.getByRole("dialog")).toHaveTextContent("Ore pianificate assenti");
  expect(screen.getByRole("alert")).toHaveTextContent("Il totale non comprende il costo di queste ore");
});

it("mostra l'unica spesa una volta e apre le singole componenti quando sono più di una", () => {
  const quadro = (righe: [string, { nome: string; quota: number }][]) =>
    <ComposizioneConto tipo="struttura" periodo="consuntivo" p={p} apri={vi.fn()}
      riparto={new Map([["Sede", 10]])} spese={new Map([["Sede", new Map(righe)]])}/>;
  const vista = render(quadro([["1", { nome:"Sede · Affitto", quota:10 }]]));
  expect(screen.getAllByText(/10,00/)).toHaveLength(2); // spesa e totale
  expect(screen.getByText("Sede · Affitto")).toBeTruthy();
  vista.rerender(quadro([["1", { nome:"Affitto", quota:9.55 }], ["2", { nome:"Utenze", quota:.45 }]]));
  expect(screen.getByText("Utenze")).toBeTruthy();
  expect(screen.getByText(/0,45/)).toBeTruthy();
  vista.rerender(quadro([["1", { nome:"Affitto", quota:9.55 }]]));
  expect(screen.getByText("Dettaglio spese da verificare.")).toBeTruthy();
  expect(screen.queryByText("Affitto")).toBeNull();
});

it("separa le spese fuori periodo dalla quota senza aggiungere costi", () => {
  render(<ComposizioneConto tipo="struttura" periodo="consuntivo" p={p} apri={vi.fn()}
    riparto={new Map([["Ufficio",10]])}
    intervallo={{dal:"2025-10-02",al:"2025-12-03",elenco:[
      {nome:"Affitto",dal:"2026-01-01",importo:500},
      {nome:"Telefono",al:"2025-10-01",importo:15},
      {nome:"Ufficio",dal:"2025-12-03",importo:310},
    ]}}/>);
  expect(screen.getByText(/Affitto · attiva dal 01\/01\/2026/)).toBeTruthy();
  expect(screen.getByText(/Telefono · terminata il 01\/10\/2025/)).toBeTruthy();
  expect(screen.queryByText(/Ufficio · attiva/)).toBeNull();
  expect(screen.getAllByText(/10,00/)).toHaveLength(2);
});

it("con una stima mancante il margine finale resta un massimo, non un dato da verificare", () => {
  const aperta = previsioneAFinire({
    ricavi: { budget: 100, maturati: 50, finali: 100 },
    struttura: { budget: 5, maturata: 3, futura: 2 },
    voci: [{ key: "manodopera", label: "Manodopera", budget: 130, maturato: 130, coperto: 0, libero: null }],
  });
  const { container } = render(<ComposizioneConto tipo="margineDopo" periodo="finale" p={aperta} apri={vi.fn()} />);
  expect(container.textContent).toMatch(/Costi diretti≥ 130,00/);
  expect(container.textContent).toMatch(/Margine diretto≤ .?30,00/);
  expect(container.textContent).toMatch(/Margine dopo struttura≤ .?35,00/);
});
