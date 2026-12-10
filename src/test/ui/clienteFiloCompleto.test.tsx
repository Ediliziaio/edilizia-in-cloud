import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { CustomerActivityTimeline } from "@/components/clients/CustomerActivityTimeline";
import type { InvioEmailScheda } from "@/hooks/useInviiEmailScheda";

afterEach(cleanup);

/**
 * «Vorrei che ci fosse tutto nella parte centrale» (01/12/2026): nel filo della scheda
 * cliente, oltre a commesse, fatture e appuntamenti, ci vanno anche i preventivi, le
 * chiamate registrate sul contatto e le email partite dal gestionale.
 */
const invio: InvioEmailScheda = {
  id: "i1",
  inviata_il: "2026-11-30T09:00:00Z",
  destinatario: "mario@esempio.it",
  oggetto: "Offerta PREV-2026-0003",
  stato: "sent",
  consegnata_il: null,
  aperta_il: "2026-11-30T11:00:00Z",
  errore: null,
  allegati: ["Offerta.pdf"],
  tipo_invio: "quote_signature",
  area: "Preventivi",
  collegamento: "preventivo",
  collegamento_id: "q1",
  mittente: "no-reply@notifiche.ediliziaincloud.com",
};

const filo = () =>
  render(
    <MemoryRouter>
      <CustomerActivityTimeline
        customerId="demo"
        orders={[]}
        tickets={[]}
        fatture={[]}
        appuntamenti={[]}
        invii={[invio]}
        preventivi={[{ id: "q1", quote_number: "PREV-2026-0003", status: "inviata", total_amount: 24500, created_at: "2026-11-29T10:00:00Z", sent_at: "2026-11-29T12:00:00Z" }]}
        chiamate={[{ id: "c1", outcome: "answered", notes: "Vuole rivedere la posa", started_at: "2026-11-28T16:00:00Z", duration_seconds: 380 }]}
      />
    </MemoryRouter>,
  );

describe("Il filo della scheda cliente", () => {
  it("tiene insieme preventivi, chiamate ed email partite dal gestionale", () => {
    filo();
    expect(screen.getByText("Preventivo PREV-2026-0003")).toBeInTheDocument();
    expect(screen.getByText("Chiamata")).toBeInTheDocument();
    expect(screen.getByText(/Preventivo da firmare · Offerta PREV-2026-0003/)).toBeInTheDocument();
  });

  it("l'email dice com'è finita e che cosa aveva attaccato", () => {
    filo();
    expect(screen.getByText(/Aperta/)).toBeInTheDocument();
    expect(screen.getByText(/Offerta\.pdf/)).toBeInTheDocument();
  });

  it("il filtro Chiamate esiste e lascia solo quelle", () => {
    filo();
    fireEvent.click(screen.getByRole("button", { name: /Chiamate/ }));
    expect(screen.getByText("Chiamata")).toBeInTheDocument();
    expect(screen.queryByText("Preventivo PREV-2026-0003")).toBeNull();
  });

  it("senza le nuove fonti il filo resta quello di prima", () => {
    render(
      <MemoryRouter>
        <CustomerActivityTimeline customerId="demo" orders={[]} tickets={[]} fatture={[]} appuntamenti={[]} />
      </MemoryRouter>,
    );
    expect(screen.getByText(/Nessuna attività da mostrare/)).toBeInTheDocument();
  });
});
