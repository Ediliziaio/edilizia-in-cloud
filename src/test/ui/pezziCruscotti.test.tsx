import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { Wallet } from "lucide-react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BarreConfronto, DaGuardare, NumeroChiave, Pannello } from "@/components/dashboard/PezziCruscotti";

afterEach(cleanup);
const nel = (ui: React.ReactNode) => render(<MemoryRouter>{ui}</MemoryRouter>);

describe("il riquadro di un numero", () => {
  it("dice nome, cifra e a che periodo si riferisce; se porta da qualche parte è un collegamento", () => {
    nel(<NumeroChiave icona={Wallet} nome="Incassato" valore="1.200 €" nota="Ultimi 30 giorni" to="/azienda/tesoreria" />);
    const link = screen.getByRole("link");
    expect(link).toHaveAttribute("href", "/azienda/tesoreria");
    expect(link).toHaveTextContent("Incassato");
    expect(link).toHaveTextContent("1.200 €");
    expect(link).toHaveTextContent("Ultimi 30 giorni");
  });

  it("se apre un dettaglio è un pulsante; senza azione non è né l'uno né l'altro", () => {
    const apri = vi.fn();
    nel(<><NumeroChiave icona={Wallet} nome="Acquisito" valore="10 €" onClick={apri} /><NumeroChiave icona={Wallet} nome="Fermo" valore="3" /></>);
    fireEvent.click(screen.getByRole("button"));
    expect(apri).toHaveBeenCalledOnce();
    expect(screen.getAllByRole("button")).toHaveLength(1);
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("uno zero non è mai rosso né verde", () => {
    nel(<><NumeroChiave icona={Wallet} nome="Scaduto" valore="0 €" tono="male" /><NumeroChiave icona={Wallet} nome="Altro" valore="90 €" tono="male" /></>);
    expect(screen.getByText("0 €").closest(".dato")).not.toHaveAttribute("data-tono");
    expect(screen.getByText("90 €").closest(".dato")).toHaveAttribute("data-tono", "urgente");
  });

  it("mentre carica non mostra una cifra finta", () => {
    nel(<NumeroChiave icona={Wallet} nome="Incassato" valore="0 €" attesa />);
    expect(screen.queryByText("0 €")).toBeNull();
    expect(screen.getByText("Incassato")).toBeInTheDocument();
  });
});

describe("il pannello", () => {
  it("è una regione col suo titolo", () => {
    nel(<Pannello icona={Wallet} titolo="In sintesi" nota="a oggi"><p>dentro</p></Pannello>);
    expect(within(screen.getByRole("region", { name: /In sintesi/ })).getByText("dentro")).toBeInTheDocument();
  });
});

describe("il colore di un argomento", () => {
  it("pannello, numero e barre lo prendono dalla tinta, non da un colore scritto a mano", () => {
    nel(
      <Pannello icona={Wallet} titolo="Lead" tinta="cielo">
        <NumeroChiave icona={Wallet} nome="Lead nuovi" valore="12" tinta="cielo" />
        <BarreConfronto righe={[{ id: "a", nome: "Sito", valore: 4, testo: "4" }, { id: "b", nome: "Fiera", valore: 2, testo: "2", tinta: "oro" }]} />
      </Pannello>,
    );
    expect(screen.getByRole("region", { name: "Lead" })).toHaveAttribute("data-tinta", "cielo");
    expect(screen.getByText("Lead nuovi").closest(".dato")).toHaveClass("tinta-di-cielo");
    const barra = (nome: string) => screen.getByText(nome).closest("li")!.querySelector<HTMLElement>("[style]")!.style.background;
    expect(barra("Sito")).toContain("var(--tinta");
    expect(barra("Fiera")).toBe("var(--tinta-oro)");
  });
});

describe("l'elenco delle cose da guardare", () => {
  const voci = Array.from({ length: 5 }, (_, i) => ({ id: `v${i}`, gravita: "urgente" as const, titolo: `Voce ${i}`, dettaglio: "", url: `/azienda/${i}` }));

  it("ogni riga porta dove si rimedia; dal telefono se ne vedono tre", () => {
    nel(<DaGuardare voci={voci} />);
    expect(screen.getAllByRole("link")).toHaveLength(5);
    const righe = screen.getAllByRole("listitem");
    expect(righe[2].className).not.toMatch(/max-sm:hidden/);
    expect(righe[3].className).toMatch(/max-sm:hidden/);
  });

  it("vuoto vuol dire che va bene così, in una frase", () => {
    nel(<DaGuardare voci={[]} vuoto="Niente da guardare oggi." />);
    expect(screen.getByText("Niente da guardare oggi.")).toBeInTheDocument();
    expect(screen.queryByRole("list")).toBeNull();
  });
});
