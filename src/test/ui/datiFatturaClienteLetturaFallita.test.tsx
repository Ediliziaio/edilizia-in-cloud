// 28/12/2026: con la lettura dell'anagrafica fallita la scheda diceva «Mancano i dati» e
// «Completa» salvava la scheda cliente sopra i dati fiscali buoni.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { ClienteBase } from "@/lib/clienti/clienteFiscale";

const lettura = vi.hoisted(() => ({ esito: {} as Record<string, unknown>, refetch: vi.fn() }));

vi.mock("@/hooks/useAnagraficaFiscaleCliente", () => ({
  useAnagraficaFiscaleCliente: () => ({ data: undefined as unknown, isLoading: false, isError: false, refetch: lettura.refetch, ...lettura.esito }),
}));
vi.mock("@/hooks/useUfficiPa", () => ({ useUfficiPa: (): { tutti: unknown[] } => ({ tutti: [] }) }));
vi.mock("@/components/clients/DatiFiscaliClienteDialog", () => ({ DatiFiscaliClienteDialog: (): null => null }));
vi.mock("@/components/clients/UfficiPaCard", () => ({ UfficiPaCard: (): null => null }));

import { DatiFatturaCliente } from "@/components/clients/DatiFatturaCliente";

const cliente = { id: "cli-1", full_name: "Edile Prova srl", is_business: true } as unknown as ClienteBase;

describe("«Dati per la fattura» nella scheda cliente", () => {
  beforeEach(() => lettura.refetch.mockClear());

  it("lettura fallita: niente «Completa», solo «Riprova»", () => {
    lettura.esito = { isError: true };
    render(<DatiFatturaCliente customer={cliente} puoModificare />);
    expect(screen.queryByRole("button", { name: /Completa/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
    expect(lettura.refetch).toHaveBeenCalledTimes(1);
  });

  it("anagrafica davvero assente: si può completare", () => {
    lettura.esito = { data: null };
    render(<DatiFatturaCliente customer={cliente} puoModificare />);
    expect(screen.getByRole("button", { name: /Completa/ })).toBeTruthy();
  });
});
