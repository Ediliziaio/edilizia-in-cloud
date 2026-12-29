import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import PausaCollegamentiAi from "@/components/integrations/PausaCollegamentiAi";

const db = vi.hoisted(() => ({ read: vi.fn(), rpc: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: db.rpc,
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: db.read }) }) }),
  },
}));

const attiva = { data: { mcp_collegamenti_in_pausa: true }, error: null as null };
const spenta = { data: { mcp_collegamenti_in_pausa: false }, error: null as null };
const errore = { data: null as null, error: { message: "Dettaglio interno" } };

function monta(ambito: "azienda" | "piattaforma" = "azienda") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  render(
    <QueryClientProvider client={client}>
      <PausaCollegamentiAi companyId={ambito === "azienda" ? "demo" : null} ambito={ambito} />
    </QueryClientProvider>,
  );
  return client;
}

function statoNonDisponibile() {
  expect(screen.queryByText(/^(Acceso|Spento):/)).toBeNull();
  expect(screen.queryByRole("switch")).toBeNull();
  expect(screen.queryByText(/Dettaglio interno/)).toBeNull();
  expect(db.rpc).not.toHaveBeenCalled();
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("Pausa dei collegamenti AI", () => {
  it("non indica Spento prima che arrivi lo stato", async () => {
    let risolvi!: (esito: typeof attiva) => void;
    db.read.mockReturnValueOnce(new Promise((resolve) => { risolvi = resolve; }));
    monta();
    statoNonDisponibile();
    risolvi(attiva);
    expect(await screen.findByRole("switch")).toBeChecked();
  });

  it.each([errore, { data: null, error: null }, { data: {}, error: null }])(
    "consente solo di rileggere una risposta aziendale non valida (%#)",
    async (esito) => {
      db.read.mockResolvedValueOnce(esito).mockResolvedValueOnce(spenta);
      monta();
      await screen.findByRole("alert");
      statoNonDisponibile();
      fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
      expect(await screen.findByRole("switch")).not.toBeChecked();
      expect(screen.queryByRole("alert")).toBeNull();
      expect(db.rpc).not.toHaveBeenCalled();
    },
  );

  it("nasconde anche lo stato in memoria dopo un aggiornamento fallito", async () => {
    db.read.mockResolvedValueOnce(attiva).mockResolvedValueOnce(errore);
    const client = monta();
    expect(await screen.findByRole("switch")).toBeChecked();
    await act(async () => { await client.invalidateQueries(); });
    await screen.findByRole("alert");
    statoNonDisponibile();
  });

  it("distingue il valore predefinito della piattaforma da un errore", async () => {
    db.read.mockResolvedValueOnce(errore).mockResolvedValueOnce({ data: null, error: null });
    monta("piattaforma");
    await screen.findByRole("alert");
    statoNonDisponibile();
    fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
    expect(await screen.findByRole("switch")).not.toBeChecked();
  });

  it("dopo un cambio autorizzato attende la rilettura della stessa azienda", async () => {
    db.read.mockResolvedValueOnce(spenta).mockResolvedValueOnce(attiva);
    db.rpc.mockResolvedValueOnce({ data: { ok: true }, error: null });
    monta();
    fireEvent.click(await screen.findByRole("switch"));
    await waitFor(() => expect(screen.getByRole("switch")).toBeChecked());
    expect(db.rpc).toHaveBeenCalledTimes(1);
    expect(db.rpc).toHaveBeenCalledWith("mcp_collegamenti_pausa_imposta", {
      p_ambito: "azienda", p_company_id: "demo", p_in_pausa: true,
    });
  });
});
