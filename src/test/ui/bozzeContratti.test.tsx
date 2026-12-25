import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { SalAppalto } from "@/components/orders/SalAppalto";
import { ControlliPeriodo } from "@/components/orders/ControlliPeriodo";
import type { RendicontoAzienda } from "@/lib/rendiconti/rendicontiAzienda";

const m = vi.hoisted(() => ({
  permessi: {} as Record<string, boolean>,
  bozze: ["precedente"],
  separabile: true,
  salva: vi.fn(),
  errore: false,
  multiplo: true,
}));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => m.permessi }));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ effectiveCompany: { id: "test" }, user: { id: "test" } }),
}));
vi.mock("@/contexts/BillingModeContext", () => ({
  useBillingMode: () => ({ isExternal: false }),
}));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/hooks/useRendicontoAppaltoPDF", () => ({
  useRendicontoAppaltoPDF: () => ({ stampa: vi.fn() }),
}));
vi.mock("@/components/orders/AccettazioneRendiconto", () => ({
  useRichiesteFirmaRendiconti: () => new Map(),
  StatoAccettazione: (): null => null,
  SegnaAccettatoDialog: (): null => null,
  MandaFirmaDialog: (): null => null,
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (tabella: string) => {
      const q = {
        select: () => q,
        eq: () => q,
        is: () => q,
        in: () => q,
        or: () => q,
        order: () =>
          tabella === "campo_rapportini_visibili"
            ? q
            : Promise.resolve({
                data: m.bozze.map((id, i) => ({
                  id,
                  numero: i + 1,
                  note: "Documento " + id,
                  stato: "bozza",
                  totale: 100,
                  ritenuta: 0,
                  netto: 100,
                  righe_contate: 1,
                  order_id: null as string | null,
                  periodo_dal: "2026-12-01",
                  periodo_al: "2026-12-31",
                })),
              }),
        limit: () =>
          Promise.resolve({
            count: 1,
            data: [
              {
                id: "r",
                data_lavoro: "2026-12-14",
                stato: "rifiutato",
                order_id: "a",
              },
            ],
          }),
      };
      return q;
    },
    rpc: (nome: string, args: Record<string, unknown>) => {
      if (nome === "appalto_sal_anteprima")
        return {
          abortSignal: () =>
            Promise.resolve({
              data: {
                versione: "v1",
                prima: "2026-12-14",
                ultima: "2026-12-15",
                confermate: 6,
                importo: 1736,
                senzaPrezzo: 0,
                categorie: [],
                commesse: 2,
                separabile: m.separabile,
                gruppi: m.multiplo
                  ? [
                      {
                        contratto: "c1",
                        codici: ["AL-01"],
                        righe: 3,
                        importo: 836,
                      },
                      {
                        contratto: null,
                        codici: ["AL-02"],
                        righe: 3,
                        importo: 900,
                      },
                    ]
                  : [],
              },
            }),
        };
      m.salva(nome, args);
      if (m.errore)
        return Promise.resolve({ error: { message: "Anteprima cambiata" } });
      const ids = m.multiplo ? ["A", "B"] : ["A"];
      m.bozze.push(...ids);
      return Promise.resolve({ data: m.multiplo ? ids : ids[0] });
    },
  },
}));
beforeEach(() => {
  m.bozze = ["precedente"];
  m.salva.mockClear();
  m.separabile = true;
  m.errore = false;
  m.multiplo = true;
  m.permessi = {
    canViewOrders: true,
    canEditOrders: true,
    canViewCustomers: true,
    canViewOrderAmounts: true,
  };
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
function disegna(
  child = (
    <SalAppalto
      committenteId="cliente"
      orderId={m.multiplo ? null : "AL"}
      puoModificare
      vedeImporti
    />
  ),
) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return render(
    <MemoryRouter>
      <QueryClientProvider client={client}>{child}</QueryClientProvider>
    </MemoryRouter>,
  );
}
async function prepara() {
  disegna();
  await screen.findByText("Documento precedente");
  fireEvent.click(screen.getByRole("button", { name: "Prepara rendiconto" }));
  await screen.findByText(/Anteprima · Confermate 6/);
  return within(screen.getByRole("dialog"));
}
it("separa i contratti, salva una volta e apre soltanto le nuove bozze", async () => {
  const dialog = await prepara();
  expect(dialog.getByText("AL-01")).toBeVisible();
  expect(dialog.getByText("AL-02")).toBeVisible();
  fireEvent.click(
    dialog.getByRole("button", { name: "Crea e salva le bozze (2)" }),
  );
  await screen.findByText("Documento B");
  expect(screen.getByText("Documento A")).toBeVisible();
  expect(screen.queryByText("Documento precedente")).toBeNull();
  expect(m.salva).toHaveBeenCalledTimes(1);
  expect(m.salva).toHaveBeenCalledWith("appalto_sal_crea_per_contratto", {
    p_versione: "v1",
    p_committente_id: "cliente",
    p_dal: "2026-12-01",
    p_al: "2026-12-31",
    p_note: null,
  });
  fireEvent.click(screen.getByText("Torna all’elenco"));
  expect(screen.getByText("Documento precedente")).toBeVisible();
});
it("per una commessa mantiene l'ordine e apre la bozza restituita", async () => {
  m.multiplo = false;
  const dialog = await prepara();
  fireEvent.click(dialog.getByText("Crea e salva bozza"));
  await screen.findByText("Documento A");
  expect(m.salva).toHaveBeenCalledWith(
    "appalto_sal_crea_verificato",
    expect.objectContaining({ p_order_id: "AL", p_versione: "v1" }),
  );
});
it("nessun salvataggio su Annulla o con restrizioni commerciali", async () => {
  m.separabile = false;
  const dialog = await prepara();
  expect(dialog.getByText(/Crea e salva le bozze/)).toBeDisabled();
  fireEvent.click(dialog.getByText("Annulla"));
  expect(m.salva).not.toHaveBeenCalled();
});
it.each([
  "canViewCustomers",
  "canEditOrders",
  "canViewOrders",
  "solaLettura",
  "isLoading",
  "loadError",
])("controlla %s prima del modulo", (perm) => {
  m.permessi[perm] = !m.permessi[perm];
  disegna();
  expect(screen.queryByText(/Prepara rendiconto/)).toBeNull();
  expect(screen.getByRole("status")).toBeVisible();
  expect(m.salva).not.toHaveBeenCalled();
});
it("distingue prezzi, giornalieri e rapportini, esclude annullati e fatturati e filtra l'elenco", async () => {
  const cerca = vi.fn();
  const dati = ["confermato", "bozza", "annullato", "confermato"].map(
    (stato, i) => ({
      id: String(i),
      order_id: "a",
      stato,
      commessa_codice: "AL",
      senza_prezzo: 2,
      righe: 2,
      totale: 25,
      committente_id: "x",
      sal_stato: i === 3 ? "fatturato" : null,
    }),
  ) as RendicontoAzienda[];
  disegna(<ControlliPeriodo dati={dati} companyId="test" cerca={cerca} />);
  expect(
    screen.getByRole("button", { name: /4 Righe senza prezzo/ }),
  ).toBeVisible();
  expect(
    screen.getByRole("button", { name: /1 Giornalieri da verificare/ }),
  ).toBeVisible();
  fireEvent.click(
    await screen.findByRole("button", { name: /1 Rapportini in bozza/ }),
  );
  expect(screen.getByText(/Rifiutato/)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: /1 Giornate e gruppi/ }));
  fireEvent.click(screen.getByText("Filtra elenco"));
  expect(cerca).toHaveBeenCalledWith("AL");
});
it("un errore lascia note e anteprima aperte e non simula un salvataggio", async () => {
  m.errore = true;
  const dialog = await prepara();
  fireEvent.change(dialog.getByRole("textbox"), {
    target: { value: "Rivedere con ufficio" },
  });
  fireEvent.click(dialog.getByText(/Crea e salva le bozze/));
  await screen.findByText(/Anteprima · Confermate 6/);
  expect(dialog.getByRole("textbox")).toHaveValue("Rivedere con ufficio");
  expect(m.salva).toHaveBeenCalledTimes(1);
  expect(screen.queryByText("Torna all’elenco")).toBeNull();
});
