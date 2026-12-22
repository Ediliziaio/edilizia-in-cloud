import { useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AffittoUnita } from "@/components/orders/generali/unita/AffittoUnita";
import { BarraAccordo } from "@/components/orders/generali/contratto/BarraAccordo";
import { CampoImprese } from "@/components/orders/generali/moduli/CampoImprese";
import type { UnitaGenerale } from "@/lib/orders/generali/unita";

const m = vi.hoisted(() => ({ salva: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/hooks/useGeneraleUnita", () => ({ useSalvaAffitto: () => ({ mutate: m.salva, isPending: false }) }));
vi.mock("@/hooks/useCommesseGenerali", () => ({ messaggioGenerale: () => "errore" }));
beforeEach(() => m.salva.mockReset());
afterEach(cleanup);

const u = (over: Partial<UnitaGenerale> = {}) => ({ orderId: "a1", sigla: "A1", stato: "libera", divisaIl: null, ...over }) as unknown as UnitaGenerale;

it("affitto: un bottone solo, poi canone e date", () => {
  render(<AffittoUnita generaleId="g" u={u()} modifica />);
  fireEvent.click(screen.getByRole("button", { name: "Metti in affitto" }));
  expect(screen.getByRole("button", { name: "Salva" })).toBeDisabled();
  fireEvent.change(screen.getByLabelText(/Canone al mese/), { target: { value: "650,50" } });
  fireEvent.change(screen.getByLabelText("Inquilino"), { target: { value: "Rossi" } });
  fireEvent.change(screen.getByLabelText("Dal"), { target: { value: "2027-01-01" } });
  fireEvent.change(screen.getByLabelText("Scadenza"), { target: { value: "2026-01-01" } });
  expect(screen.getByRole("alert")).toHaveTextContent("prima dell'inizio");
  fireEvent.change(screen.getByLabelText("Scadenza"), { target: { value: "2030-12-31" } });
  fireEvent.click(screen.getByRole("button", { name: "Salva" }));
  expect(m.salva.mock.calls[0][0]).toEqual({ orderId: "a1", canone: 650.5, inquilino: "Rossi", dal: "2027-01-01", scadenza: "2030-12-31" });
});

it("affitto: spento non si vede su una venduta o a chi guarda soltanto; acceso si toglie", () => {
  const { container, rerender } = render(<AffittoUnita generaleId="g" u={u({ stato: "rogitata" })} modifica />);
  expect(container).toBeEmptyDOMElement();
  rerender(<AffittoUnita generaleId="g" u={u()} modifica={false} />);
  expect(container).toBeEmptyDOMElement();
  rerender(<AffittoUnita generaleId="g" u={u({ affitto: { inquilino: "Rossi", canone: 650, dal: null, scadenza: "2020-01-01" } })} modifica />);
  expect(container).toHaveTextContent(/In affitto · Rossi · 650.*al mese/);
  expect(container).toHaveTextContent("già scaduto");
  fireEvent.click(screen.getByRole("button", { name: "Modifica" }));
  fireEvent.click(screen.getByRole("button", { name: "Non è più in affitto" }));
  expect(m.salva.mock.calls[0][0]).toMatchObject({ canone: null });
});

it("altre imprese: compaiono con una quota parziale e avvisano se non fa 100", () => {
  const Prova = ({ nostra }: { nostra: string }) => { const [v, setV] = useState(""); return <CampoImprese valore={v} nostra={nostra} onCambia={setV} disabilitato={false} />; };
  const { container, rerender } = render(<Prova nostra="" />);
  expect(container).toBeEmptyDOMElement();
  rerender(<Prova nostra="60" />);
  fireEvent.click(screen.getByRole("button", { name: "Impresa" }));
  fireEvent.change(screen.getByLabelText("Nome dell'impresa"), { target: { value: "Rossi srl" } });
  expect(screen.getByLabelText("Nome dell'impresa")).toHaveValue("Rossi srl");
  fireEvent.change(screen.getByLabelText("Quota di Rossi srl"), { target: { value: "30" } });
  expect(screen.getByRole("status")).toHaveTextContent("fanno 90%");
  fireEvent.change(screen.getByLabelText("Quota di Rossi srl"), { target: { value: "40" } });
  expect(screen.queryByRole("status")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Togli Rossi srl" }));
  expect(screen.queryByLabelText("Nome dell'impresa")).toBeNull();
});

it("accordo quadro: barra, resto e avviso", () => {
  render(<BarraAccordo a={{ tetto: 500_000, usato: 320_000, resta: 180_000, percentuale: 64, scadenza: "2027-03-01", mancano: 69, avviso: "scade" }} />);
  expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "64");
  expect(screen.getByRole("status")).toHaveTextContent("Scade tra 69 giorni");
});
