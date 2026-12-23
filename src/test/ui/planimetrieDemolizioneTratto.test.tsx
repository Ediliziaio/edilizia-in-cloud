import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import EditorPlanimetria from "@/components/planimetrie/editor/EditorPlanimetria";
import { aPlanimetria, piantaVuota } from "@/components/planimetrie/editor/adattatore";
import { aggiungiApertura, aggiungiParete } from "@/components/planimetrie/editor/comandi";
import { piantaCollaudo } from "@/test/fixtures/piantaCollaudo";
import type { Planimetria } from "../../../shared/planimetrie/modello";

vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: null as { id: string } | null }) }));

it("seleziona il tratto nell’editor, mostra i vani coinvolti e conserva la porta adiacente", async () => {
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  try {
    let pianta = aggiungiParete(piantaVuota(), { x: 0, y: 0 }, { x: 600, y: 0 }).pianta;
    const muroId = pianta.muri[0].id;
    pianta = aggiungiParete(pianta, { x: 310, y: 0 }, { x: 310, y: 300 }).pianta;
    const porta = aggiungiApertura(pianta, muroId, "porta", 500);
    const documento = aPlanimetria(porta.pianta);
    const livello = documento.livelli[0];
    livello.proposte = [{ ...livello.fatto, id: "A", nome: "Proposta A" }];
    const onChange = vi.fn<(doc: Planimetria) => void>();
    render(<MemoryRouter><QueryClientProvider client={new QueryClient()}>
      <EditorPlanimetria piantaIniziale={documento} ambitoComputo={{livelloId: livello.id, propostaId: "A"}} muroIniziale={muroId} onChange={onChange} />
    </QueryClientProvider></MemoryRouter>);
    fireEvent.keyDown(window, { key: "Delete" });
    const dialogo = await screen.findByRole("dialog", { name: "Scegli il tratto da demolire" });
    expect(within(dialogo).getByText(/P1 · Porta/i)).toBeInTheDocument();
    fireEvent.click(within(dialogo).getByRole("button", { name: "Demolisci solo questo tratto" }));
    const finale = onChange.mock.lastCall![0].livelli[0].proposte[0];
    expect(finale.aperture[0]).toMatchObject({ id: porta.id, stato: "esistente" });
    expect(finale.muri.filter(m => m.stato === "da_demolire")).toHaveLength(1);
    expect(finale.muri.find(m => m.stato === "da_demolire")?.p2.x).toBe(310);
  } finally {
    vi.unstubAllGlobals();
  }
});

it("conferma la superficie del nuovo locale prima di scrivere la parete nel documento", async () => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  try {
    let pianta = piantaVuota();
    const punti = [{x: 0, y: 0}, {x: 400, y: 0}, {x: 400, y: -400}, {x: 0, y: -400}];
    for (let i = 0; i < 3; i++) pianta = aggiungiParete(pianta, punti[i], punti[i + 1]).pianta;
    const onChange = vi.fn<(doc: Planimetria) => void>();
    render(<MemoryRouter><QueryClientProvider client={new QueryClient()}>
      <EditorPlanimetria piantaIniziale={aPlanimetria(pianta)} onChange={onChange} />
    </QueryClientProvider></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: "Ritocca pareti" }));
    fireEvent.click(screen.getByRole("button", { name: "Posizione precisa" }));
    for (const y of ["4", "0"]) {
      fireEvent.change(screen.getByLabelText("X (m)"), { target: { value: "0" } });
      fireEvent.change(screen.getByLabelText("Y (m)"), { target: { value: y } });
      fireEvent.click(screen.getByRole("button", { name: "Posa punto" }));
    }
    const dialogo = await screen.findByRole("dialog", { name: "Conferma i locali chiusi dalla parete" });
    expect(onChange.mock.lastCall![0].livelli[0].fatto.locali).toHaveLength(0);
    fireEvent.click(within(dialogo).getByRole("button", {name: "Conferma parete e locali"}));
    expect(onChange.mock.lastCall![0].livelli[0].fatto.locali).toHaveLength(1);
  } finally { vi.unstubAllGlobals(); }
});

it("dice quale stanza si rimpicciolisce prima di confermare la parete che la divide", async () => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  try {
    const onChange = vi.fn<(doc: Planimetria) => void>();
    render(<MemoryRouter><QueryClientProvider client={new QueryClient()}>
      <EditorPlanimetria piantaIniziale={piantaCollaudo()} onChange={onChange} />
    </QueryClientProvider></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: "Ritocca pareti" }));
    fireEvent.click(screen.getByRole("button", { name: "Posizione precisa" }));
    // Un tramezzo a 3 metri: il soggiorno da 5 × 4 lascia due metri scarsi alla stanza nuova.
    for (const y of ["-0.15", "4.05"]) {
      fireEvent.change(screen.getByLabelText("X (m)"), { target: { value: "3" } });
      fireEvent.change(screen.getByLabelText("Y (m)"), { target: { value: y } });
      fireEvent.click(screen.getByRole("button", { name: "Posa punto" }));
    }
    const dialogo = await screen.findByRole("dialog", { name: "Conferma i locali chiusi dalla parete" });
    const righe = within(dialogo).getAllByRole("listitem").map(r => r.textContent);
    expect(righe).toEqual(["Stanza 6 · 7,80 mq", "Soggiorno passa da 20,00 mq a 11,80 mq"]);
    const nomi = () => onChange.mock.lastCall?.[0].livelli[0].fatto.locali.map(l => l.nome) ?? [];
    expect(nomi()).not.toContain("Stanza 6");
    fireEvent.click(within(dialogo).getByRole("button", { name: "Conferma parete e locali" }));
    expect(nomi()).toContain("Stanza 6");
  } finally { vi.unstubAllGlobals(); }
});

it.each([false, true])("segna col pennello soltanto il tratto toccato, vano a cavallo %s", async (aCavallo) => {
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("PointerEvent", MouseEvent);
  try {
    let pianta = aggiungiParete(piantaVuota(), { x: 0, y: 0 }, { x: 600, y: 0 }).pianta;
    const muroId = pianta.muri[0].id;
    pianta = aggiungiParete(pianta, { x: 300, y: 0 }, { x: 300, y: 300 }).pianta;
    pianta = aggiungiApertura(pianta, muroId, "porta", aCavallo ? 300 : 125).pianta;
    pianta = aggiungiApertura(pianta, muroId, "finestra", 450).pianta;
    const doc = aPlanimetria(pianta);
    const onChange = vi.fn<(doc: Planimetria) => void>();
    const { container } = render(<MemoryRouter><QueryClientProvider client={new QueryClient()}>
      <EditorPlanimetria piantaIniziale={doc} onChange={onChange} />
    </QueryClientProvider></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: "Ritocca pareti" }));
    fireEvent.click(screen.getByRole("button", { name: "Segna demolizioni" }));
    const svg = container.querySelector('svg[data-tipo="sfondo"]')!;
    const transform = svg.querySelector("g[transform]")!.getAttribute("transform")!;
    const [tx, ty, scala] = transform.match(/-?[\d.]+/g)!.map(Number);
    const gesto = (y: number) => ({ clientX: tx + 120 * scala, clientY: ty + y * scala, button: 0 });
    fireEvent.pointerDown(svg, gesto(-60));
    fireEvent.pointerMove(svg, gesto(60));
    fireEvent.pointerUp(svg, gesto(60));
    const pannello = within(await screen.findByRole("region", { name: "Demolizioni da confermare" }));
    expect(pannello.getByText("1 tratto selezionato")).toBeInTheDocument();
    expect(pannello.getAllByText(/Apertura coinvolta/)).toHaveLength(1);
    expect(svg.querySelector('line[stroke="#ea580c"]')).toHaveAttribute("x2", "300");
    const conferma = pannello.getByRole("button", { name: "Conferma demolizioni" });
    if (aCavallo) {
      expect(conferma).toBeDisabled();
      expect(pannello.getByRole("alert")).toHaveTextContent("attraversa un incrocio");
    } else {
      fireEvent.click(conferma);
      const proposta = onChange.mock.lastCall![0].livelli[0].proposte[0];
      expect(proposta.muri.find(m => m.stato === "da_demolire")?.p2.x).toBe(300);
      expect(proposta.aperture.map(a => [a.tipo, a.stato])).toEqual([["porta", "da_demolire"], ["finestra", "esistente"]]);
    }
  } finally { vi.unstubAllGlobals(); }
});
