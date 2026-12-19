/**
 * La proposta del modulo di cantiere nella scheda Rapportini (lotto 7): compare quando il server dice
 * di proporre, porta al modello giusto, e il «No grazie» la chiude per sempre.
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ProponiModulo } from "@/components/orders/ProponiModulo";
import type { Proposta } from "@/hooks/useLibreriaModuli";

const stato = vi.hoisted(() => ({
  proposta: { proponi: false } as Proposta,
  rifiuta: vi.fn(async (_r: boolean) => true),
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "c1", sector: "serramenti" } }) }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/hooks/useLibreriaModuli", () => ({
  useProposta: () => ({ data: stato.proposta }),
  useRifiutaProposta: () => ({ isPending: false, mutateAsync: stato.rifiuta }),
}));

const CON_MODELLO: Proposta = {
  proponi: true, settore: "serramenti", rapportini: 12, ha_modulo: false, rifiutata: false,
  modelli: [{ codice: "serramenti", nome: "Serramenti e infissi", descrizione: "Pezzi posati per fase.", del_settore: true }],
};
const mostra = () => render(<MemoryRouter><ProponiModulo /></MemoryRouter>);

beforeEach(() => { vi.clearAllMocks(); stato.proposta = { proponi: false }; });
afterEach(cleanup);

describe("la proposta del modulo", () => {
  it("non compare se il server non la propone", () => {
    const { container } = mostra();
    expect(container).toBeEmptyDOMElement();
  });
  it("non compare se l'azienda ha già un modulo o ha già detto no", () => {
    stato.proposta = { ...CON_MODELLO, proponi: false, ha_modulo: true };
    expect(mostra().container).toBeEmptyDOMElement();
    cleanup();
    stato.proposta = { ...CON_MODELLO, proponi: false, rifiutata: true };
    expect(mostra().container).toBeEmptyDOMElement();
  });
  it("compare col modello del settore e porta all'editor con quel modello", () => {
    stato.proposta = CON_MODELLO;
    mostra();
    expect(screen.getByText(/registrano i lavori/)).toBeInTheDocument();
    expect(screen.getByText(/Pezzi posati per fase/)).toBeInTheDocument();
    const link = screen.getByRole("link", { name: "Guarda il modello Serramenti e infissi" });
    expect(link).toHaveAttribute("href", "/azienda/impostazioni/rapportini-cantiere?modello=serramenti#campi-propri");
  });
  it("«No grazie» la chiude subito e lo dice al server, una volta per tutte", async () => {
    stato.proposta = CON_MODELLO;
    const { container } = mostra();
    fireEvent.click(screen.getByRole("button", { name: /No grazie/ }));
    await waitFor(() => expect(stato.rifiuta).toHaveBeenCalledWith(true));
    expect(container).toBeEmptyDOMElement();
  });
  it("se il server non ha modelli da proporre, non propone niente", () => {
    stato.proposta = { proponi: true, modelli: [] };
    expect(mostra().container).toBeEmptyDOMElement();
  });
});
