import "@testing-library/jest-dom/vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import EditorPlanimetria from "@/components/planimetrie/editor/EditorPlanimetria";
import { PannelloDettagli, type AzioniPannello } from "@/components/planimetrie/editor/PannelloDettagli";
import { aPlanimetria, daPlanimetria, datiVista, piantaVuota } from "@/components/planimetrie/editor/adattatore";
import { aggiungiApertura, aggiungiParete, classificaMuro } from "@/components/planimetrie/editor/comandi";
import { modificaTrattoEsistente } from "@/components/planimetrie/editor/trattiParete";
import type { Planimetria } from "../../../shared/planimetrie/modello";

vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: null as { id: string } | null }) }));

beforeEach(() => vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} }));
afterEach(() => vi.unstubAllGlobals());

/** Una parete lunga divisa in due da un incrocio, con una porta sul primo tratto, in due alternative di progetto. */
function documento(campi: { funzioneDaVerificare?: boolean } = {}) {
  let pianta = aggiungiParete(piantaVuota(), { x: 0, y: 0 }, { x: 600, y: 0 }).pianta;
  const muroId = pianta.muri[0].id;
  pianta = aggiungiParete(pianta, { x: 300, y: 0 }, { x: 300, y: 300 }).pianta;
  const porta = aggiungiApertura(pianta, muroId, "porta", 120);
  const doc = aPlanimetria(porta.pianta);
  const livello = doc.livelli[0];
  livello.fatto.muri = livello.fatto.muri.map(m => m.id === muroId ? { ...m, ...campi } : m);
  livello.proposte = ["A", "B"].map(id => ({ ...structuredClone(livello.fatto), id, nome: "Proposta " + id }));
  return { doc, livello, muroId, portaId: porta.id! };
}

function apri(doc: Planimetria, muroId: string) {
  const onChange = vi.fn<(d: Planimetria) => void>();
  const vista = render(<MemoryRouter><QueryClientProvider client={new QueryClient()}>
    <EditorPlanimetria piantaIniziale={doc} ambitoComputo={{ livelloId: doc.livelli[0].id, propostaId: "A" }} muroIniziale={muroId} onChange={onChange} />
  </QueryClientProvider></MemoryRouter>);
  return { ...vista, onChange, ultimo: () => onChange.mock.lastCall![0].livelli[0] };
}

it("nel progetto chiede che parete è, e solo dopo la lascia demolire", async () => {
  const { doc, muroId } = documento({ funzioneDaVerificare: true });
  const { ultimo } = apri(doc, muroId);
  const domanda = await screen.findByRole("region", { name: "Che parete è?" });
  expect(screen.queryByRole("button", { name: /Demolisci/ })).not.toBeInTheDocument();
  // Canc non rimanda più a un'altra vista: avvisa e lascia la domanda sotto gli occhi.
  fireEvent.keyDown(window, { key: "Delete" });
  expect(screen.queryByRole("dialog", { name: "Scegli il tratto da demolire" })).not.toBeInTheDocument();
  expect(screen.getByText("Prima di demolirla indica che parete è, nei suoi dettagli.")).toBeInTheDocument();
  fireEvent.click(within(domanda).getByRole("button", { name: "Tramezzo" }));
  expect(screen.queryByRole("region", { name: "Che parete è?" })).not.toBeInTheDocument();
  expect(ultimo().fatto.muri.find(m => m.id === muroId)).toMatchObject({ tipo: "tramezzo", funzioneDaVerificare: false });
  // La risposta vale per la parete di oggi: anche nell'altra alternativa non si chiede di nuovo.
  for (const p of ultimo().proposte) expect(p.muri.find(m => m.id === muroId)).toMatchObject({ tipo: "tramezzo", funzioneDaVerificare: false });
  fireEvent.click(screen.getByRole("button", { name: "Demolisci la parete" }));
  expect(await screen.findByRole("dialog", { name: "Scegli il tratto da demolire" })).toBeInTheDocument();
});

it("la scelta del tratto sta nel pannello, con gli stessi numeri accesi sulla pianta", async () => {
  const { doc, muroId, portaId } = documento();
  const { container, ultimo } = apri(doc, muroId);
  fireEvent.keyDown(window, { key: "Delete" });
  const dialogo = await screen.findByRole("dialog", { name: "Scegli il tratto da demolire" });
  const tela = container.querySelector('svg[data-tipo="sfondo"]')!;
  expect(dialogo.closest("aside")).not.toBeNull();
  expect(tela.parentElement!.contains(dialogo)).toBe(false);
  const numeri = () => [...tela.querySelectorAll("circle")].filter(c => c.getAttribute("stroke") === "#ea580c");
  expect(numeri()).toHaveLength(2);
  expect(numeri().map(c => c.getAttribute("fill"))).toEqual(["#ffffff", "#ffffff"]);
  const secondo = within(dialogo).getByRole("button", { name: "Demolisci solo questo tratto" }).parentElement!;
  fireEvent.mouseEnter(secondo);
  expect(numeri().map(c => c.getAttribute("fill"))).toEqual(["#ffffff", "#ea580c"]);
  fireEvent.mouseLeave(secondo);
  expect(numeri().map(c => c.getAttribute("fill"))).toEqual(["#ffffff", "#ffffff"]);
  fireEvent.click(within(dialogo).getByRole("button", { name: "Demolisci tutta la parete" }));
  expect(screen.queryByRole("dialog", { name: "Scegli il tratto da demolire" })).not.toBeInTheDocument();
  expect(numeri()).toHaveLength(0);
  const progetto = ultimo().proposte.find(p => p.id === "A")!;
  expect(progetto.muri.find(m => m.id === muroId)?.stato).toBe("da_demolire");
  expect(progetto.aperture.find(a => a.id === portaId)?.stato).toBe("da_demolire");
  expect(ultimo().proposte.find(p => p.id === "B")!.muri.every(m => m.stato === "esistente")).toBe(true);
});

it("Esc e Annulla chiudono la scelta senza demolire e senza perdere la parete scelta", async () => {
  const { doc, muroId } = documento();
  const { onChange } = apri(doc, muroId);
  const prima = onChange.mock.calls.length;
  for (const chiudi of [
    (d: HTMLElement) => fireEvent.keyDown(d, { key: "Escape" }),
    () => fireEvent.keyDown(window, { key: "Escape" }),
    (d: HTMLElement) => fireEvent.click(within(d).getByRole("button", { name: "Annulla" })),
  ]) {
    fireEvent.keyDown(window, { key: "Delete" });
    act(() => { chiudi(screen.getByRole("dialog", { name: "Scegli il tratto da demolire" })); });
    expect(screen.queryByRole("dialog", { name: "Scegli il tratto da demolire" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Demolisci la parete" })).toBeInTheDocument();
  }
  expect(onChange.mock.calls.length).toBe(prima);
});

it("la risposta vale per tutti i tratti della stessa parete, non per le pareti nuove", () => {
  const { doc, muroId } = documento();
  let pianta = daPlanimetria(doc, undefined, "A");
  pianta = modificaTrattoEsistente(pianta, pianta.muri.find(m => m.id === muroId)!, { da: 0, a: 300 }, "da_demolire");
  const tratti = pianta.muri.filter(m => m.muroDiFattoId === muroId);
  expect(tratti).toHaveLength(2);
  const nuova = aggiungiParete(pianta, { x: 0, y: 200 }, { x: 200, y: 200 }, { stato: "nuovo" });
  const dopo = classificaMuro(nuova.pianta, tratti[1].id, "portante");
  expect(dopo.muri.filter(m => m.muroDiFattoId === muroId).map(m => [m.tipo, m.funzioneDaVerificare])).toEqual([["portante", false], ["portante", false]]);
  const altre = (p: typeof dopo) => p.muri.filter(m => m.muroDiFattoId !== muroId);
  expect(altre(dopo)).toEqual(altre(nuova.pianta));
  // e torna nel documento sulla parete intera di oggi e nell'altra proposta, senza toccarne lo stato
  const livello = aPlanimetria(dopo, doc, undefined, "A").livelli[0];
  expect(livello.fatto.muri.find(m => m.id === muroId)?.tipo).toBe("portante");
  expect(livello.proposte.find(p => p.id === "B")!.muri.find(m => m.id === muroId)).toMatchObject({ tipo: "portante", stato: "esistente" });
});

it("sul telefono si toglie anche senza il tasto Canc; chi può solo guardare non cambia niente", () => {
  const { doc, muroId, portaId } = documento();
  const pianta = daPlanimetria(doc, undefined, "A");
  const elimina = vi.fn();
  const pannello = (altro: { puoEliminare?: boolean; solaLettura?: boolean }, tipo: "muro" | "apertura" = "muro") =>
    <PannelloDettagli pianta={pianta} dati={datiVista(pianta, doc, "progetto", undefined, "A")} latiModificabili={new Map()} vista="progetto"
      selezione={{ tipo, id: tipo === "muro" ? muroId : portaId }} azioni={{ elimina } as unknown as AzioniPannello} essenziale {...altro} />;
  const { rerender } = render(pannello({ puoEliminare: false }));
  expect(screen.queryByRole("button", { name: "Demolisci la parete" })).not.toBeInTheDocument();
  rerender(pannello({ puoEliminare: true }));
  fireEvent.click(screen.getByRole("button", { name: "Demolisci la parete" }));
  expect(elimina).toHaveBeenCalledWith({ tipo: "muro", id: muroId });
  rerender(pannello({ puoEliminare: true }, "apertura"));
  expect(screen.getByRole("button", { name: "Demolisci la porta" })).toBeEnabled();
  rerender(pannello({ solaLettura: true }));
  for (const campo of screen.getAllByRole("textbox")) expect(campo).toBeDisabled();
});
