/**
 * La scheda della pianta riparte dal disegno su cui si lavorava, e ogni comando c'è una volta sola.
 * Prima si apriva sempre su «Stato di fatto»: dopo un'ora di progetto il lavoro sembrava sparito.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import type { Planimetria } from "../../../shared/planimetrie/modello";
import { piantaCollaudoConVariante } from "../fixtures/piantaCollaudo";
import Scheda from "@/pages/azienda/RenderPlanimetriaScheda";
import { chiaveVista, ricordaVista, vistaRicordata } from "@/lib/planimetrie/vistaRicordata";

const stato = vi.hoisted(() => ({ documento: null as unknown }));
vi.mock("@/lib/planimetrie/archivio", () => ({
  usePlanimetria: () => ({ data: { riga: { titolo: "Casa", company_id: "azienda" }, versione: { numero: 1, documento: stato.documento } } }),
  useVersionePlanimetria: () => ({}),
  useVersioniPlanimetria: (): { data: never[] } => ({ data: [] }),
  useSalvaVersionePlanimetria: () => ({ isPending: false, mutateAsync: async () => 2 }),
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "azienda" }, user: { id: "u1" }, role: "company_admin" }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ solaLettura: false, canViewRenderAi: true, canViewPreventivi: true, canEditPreventivi: true }) }));
vi.mock("@/lib/planimetrie/render/renderDallaPianta", () => ({ useRenderDellaPianta: () => ({ data: [] as never[] }) }));
vi.mock("@/lib/planimetrie/renderFotorealisticoLocale", async (originale) => ({ ...await originale<object>(), fotorealisticoDisponibile: () => true }));
vi.mock("@/lib/planimetrie/collegamenti", async (originale) => ({ ...await originale<object>(), useCollegamentiPiante: (): { data: undefined } => ({ data: undefined }) }));
vi.mock("@/components/planimetrie/PiantaProgettoWorkspace", () => ({ PiantaProgettoWorkspace: ({ ambito, livello }: { ambito: string; livello: { id: string } }) => <p data-testid="disegno">{ambito} · {livello.id}</p> }));
vi.mock("@/components/planimetrie/OffertaVariante", () => ({ OffertaVariante: ({ variante }: { variante: string }) => <p>Offerta di {variante}</p> }));
vi.mock("@/components/planimetrie/EsportaPiantaDialog", () => ({ EsportaPiantaDialog: ({ aperto }: { aperto: boolean }) => aperto ? <p>Finestra esporta</p> : null }));
vi.mock("@/components/planimetrie/ProspettiDialog", () => ({ ProspettiDialog: (): null => null }));
vi.mock("@/components/planimetrie/RenderInSerieDialog", () => ({ RenderInSerieDialog: (): null => null }));
vi.mock("@/components/planimetrie/RenderEsterniDialog", () => ({ RenderEsterniDialog: (): null => null }));
vi.mock("@/components/planimetrie/GalleriaStanza", () => ({ GalleriaStanza: (): null => null }));

const Indirizzo = () => <p data-testid="indirizzo">{useLocation().search}</p>;
const apri = (query = "") => render(
  <QueryClientProvider client={new QueryClient()}>
    <MemoryRouter initialEntries={["/azienda/planimetrie/p1" + query]}>
      <Routes><Route path="/azienda/planimetrie/:id" element={<><Scheda /><Indirizzo /></>} /></Routes>
    </MemoryRouter>
  </QueryClientProvider>,
);
const disegno = () => screen.getByTestId("disegno").textContent;
const documento = () => stato.documento as Planimetria;

beforeEach(() => { localStorage.clear(); stato.documento = piantaCollaudoConVariante(); });
afterEach(cleanup);

describe("da dove riparte la scheda", () => {
  it("senza memoria apre com'è oggi", () => {
    apri();
    expect(disegno()).toBe("fatto · pt");
  });
  it("riapre il progetto se nell'editor si lavorava lì", () => {
    ricordaVista(chiaveVista("azienda", "p1"), "progetto");
    apri();
    expect(disegno()).toBe("progetto:A · pt");
    expect(screen.getByRole("link", { name: /Apri editor/ })).toHaveAttribute("href", expect.stringContaining("ambito=progetto%3AA"));
  });
  it("un collegamento che dice com'è oggi vince sulla memoria", () => {
    ricordaVista(chiaveVista("azienda", "p1"), "progetto");
    apri("?ambito=fatto");
    expect(disegno()).toBe("fatto · pt");
    // e l'editor si apre sullo stesso disegno che si sta guardando
    expect(screen.getByRole("link", { name: /Apri editor/ })).toHaveAttribute("href", expect.stringContaining("ambito=fatto"));
  });
  it("una variante che non esiste più torna a com'è oggi", () => {
    ricordaVista(chiaveVista("azienda", "p1"), "progetto");
    apri("?ambito=progetto:sparita");
    expect(disegno()).toBe("fatto · pt");
  });
  it("con più piani apre quello che ha il progetto", () => {
    const doc = documento();
    const primo = structuredClone(doc.livelli[0]);
    doc.livelli[0] = { ...primo, id: "zero", nome: "Terra", proposte: [] };
    doc.livelli.push(primo);
    ricordaVista(chiaveVista("azienda", "p1"), "progetto");
    apri();
    expect(disegno()).toBe("progetto:A · pt");
    cleanup();
    apri("?livello=zero");
    expect(disegno()).toBe("fatto · zero");
  });
  it("la memoria di una pianta non vale per un'altra, né per un'altra azienda", () => {
    ricordaVista(chiaveVista("azienda", "p2"), "progetto");
    ricordaVista(chiaveVista("altra", "p1"), "progetto");
    apri();
    expect(disegno()).toBe("fatto · pt");
    expect(vistaRicordata(undefined)).toBe("fatto");
  });
});

describe("«Progetta e arreda»", () => {
  const collegamento = () => screen.getAllByRole("link", { name: "Progetta e arreda" })[0];
  it("dallo stato di fatto apre il progetto, non il disegno di com'è oggi", () => {
    apri("?ambito=fatto");
    expect(collegamento().getAttribute("href")).toMatch(/ambito=progetto(&|$)/);
    expect(screen.getByRole("link", { name: /Apri editor/ })).toHaveAttribute("href", expect.stringContaining("ambito=fatto"));
  });
  it("vale anche per una pianta che un progetto non ce l'ha ancora", () => {
    documento().livelli[0].proposte = [];
    apri();
    expect(collegamento().getAttribute("href")).toMatch(/ambito=progetto(&|$)/);
  });
  it("da una variante resta su quella variante", () => {
    apri("?ambito=progetto:A");
    expect(collegamento()).toHaveAttribute("href", expect.stringContaining("ambito=progetto%3AA"));
  });
});

describe("ogni comando una volta sola", () => {
  it("esporta sta nella testata, non anche nel menu", () => {
    apri();
    fireEvent.keyDown(screen.getByRole("button", { name: "Altre azioni della planimetria" }), { key: "Enter" });
    expect(screen.queryByRole("menuitem", { name: "Esporta" })).toBeNull();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    expect(screen.queryByText("PDF progetto")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Esporta" }));
    expect(screen.getByText("Finestra esporta")).toBeInTheDocument();
  });
  it("render e video stanno in un menu solo", () => {
    apri();
    expect(screen.queryByRole("button", { name: "Render tutte le stanze" })).toBeNull();
    fireEvent.keyDown(screen.getByRole("button", { name: "Render e video" }), { key: "Enter" });
    expect(screen.getAllByRole("menuitem").map((v) => v.textContent)).toEqual([
      "Render tutte le stanze", "Render intera casa", "Render esterni", "Video della casa",
    ]);
  });
});

describe("preventivare", () => {
  it("con una variante sola ci va da sé e mostra l'offerta", () => {
    apri("?ambito=fatto");
    fireEvent.click(screen.getByRole("button", { name: "Preventivare" }));
    expect(disegno()).toBe("progetto:A · pt");
    expect(screen.getByText("Offerta di A")).toBeInTheDocument();
    expect(new URLSearchParams(screen.getByTestId("indirizzo").textContent ?? "").get("obiettivo")).toBe("costi");
  });
  it("con due varianti lascia scegliere", () => {
    const [a] = documento().livelli[0].proposte;
    documento().livelli[0].proposte.push({ ...structuredClone(a), id: "B", nome: "Variante B" });
    apri("?ambito=fatto");
    fireEvent.click(screen.getByRole("button", { name: "Preventivare" }));
    expect(disegno()).toBe("fatto · pt");
    fireEvent.change(screen.getByLabelText("Variante per il computo"), { target: { value: "B" } });
    expect(disegno()).toBe("progetto:B · pt");
  });
});
