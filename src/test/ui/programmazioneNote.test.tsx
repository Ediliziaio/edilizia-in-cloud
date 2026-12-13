import type {Giornata} from "@/lib/programmazione/giornata";
vi.mock("@/hooks/useProgrammazioneGiornata", () => ({
  useCercaCommesse: () => ({}),
}));
import {
  render,
  screen,
  fireEvent,
  waitFor,
  cleanup,
} from "@testing-library/react";
import { QueryClientProvider, QueryClient } from "@tanstack/react-query";
import { expect, vi, it, afterEach } from "vitest";
import BloccoNote from "@/components/programmazione/BloccoNote";
const api = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/useModalitaProgrammazione", () => ({ operativa: api }));
afterEach(cleanup);
it("salva su richiesta senza modificare la giornata e separa le date", async () => {
  api
    .mockResolvedValueOnce({ testo: "Rossi", versione: 1 })
    .mockResolvedValueOnce({ testo: "Rossi Marco", versione: 2 })
    .mockResolvedValueOnce({ testo: "Bianchi", versione: 1 });
  const client = new QueryClient();
  const cambia = vi.fn();
  const view = (giorno: string) => (
    <QueryClientProvider client={client}>
      <BloccoNote
        key={giorno}
        cambia={cambia}
        company="c"
        utente="u"
        modificabile
        persone={[]}
        squadre={[]}
        mezzi={[]}
        commesse={[]}
        giornata={{ giorno, interventi: [] }}
      />
    </QueryClientProvider>
  );
  const { rerender } = render(view("2026-12-14"));
  fireEvent.change(await screen.findByDisplayValue("Rossi"), {
    target: { value: "Rossi Marco" },
  });
  expect(api).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByText("Salva nota"));
  await waitFor(() => expect(screen.getByText("Salvata")).toBeTruthy());
  expect(api).toHaveBeenLastCalledWith("programmazione_nota", {
    p_company_id: "c",
    p_giorno: "2026-12-14",
    p_testo: "Rossi Marco",
    p_versione: 1,
  });
  rerender(view("2026-12-15"));
  expect(await screen.findByDisplayValue("Bianchi")).toBeTruthy();
  expect(cambia).not.toHaveBeenCalled();
});
it("mantiene la nota e passa una singola conferma al salvataggio nativo", async () => {
  api.mockResolvedValueOnce({ testo: "Milano", versione: 1 });
  const cambia = vi.fn();
  const giornata:Giornata = { giorno: "2026-12-15", interventi: [] };
  render(
    <QueryClientProvider client={new QueryClient()}>
      <BloccoNote
        company="c"
        utente="u"
        abilitata
        modificabile
        persone={[]}
        squadre={[]}
        mezzi={[]}
        commesse={[
          {
            id: "m",
            cliente: "Milano",
            codice: null,
            descrizione: null,
            inizio: null,
            indirizzo: null,
          },
        ]}
        giornata={giornata}
        cambia={cambia}
      />
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByText("Analizza programmazione"));
  expect(cambia).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Conferma nella bozza"));
  expect(cambia).toHaveBeenCalledTimes(1);
  expect(cambia.mock.calls[0][0](giornata).interventi[0].orderId).toBe("m");
  expect(
    screen.getByDisplayValue("Milano"),
  ).toBeTruthy();
});
