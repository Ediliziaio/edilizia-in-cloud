// «Attività AI» nelle pagine WhatsApp (07/12/2026): solo il flusso del bot,
// senza tendina dei flussi e senza «Apri la chat».
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AttivitaAi } from "../../../shared/aiAttivita";

vi.mock("@/hooks/usePermissions", () => ({
  usePermissions: () => ({ canViewOrders: true, canViewPreventivi: true, canViewBilling: true, canViewCosts: true }),
}));
import AttivitaAiTab from "@/pages/azienda/impostazioni/AttivitaAiTab";

const adesso = Date.now();
const iso = (secondiFa: number) => new Date(adesso - secondiFa * 1000).toISOString();
const riga = (parziale: Partial<AttivitaAi>): AttivitaAi => ({
  id: "10000000-0000-4000-8000-000000000001", company_id: "co", actor_user_id: "u", attore: "Marco Operaio",
  assistente: null, bolla_id: null, flusso: "whatsapp", stato: "completata", fase: "risposta_inviata",
  modello: null, started_at: iso(40), updated_at: iso(30), finished_at: iso(30),
  passaggi: [{ fase: "messaggio_ricevuto", at: iso(40) }, { fase: "risposta_inviata", at: iso(30) }],
  ...parziale,
});
const dati = (righe: AttivitaAi[]) => ({
  righe, esiti: { bolle: undefined, preventivi: undefined }, inDiretta: true, ambito: "co:u",
  dataUpdatedAt: adesso, isLoading: false, isFetching: false, isError: false, refetch: vi.fn(),
}) as never;

afterEach(cleanup);

describe("Attività AI dentro WhatsApp", () => {
  it("mostra solo le attività del bot WhatsApp, senza tendina dei flussi", () => {
    render(
      <MemoryRouter>
        <AttivitaAiTab
          dati={dati([
            riga({}),
            riga({ id: "10000000-0000-4000-8000-000000000002", flusso: "preventivo", attore: "Giulia Ufficio",
              passaggi: [{ fase: "richiesta_ricevuta", at: iso(20) }], fase: "bozza_pronta" }),
          ])}
          flussoFisso="whatsapp"
          titolo="Attività AI su WhatsApp"
        />
      </MemoryRouter>,
    );
    expect(screen.getByRole("heading", { name: "Attività AI su WhatsApp" })).toBeInTheDocument();
    expect(screen.queryByLabelText("Filtra per flusso")).toBeNull();
    expect(screen.getAllByText("Marco Operaio").length).toBeGreaterThan(0);
    expect(screen.queryByText("Giulia Ufficio")).toBeNull();
  });
  it("senza attività non propone di aprire la chat", () => {
    render(
      <MemoryRouter>
        <AttivitaAiTab dati={dati([])} flussoFisso="whatsapp" />
      </MemoryRouter>,
    );
    expect(screen.getByText("Nessuna attività nelle ultime 24 ore")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Apri la chat/ })).toBeNull();
  });
});
