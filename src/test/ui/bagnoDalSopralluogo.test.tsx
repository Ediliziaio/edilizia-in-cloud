/**
 * Flusso 3 della catena bagno: il preventivo nato dal sopralluogo dice da dove vengono le
 * misure, si riallinea con un tocco e prende foto e render senza ricaricarli a mano.
 */
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { datiBagnoDalRilievo, type MisureBagno } from "@/lib/bagni/catenaSopralluogo";
import { nomeMediaCollegato, type RilievoDelBagno } from "@/lib/bagni/collegamentoBagno";
import { surveyMedia } from "../fixtures/surveyDetail";

const finti = vi.hoisted(() => ({ copia: vi.fn(), render: [] as unknown[] }));
vi.mock("@/lib/bagni/collegamentoBagno", async (vero) => ({ ...(await vero<typeof import("@/lib/bagni/collegamentoBagno")>()), copiaInMediaProgetto: finti.copia }));
vi.mock("@/lib/planimetrie/render/renderDallaPianta", () => ({ useRenderDellaPianta: () => ({ data: finti.render }) }));

import StepImmobile from "@/pages/azienda/bagni/BagniWizard/StepImmobile";
import MediaDalRilievo from "@/pages/azienda/bagni/BagniWizard/MediaDalRilievo";

const SOP = "11111111-1111-4111-8111-111111111111";
const PIANTA = "22222222-2222-4222-8222-222222222222";
const PROGETTO = "33333333-3333-4333-8333-333333333333";
const misure: MisureBagno = {
  livelloId: "piano", localeId: "bagno-1", nome: "Bagno", superficieMq: 5.04, perimetroMl: 9, altezzaM: 2.7, larghezzaM: 2.1, profonditaM: 2.4,
  aperture: [{ tipo: "porta", larghezzaCm: 80, altezzaCm: 210, davanzaleCm: 0, stimata: false }],
  elementi: [{ tipo: "wc", etichetta: "WC", larghezzaCm: 36, profonditaCm: 55 }, { tipo: "doccia", etichetta: "Doccia 80×120", larghezzaCm: 80, profonditaCm: 120 }],
  stimate: { contorno: false, altezza: true },
};
const rilievo = (foto = [surveyMedia({ id: "f1", filename: "Parete nord.jpg" }), surveyMedia({ id: "f2", filename: "Parete sud.jpg" })]): RilievoDelBagno => ({
  codice: "SOP-TEST-001", titoloPianta: "Bagno · Sopralluogo", misure, foto,
  dati: datiBagnoDalRilievo({ survey: {} }, misure),
  collegamento: { survey_id: SOP, survey_area_id: null, planimetria_id: PIANTA, planimetria_locale_id: "bagno-1" },
});

const dentro = (nodo: React.ReactNode) => render(
  <QueryClientProvider client={new QueryClient()}><MemoryRouter>{nodo}</MemoryRouter></QueryClientProvider>,
);

beforeEach(() => { finti.copia.mockReset(); finti.copia.mockResolvedValue({ id: "m" }); finti.render = []; });
afterEach(cleanup);

describe("Preventivo bagno dal sopralluogo", () => {
  it("dice da dove vengono le misure e riallinea solo i numeri diversi", () => {
    const onChange = vi.fn();
    dentro(<StepImmobile form={{ immobile_superficie_mq: 6, perimetro_ml: 9, altezza_rivestimento_m: 2.1 }} onChange={onChange} rilievo={rilievo()} />);
    expect(screen.getByText(/Misure dalla pianta del sopralluogo/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "SOP-TEST-001" })).toHaveAttribute("href", `/azienda/sopralluoghi/${SOP}`);
    expect(screen.getByRole("link", { name: "Bagno · Sopralluogo" })).toHaveAttribute("href", `/azienda/planimetrie/${PIANTA}`);
    expect(screen.getByText(/misure ancora da confermare sul posto/)).toBeInTheDocument();
    // Gli elementi rilevati sono un promemoria: nessuna voce e nessun prezzo inventato.
    expect(screen.getByText(/Rilevato nel sopralluogo:/).parentElement).toHaveTextContent("WC · Doccia 80×120");
    fireEvent.click(screen.getByRole("button", { name: /Riallinea al sopralluogo/ }));
    expect(onChange.mock.calls).toEqual([["immobile_superficie_mq", 5.04]]);
  });

  it("quando i numeri coincidono non propone niente da riallineare", () => {
    dentro(<StepImmobile form={{ immobile_superficie_mq: 5.04, perimetro_ml: 9, altezza_rivestimento_m: 2.1 }} onChange={vi.fn()} rilievo={rilievo()} />);
    expect(screen.queryByRole("button", { name: /Riallinea al sopralluogo/ })).not.toBeInTheDocument();
    expect(screen.getByText(/Allineato al sopralluogo/)).toBeInTheDocument();
  });

  it("senza sopralluogo il passo resta quello di prima", () => {
    dentro(<StepImmobile form={{}} onChange={vi.fn()} />);
    expect(screen.queryByText(/Misure dalla pianta del sopralluogo/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Rilevato nel sopralluogo:/)).not.toBeInTheDocument();
  });

  it("le foto del sopralluogo entrano come «stato attuale», una volta sola", async () => {
    const giaDentro = [{ id: "m1", progetto_id: PROGETTO, company_id: "az", tipo: "situazione", url: `progetti-media/az/bagni/${PROGETTO}/${nomeMediaCollegato("sop", "f1")}.jpg`, caption: null as never, ordine: 0 }];
    dentro(<MediaDalRilievo progettoId={PROGETTO} companyId="az" media={giaDentro as never} rilievo={rilievo()} />);
    expect(screen.getByRole("button", { name: "Foto già nel preventivo" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: /Aggiungi tutte come stato attuale/ }));
    await waitFor(() => expect(finti.copia).toHaveBeenCalledTimes(1));
    expect(finti.copia).toHaveBeenCalledWith(expect.objectContaining({ progettoId: PROGETTO, companyId: "az", origine: "sop", origineId: "f2", tipo: "situazione" }));
  });

  it("il render dal progetto si apre col preventivo attaccato, e un render pronto si aggiunge con un tocco", async () => {
    finti.render = [
      { id: "r1", status: "completed", result_urls: ["https://example.invalid/render.png"], created_at: "", saved_to_gallery: true, planimetria: { locale_id: "bagno-1" } },
      { id: "r2", status: "completed", result_urls: ["https://example.invalid/cucina.png"], created_at: "", saved_to_gallery: true, planimetria: { locale_id: "cucina" } },
      { id: "r3", status: "processing", result_urls: null, created_at: "", saved_to_gallery: false, planimetria: { locale_id: "bagno-1" } },
    ];
    dentro(<MediaDalRilievo progettoId={PROGETTO} companyId="az" media={[]} rilievo={rilievo([])} />);
    const link = screen.getByRole("link", { name: "Fai il render dalla pianta" }).getAttribute("href")!;
    expect(link).toContain(`/${PIANTA}/stanza/bagno-1?`);
    expect(link).toContain(`bagno=${PROGETTO}`);
    const pronti = screen.getAllByRole("button", { name: "Aggiungi questo render al preventivo" });
    expect(pronti).toHaveLength(1);
    fireEvent.click(pronti[0]);
    await waitFor(() => expect(finti.copia).toHaveBeenCalledWith(expect.objectContaining({ origine: "render", origineId: "r1", tipo: "render", url: "https://example.invalid/render.png" })));
  });
});
