/**
 * La testata da telefono (24/12/2026). L'utente: «se cambio pagina, il bottone, quello più a destra, cambia, in alcuni
 * casi non funziona, e cambia completamente da una pagina all'altra, quindi non c'è uniformità».
 */
import { useState } from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Pencil } from "lucide-react";
import { NuovoInTestata, TestataConSezioni, TestataScheda } from "@/components/orders/TestataScheda";
import { IndietroApp } from "@/components/shared/TestataTelefono";
import { ElencoTelefono, RigaElenco } from "@/components/shared/ElencoTelefono";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

const avviso = vi.fn();
vi.mock("@/hooks/use-toast", () => ({ toast: (a: unknown) => avviso(a), useToast: () => ({ toast: avviso }) }));

const larghezzaVera = window.innerWidth;
const largo = (px: number) => Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: px });
beforeEach(() => { largo(390); avviso.mockClear(); });
afterEach(() => largo(larghezzaVera));

const mostra = (ui: React.ReactNode) => render(<MemoryRouter>{ui}</MemoryRouter>);
const principale = () => document.querySelector<HTMLElement>("[data-azione-principale]")!;
const menu = () => screen.queryByRole("button", { name: "Altre azioni" });

describe("Testata da telefono", () => {
  it("l'azione principale è una sola, ultima a destra, e si preme", () => {
    const crea = vi.fn();
    mostra(<TestataScheda titolo="Commesse" nuovo={{ etichetta: "Nuova commessa", onClick: crea }} azioni={<Button>Esporta</Button>} />);
    const riga = document.querySelector(".testata-telefono")!;
    expect(riga.lastElementChild).toBe(principale());
    fireEvent.click(within(principale()).getByRole("button", { name: "Nuova commessa" }));
    expect(crea).toHaveBeenCalledTimes(1);
    expect(document.querySelectorAll("[data-azione-principale]")).toHaveLength(1);
  });

  it("se non si può premere, il tocco dice perché e non fa altro", () => {
    const crea = vi.fn();
    mostra(<TestataScheda titolo="Fatture" nuovo={{ etichetta: "Nuova fattura", onClick: crea, disabled: true, title: "Prima completa i dati fiscali" }} />);
    fireEvent.click(screen.getByRole("button", { name: "Nuova fattura" }));
    expect(crea).not.toHaveBeenCalled();
    expect(avviso).toHaveBeenCalledWith({ title: "Prima completa i dati fiscali" });
  });

  it("le secondarie stanno tutte in «⋯», anche quelle che da computer sono un menu a tendina", () => {
    const duplica = vi.fn();
    const stampa = vi.fn();
    mostra(<TestataScheda titolo="Ordine" altre={[{ etichetta: "Stampa", onSelect: stampa }, { etichetta: "Importa", soloComputer: true }]} azioni={
      <DropdownMenu>
        <DropdownMenuTrigger asChild><Button>Documento</Button></DropdownMenuTrigger>
        <DropdownMenuContent><DropdownMenuItem onSelect={duplica}>Duplica</DropdownMenuItem></DropdownMenuContent>
      </DropdownMenu>} />);
    fireEvent.click(menu()!);
    const voci = screen.getByRole("menu", { name: "Altre azioni" });
    expect(within(voci).getByText("Documento")).toBeInTheDocument();
    expect(within(voci).queryByText("Importa")).toBeNull();
    fireEvent.click(within(voci).getByRole("menuitem", { name: "Duplica" }));
    expect(duplica).toHaveBeenCalledTimes(1);
    expect(voci).toHaveAttribute("hidden");
    fireEvent.click(menu()!);
    fireEvent.click(within(voci).getByRole("menuitem", { name: "Stampa" }));
    expect(stampa).toHaveBeenCalledTimes(1);
  });

  it("una finestra aperta dal menu resta aperta quando il menu si chiude", () => {
    const ConFinestra = () => {
      const [aperta, setAperta] = useState(false);
      return <><Button onClick={() => setAperta(true)}>Condividi</Button>{aperta && <p>Finestra aperta</p>}</>;
    };
    mostra(<TestataScheda titolo="Commessa" azioni={<ConFinestra />} />);
    fireEvent.click(menu()!);
    fireEvent.click(screen.getByText("Condividi"));
    expect(screen.getByRole("menu", { hidden: true })).toHaveAttribute("hidden");
    expect(screen.getByText("Finestra aperta")).toBeInTheDocument();
  });

  it("senza azioni secondarie «⋯» non si vede e il posto del bottone principale resta", async () => {
    mostra(<TestataScheda titolo="Report" />);
    await waitFor(() => expect(document.querySelector(".menu-telefono")).toHaveClass("hidden"));
    expect(principale()).toBeInTheDocument();
    expect(principale()).toBeEmptyDOMElement();
  });

  it("passando da una scheda all'altra la testata non si ricrea: cambiano solo i comandi", () => {
    const Pagina = () => {
      const [scheda, setScheda] = useState("ordini");
      return (
        <TestataConSezioni titolo="Acquisti" pagina sezioni={<button type="button" onClick={() => setScheda("fatture")}>Fatture</button>}>
          {scheda === "ordini"
            ? <TestataScheda titolo="Ordini" nuovo={{ etichetta: "Nuovo ordine", onClick: () => {} }} />
            : <NuovoInTestata dati={{ etichetta: "Nuova fattura", onClick: () => {} }} />}
        </TestataConSezioni>
      );
    };
    mostra(<Pagina />);
    const titolo = screen.getByRole("heading", { level: 1 });
    const posto = principale();
    expect(within(posto).getByRole("button", { name: "Nuovo ordine" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Fatture" }));
    expect(screen.getByRole("heading", { level: 1 })).toBe(titolo);
    expect(titolo).toHaveTextContent("Acquisti");
    expect(principale()).toBe(posto);
    expect(within(posto).getByRole("button", { name: "Nuova fattura" })).toBeInTheDocument();
    expect(within(posto).queryByRole("button", { name: "Nuovo ordine" })).toBeNull();
  });

  it("la freccia indietro è una, accanto al titolo: quella della pagina vince su quella dell'app", () => {
    const pagina = vi.fn();
    const app = vi.fn();
    const { unmount } = mostra(<IndietroApp.Provider value={app}><TestataScheda titolo="Furgone" icona={Pencil} indietro={{ etichetta: "Mezzi", onClick: pagina }} /></IndietroApp.Provider>);
    fireEvent.click(screen.getByRole("button", { name: "Mezzi" }));
    expect(pagina).toHaveBeenCalledTimes(1);
    expect(app).not.toHaveBeenCalled();
    unmount();
    mostra(<IndietroApp.Provider value={app}><TestataScheda titolo="Furgone" /></IndietroApp.Provider>);
    fireEvent.click(screen.getByRole("button", { name: "Torna indietro" }));
    expect(app).toHaveBeenCalledTimes(1);
  });

  it("da tablet e computer resta la testata di prima, col bottone scritto per esteso", () => {
    largo(1024);
    mostra(<TestataScheda titolo="Commesse" nuovo={{ etichetta: "Nuova commessa", onClick: () => {} }} />);
    expect(document.querySelector(".testata-telefono")).toBeNull();
    expect(screen.getByRole("button", { name: "Nuova commessa" })).toHaveTextContent("Nuova commessa");
  });
});

describe("Elenco da telefono", () => {
  it("la riga dice titolo, valore, nota e stato, e si apre", () => {
    const apri = vi.fn();
    mostra(<ElencoTelefono etichetta="Commesse"><RigaElenco titolo="Villa Rossi" valore="12.500 €" nota="COM-01" stato="Aperta" onApri={apri} /></ElencoTelefono>);
    for (const testo of ["Villa Rossi", "12.500 €", "COM-01", "Aperta"]) expect(screen.getByText(testo)).toBeInTheDocument();
    fireEvent.click(screen.getByText("Villa Rossi"));
    expect(apri).toHaveBeenCalledTimes(1);
  });
});
