import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const crediti = vi.hoisted(() => ({ saldo: 12 as number | null, illimitati: false, esauriti: false }));
const schermo = vi.hoisted(() => ({ telefono: false }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => schermo.telefono }));
vi.mock("@/components/render/guscio/useCreditiRender", () => ({ useCreditiRender: () => crediti }));

import { AvvisoCrediti, PiedeScelte, RiepilogoScelte, SezioniScelte } from "@/components/render/guscio/GuscioRender";
import { ErroreRender } from "@/components/render/guscio/EsitoRender";

afterEach(cleanup);
beforeEach(() => { schermo.telefono = false; Object.assign(crediti, { saldo: 12, illimitati: false, esauriti: false }); });

const piede = (motivo: string | null = null) => {
  const onGenera = vi.fn();
  render(<MemoryRouter><AvvisoCrediti /><PiedeScelte onIndietro={vi.fn()} onGenera={onGenera} motivo={motivo} /></MemoryRouter>);
  return { onGenera, genera: screen.getByRole("button", { name: /Genera render/ }) };
};

it("il costo e il saldo si leggono prima di premere", () => {
  const { genera, onGenera } = piede();
  expect(screen.getByText("Costa 1 credito, ne hai 12. Se il render non riesce, il credito torna.")).toBeInTheDocument();
  fireEvent.click(genera);
  expect(onGenera).toHaveBeenCalledTimes(1);
});

it("se manca una scelta il pulsante è spento e c'è scritto quale", () => {
  const { genera } = piede("Scegli il colore del telaio.");
  expect(genera).toBeDisabled();
  expect(screen.getByText("Scegli il colore del telaio.")).toBeInTheDocument();
});

it("a crediti finiti non si genera e si può ricaricare", () => {
  Object.assign(crediti, { saldo: 0, esauriti: true });
  const { genera } = piede();
  expect(genera).toBeDisabled();
  expect(screen.getByRole("alert")).toHaveTextContent("Crediti render finiti");
  expect(screen.getByRole("button", { name: "Acquista crediti" })).toBeEnabled();
});

it("chi ha i render illimitati non vede saldi né avvisi, anche col saldo a zero", () => {
  Object.assign(crediti, { saldo: 0, illimitati: true });
  const { genera } = piede();
  expect(genera).toBeEnabled();
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.getByText("Render inclusi nel tuo piano: nessun credito scalato.")).toBeInTheDocument();
});

it("si apre una sezione per volta e quella bloccata non si preme", () => {
  const cambia = vi.fn();
  render(<SezioniScelte voci={[{ id: "a", nome: "Pareti" }, { id: "b", nome: "Doccia" }, { id: "c", nome: "Vasca", bloccata: true }]} scelta="a" onCambia={cambia} />);
  expect(screen.getByRole("button", { name: "Pareti" })).toHaveAttribute("aria-current", "true");
  fireEvent.click(screen.getByRole("button", { name: "Doccia" }));
  expect(cambia).toHaveBeenCalledWith("b");
  expect(screen.getByRole("button", { name: "Vasca" })).toBeDisabled();
});

it("dal riepilogo si torna alla sezione da cambiare", () => {
  const vai = vi.fn();
  render(<RiepilogoScelte righe={[{ sezione: "5", nome: "Colore", valore: "Bianco" }, { sezione: "6", nome: "Cassonetto", valore: null }]} onVai={vai} />);
  expect(screen.getByRole("button", { name: /Cassonetto/ })).toHaveTextContent("Resta com'è");
  fireEvent.click(screen.getByRole("button", { name: /Colore/ }));
  expect(vai).toHaveBeenCalledWith("5");
});

it("l'attesa scaduta non promette il credito indietro: il render può ancora arrivare", () => {
  const { rerender } = render(<ErroreRender messaggio="Servizio occupato" onRiprova={vi.fn()} onScelte={vi.fn()} />);
  expect(screen.getByRole("alert")).toHaveTextContent("non consuma il credito");
  rerender(<ErroreRender scaduto messaggio="Troppo tempo" onRiprova={vi.fn()} onScelte={vi.fn()} />);
  expect(screen.getByRole("alert")).toHaveTextContent("guarda in Archivio prima di riprovare");
  expect(screen.getByRole("alert")).not.toHaveTextContent("non consuma il credito");
});

it("da telefono c'è un pulsante pieno per volta: «Avanti», e «Genera» all'ultima sezione", () => {
  schermo.telefono = true;
  const avanti = vi.fn(), genera = vi.fn();
  const { rerender } = render(<PiedeScelte onIndietro={vi.fn()} onGenera={genera} avanti={{ nome: "Riepilogo", onClick: avanti }} />);
  expect(screen.queryByRole("button", { name: /Genera render/ })).toBeNull();
  expect(screen.getByText("Costa 1 credito, ne hai 12")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Avanti: Riepilogo" }));
  expect(avanti).toHaveBeenCalledTimes(1);
  expect(genera).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Genera subito" }));
  expect(genera).toHaveBeenCalledTimes(1);
  // Manca una scelta: si va avanti, ma non si genera.
  rerender(<PiedeScelte onIndietro={vi.fn()} onGenera={genera} motivo="Scegli il colore del telaio." avanti={{ nome: "Riepilogo", onClick: avanti }} />);
  expect(screen.queryByRole("button", { name: "Genera subito" })).toBeNull();
  rerender(<PiedeScelte onIndietro={vi.fn()} onGenera={genera} />);
  expect(screen.getByRole("button", { name: /Genera render/ })).toBeEnabled();
  expect(screen.queryByRole("button", { name: /Avanti/ })).toBeNull();
});
