import "@testing-library/jest-dom/vitest";
import { createRef } from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import EditorPlanimetria, { type ControlliEditorPlanimetria } from "@/components/planimetrie/editor/EditorPlanimetria";
import { documentoContornoPavimento } from "../fixtures/contornoPavimento";
import type { Planimetria } from "../../../shared/planimetrie/modello";

vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: null as { id: string; name: string } | null }) }));
afterEach(() => vi.unstubAllGlobals());

it("sposta il solo elemento nuovo con coordinate precise in un passo, valida il draft e conserva annulla/ripeti", async () => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  const doc = documentoContornoPavimento();
  doc.livelli[0].fatto.aree = [];
  const presa = { id: "presa", tipo: "presa", posizione: { x: 250, y: 35 }, larghezza: 12.4, profondita: 10.34,
    rotazione: 180, altezza: 30, stato: "nuovo" as const, origine: "stimata" as const };
  doc.livelli[0].proposte[0].elementi = [presa];
  const prima = structuredClone(doc), controlli = createRef<ControlliEditorPlanimetria>();
  const onChange = vi.fn<(d: Planimetria) => void>();
  render(<MemoryRouter><QueryClientProvider client={new QueryClient()}>
    <EditorPlanimetria piantaIniziale={doc} livelloIniziale={doc.livelli[0].id} propostaIniziale="A" vistaIniziale="progetto" onChange={onChange} controlli={controlli} />
  </QueryClientProvider></MemoryRouter>);
  act(() => controlli.current!.evidenzia({ tipo: "elemento", id: "presa" }, "progetto"));
  fireEvent.click(screen.getByRole("button", { name: "Posizione precisa" }));
  let panel = within(screen.getByRole("region", { name: "Posizione precisa dell’elemento" }));
  onChange.mockClear();
  fireEvent.change(panel.getByLabelText("Centro X (cm)"), { target: { value: "Infinity" } });
  fireEvent.click(panel.getByRole("button", { name: "Applica posizione" }));
  expect(panel.getByRole("alert")).toHaveTextContent(/coordinate numeriche valide/);
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.click(panel.getByRole("button", { name: "Annulla posizione" }));
  fireEvent.click(screen.getByRole("button", { name: "Posizione precisa" }));
  panel = within(screen.getByRole("region", { name: "Posizione precisa dell’elemento" }));
  expect(panel.getByLabelText("Centro X (cm)")).toHaveValue("250");
  fireEvent.change(panel.getByLabelText("Centro X (cm)"), { target: { value: "275,12" } });
  fireEvent.change(panel.getByLabelText("Centro Y (cm)"), { target: { value: "25.88" } });
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.click(panel.getByRole("button", { name: "Applica posizione" }));
  await waitFor(() => expect(onChange).toHaveBeenCalledOnce());
  const dopo = onChange.mock.lastCall![0], spostata = dopo.livelli[0].proposte[0].elementi[0];
  expect(spostata).toEqual({ ...presa, posizione: { x: 275.12, y: 25.88 } });
  expect(dopo.livelli[0].fatto).toEqual(prima.livelli[0].fatto);
  expect(dopo.livelli[0].proposte[1]).toEqual(prima.livelli[0].proposte[1]);
  expect(dopo.livelli[0].proposte[0].locali).toEqual(prima.livelli[0].proposte[0].locali);
  fireEvent.click(screen.getByRole("button", { name: "Annulla" }));
  await waitFor(() => expect(onChange.mock.lastCall![0].livelli[0].proposte[0].elementi[0].posizione).toEqual(presa.posizione));
  fireEvent.click(screen.getByRole("button", { name: "Ripeti" }));
  await waitFor(() => expect(onChange.mock.lastCall![0].livelli[0].proposte[0].elementi[0].posizione).toEqual(spostata.posizione));
  act(() => controlli.current!.evidenzia({ tipo: "elemento", id: "presa" }, "fatto"));
  expect(screen.queryByRole("button", { name: "Posizione precisa" })).toBeNull();
});
