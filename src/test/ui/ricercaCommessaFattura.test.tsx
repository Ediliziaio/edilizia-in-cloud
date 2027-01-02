import { onlineManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EditorCommessaRiferimentiSection } from "@/pages/azienda/fatturazione/editor/EditorCommessaRiferimentiSection";
import type { EditorState } from "@/pages/azienda/fatturazione/editor/useEditorState";

const dati = vi.hoisted(() => ({
  cerca: vi.fn(),
  collegate: vi.fn(),
  dispatch: vi.fn(),
  companyId: "azienda" as string | null,
}));

vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => dati.companyId }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (tabella: string) => {
      if (tabella === "fattura_ordine") {
        return { select: () => ({ eq: () => ({ eq: dati.collegate }) }) };
      }
      if (tabella !== "orders") throw Error(tabella);
      return {
        select: () => ({
          eq: () => ({ neq: () => ({ order: () => ({ limit: () => {
            const filtri: unknown[][] = [];
            return {
              or(...args: unknown[]) { filtri.push(args); return this; },
              then(resolve: (result: unknown) => void, reject: (error: unknown) => void) {
                return Promise.resolve(filtri.length ? dati.cerca(filtri) : { data: [] }).then(resolve, reject);
              },
            };
          } }) }) }),
          in: () => ({ eq: () => ({ data: [] as never[] }) }),
        }),
      };
    },
  },
}));

const commessa = { id: "ordine", order_code: "DEMO-27", description: "Aula EIC", customer: null as null };
const vuoto = "Nessuna commessa trovata";
const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

beforeEach(() => {
  dati.companyId = "azienda";
  dati.collegate.mockReset().mockResolvedValue({ data: [] });
  dati.cerca.mockReset().mockResolvedValue({ data: [] });
  dati.dispatch.mockClear();
});
afterEach(() => {
  cleanup();
  client.clear();
  onlineManager.setOnline(true);
  expect(dati.dispatch).not.toHaveBeenCalled();
});

function cerca(ordineId?: string) {
  const state = { id: "bozza", stato: "bozza", ordine_id: ordineId } as EditorState;
  render(<QueryClientProvider client={client}><MemoryRouter>
    <EditorCommessaRiferimentiSection state={state} dispatch={dati.dispatch} />
  </MemoryRouter></QueryClientProvider>);
  fireEvent.click(screen.getByRole("button", { name: /Commessa e riferimenti PA/ }));
  fireEvent.click(screen.getByRole("button", { name: ordineId ? "Aggiungi un'altra commessa" : "Scegli la commessa" }));
  const campo = screen.getByPlaceholderText("Cerca per codice o descrizione…");
  fireEvent.change(campo, { target: { value: "Aula EIC" } });
  return campo;
}

describe("Ricerca commessa dalla fattura", () => {
  it("mostra l’attesa e poi l’esito vuoto solo a lettura conclusa", async () => {
    let completa!: (v: { data: never[] }) => void;
    dati.cerca.mockReturnValue(new Promise((resolve) => { completa = resolve; }));
    cerca();
    expect(screen.queryByText(vuoto)).toBeNull();
    expect(screen.getByText("Ricerca in corso…")).toHaveAttribute("role", "status");
    await waitFor(() => expect(dati.cerca).toHaveBeenCalledOnce());
    expect(dati.cerca.mock.calls[0][0]).toHaveLength(4);
    completa({ data: [] });
    expect(await screen.findByText(vuoto)).toBeVisible();
  });

  it("nasconde risultati precedenti durante un errore e riprova con la stessa ricerca", async () => {
    client.setQueryData(["orders-search-for-link", "azienda", "Aula EIC"], [commessa]);
    dati.cerca.mockResolvedValueOnce({ error: Error("errore interno") }).mockResolvedValueOnce({ data: [commessa] });
    const campo = cerca();
    expect(await screen.findByRole("alert")).toHaveTextContent("Ricerca delle commesse non disponibile");
    expect(screen.queryByText(vuoto)).toBeNull();
    expect(screen.queryByText("DEMO-27")).toBeNull();
    expect(screen.queryByText("errore interno")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
    expect(await screen.findByText("DEMO-27")).toBeVisible();
    expect(campo).toHaveValue("Aula EIC");
    expect(dati.cerca).toHaveBeenCalledTimes(2);
    expect(dati.cerca.mock.calls[0]).toEqual(dati.cerca.mock.calls[1]);
  });

  it("non propone una commessa se non si sono letti i collegamenti", async () => {
    dati.collegate.mockResolvedValueOnce({ error: Error("errore interno") }).mockResolvedValueOnce({ data: [] });
    dati.cerca.mockResolvedValue({ data: [commessa] });
    cerca();
    expect(await screen.findByRole("alert")).toHaveTextContent("collegamenti");
    expect(screen.queryByText("DEMO-27")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
    expect(await screen.findByText("DEMO-27")).toBeVisible();
  });

  it("distingue i risultati già collegati da una ricerca senza corrispondenze", async () => {
    dati.cerca.mockResolvedValue({ data: [commessa] });
    cerca(commessa.id);
    expect(await screen.findByText(/risultati.*già collegati/i)).toBeVisible();
    expect(screen.queryByText(vuoto)).toBeNull();
    expect(screen.queryByText("DEMO-27")).toBeNull();
  });

  it("durante la sospensione per assenza di rete non indica zero risultati", () => {
    onlineManager.setOnline(false);
    cerca();
    expect(screen.getByText(/Ricerca sospesa/)).toBeVisible();
    expect(screen.queryByText(vuoto)).toBeNull();
    expect(dati.cerca).not.toHaveBeenCalled();
  });

  it("senza azienda non segnala un elenco vuoto e non avvia la ricerca", () => {
    dati.companyId = null;
    cerca();
    expect(screen.getByRole("alert")).toHaveTextContent("Azienda non disponibile");
    expect(dati.cerca).not.toHaveBeenCalled();
  });

  it("mentre si digita non consente di collegare la commessa della ricerca precedente", async () => {
    dati.cerca.mockResolvedValueOnce({ data: [commessa] });
    const campo = cerca();
    expect(await screen.findByText("DEMO-27")).toBeVisible();
    fireEvent.change(campo, { target: { value: "Altra commessa" } });
    expect(screen.queryByText("DEMO-27")).toBeNull();
    expect(screen.getByText("Ricerca in corso…")).toBeVisible();
    expect(await screen.findByText(vuoto)).toBeVisible();
  });

  it("mostra solo i risultati disponibili e permette di uscire senza selezionarli", async () => {
    dati.cerca.mockResolvedValue({ data: [commessa] });
    const campo = cerca();
    expect(await screen.findByText("DEMO-27")).toBeVisible();
    fireEvent.keyDown(campo, { key: "Escape" });
    await waitFor(() => expect(screen.queryByText("DEMO-27")).toBeNull());
  });
});
