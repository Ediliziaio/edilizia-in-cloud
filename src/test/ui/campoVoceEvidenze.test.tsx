import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { VoceEvidenze } from "@/components/campo/VoceEvidenze";
const dati = { sicurezza_alert: { rilevato: true, descrizione: "Ponteggio instabile" }, incidenti_segnalati: ["Infisso danneggiato"], qualita_auto_valutazione: "da_rivedere" as const };
afterEach(cleanup);
describe("Evidenze vocali separate dal rapportino", () => {
  it("mostra il rischio e gli incidenti, senza certificare o dichiarare ricevuto", () => {
    render(<VoceEvidenze dati={dati} />);
    expect(screen.getByRole("alert")).toHaveTextContent("Ponteggio instabile");
    expect(screen.getByText("Infisso danneggiato")).toBeInTheDocument();
    expect(screen.getByText(/restano separate dalla descrizione/)).toBeInTheDocument();
    expect(screen.queryByText(/Avviso registrato nel sistema/)).toBeNull();
  });
  it("l'errore reale di registrazione richiede contatto diretto", () => {
    render(<VoceEvidenze dati={dati} statoAvviso="failed" />);
    expect(screen.getByRole("alert")).toHaveTextContent("L’avviso non è stato registrato");
    expect(screen.getByRole("alert")).toHaveTextContent("Contatta direttamente il responsabile");
  });
  it("registrato non significa consegnato al responsabile", () => {
    render(<VoceEvidenze dati={dati} statoAvviso="registered" />);
    expect(screen.getByRole("alert")).toHaveTextContent("La ricezione da parte del responsabile non è confermata");
  });
  it("nessun problema rilevato non diventa certificazione di conformità", () => {
    const { container } = render(<VoceEvidenze dati={{ sicurezza_alert: { rilevato: false } }} />);
    expect(container).toBeEmptyDOMElement();
  });
});
