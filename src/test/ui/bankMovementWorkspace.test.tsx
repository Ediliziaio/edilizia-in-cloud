import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import { cleanup, render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
const mock = vi.hoisted(() => ({
  rpc: vi.fn(),
  write: true,
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
  load: vi.fn(),
}));
vi.mock("@/hooks/usePermissions", () => ({
  usePermissions: () => ({
    canReconcileBankTransactions: mock.write,
    canViewPrimaNota: true,
    isAdmin: true,
    canViewMezzi: true,
  }),
}));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: "user" } }),
}));
vi.mock("sonner", () => ({ toast: mock.toast }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    functions: { invoke: vi.fn() },
    from: () => {
      const q: any = {
        select: () => q,
        eq: () => q,
        order: () => Promise.resolve({ data: [], error: null }),
      };
      return q;
    },
  },
}));
vi.mock("@/lib/finance/bankWorkspace", async (original) => ({
  ...(await original<object>()),
  bankRpc: mock.rpc,
  loadBankPage: mock.load,
}));
vi.mock("@/components/tesoreria/MovimentoSenzaFattura", () => ({
  MovimentoSenzaFattura: (): null => null,
}));
import { BankMovementDetail } from "@/components/tesoreria/BankMovementDetail";
import TransactionsFeed from "@/components/tesoreria/TransactionsFeed";
import { bankCausale } from "@/lib/finance/bankWorkspace";
const movement = {
  id: "tx",
  account_id: "account",
  account_name: "Banca reale",
  booking_date: "2026-11-12",
  value_date: "2026-11-13",
  amount: 1000,
  currency: "EUR",
  description: "Bonifico Alfa Beta",
  debtor_name: "Cliente Test",
  debtor_iban: "IT000TEST",
  transaction_type: "credit",
  status: "booked",
  category: "Clienti",
  note: "Nota conservata",
  reconciliation_status: "parziale",
  chiuso_senza_documento: null as string | null,
  links: {
    financial: [
      {
        id: "r1",
        kind: "documento",
        label: "Fattura ALFA",
        amount: 400,
        url: "/documento/alfa",
        jobs: [{ id: "j1", label: "Commessa Alfa", url: "/ordine/alfa" }],
        split: true,
      },
      {
        id: "r2",
        kind: "pagamento",
        label: "Fattura BETA",
        amount: 100,
        url: "/documento/beta",
        jobs: [{ id: "j2", label: "Commessa Beta", url: "/ordine/beta" }],
        split: true,
        existing_payment: true,
      },
    ],
    contexts: [
      {
        id: "m1",
        kind: "mezzo",
        label: "Furgone Blu",
        amount: 100,
        url: "/mezzo/blu",
      },
    ],
    history: [] as unknown[],
    matched: 500,
    remaining: 500,
    revision: 0,
  },
};
function view(element: React.ReactNode) {
  return render(
    <MemoryRouter>
      <QueryClientProvider
        client={
          new QueryClient({
            defaultOptions: {
              queries: { retry: false },
              mutations: { retry: false },
            },
          })
        }
      >
        {element}
      </QueryClientProvider>
    </MemoryRouter>,
  );
}
afterEach(async () => {
  cleanup();
  // Radix ripristina il focus al tick successivo. Mantieni attivo il DOM fino ad allora.
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
});

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  mock.write = true;
  mock.rpc.mockImplementation(async (name: string) =>
    name === "bank_movimento_dettaglio" ? structuredClone(movement) : [],
  );
  mock.load.mockResolvedValue({
    rows: [movement],
    count: 1,
    totals: [{ currency: "EUR", n: 1, income: 1000, expenses: 0, net: 1000 }],
  });
});
describe("popup e registro dei movimenti", () => {
  it("isola le colonne per azienda quando si cambia contesto senza ricaricare", async () => {
    const client = new QueryClient({defaultOptions:{queries:{retry:false}}});
    const feed = (id: string) => <MemoryRouter><QueryClientProvider client={client}>
      <TransactionsFeed companyId={id} />
    </QueryClientProvider></MemoryRouter>;
    localStorage.setItem("eic:bank-columns:v2:user:company", JSON.stringify(["notes"]));
    localStorage.setItem("eic:bank-columns:v2:user:other", JSON.stringify(["value_date"]));
    const page = render(feed("company"));
    expect(await screen.findByRole("columnheader",{name:"Note interne"})).toBeInTheDocument();
    page.rerender(feed("other"));
    expect(await screen.findByRole("columnheader",{name:"Data valuta"})).toBeInTheDocument();
    expect(screen.queryByRole("columnheader",{name:"Note interne"})).not.toBeInTheDocument();
  });
  it("mantiene la causale originale, anche se somiglia a un codice tecnico", () => {
    expect(bankCausale({ description: "sepa_credit_transfer" })).toBe(
      "sepa_credit_transfer",
    );
    expect(
      bankCausale({ description: "Saldo FT 1/2026\nCommessa Alfa | Rif 937" }),
    ).toBe("Saldo FT 1/2026\nCommessa Alfa | Rif 937");
    expect(bankCausale({ description: null })).toBe(
      "Causale non fornita dalla banca",
    );
  });
  it("mantiene le cinque colonne principali nell’ordine richiesto anche con preferenze salvate", async () => {
    localStorage.setItem("eic:bank-columns:user:company", JSON.stringify(["notes"]));
    view(<TransactionsFeed companyId="company" />);
    expect(
      await screen.findByRole("columnheader", { name: "Causale" }),
    ).toBeInTheDocument();
    expect(screen.getAllByRole("columnheader").slice(0, 5).map(h => h.textContent)).toEqual([
      "Data", "Controparte", "Importo", "Causale", "Conto",
    ]);
  });

  it("Collega apre la ricerca e conserva più fatture selezionate durante le ricerche senza registrare pagamenti", async () => {
    const tx = structuredClone(movement);
    tx.links.financial = [];
    mock.load.mockResolvedValue({ rows: [tx], count: 1, totals: [] });
    const a = { key: "a", tipo: "documento", id: "a", titolo: "Fattura Alfa", residuo: 300 };
    const b = { key: "b", tipo: "documento", id: "b", titolo: "Fattura Beta", residuo: 400 };
    mock.rpc.mockImplementation(async (name: string, args: { p_search?: string }) => {
      if (name === "bank_movimento_dettaglio") return structuredClone(tx);
      if (name === "bank_candidati_movimento") return args.p_search === "Beta" ? [b] : [a];
      return [];
    });
    view(<TransactionsFeed companyId="company" />);
    fireEvent.click(await screen.findByRole("button", { name: "Collega fatture e pagamenti: Bonifico Alfa Beta" }));
    expect(await screen.findByRole("dialog", { name: "Dettaglio movimento" })).toBeInTheDocument();
    fireEvent.click(await screen.findByRole("checkbox", { name: "Scegli Fattura Alfa" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Cerca documenti da collegare" }), { target: { value: "Beta" } });
    fireEvent.click(await screen.findByRole("checkbox", { name: "Scegli Fattura Beta" }));
    expect(screen.getByLabelText("Importo per Fattura Alfa")).toHaveValue("300,00");
    expect(screen.getByLabelText("Importo per Fattura Beta")).toHaveValue("200,00");
    expect(screen.getByRole("button", { name: "Conferma" })).toBeEnabled();
    expect(mock.rpc.mock.calls.every(c => ["bank_movimento_dettaglio", "bank_candidati_movimento", "cassa_voci_movimenti", "tesoreria_controparti", "tesoreria_esiti_pagina", "tesoreria_conti", "tesoreria_classifica_movimento", "tesoreria_esito_movimento"].includes(c[0]))).toBe(true);
  });

  // 27/11/2026: distinta RiBa da 94.856 €, decine di scadenze spuntate, una ricerca in
  // timeout e la ripartizione spariva con tutte le scelte. L'errore ora sta sopra e le scelte restano.
  it("una ricerca che va in timeout non cancella le scadenze già scelte", async () => {
    const tx = structuredClone(movement);
    tx.links.financial = [];
    mock.load.mockResolvedValue({ rows: [tx], count: 1, totals: [] });
    const a = { key: "a", tipo: "documento", id: "a", titolo: "Fattura Alfa", residuo: 300 };
    const b = { key: "b", tipo: "documento", id: "b", titolo: "Fattura Beta", residuo: 400 };
    let lento = true;
    mock.rpc.mockImplementation(async (name: string, args: { p_search?: string }) => {
      if (name === "bank_movimento_dettaglio") return structuredClone(tx);
      if (name === "bank_candidati_movimento") {
        if (args.p_search === "Beta" && lento) throw new Error("L’operazione ha impiegato troppo tempo. Riprova.");
        return args.p_search === "Beta" ? [b] : [a];
      }
      return [];
    });
    view(<TransactionsFeed companyId="company" />);
    fireEvent.click(await screen.findByRole("button", { name: "Collega fatture e pagamenti: Bonifico Alfa Beta" }));
    fireEvent.click(await screen.findByRole("checkbox", { name: "Scegli Fattura Alfa" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Cerca documenti da collegare" }), { target: { value: "Beta" } });
    expect(await screen.findByText(/impiegato troppo tempo/)).toBeInTheDocument();
    expect(screen.getByText(/Le scadenze già selezionate restano selezionate/)).toBeInTheDocument();
    expect(screen.getByLabelText("Importo per Fattura Alfa")).toHaveValue("300,00");
    expect(screen.getByRole("textbox", { name: "Cerca documenti da collegare" })).toHaveValue("Beta");
    lento = false;
    fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
    fireEvent.click(await screen.findByRole("checkbox", { name: "Scegli Fattura Beta" }));
    expect(screen.getByLabelText("Importo per Fattura Alfa")).toHaveValue("300,00");
    expect(screen.getByLabelText("Importo per Fattura Beta")).toHaveValue("200,00");
    await waitFor(() => expect(screen.queryByText(/impiegato troppo tempo/)).not.toBeInTheDocument());
  });

  // Caso P0-2 (28/11/2026): le scelte e le quote sopravvivono a risposte vuote o fuori ordine,
  // a un errore di conferma, e non si perdono chiudendo o cambiando modo senza un avviso.
  const apriCollega = async (tx: typeof movement) => {
    mock.load.mockResolvedValue({ rows: [tx], count: 1, totals: [] });
    view(<TransactionsFeed companyId="company" />);
    fireEvent.click(await screen.findByRole("button", { name: "Collega fatture e pagamenti: Bonifico Alfa Beta" }));
    return screen.findByRole("checkbox", { name: "Scegli Fattura A" });
  };
  const nuovoTx = () => { const tx = structuredClone(movement); tx.links.financial = []; return tx; };
  const cand = (k: string, r: number) => ({ key: k, tipo: "documento", id: k, titolo: `Fattura ${k.toUpperCase()}`, residuo: r });
  const cerca = (v: string) => fireEvent.change(screen.getByRole("textbox", { name: "Cerca documenti da collegare" }), { target: { value: v } });

  it("carica la pagina successiva mantenendo le quote già scritte", async () => {
    const tx = nuovoTx();
    mock.rpc.mockImplementation(async (name: string) => {
      if (name === "bank_movimento_dettaglio") return structuredClone(tx);
      if (name === "bank_candidati_movimento") return Array.from({length: 100}, (_, i) =>
        ({...cand(i ? String(i) : "a", 300), cursore: [i]}));
      if (name === "bank_candidati_pagina") return [cand("ultima", 50)];
      return [];
    });
    fireEvent.click(await apriCollega(tx));
    fireEvent.change(screen.getByLabelText("Importo per Fattura A"), {target: {value: "110,00"}});
    fireEvent.click(screen.getByRole("button", {name: "Mostra altri risultati"}));
    expect(await screen.findByRole("checkbox", {name: "Scegli Fattura ULTIMA"})).toBeInTheDocument();
    expect(screen.getByLabelText("Importo per Fattura A")).toHaveValue("110,00");
    expect(mock.rpc.mock.calls.find(c => c[0] === "bank_candidati_pagina")?.[1].p_dopo).toEqual([99]);
  });

  it("blocca una quota ambigua e permette di correggerla prima della conferma", async () => {
    const tx = nuovoTx();
    mock.rpc.mockImplementation(async (name: string) => {
      if (name === "bank_movimento_dettaglio") return structuredClone(tx);
      if (name === "bank_candidati_movimento") return [cand("a", 300)];
      return [];
    });
    fireEvent.click(await apriCollega(tx));
    const quota = screen.getByLabelText("Importo per Fattura A");
    fireEvent.change(quota, { target: { value: "1.234" } });
    expect(screen.getByText("Scrivi un importo valido, per esempio 1.234,50.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Conferma" })).toBeDisabled();
    expect(mock.rpc.mock.calls.some((c) => c[0] === "bank_conferma_ripartizione")).toBe(false);
    fireEvent.change(quota, { target: { value: "250,00" } });
    expect(screen.getByRole("button", { name: "Conferma" })).toBeEnabled();
  });

  it("risposta vuota e risposta vecchia fuori ordine non toccano scelte, quote e totale", async () => {
    const tx = nuovoTx();
    let sblocca: (v: unknown[]) => void = () => {};
    mock.rpc.mockImplementation(async (name: string, args: { p_search?: string }) => {
      if (name === "bank_movimento_dettaglio") return structuredClone(tx);
      if (name === "bank_candidati_movimento") {
        if (args.p_search === "lenta") return new Promise((r) => { sblocca = r; });
        if (args.p_search === "vuota") return [];
        return [cand("a", 300)];
      }
      return [];
    });
    fireEvent.click(await apriCollega(tx));
    fireEvent.change(screen.getByLabelText("Importo per Fattura A"), { target: { value: "120,00" } });
    cerca("lenta");
    await waitFor(() => expect(mock.rpc.mock.calls.some(c => c[1]?.p_search === "lenta")).toBe(true));
    cerca("vuota");
    await waitFor(() => expect(mock.rpc.mock.calls.some(c => c[1]?.p_search === "vuota")).toBe(true));
    await waitFor(() => expect(screen.queryByRole("status", { name: "" })).toBeNull());
    expect(screen.getByLabelText("Importo per Fattura A")).toHaveValue("120,00"); // risposta vuota: scelta ancora lì
    sblocca([cand("zz", 50)]); // la più vecchia arriva per ultima
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.getByLabelText("Importo per Fattura A")).toHaveValue("120,00");
    expect(screen.getByRole("checkbox", { name: "Scegli Fattura A" })).toBeChecked();
    expect(screen.getByText(/Abbinati .*120,00.* restano .*380,00/)).toBeInTheDocument();
  });

  const provaContabile = () => {
    fireEvent.change(screen.getByLabelText("Riferimento contabile"), {target:{value:"RIF-4001"}});
    fireEvent.change(screen.getByLabelText("Prova verificata"), {target:{value:"Fattura A riga 1"}});
    fireEvent.click(screen.getByLabelText(/Ho verificato controparte/));
    fireEvent.click(screen.getByRole("button",{name:"Registra abbinamento"}));
  };
  it("errore alla conferma: le quote restano, si riprova senza reinserirle, e una sola conferma per volta", async () => {
    const tx = nuovoTx();
    let falla = true;
    let conferme = 0;
    mock.rpc.mockImplementation(async (name: string) => {
      if (name === "bank_movimento_dettaglio") return structuredClone(tx);
      if (name === "bank_candidati_movimento") return [cand("a", 300)];
      if (name === "tes_conferma_verificata") {
        conferme++;
        if (falla) throw new Error("Connessione persa");
        return {};
      }
      return [];
    });
    fireEvent.click(await apriCollega(tx));
    fireEvent.change(screen.getByLabelText("Importo per Fattura A"), { target: { value: "250,00" } });
    const conferma = screen.getByRole("button", { name: "Conferma" });
    fireEvent.click(conferma);
    fireEvent.click(conferma);
    provaContabile();
    await waitFor(() => expect(mock.toast.error).toHaveBeenCalledWith("Connessione persa"));
    expect(conferme).toBe(1);
    expect(screen.getByLabelText("Importo per Fattura A")).toHaveValue("250,00");
    falla = false;
    await waitFor(() => expect(screen.getByRole("button", { name: "Conferma" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Conferma" }));
    provaContabile();
    await waitFor(() => expect(mock.toast.success).toHaveBeenCalled());
    expect(conferme).toBe(2);
    // Dopo la conferma riuscita il selettore si chiude e la bozza è azzerata.
    await waitFor(() => expect(screen.queryByLabelText("Importo per Fattura A")).not.toBeInTheDocument());
  });

  it.each([1, 250])("una variazione di %i euro non prova che la nostra conferma sia arrivata", async (delta) => {
    const tx = nuovoTx();
    let conferme = 0;
    mock.rpc.mockImplementation(async (name: string) => {
      if (name === "bank_movimento_dettaglio") {
        const copia = structuredClone(tx);
        if (conferme > 0) copia.links.remaining = Number(copia.links.remaining) - delta;
        return copia;
      }
      if (name === "bank_candidati_movimento") return [cand("a", 300)];
      if (name === "tes_conferma_verificata") {
        conferme++;
        throw new Error("Failed to fetch");
      }
      return [];
    });
    fireEvent.click(await apriCollega(tx));
    fireEvent.change(screen.getByLabelText("Importo per Fattura A"), { target: { value: "250,00" } });
    fireEvent.click(screen.getByRole("button", { name: "Conferma" }));
    provaContabile();
    await screen.findByRole("alert");
    expect(mock.toast.warning).not.toHaveBeenCalledWith(expect.stringMatching(/conferma era già arrivata/));
    expect(screen.getByLabelText("Importo per Fattura A")).toHaveValue("250,00");
    expect(screen.getByRole("button", { name: "Conferma" })).toBeDisabled();
    expect(conferme).toBe(1);
  });

  // Lotto D (28/11/2026): dopo una conferma a mano, gli altri movimenti della stessa controparte con
  // una proposta forte si offrono nella conferma in blocco. Solo un avviso: niente si conferma da sé.
  it.each([false, true])("dopo una conferma a mano offre i movimenti simili senza perdere modifiche (nota da salvare: %s)", async (conNota) => {
    const tx = nuovoTx();
    const forte = { ...cand("z", 1000), forte: true, verificato: true, incongruenze: [] as string[] };
    mock.rpc.mockImplementation(async (name: string, args: { p_tx?: string; p_ids?: string[] }) => {
      if (name === "bank_movimento_dettaglio") {
        const copia = structuredClone(tx);
        copia.id = args.p_tx ?? "tx";
        return copia;
      }
      if (name === "bank_candidati_movimento") return [cand("a", 300)];
      if (name === "tes_conferma_verificata") return {};
      if (name === "bank_movimenti_simili") return ["s1", "s2"];
      if (name === "bank_proposte_lotto")
        return Object.fromEntries((args.p_ids ?? []).map((id) => [id, id === "s1" ? [forte] : [cand("y", 10)]]));
      return [];
    });
    fireEvent.click(await apriCollega(tx));
    fireEvent.change(screen.getByLabelText("Importo per Fattura A"), { target: { value: "250,00" } });
    fireEvent.click(screen.getByRole("button", { name: "Conferma" }));
    provaContabile();
    // s2 non ha una proposta forte: resta fuori dal conteggio.
    expect(await screen.findByText("C'è un movimento simile: riconciliarlo allo stesso modo?")).toBeInTheDocument();
    expect(mock.rpc).toHaveBeenCalledWith("bank_movimenti_simili", { p_company: "company", p_tx: "tx" });
    if (conNota) fireEvent.change(screen.getByLabelText("Note interne"), { target: { value: "Da conservare" } });
    fireEvent.click(screen.getByRole("button", { name: "Apri la conferma in blocco" }));
    if (conNota) {
      expect(screen.getByRole("alertdialog", { name: "Chiudere senza salvare?" })).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Continua a modificare" }));
      expect(screen.getByLabelText("Note interne")).toHaveValue("Da conservare");
      expect(mock.rpc.mock.calls.some(([n]) => n === "bank_conferma_lotto")).toBe(false);
      return;
    }
    expect(screen.queryByRole("alertdialog", { name: "Chiudere senza salvare?" })).not.toBeInTheDocument();
    expect(await screen.findByText(/Movimenti simili a quello appena riconciliato/, {}, { timeout: 5000 })).toBeInTheDocument();
    await waitFor(() => expect(mock.rpc).toHaveBeenCalledWith("bank_movimento_dettaglio", { p_company: "company", p_tx: "s1" }));
    expect(await screen.findByText("Nel lotto")).toBeInTheDocument();
    expect(mock.rpc.mock.calls.some(([n]) => n === "bank_conferma_lotto")).toBe(false);
  });

  it("senza movimenti simili non compare nessun avviso", async () => {
    const tx = nuovoTx();
    mock.rpc.mockImplementation(async (name: string) => {
      if (name === "bank_movimento_dettaglio") return structuredClone(tx);
      if (name === "bank_candidati_movimento") return [cand("a", 300)];
      if (name === "tes_conferma_verificata") return {};
      return [];
    });
    fireEvent.click(await apriCollega(tx));
    fireEvent.change(screen.getByLabelText("Importo per Fattura A"), { target: { value: "250,00" } });
    fireEvent.click(screen.getByRole("button", { name: "Conferma" }));
    provaContabile();
    await waitFor(() => expect(mock.rpc).toHaveBeenCalledWith("bank_movimenti_simili", expect.anything()));
    expect(mock.rpc.mock.calls.some(([n]) => n === "bank_proposte_lotto")).toBe(false);
    expect(screen.queryByText(/movimenti? simil/)).not.toBeInTheDocument();
  });

  it("con una bozza di scelte, chiudere o cambiare modo chiede conferma: «Resta» conserva tutto", async () => {
    const tx = nuovoTx();
    const close = vi.fn();
    mock.rpc.mockImplementation(async (name: string) => {
      if (name === "bank_movimento_dettaglio") return structuredClone(tx);
      if (name === "bank_candidati_movimento") return [cand("a", 300)];
      return [];
    });
    view(<BankMovementDetail company="company" id="tx" onClose={close} initialSection="documents" />);
    fireEvent.click(await screen.findByRole("checkbox", { name: "Scegli Fattura A" }));
    // cambio modo
    fireEvent.click(screen.getByRole("button", { name: "Collega pagamenti già registrati" }));
    expect(await screen.findByRole("alertdialog", { name: "Scartare le scelte fatte?" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Resta" }));
    expect(screen.getByLabelText("Importo per Fattura A")).toHaveValue("300,00");
    // «Dividi in quote» chiude il selettore: anche lui chiede prima (28/11/2026)
    fireEvent.click(screen.getByRole("button", { name: "Dividi in quote" }));
    expect(await screen.findByRole("alertdialog", { name: "Scartare le scelte fatte?" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Resta" }));
    expect(screen.getByLabelText("Importo per Fattura A")).toHaveValue("300,00");
    // chiusura
    fireEvent.click(screen.getByRole("button", { name: "Chiudi" }));
    expect(await screen.findByRole("alertdialog", { name: "Chiudere senza salvare?" })).toBeInTheDocument();
    expect(close).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Continua a modificare" }));
    expect(screen.getByLabelText("Importo per Fattura A")).toHaveValue("300,00");
    fireEvent.click(screen.getByRole("button", { name: "Chiudi" }));
    fireEvent.click(await screen.findByRole("button", { name: "Chiudi senza salvare" }));
    expect(close).toHaveBeenCalled();
  });

  it("apre dalla destra e mostra tutti i documenti, le commesse, il mezzo e le note", async () => {
    view(<TransactionsFeed companyId="company" />);
    fireEvent.click(
      await screen.findByRole("button", {
        name: "Dettaglio movimento: Bonifico Alfa Beta",
      }),
    );
    expect(
      await screen.findByRole("heading", { name: "Dettaglio movimento" }),
    ).toBeInTheDocument();
    expect((await screen.findAllByText("Fattura ALFA")).length).toBeGreaterThan(
      0,
    );
    expect(screen.getAllByText("Fattura BETA").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Furgone Blu").length).toBeGreaterThan(0);
    expect(screen.getByLabelText("Note interne")).toHaveValue(
      "Nota conservata",
    );
    // Aprire il popup legge soltanto: il dettaglio e i documenti aperti per i suggerimenti.
    expect(
      mock.rpc.mock.calls.filter((c) => !["bank_movimento_dettaglio", "bank_candidati_movimento", "cassa_voci_movimenti", "tesoreria_controparti", "tesoreria_esiti_pagina", "tesoreria_conti", "tesoreria_classifica_movimento", "tesoreria_esito_movimento"].includes(c[0])),
    ).toHaveLength(0);
  });
  it("un salvataggio fallito mantiene la nota e non mostra successo", async () => {
    mock.rpc.mockImplementation(async (name: string) => {
      if (name === "bank_movimento_dettaglio") return structuredClone(movement);
      if (name === "bank_movimento_note")
        throw new Error("Il movimento è stato modificato in un’altra finestra");
      return [];
    });
    view(<BankMovementDetail company="company" id="tx" onClose={vi.fn()} />);
    const input = await screen.findByLabelText("Note interne");
    fireEvent.change(input, { target: { value: "Testo da non perdere" } });
    fireEvent.click(
      screen.getByRole("button", { name: "Salva nota" }),
    );
    await waitFor(() => expect(mock.toast.error).toHaveBeenCalled());
    expect(input).toHaveValue("Testo da non perdere");
    expect(mock.toast.success).not.toHaveBeenCalled();
  });
  it("il popup protegge le note non salvate quando viene chiuso", async () => {
    const close = vi.fn();
    view(<BankMovementDetail company="company" id="tx" onClose={close} />);
    const note = await screen.findByLabelText("Note interne");
    fireEvent.change(note, { target: { value: "Nota da conservare" } });
    fireEvent.click(screen.getByRole("button", { name: "Chiudi" }));
    expect(await screen.findByRole("alertdialog", { name: "Chiudere senza salvare?" })).toBeInTheDocument();
    expect(close).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Continua a modificare" }));
    expect(screen.getByLabelText("Note interne")).toHaveValue("Nota da conservare");
  });
  it("il collegamento di un pagamento esistente ha un’azione esplicita e conserva il pagamento", async () => {
    view(<BankMovementDetail company="company" id="tx" onClose={vi.fn()} />);
    fireEvent.click(
      await screen.findByRole("button", { name: "Scollega prova bancaria" }),
    );
    expect(
      await screen.findByText(/Il pagamento già registrato verrà conservato/),
    ).toBeInTheDocument();
    expect(mock.rpc.mock.calls.filter((c) => !["bank_candidati_movimento", "cassa_voci_movimenti", "tesoreria_conti", "tesoreria_classifica_movimento", "tesoreria_esito_movimento"].includes(c[0]))).toHaveLength(1);
    fireEvent.click(
      screen.getByRole("button", { name: "Conferma scollegamento" }),
    );
    await waitFor(() =>
      expect(mock.rpc).toHaveBeenCalledWith("bank_scollega_pagamento", {
        p_riconciliazione: "r2",
      }),
    );
  });
  it("sola lettura mostra i dati senza comandi che registrano pagamenti o modificano note", async () => {
    mock.write = false;
    view(<BankMovementDetail company="company" id="tx" onClose={vi.fn()} />);
    const input = await screen.findByLabelText("Note interne");
    expect(input).toHaveAttribute("readonly");
    expect(
      screen.queryByRole("button", { name: "Salva note" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Collega fatture e scadenze" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Gestisci collegamenti" }),
    ).not.toBeInTheDocument();
  });
  it("mostra l’origine del nome anche senza passare il mouse sulla controparte", async () => {
    mock.load.mockResolvedValue({ rows: [{ ...movement, debtor_name: null, description: "Accredito effetti" }], count: 1, totals: [] });
    mock.rpc.mockImplementation(async (name: string) => name === "tesoreria_controparti"
      ? { tx: { nome: "Cliente fattura", origine: "documento", certa: true } } : []);
    view(<TransactionsFeed companyId="company" mode="reconcile" />);
    expect(await screen.findByText("dal documento abbinato")).toBeVisible();
    expect(screen.getByText("Cliente fattura")).toBeVisible();
  });
  it("mostra un conflitto della pagina senza scrivere pagamenti", async () => {
    mock.rpc.mockImplementation(async (name: string) => name === "tesoreria_esiti_pagina"
      ? { tx: { esito: "conflitto", natura: "documento" } } : []);
    view(<TransactionsFeed companyId="company" mode="reconcile" />);
    fireEvent.click(await screen.findByText(/Regole automatiche/));
    expect(screen.getByText("Conflitto")).toBeVisible();
    expect(mock.rpc).toHaveBeenCalledWith("tesoreria_esiti_pagina", { p_company: "company", p_ids: ["tx"] });
    expect(mock.rpc.mock.calls.some(([name]) => name === "bank_conferma_lotto")).toBe(false);
  });
  it("mentre rilegge in sottofondo le righe sopra l'elenco restano dove sono", async () => {
    // 29/12/2026: sparivano e tornavano a ogni cambio dei conti, e l'elenco saliva e scendeva sotto il mouse.
    mock.rpc.mockImplementation(async (name: string) => name === "tesoreria_esiti_pagina"
      ? { tx: { esito: "conflitto", natura: "documento" } } : []);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><MemoryRouter><TransactionsFeed companyId="company" mode="reconcile" /></MemoryRouter></QueryClientProvider>);
    await screen.findByText(/Regole automatiche/);
    mock.load.mockImplementation(() => new Promise(() => undefined));
    void client.invalidateQueries();
    await screen.findByText(/aggiornamento…/);
    expect(screen.getByText(/Regole automatiche/)).toBeInTheDocument();
  });
  it("la vista di riconciliazione parte dai movimenti da lavorare e non riconcilia automaticamente", async () => {
    view(<TransactionsFeed companyId="company" mode="reconcile" />);
    await screen.findByText("Bonifico Alfa Beta");
    expect(mock.load).toHaveBeenCalledWith(
      "company",
      expect.objectContaining({ state: "work" }),
      0,
      expect.any(AbortSignal),
    );
    // Leggere le categorie e le controparti della pagina è lecito; scrivere o riconciliare no.
    expect(mock.rpc.mock.calls.filter((c) => !["cassa_voci_movimenti", "tesoreria_controparti", "tesoreria_esiti_pagina", "tesoreria_conti"].includes(c[0]))).toHaveLength(0);
    fireEvent.click(
      screen.getByRole("button", { name: "Trova corrispondenze" }),
    );
    await waitFor(() =>
      expect(mock.rpc).toHaveBeenCalledWith("bank_suggerisci_riconciliazioni", {
        p_company: "company",
      }),
    );
  });
});

describe("proposta accanto al movimento", () => {
  const riga = { ...movement, links: { ...movement.links, remaining: 1000 } };
  const forte = { key: "doc:z", tipo: "documento", id: "z", titolo: "Fattura Z", controparte: "Cliente Test", residuo: 1000, forte: true, verificato: true, incongruenze: [] as string[] };
  async function cerca(proposte: unknown[]) {
    mock.load.mockResolvedValue({ rows: [riga], count: 1, totals: [{ currency: "EUR", n: 1, income: 1000, expenses: 0, net: 1000 }] });
    mock.rpc.mockImplementation(async (name: string) => name === "bank_proposte_lotto" ? { tx: proposte } : name === "bank_conferma_lotto" ? { items: [] } : []);
    view(<TransactionsFeed companyId="company" mode="reconcile" />);
    fireEvent.click(await screen.findByRole("button", { name: "Cerca proposta" }));
  }
  it("una sola proposta certa e al centesimo si conferma con un clic", async () => {
    await cerca([forte]);
    expect(mock.rpc.mock.calls.some(([n]) => n === "bank_conferma_lotto")).toBe(false);
    fireEvent.click(await screen.findByRole("button", { name: "Conferma l'abbinamento con Fattura Z" }));
    await waitFor(() => expect(mock.toast.success).toHaveBeenCalledWith("Movimento abbinato", expect.anything()));
    const conferme = mock.rpc.mock.calls.filter(([n]) => n === "bank_conferma_lotto");
    expect(conferme).toHaveLength(1);
    expect(conferme[0][1]).toMatchObject({ p_company: "company", p_items: [{}] });
  });
  it.each([
    ["due certe", [forte, { ...forte, key: "doc:y", id: "y", titolo: "Fattura Y" }]],
    ["importo diverso", [{ ...forte, residuo: 900 }]],
    ["con incongruenze", [{ ...forte, incongruenze: ["IBAN diverso"] }]],
    ["non certa", [{ ...forte, forte: false }]],
  ])("con proposta dubbia (%s) sceglie la persona", async (_caso, proposte) => {
    await cerca(proposte);
    expect(await screen.findByRole("button", { name: "Scegli" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Conferma l'abbinamento/ })).not.toBeInTheDocument();
  });
});

/** L'esportazione sta nel menu «Altre azioni» della testata. */
async function esportaDalMenu() {
  fireEvent.keyDown(await screen.findByRole("button", { name: "Altre azioni" }), { key: "Enter" });
  const voce = await screen.findByRole("menuitem", { name: /Esporta risultati/ });
  await waitFor(() => expect(voce).not.toHaveAttribute("aria-disabled"));
  fireEvent.click(voce);
}

describe("Esportazione movimenti", () => {
  it("mantiene gli identificativi e distingue il nome bancario da una deduzione", async () => {
    const rows = [movement, { ...movement, id: "tx2", debtor_name: null, description: "Bonifico *ALFA SRL SALDO FT 1" }];
    mock.rpc.mockImplementation(async (name: string) =>
      name === "bank_movimenti_elenco" ? { rows, count: rows.length } : []);
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    const url = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:test");
    try {
      view(<TransactionsFeed companyId="company" />);
      await esportaDalMenu();
      await waitFor(() => expect(click).toHaveBeenCalledOnce());
      const file = url.mock.calls[0][0] as Blob;
      const csv = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = reject;
        reader.readAsText(file);
      });
      expect(csv).toContain('"ID azienda";"ID conto";"ID movimento"');
      expect(csv).toContain('"company";"account";"tx";"0";"banca";"No"');
      expect(csv).toContain('"company";"account";"tx2";"0";"causale";"Sì"');
    } finally { click.mockRestore(); url.mockRestore(); }
  });

  it("interrompe il download quando cambia il contesto durante la lettura", async () => {
    let finish!: () => void;
    const pending = new Promise<void>((resolve) => { finish = resolve; });
    mock.rpc.mockImplementation(async (name: string) => {
      if (name !== "bank_movimenti_elenco") return [];
      await pending;
      return { rows: [movement], count: 1 };
    });
    const page = view(<TransactionsFeed companyId="company" />);
    await esportaDalMenu();
    expect(mock.rpc).toHaveBeenCalledWith("bank_movimenti_elenco", expect.anything());
    page.unmount();
    mock.rpc.mockClear();
    finish();
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(mock.rpc).not.toHaveBeenCalled();
    expect(mock.toast.success).not.toHaveBeenCalled();
  });
});

it("filtra le quote di una distinta parziale senza cambiare il totale", async () => {
  const tx={...movement,amount:-12000,transaction_type:"debit",description:"RITIRO DISPOSIZIONE ELETTRONICA RIBA PER N. 0043",links:{...movement.links,matched:6000,remaining:6000,
    financial:Array.from({length:12},(_,i)=>({id:"f"+i,kind:"quota_fornitore",amount:500,label:"Rata fornitore n. "+(100+i)}))}};
  mock.rpc.mockImplementation(async (name:string)=>name==="bank_movimento_dettaglio"?tx:[]);
  view(<BankMovementDetail company="company" id="tx" onClose={vi.fn()} />);
  const filtro=await screen.findByLabelText("Cerca nelle quote");
  fireEvent.change(filtro,{target:{value:"108"}});
  expect(screen.getByText("Rata fornitore n. 108")).toBeVisible();
  expect(screen.queryByText("Rata fornitore n. 109")).toBeNull();
  expect(screen.getByRole("progressbar")).toHaveAttribute("value","6000");
});
