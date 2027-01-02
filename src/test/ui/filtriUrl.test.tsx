/**
 * I filtri di un elenco restano dove li hai lasciati (26/11/2026).
 *
 * «Cerchiamo le fatture di un fornitore, entriamo in una fattura, usciamo e la ricerca è
 * sparita.» Qui si prova il pezzo che lo sistema: i filtri vanno nell'indirizzo mentre uno
 * li cambia — così il tasto indietro li ritrova — e vengono ricordati per questa sessione,
 * così li ritrova anche chi torna all'elenco dal menu, con l'indirizzo nudo.
 */
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: "u1" }, effectiveCompany: { id: "az1" } }),
}));

import { useFiltriUrl } from "@/hooks/useFiltriUrl";
import { periodoElencoFatture } from "@/lib/fatturazione/periodoFiltro";

const PREDEFINITI = { cerca: "", stato: "all", fornitore: "all" };

function Elenco() {
  const { valori, imposta, azzera, azzeraCon, attivi } = useFiltriUrl("prova", PREDEFINITI);
  return (
    <div>
      <input
        aria-label="Cerca"
        value={valori.cerca}
        onChange={(e) => imposta("cerca", e.target.value)}
      />
      <button onClick={() => imposta("stato", "pagate")}>Solo pagate</button>
      {/* Passata così com'è: React ci mette l'evento del clic come primo argomento, e
          `azzera` non deve farci niente. */}
      <button onClick={azzera}>Azzera</button>
      <button onClick={() => azzeraCon({ stato: "pagate" })}>Azzera e tieni pagate</button>
      <p data-testid="valori">{`${valori.cerca}|${valori.stato}|${valori.fornitore}`}</p>
      <p data-testid="attivi">{attivi ? "sì" : "no"}</p>
    </div>
  );
}

function ElencoConDeviazione() {
  const { imposta, impostaPiu } = useFiltriUrl(
    "prova-deviazione",
    { cerca: "", stato: "all", arretrato: "0" },
    [],
    undefined,
    ["arretrato"],
  );
  return (
    <div>
      <button onClick={() => imposta("stato", "pagate")}>Solo pagate</button>
      <button onClick={() => impostaPiu({ arretrato: "1" })}>Vai in arretrato</button>
    </div>
  );
}

function AppConDeviazione({ da = "/elenco" }: { da?: string }) {
  return (
    <MemoryRouter initialEntries={[da]}>
      <Routes>
        <Route path="/elenco" element={<ElencoConDeviazione />} />
      </Routes>
      <Indirizzo />
    </MemoryRouter>
  );
}

function Indirizzo() {
  const l = useLocation();
  return <p data-testid="indirizzo">{l.pathname + l.search}</p>;
}

/** L'elenco, poi la scheda di una fattura: le due strade che l'utente fa davvero. */
function App({ da = "/elenco" }: { da?: string }) {
  return (
    <MemoryRouter initialEntries={[da]}>
      <Routes>
        <Route path="/elenco" element={<Elenco />} />
        <Route path="/fattura" element={<p>scheda della fattura</p>} />
      </Routes>
      <Indirizzo />
    </MemoryRouter>
  );
}

const valori = () => screen.getByTestId("valori").textContent;
const indirizzo = () => screen.getByTestId("indirizzo").textContent;

beforeEach(() => sessionStorage.clear());
afterEach(cleanup);

describe("i filtri di un elenco", () => {
  it("di serie sono i predefiniti e l'indirizzo resta pulito", () => {
    render(<App />);
    expect(valori()).toBe("|all|all");
    expect(indirizzo()).toBe("/elenco");
    expect(screen.getByTestId("attivi").textContent).toBe("no");
  });

  it("cambiandoli finiscono nell'indirizzo, così il tasto indietro li ritrova", () => {
    render(<App />);
    fireEvent.change(screen.getByLabelText("Cerca"), { target: { value: "Battaglino" } });
    expect(indirizzo()).toContain("cerca=Battaglino");
    fireEvent.click(screen.getByText("Solo pagate"));
    expect(indirizzo()).toContain("stato=pagate");
    expect(valori()).toBe("Battaglino|pagate|all");
  });

  it("un filtro rimesso sul predefinito sparisce dall'indirizzo, non resta scritto «all»", () => {
    render(<App />);
    fireEvent.click(screen.getByText("Solo pagate"));
    expect(indirizzo()).toContain("stato=pagate");
    fireEvent.click(screen.getByText("Azzera"));
    expect(indirizzo()).toBe("/elenco");
    expect(valori()).toBe("|all|all");
  });

  it("azzerando da un onClick, l'evento del clic non finisce nell'indirizzo", () => {
    render(<App />);
    fireEvent.change(screen.getByLabelText("Cerca"), { target: { value: "Indecal" } });
    fireEvent.click(screen.getByText("Azzera"));
    expect(indirizzo()).toBe("/elenco");
  });

  it("si può azzerare e mettere un filtro in una scrittura sola", () => {
    render(<App />);
    fireEvent.change(screen.getByLabelText("Cerca"), { target: { value: "Indecal" } });
    fireEvent.click(screen.getByText("Azzera e tieni pagate"));
    expect(valori()).toBe("|pagate|all");
    expect(indirizzo()).toBe("/elenco?stato=pagate");
  });

  it("cambiando un filtro si torna alla prima pagina", () => {
    render(<App da="/elenco?pagina=7" />);
    fireEvent.click(screen.getByText("Solo pagate"));
    expect(indirizzo()).not.toContain("pagina=7");
  });

  it("l'indirizzo esplicito vince: aprendo un link filtrato si vede quello", () => {
    render(<App da="/elenco?cerca=Indecal&stato=pagate" />);
    expect(valori()).toBe("Indecal|pagate|all");
    expect(screen.getByTestId("attivi").textContent).toBe("sì");
  });

  it("tornando all'elenco con l'indirizzo nudo, i filtri di prima sono ancora lì", () => {
    const primo = render(<App />);
    fireEvent.change(screen.getByLabelText("Cerca"), { target: { value: "Indecal" } });
    fireEvent.click(screen.getByText("Solo pagate"));
    primo.unmount();

    // Come chi esce dalla fattura e ritorna all'elenco dal menu: nessun parametro.
    render(<App />);
    expect(valori()).toBe("Indecal|pagate|all");
  });

  it("una deviazione di passaggio sta nell'indirizzo ma non nella memoria", () => {
    // `nonRicordare` (01/12/2026): nello Scadenzario è «Arretrato» col periodo da cui si è
    // partiti. Ricordarlo riaprirebbe l'elenco dentro una deviazione di ieri.
    const primo = render(<AppConDeviazione />);
    fireEvent.click(screen.getByText("Solo pagate"));
    fireEvent.click(screen.getByText("Vai in arretrato"));
    expect(indirizzo()).toContain("arretrato=1");
    primo.unmount();

    render(<AppConDeviazione />);
    expect(indirizzo()).toContain("stato=pagate");
    expect(indirizzo()).not.toContain("arretrato");
  });

  it("arrivando da un grafico con la sua deviazione, i filtri in memoria non si rimettono", () => {
    // Il numero del grafico e quello dell'elenco devono tornare: chi apre «?arretrato=1»
    // vede quello e nient'altro, non quello più i filtri della sessione.
    const primo = render(<AppConDeviazione />);
    fireEvent.click(screen.getByText("Solo pagate"));
    primo.unmount();

    render(<AppConDeviazione da="/elenco?arretrato=1" />);
    expect(indirizzo()).toBe("/elenco?arretrato=1");
  });

  it("ma «Azzera» è una scelta, e viene ricordata com'è", () => {
    const primo = render(<App />);
    fireEvent.click(screen.getByText("Solo pagate"));
    fireEvent.click(screen.getByText("Azzera"));
    primo.unmount();

    render(<App />);
    expect(valori()).toBe("|all|all");
  });
});

function ElencoCheSalvaLaVista() {
  const { valori, impostaPiu } = useFiltriUrl(
    "prova-vista", { cerca: "", tipi: "", comm: "all", dal: "" }, [], undefined, undefined, ["tipi", "comm"],
  );
  return (
    <div>
      <button onClick={() => impostaPiu({ cerca: "rossi", tipi: "tetti", comm: "u7", dal: "2026-12-01" })}>Scegli</button>
      <button onClick={() => impostaPiu({ tipi: "", comm: "all" })}>Togli</button>
      <p data-testid="vista">{`${valori.cerca}|${valori.tipi}|${valori.comm}|${valori.dal}`}</p>
    </div>
  );
}

describe("la vista si salva da sola (23/12/2026)", () => {
  const apri = () => render(<MemoryRouter initialEntries={["/elenco"]}><ElencoCheSalvaLaVista /></MemoryRouter>);

  it("chiuso il browser restano i filtri scelti, non la ricerca e le date", async () => {
    localStorage.clear(); sessionStorage.clear();
    apri();
    fireEvent.click(screen.getByText("Scegli"));
    expect(screen.getByTestId("vista")).toHaveTextContent("rossi|tetti|u7|2026-12-01");
    cleanup();
    sessionStorage.clear(); // il browser chiuso
    apri();
    expect(await screen.findByText("|tetti|u7|")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Togli"));
    cleanup();
    sessionStorage.clear();
    apri();
    expect(screen.getByTestId("vista")).toHaveTextContent("||all|");
  });
});

function ElencoPerAnno() {
  const filtri = useFiltriUrl("prova-anno", { anno: "", mese: "", dal: "", al: "" });
  const { annoEmesse, annoRicevute, meseAttivo } = periodoElencoFatture(filtri.valori, "2027");
  return <>
    <p>{annoEmesse}|{annoRicevute}|{meseAttivo}</p>
    <button onClick={() => filtri.azzeraCon({ anno: annoRicevute })}>Tutte</button>
    <button onClick={() => filtri.impostaPiu({ anno: "2026", mese: "", dal: "", al: "" })}>Anno successivo</button>
  </>;
}

it("riapre il mese storico, toglie il mese senza perdere l'anno e ricorda il cambio d'anno", () => {
  const mostra = (url: string) => render(<MemoryRouter initialEntries={[url]}><ElencoPerAnno /><Indirizzo /></MemoryRouter>);
  const prima = mostra("/elenco?mese=2025-12&pagina=3");
  expect(screen.getByText("2025|2025|2025-12")).toBeInTheDocument();
  fireEvent.click(screen.getByText("Tutte"));
  expect(indirizzo()).toBe("/elenco?anno=2025");
  fireEvent.click(screen.getByText("Anno successivo"));
  expect(indirizzo()).toBe("/elenco?anno=2026");
  prima.unmount();
  mostra("/elenco");
  expect(screen.getByText("2026|2026|")).toBeInTheDocument();
});
