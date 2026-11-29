import "@testing-library/jest-dom/vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createRef } from "react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import EditorPlanimetria, { type ControlliEditorPlanimetria } from "@/components/planimetrie/editor/EditorPlanimetria";
import { CorreggiContornoPavimento } from "@/components/planimetrie/editor/CorreggiContornoPavimento";
import { documentoContornoPavimento } from "../fixtures/contornoPavimento";
import { areaPoligono } from "../../../shared/planimetrie/geometria";
import type { Planimetria } from "../../../shared/planimetrie/modello";

vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: null as { id: string; name: string } | null }) }));
afterEach(() => vi.unstubAllGlobals());

it("dall'editor applica la correzione alla proposta e la annulla/ripete con la storia nativa", async () => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  const doc = documentoContornoPavimento(), prima = structuredClone(doc);
  const onChange = vi.fn<(d: Planimetria) => void>();
  const controlli = createRef<ControlliEditorPlanimetria>();
  render(<MemoryRouter><QueryClientProvider client={new QueryClient()}>
    <EditorPlanimetria piantaIniziale={doc} livelloIniziale={doc.livelli[0].id} propostaIniziale="A" vistaIniziale="progetto" onChange={onChange} controlli={controlli} />
  </QueryClientProvider></MemoryRouter>);
  act(() => controlli.current!.evidenzia({ tipo: "locale", id: "zona" }, "progetto"));
  fireEvent.click(screen.getAllByRole("button", { name: "Correggi contorno del pavimento" })[0]);
  const pannello = within(screen.getAllByRole("region", { name: "Correzione contorno del pavimento" })[0]);
  expect(pannello.getByLabelText("Vertice 5 Y (cm)")).toHaveValue("250");
  onChange.mockClear();
  fireEvent.click(pannello.getByRole("button", { name: "Rimuovi vertice 5" }));
  fireEvent.click(pannello.getByRole("button", { name: "Rimuovi vertice 5" }));
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.click(pannello.getByRole("button", { name: "Applica contorno al progetto" }));
  await waitFor(() => expect(onChange).toHaveBeenCalled());
  const dopo = onChange.mock.lastCall![0];
  expect(areaPoligono(dopo.livelli[0].proposte[0].locali[0].contorno)).toBe(90000);
  expect(dopo.livelli[0].fatto).toEqual(prima.livelli[0].fatto);
  expect(dopo.livelli[0].proposte[1]).toEqual(prima.livelli[0].proposte[1]);
  expect(dopo.livelli[0].proposte[0].muri).toEqual(prima.livelli[0].proposte[0].muri);
  fireEvent.click(screen.getByRole("button", { name: "Annulla" }));
  await waitFor(() => expect(onChange.mock.lastCall![0].livelli[0].proposte[0].locali[0].contorno).toEqual(prima.livelli[0].proposte[0].locali[0].contorno));
  fireEvent.click(screen.getByRole("button", { name: "Ripeti" }));
  await waitFor(() => expect(onChange.mock.lastCall![0].livelli[0].proposte[0].locali[0].contorno).toEqual(dopo.livelli[0].proposte[0].locali[0].contorno));
});

it("mantiene draft e documento separati, mostra errori e scarta coordinate senza applicarle", () => {
  const applica = vi.fn(() => "Il pavimento si sovrappone a un altro locale.");
  render(<CorreggiContornoPavimento contorno={[{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 0, y: -100 }]} onApplica={applica} />);
  fireEvent.click(screen.getByRole("button", { name: "Correggi contorno del pavimento" }));
  const anteprima = screen.getByRole("group", { name: "Anteprima contorno pavimento" });
  expect(anteprima).toBeVisible();
  fireEvent.keyDown(screen.getByRole("button", { name: "Vai al vertice 2" }), { key: "Enter" });
  expect(screen.getByLabelText("Vertice 2 X (cm)")).toHaveFocus();
  expect(anteprima.querySelectorAll('circle[fill="#ea580c"]')).toHaveLength(1);
  fireEvent.change(screen.getByLabelText("Vertice 3 X (cm)"), { target: { value: "NaN" } });
  expect(anteprima.querySelectorAll("circle")).toHaveLength(2);
  fireEvent.change(screen.getByLabelText("Vertice 3 X (cm)"), { target: { value: "0" } });
  fireEvent.change(screen.getByLabelText("Vertice 1 X (cm)"), { target: { value: "25,5" } });
  expect(applica).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Applica contorno al progetto" }));
  expect(applica).toHaveBeenCalledWith([{ x: 25.5, y: -0 }, { x: 100, y: -0 }, { x: 0, y: -100 }]);
  expect(screen.getByRole("alert")).toHaveTextContent(/sovrappone/);
  fireEvent.click(screen.getByRole("button", { name: "Annulla correzione" }));
  fireEvent.click(screen.getByRole("button", { name: "Correggi contorno del pavimento" }));
  expect(screen.getByLabelText("Vertice 1 X (cm)")).toHaveValue("0");
});
