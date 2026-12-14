import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Benvenuto,
  LinkWhatsAppPersonale,
} from "@/components/hr/LinkWhatsAppPersonale";
const mock = vi.hoisted(() => ({ invoke: vi.fn(), admin: true }));
vi.mock(
  "@/hooks/usePermissions",
  () => ({ usePermissions: () => ({ isAdmin: mock.admin }) }),
);
vi.mock(
  "@/hooks/useEffectiveCompanyId",
  () => ({ useEffectiveCompanyId: () => "demo" }),
);
vi.mock(
  "@/integrations/supabase/client",
  () => ({ supabase: { functions: { invoke: mock.invoke } } }),
);
const linea = {
  id: "linea",
  da: "393330000000",
  locale: true,
  testo: "Ciao, manda i DDT a Silvio.",
};
function monta(element = <LinkWhatsAppPersonale />) {
  return render(
    <MemoryRouter>
      <QueryClientProvider
        client={new QueryClient({
          defaultOptions: { queries: { retry: false } },
        })}
      >
        {element}
      </QueryClientProvider>
    </MemoryRouter>,
  );
}
beforeEach(() => {
  mock.admin = true;
  mock.invoke.mockReset().mockImplementation((_fn, { body }) =>
    Promise.resolve({
      data: body.action === "list"
        ? {
          persone: [{
            nome: "Mario Demo",
            telefono: "393331111111",
            modo: "ruolo",
            stato: "Riconosciuto",
            chiave: "e:1",
            ruolo: "operaio",
          }],
        }
        : {
          cantieri: ["Cantiere A"],
          grants: ["ddt.write"],
          opzioni: [linea],
          avvisi: [],
          stato: "accettato",
        },
    })
  );
});
describe("Rubrica operativa", () => {
  it("non carica contatti senza permesso", () => {
    mock.admin = false;
    monta();
    expect(mock.invoke).not.toHaveBeenCalled();
  });
  it("mostra cantieri e testo prima di inviare al destinatario selezionato", async () => {
    monta();
    fireEvent.click(screen.getByText("Chi può scrivere?"));
    fireEvent.click(await screen.findByText("Cantieri e avviso"));
    expect(await screen.findByText(linea.testo)).toBeTruthy();
    expect(screen.getByText(/Cantiere A/)).toBeTruthy();
    expect(mock.invoke).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByText(/Invia benvenuto/));
    await waitFor(() =>
      expect(mock.invoke).toHaveBeenCalledWith("whatsapp-personale", {
        body: expect.objectContaining({
          company_id: "demo",
          action: "invite",
          key: "e:1",
          confirm: true,
          preview: linea.testo,
          phone: "393331111111",
        }),
      })
    );
  });
  it("sospensione solo dopo salvataggio", async () => {
    monta();
    fireEvent.click(screen.getByText("Chi può scrivere?"));
    fireEvent.change(await screen.findByLabelText("Permessi di Mario Demo"), {
      target: { value: "sospeso" },
    });
    expect(mock.invoke).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText("Salva permessi"));
    await waitFor(() =>
      expect(mock.invoke).toHaveBeenCalledWith("whatsapp-personale", {
        body: expect.objectContaining({ action: "mode", mode: "sospeso" }),
      })
    );
  });
  it("creazione senza invii predefiniti", async () => {
    monta(<Benvenuto azienda="demo" value={null} onChange={vi.fn()} />);
    await screen.findByText("Non inviare");
    expect(mock.invoke).toHaveBeenCalledTimes(1);
  });
});
