/**
 * «Sto emettendo una fattura, con questo cliente abbiamo RIBA a 60gg, dove posso inserire il suo
 * IBAN?» (02/12/2026). Non c'era posto: i campi bancari comparivano solo con «MP05 – Bonifico»,
 * e con RiBa l'XML usciva senza <IBAN>.
 */
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import { IbanAddebitoCliente } from "@/components/fatturazione/IbanAddebitoCliente";
import { eAddebitoSulCliente, etichettaIban } from "@/lib/fatturazione/addebitoCliente";
import type { AnagraficaAzienda } from "@/types/fatturazione";

const IBAN_CLIENTE = "IT60X0542811101000000123456";
const IBAN_NOSTRO = "IT09B0538722800000035200769";

const fake = vi.hoisted(() => ({
  update: vi.fn(),
  anagrafica: null as { iban_cliente: string | null; bic_cliente: string | null } | null,
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: fake.anagrafica, error: null as Error | null }) }) }),
      update: (campi: Record<string, unknown>) => {
        fake.update(campi);
        return { eq: async () => ({ error: null as Error | null }) };
      },
    }),
  },
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const azienda = { company_id: "az", iban_principale: IBAN_NOSTRO } as Partial<AnagraficaAzienda>;

beforeEach(() => { vi.clearAllMocks(); fake.anagrafica = null; });
afterEach(cleanup);

function monta(props: Partial<Parameters<typeof IbanAddebitoCliente>[0]> = {}) {
  const onCambia = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <IbanAddebitoCliente
        metodo="MP12" anagraficaId="ana-1" iban={null} bic={null} azienda={azienda}
        onCambia={onCambia} {...props}
      />
    </QueryClientProvider>,
  );
  return onCambia;
}

describe("l'IBAN del cliente con RiBa e RID", () => {
  it("RiBa, RID, SDD e domiciliazioni sono addebiti sul cliente; bonifico e contanti no", () => {
    for (const m of ["MP12", "MP09", "MP19", "MP20", "MP21", "MP16"]) expect(eAddebitoSulCliente(m)).toBe(true);
    for (const m of ["MP05", "MP01", "MP08", null]) expect(eAddebitoSulCliente(m)).toBe(false);
    expect(etichettaIban("MP12")).toBe("IBAN di addebito");
    expect(etichettaIban("MP05")).toBe("IBAN");
  });

  it("c'è un campo dove scriverlo, e quello che si scrive va nei dati del documento", () => {
    const onCambia = monta();
    const campo = screen.getByLabelText("IBAN del cliente (addebito)");
    fireEvent.change(campo, { target: { value: "it60 x054 2811 1010 0000 0123 456" } });
    expect(onCambia).toHaveBeenCalledWith({ iban_pagamento: IBAN_CLIENTE });
  });

  it("se il cliente ha già l'IBAN in anagrafica, lo scrive da solo", async () => {
    fake.anagrafica = { iban_cliente: IBAN_CLIENTE, bic_cliente: "BPMOIT22XXX" };
    const onCambia = monta();
    await waitFor(() => expect(onCambia).toHaveBeenCalledWith({ iban_pagamento: IBAN_CLIENTE, bic_pagamento: "BPMOIT22XXX" }));
  });

  it("un nostro conto rimasto dal bonifico viene segnalato, non spedito di nascosto", () => {
    monta({ iban: IBAN_NOSTRO });
    expect(screen.getByText(/conto della tua azienda/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Ricorda questo IBAN sul cliente" })).toBeNull();
  });

  it("l'IBAN scritto a mano si ricorda sul cliente, per la prossima fattura", async () => {
    monta({ iban: IBAN_CLIENTE });
    fireEvent.click(screen.getByRole("button", { name: "Ricorda questo IBAN sul cliente" }));
    await waitFor(() => expect(fake.update).toHaveBeenCalledWith(expect.objectContaining({ iban_cliente: IBAN_CLIENTE })));
  });

  it("un IBAN sbagliato si vede qui, non allo SdI", () => {
    monta({ iban: "IT60X05428111010000001234" });
    expect(screen.getByText(/lo SdI lo rifiuta/)).toBeTruthy();
  });
});
