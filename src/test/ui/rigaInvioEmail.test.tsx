import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { RigaInvioEmail } from "@/components/comunicazioni/RigaInvioEmail";
import type { InvioEmailScheda } from "@/hooks/useInviiEmailScheda";

afterEach(cleanup);

const invio = (p: Partial<InvioEmailScheda> = {}): InvioEmailScheda => ({
  id: "1",
  inviata_il: "2026-12-01T11:04:00Z",
  destinatario: "mario@esempio.it",
  oggetto: "Offerta PREV-2026-0003",
  stato: "sent",
  consegnata_il: null,
  aperta_il: null,
  errore: null,
  allegati: null,
  tipo_invio: "quote_signature",
  area: "Preventivi",
  collegamento: null,
  collegamento_id: null,
  mittente: "no-reply@notifiche.ediliziaincloud.com",
  ...p,
});

const mostra = (i: InvioEmailScheda) =>
  render(<MemoryRouter><RigaInvioEmail invio={i} /></MemoryRouter>);

describe("La riga di un'email partita dal gestionale", () => {
  it("dice che cosa abbiamo mandato, a chi e com'è finita", () => {
    mostra(invio({ consegnata_il: "2026-12-01T11:05:00Z" }));
    expect(screen.getByText("Preventivo da firmare")).toBeInTheDocument();
    expect(screen.getByText("Preventivi")).toBeInTheDocument();
    expect(screen.getByText("Offerta PREV-2026-0003")).toBeInTheDocument();
    expect(screen.getByText("a mario@esempio.it")).toBeInTheDocument();
    expect(screen.getByText("Consegnata")).toBeInTheDocument();
  });

  it("mostra gli allegati con il loro nome, uno per uno", () => {
    mostra(invio({ allegati: ["preventivo.pdf", "capitolato.pdf"] }));
    expect(screen.getByText("preventivo.pdf")).toBeInTheDocument();
    expect(screen.getByText("capitolato.pdf")).toBeInTheDocument();
  });

  it("porta al documento di cui parla: il PDF vero sta lì, non nel registro", () => {
    mostra(invio({ collegamento: "preventivo", collegamento_id: "abc" }));
    expect(screen.getByRole("link", { name: /Apri il preventivo/ })).toHaveAttribute(
      "href",
      "/azienda/marketing/preventivi/abc",
    );
  });

  it("una fattura porta al documento, una commessa alla commessa", () => {
    const { unmount } = mostra(invio({ tipo_invio: "documento_send", area: "Fatturazione", collegamento: "documento", collegamento_id: "d1" }));
    expect(screen.getByRole("link")).toHaveAttribute("href", "/azienda/documenti/d1/dettaglio");
    unmount();
    mostra(invio({ collegamento: "commessa", collegamento_id: "o1" }));
    expect(screen.getByRole("link")).toHaveAttribute("href", "/azienda/ordini/o1");
  });

  it("un'email respinta si vede: esito, motivo e riquadro rosso", () => {
    const { container } = mostra(invio({ stato: "bounced", errore: "casella inesistente" }));
    expect(screen.getByText("Respinta")).toBeInTheDocument();
    expect(screen.getByText("casella inesistente")).toBeInTheDocument();
    expect(container.querySelector(".border-red-200")).not.toBeNull();
  });

  it("dice da quale casella è uscita, e nel dettaglio quando è stata aperta", () => {
    mostra(invio({ consegnata_il: "2026-12-01T11:05:00Z", aperta_il: "2026-12-01T13:00:00Z" }));
    expect(screen.getByText("da no-reply@notifiche.ediliziaincloud.com")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Dettagli" }));
    expect(screen.getByText("Consegnata")).toBeInTheDocument();
    expect(screen.getAllByText(/1 dicembre 2026 alle/).length).toBeGreaterThanOrEqual(2);
    // Il corpo del messaggio nel registro non c'è: lo dice invece di lasciarlo cercare.
    expect(screen.getByText(/non è nel registro degli invii/)).toBeInTheDocument();
  });

  it("senza collegamento non inventa un link", () => {
    mostra(invio());
    expect(screen.queryByRole("link")).toBeNull();
  });
});
