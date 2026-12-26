import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AzioniSubito } from "@/components/orders/telefono/AzioniSubito";
import { StrisciaRiepilogo, numeriStriscia } from "@/components/orders/telefono/StrisciaRiepilogo";
import { DaVedereSubito } from "@/components/scadenzario/DaVedereSubito";
import { linkNavigatore, linkTelefono } from "@/lib/orders/contattiTelefono";

const avviso = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/use-toast", () => ({ toast: avviso, useToast: () => ({ toast: avviso }) }));
afterEach(() => avviso.mockClear());

describe("Chiama, Naviga, Documenti nella scheda commessa", () => {
  it("apre telefono e navigatore coi dati della commessa", () => {
    const documenti = vi.fn();
    render(<AzioniSubito telefono="+39 333 1234567" indirizzo="Via Roma 1, Milano" onDocumenti={documenti} />);
    expect(screen.getByRole("link", { name: /Chiama/ })).toHaveAttribute("href", linkTelefono("+39 333 1234567"));
    expect(screen.getByRole("link", { name: /Naviga/ })).toHaveAttribute("href", linkNavigatore("Via Roma 1, Milano"));
    fireEvent.click(screen.getByRole("button", { name: /Documenti/ }));
    expect(documenti).toHaveBeenCalledOnce();
  });
  it("se il dato manca lo dice, invece di un pulsante che non fa niente", () => {
    render(<AzioniSubito telefono={null} indirizzo="" onDocumenti={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: /Chiama/ }));
    expect(avviso).toHaveBeenLastCalledWith({ title: "Il telefono del cliente non è inserito." });
    fireEvent.click(screen.getByRole("button", { name: /Naviga/ }));
    expect(avviso).toHaveBeenLastCalledWith({ title: "L'indirizzo del cantiere non è inserito." });
  });
  it("una commessa interna non ha un cliente da chiamare", () => {
    render(<AzioniSubito senzaCliente telefono={null} indirizzo="Via Roma 1" onDocumenti={() => {}} />);
    expect(screen.queryByText("Chiama")).toBeNull();
  });
  it("non fa un numero da una scritta", () => {
    expect(linkTelefono("n.d.")).toBeNull();
    expect(linkNavigatore("  ")).toBeNull();
  });
});

describe("Riepilogo commesse in una riga", () => {
  it("mostra quello che manca da incassare, una volta sola, e al massimo tre numeri", () => {
    expect(numeriStriscia(["venduto", "incassato", "da_incassare", "costi", "fatturato"])).toEqual(["venduto", "da_incassare", "costi"]);
    expect(numeriStriscia(["commesse", "in_ritardo"])).toEqual(["commesse", "in_ritardo"]);
  });
  it("un importo non visibile resta «—» e la riga si apre con un tocco", () => {
    const cambia = vi.fn();
    const { rerender } = render(<StrisciaRiepilogo aperto={false} onCambia={cambia} voci={[{ id: "venduto", nome: "Totale acquisito 2026", valore: "—" }]} />);
    const riga = screen.getByRole("button", { expanded: false });
    expect(riga).toHaveTextContent("Totale acquisito—");
    expect(riga).not.toHaveTextContent("0 €");
    fireEvent.click(riga);
    expect(cambia).toHaveBeenCalledOnce();
    rerender(<StrisciaRiepilogo aperto={false} errore onCambia={cambia} voci={[{ id: "venduto", nome: "Totale acquisito", valore: "0 €" }]} />);
    expect(screen.getByRole("button")).toHaveTextContent("Riepilogo non disponibile.");
    expect(screen.getByRole("button")).not.toHaveTextContent("0 €");
  });
});

describe("Oggi, Settimana, Scadute", () => {
  it("dice quante ce ne sono solo quando lo sa", () => {
    const scegli = vi.fn();
    const { rerender } = render(<DaVedereSubito attivo={null} onScegli={scegli} />);
    expect(screen.getByRole("button", { name: "Oggi" })).toHaveAttribute("aria-pressed", "false");
    rerender(<DaVedereSubito attivo="oggi" oggi={0} settimana={4} onScegli={scegli} />);
    expect(screen.getByRole("button", { name: /Oggi/ })).toHaveTextContent("Oggi0");
    expect(screen.getByRole("button", { name: /Oggi/ })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "Scadute" }));
    expect(scegli).toHaveBeenCalledWith("scadute");
  });
});
