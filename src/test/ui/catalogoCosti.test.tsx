import { it, expect, vi, afterEach } from "vitest";
import {
  render,
  screen,
  fireEvent,
  cleanup,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { CatalogoCosti } from "@/components/contabilita/CatalogoCosti";
import type { ContoContabile } from "@/lib/contabilita/libroGiornale";

const { auth, rpc } = vi.hoisted(() => ({
  auth: { role: "company_admin", isImpersonating: false },
  rpc: vi.fn(),
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => auth }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
afterEach(() => {
  cleanup();
  rpc.mockReset();
  auth.isImpersonating = false;
});
function apri() {
  const m = { natura: "costo", mastro: "30", sezione: "CE", voce: "B.7" };
  rpc
    .mockResolvedValueOnce({
      data: [
        {
          ...m,
          codice: "30.70",
          descrizione: "Commissioni per servizi bancari",
          stato: "aggiungibile",
        },
        // Lo stato lo calcola il server: 30.71 è già nel piano come «X».
        {
          ...m,
          codice: "30.71",
          descrizione: "Commissioni POS e carte",
          stato: "equivalente",
          codice_conto: "X",
          descrizione_conto: "Altro",
        },
        { ...m, codice: "30.72", descrizione: "Telefonia e internet", stato: "aggiungibile" },
        {
          ...m,
          codice: "30.73",
          descrizione: "Spese postali",
          stato: "disattivato",
          codice_conto: "30.200",
          descrizione_conto: "Posta",
        },
      ],
    })
    .mockResolvedValue({ data: {} });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <CatalogoCosti
        companyId="a"
        conti={
          [
            {
              codice: "30",
              descrizione: "Costi",
              natura: "costo",
              attivo: true,
              movimentabile: false,
              sezione_cee: "CE",
            },
            { codice: "X", descrizione: "Altro", codice_standard: "30.71" },
          ] as ContoContabile[]
        }
      />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByText("Catalogo costi"));
}
it("include solo i conti filtrati e disponibili dopo conferma", async () => {
  apri();
  await screen.findByText("Telefonia e internet");
  expect(screen.queryByText("Commissioni POS e carte")).toBeNull();
  fireEvent.change(screen.getByLabelText("Cerca nel catalogo"), {
    target: { value: "bancari" },
  });
  fireEvent.click(screen.getByText(/Seleziona visibili/));
  expect(rpc).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByText("Aggiungi al piano (1)"));
  await waitFor(() =>
    expect(rpc).toHaveBeenCalledWith("contabilita_conti_da_catalogo", {
      p_company: "a",
      p_codici: ["30.70"],
      p_scelte: {},
    }),
  );
});
it("un conto equivalente disattivato si riattiva, non si duplica", async () => {
  apri();
  await screen.findByText(/Riattiva 30\.200 · Posta/);
  fireEvent.change(screen.getByLabelText("Cerca nel catalogo"), {
    target: { value: "postali" },
  });
  fireEvent.click(screen.getByText(/Seleziona visibili/));
  fireEvent.click(screen.getByText("Aggiungi al piano (1)"));
  await waitFor(() =>
    expect(rpc).toHaveBeenCalledWith("contabilita_conti_da_catalogo", {
      p_company: "a",
      p_codici: ["30.73"],
      p_scelte: { "30.73": "riattiva" },
    }),
  );
});
it("in assistenza permette solo la consultazione", async () => {
  auth.isImpersonating = true;
  apri();
  await screen.findByText("Telefonia e internet");
  expect(screen.queryByText(/Aggiungi al piano/)).toBeNull();
  expect(rpc).toHaveBeenCalledTimes(1);
});
