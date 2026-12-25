import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { BarraControlliCommessa } from "@/components/orders/BarraControlliCommessa";
import { OrdiniTardivi } from "@/components/orders/OrdiniTardivi";
import { RiepilogoAcquisti } from "@/components/orders/DettagliOperativi";
const m = vi.hoisted(() => ({ t: (s: string, _p?: Record<string, unknown>) => s }));
vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({ useT: () => (s: string, p?: Record<string, unknown>) => m.t(s, p) }));
vi.mock("@/hooks/useAffidabilitaConto", () => ({
  useAffidabilitaConto: () => ({ visibile: true, esito: { completo: true, daSistemare: 0, nonControllati: [] as string[] } }),
}));
vi.mock("@/hooks/useCostiDirettiFasi", () => ({}));
vi.mock("@/hooks/useCostiMaterialiFasi", () => ({
  useCostiMaterialiFasi: () => ({ data: {
    acquisti: [{ order_item_id: "r", quantity: 100, line_total: 5543 }],
    righeOda: [{ order_item_id: "r", purchase_order_id: "1" }],
    movimenti: [{ order_item_id: "r", quantity: 10, movement_type: "carico", rientro_commessa: true }],
  } }),
}));
afterEach(cleanup);

it("apre solo gli ordini successivi e rispetta il permesso di navigazione", () => {
  const riga = { id: "1", oda_number: "ODA-1", issue_date: "2026-03-04", ordinato: 75, registrato: 50, impegno: 25 };
  const elenco = (link: boolean) => <MemoryRouter><OrdiniTardivi fine="2026-03-03" link={link}
    ordini={[riga, { ...riga, id:"2", oda_number:"ODA-2", issue_date:"2026-03-03" }]} /></MemoryRouter>;
  const { rerender } = render(elenco(false));
  expect(screen.getByText(/Ordini di acquisto dopo/)).toBeVisible();
  expect(screen.getByText("ODA-1")).toBeVisible();
  expect(screen.queryByText("ODA-2")).toBeNull();
  expect(screen.queryByRole("link")).toBeNull();
  rerender(elenco(true));
  expect(screen.getByRole("link")).toHaveAttribute("href", "/azienda/ordini-acquisto/1");
});
it("espone lordo, rientro documentato e netto, segnala differenze non spiegate", () => {
  const elenco = (netto: number) => <RiepilogoAcquisti orderId="o" registrato={34805.79} impegno={0} netto={netto}/>;
  const { rerender } = render(elenco(34251.49));
  for (const n of ["34.805,79","554,30","34.251,49"]) expect(screen.getByText(new RegExp(n))).toBeInTheDocument();
  expect(screen.queryByText(/Differenza da verificare/)).toBeNull();
  rerender(elenco(34251.48));
  expect(screen.getByText(/Differenza da verificare/)).toBeInTheDocument();
});

it("lascia solo la barra nel conto e apre la scheda richiesta in un dialog", async () => {
  const {container} = render(<MemoryRouter>
    <BarraControlliCommessa orderId="048" totale={7} superati={7} attesa={false} errore={false}
      avvisi={["Riparto parziale"]} operativi={<span>Attività di prova</span>}
      numeroOrdini={1} ordini={<OrdiniTardivi link fine="2025-12-03" ordini={[
        {id:"1",oda_number:"ODA-56",issue_date:"2026-11-19",ordinato:5197,registrato:5459.90,impegno:0}
      ]}/>} />
  </MemoryRouter>);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.queryByText("Riparto parziale")).toBeNull();
  const pulsante = screen.getByRole("button", { name: /1 ordine dopo fine lavori/ });
  fireEvent.click(pulsante);
  const dialogo = await screen.findByRole("dialog");
  expect(dialogo).toHaveTextContent("ODA-56");
  expect(dialogo).toHaveTextContent("262,90");
  expect(container.querySelector("table")).toBeNull();
  fireEvent.keyDown(screen.getByRole("tab", {name: "Verifiche economiche"}), {key: "Enter"});
  expect(dialogo).toHaveTextContent("Riparto parziale");
  expect(dialogo).not.toHaveTextContent("ODA-56");
  fireEvent.keyDown(screen.getByRole("tab", {name:"Controlli operativi"}), {key:"Enter"});
  expect(dialogo).toHaveTextContent("Attività di prova");
  fireEvent.keyDown(dialogo, { key:"Escape" });
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("esclude la scheda ordini quando non è disponibile", () => {
  render(<BarraControlliCommessa orderId="A" totale={7} superati={6} attesa={false} errore={false}
    avvisi={[]} operativi={<span>Attività di prova</span>} numeroOrdini={0} ordini={null} />);
  fireEvent.click(screen.getByRole("button", {name:/Operativi/}));
  expect(screen.getByRole("dialog")).toHaveTextContent("Attività di prova");
  expect(screen.queryByText(/Ordini dopo fine lavori/)).toBeNull();
});

it("mostra lo scaduto del cliente e quanto pesano gli ordini, e non dà il verde ai controlli operativi", async () => {
  const { container } = render(<MemoryRouter>
    <BarraControlliCommessa orderId="048" totale={7} superati={7} attesa={false} errore={false}
      scaduto={{ importo: 64090.49, a: "/incassi" }} importoOrdini={5459.9}
      avvisi={[{ testo: "Fattura annullata", nota: "Reso o rifatta", azione: "Apri ordine", a: "/oda/1" }]}
      operativi={<span>Attività</span>} numeroOrdini={1} ordini={<span>elenco</span>} />
  </MemoryRouter>);
  const link = screen.getByRole("link", { name: /Scaduto da incassare/ });
  expect(link).toHaveAttribute("href", "/incassi");
  expect(link).toHaveTextContent("64.090,49");
  expect(screen.getByRole("button", { name: /dopo fine lavori/ })).toHaveTextContent("5.459,90");
  expect(container.querySelector(".text-emerald-600")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /Verifiche aperte/ }));
  expect(await screen.findByRole("link", { name: "Apri ordine" })).toHaveAttribute("href", "/oda/1");
});
it("dice quanto gli ordini tardivi tolgono al margine, al netto dei resi", () => {
  const frasi: string[] = [];
  m.t = (s, p) => { frasi.push(s + JSON.stringify(p ?? {})); return s; };
  render(<OrdiniTardivi fine="2026-03-03" link={false} orderId="o" margine={-1579.76}
    ordini={[{ id: "1", oda_number: "ODA-1", issue_date: "2026-03-04", ordinato: 5197, registrato: 5459.9, impegno: 0 }]} />);
  expect(screen.getByText(/al netto dei resi/)).toBeVisible();
  expect(frasi.join()).toMatch(/4\.905,60/);
  expect(frasi.join()).toMatch(/3\.325,84/);
});
