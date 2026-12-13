/**
 * La scheda Listino di un fornitore con piu' listini.
 *
 * Due cose che prima non funzionavano, viste su un'azienda vera il 12/11/2026:
 * la scheda mostrava solo il primo listino attivo (un fornitore ne aveva due,
 * 42 voci visibili su 64) e non diceva mai che un listino era scaduto o stava
 * per scadere, mentre i prezzi venivano suggeriti comunque.
 */
import "@testing-library/jest-dom/vitest";
import { toast } from "sonner";
import { render, screen, cleanup, waitFor, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  listini: [] as Array<Record<string, unknown>>,
  voci: {} as Record<string, Array<Record<string, unknown>>>,
  revisione: 0,
  salva: vi.fn(),
  aggiornamenti: [] as Array<Record<string, unknown>>,
  // Quando e' acceso, le `update` restano in volo finche' non si chiama
  // `sblocca`: serve a provare cosa succede a chi scrive nel frattempo.
  trattieni: false,
  sblocca: [] as Array<() => void>,
}));

vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "azienda-di-prova" }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canManageSuppliers: true }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));
vi.mock("@/integrations/supabase/client", () => {
  // Catena finta: raccoglie i filtri come il vero client, compreso
  // `.eq("attivo", true)` — senza quello il test non vedrebbe che i listini
  // disattivati restano fuori dalla tendina.
  const costruisci = (tabella: string) => {
    let listinoId = "";
    let soloAttivi = false;
    const dateAttese: Record<string, unknown> = {};
    const filtro = (campo: string, valore: unknown) => {
      if (campo === "valido_dal" || campo === "valido_al") dateAttese[campo] = valore;
    };
    let modifica: Record<string, unknown> | undefined;
    let attesa: Promise<void> | null = null;
    const q: Record<string, unknown> = {
      select: () => q,
      update: (patch: Record<string, unknown>) => {
        modifica = patch;
        m.aggiornamenti.push(patch);
        if (m.trattieni) attesa = new Promise<void>((ok) => m.sblocca.push(ok));
        return q;
      },
      is: (campo: string, valore: unknown) => { filtro(campo, valore); return q; },
      eq: (campo: string, valore: unknown) => {
        filtro(campo, valore);
        if (campo === "listino_id") listinoId = String(valore);
        if (campo === "attivo" && valore === true) soloAttivi = true;
        return q;
      },
      order: () => q,
      then: (ok: (r: { data: unknown; error: null }) => unknown) => {
        let dati = tabella === "listini_fornitore"
          ? (soloAttivi ? m.listini.filter((l) => l.attivo !== false) : m.listini)
          : (m.voci[listinoId] ?? []);
        if (modifica) {
          dati = m.listini.filter(l => Object.entries(dateAttese).every(([k,v]) => l[k] === v));
          for (const l of dati) Object.assign(l, modifica);
        }
        const pronta = attesa ?? Promise.resolve();
        const esito: { data: unknown; error: null } = { data: dati, error: null };
        return pronta.then(() => esito).then(ok);
      },
    };
    return q;
  };
  return { supabase: {
    from: (t: string) => costruisci(t),
    rpc: async (nome: string, args: { p_listino: string }) => nome === "leggi_voci_listino_fornitore"
      ? { data: { revisione: m.revisione, voci: m.voci[args.p_listino] ?? [] }, error: null }
      : m.salva(args),
  } };
});

import { ListinoFornitoreTab } from "@/components/suppliers/ListinoFornitoreTab";

const apri = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <ListinoFornitoreTab supplierId="fornitore-di-prova" />
  </QueryClientProvider>,
);

beforeEach(() => {
  // jsdom non ha scrollIntoView, che la tendina di Radix chiama all'apertura.
  if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => {};
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date(2026, 10, 12, 10, 0, 0)); // 12 novembre 2026, ora locale
  m.listini = [];
  m.voci = {};
  m.aggiornamenti = [];
  m.revisione = 0;
  m.salva.mockReset();
  m.trattieni = false;
  m.sblocca = [];
});
afterEach(() => { vi.useRealTimers(); cleanup(); });

describe("scheda Listino del fornitore", () => {
  it("con due listini li mostra entrambi nella tendina e apre quello in vigore", async () => {
    m.listini = [
      { id: "contratto", nome: "Contratto 2026 · cantiere A", sconto_default_pct: 0, valido_dal: "2026-06-18", valido_al: null, attivo: true },
      { id: "laterizi", nome: "Listino 2024 · laterizi", sconto_default_pct: 0, valido_dal: "2024-02-01", valido_al: null, attivo: true },
    ];
    m.voci = {
      contratto: [{ id: "v1", codice: "C1", descrizione: "Blocco rettificato 25", unita: "mq", prezzo: 24.5, sconto_pct: 0 }],
      laterizi: [{ id: "v2", codice: "L1", descrizione: "Tavella 25x50", unita: "pz", prezzo: 1.2, sconto_pct: 0 }],
    };
    apri();
    await waitFor(() => expect(screen.getByText("2 listini per questo fornitore:")).toBeInTheDocument());
    // Si apre il piu' recente fra quelli in vigore, non il primo creato.
    expect(screen.getByDisplayValue("Blocco rettificato 25")).toBeInTheDocument();
    expect(screen.queryByDisplayValue("Tavella 25x50")).not.toBeInTheDocument();
  });

  it("un solo listino: nessuna tendina da scegliere", async () => {
    m.listini = [{ id: "solo", nome: "Listino 2026", sconto_default_pct: 0, valido_dal: "2026-01-01", valido_al: null, attivo: true }];
    m.voci = { solo: [{ id: "v", codice: "", descrizione: "Sabbia lavata", unita: "mc", prezzo: 18, sconto_pct: 0 }] };
    apri();
    await waitFor(() => expect(screen.getByDisplayValue("Sabbia lavata")).toBeInTheDocument());
    expect(screen.queryByText(/listini per questo fornitore/)).not.toBeInTheDocument();
  });

  it("il listino scaduto lo dice, e dice che i prezzi si propongono come non aggiornati", async () => {
    m.listini = [{ id: "vecchio", nome: "Listino 2025", sconto_default_pct: 0, valido_dal: "2025-01-01", valido_al: "2025-12-31", attivo: true }];
    m.voci = { vecchio: [{ id: "v", codice: "", descrizione: "Stabilizzato", unita: "t", prezzo: 9, sconto_pct: 0 }] };
    apri();
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("scaduto il 31/12/2025"));
    expect(screen.getByRole("status")).toHaveTextContent("vengono proposti lo stesso, segnalati come non aggiornati");
  });

  it("il listino che scade entro un mese avvisa prima, con la data", async () => {
    // Il contratto di fornitura del calcestruzzo: attivo, scade il 30/11/2026.
    m.listini = [{ id: "contratto", nome: "Contratto 2026 · cantiere B", sconto_default_pct: 0, valido_dal: "2026-05-13", valido_al: "2026-11-30", attivo: true }];
    m.voci = { contratto: [{ id: "v", codice: "", descrizione: "Calcestruzzo C25/30", unita: "mc", prezzo: 95, sconto_pct: 0 }] };
    apri();
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Scade il 30/11/2026"));
    expect(screen.getByRole("status")).not.toHaveTextContent("scaduto il");
  });

  it("i listini disattivati restano fuori: la scheda si comporta come se non ci fossero", async () => {
    // In produzione ci sono decine di listini spenti con centinaia di voci:
    // farli comparire qui vorrebbe dire salvare dentro un listino che non
    // suggerisce prezzi.
    m.listini = [{ id: "spento", nome: "Listino vecchio", sconto_default_pct: 0, valido_dal: null, valido_al: null, attivo: false }];
    m.voci = { spento: [{ id: "v", codice: "", descrizione: "Voce di un listino spento", unita: "pz", prezzo: 3, sconto_pct: 0 }] };
    apri();
    await waitFor(() => expect(screen.getByText(/Nessuna voce/)).toBeInTheDocument());
    expect(screen.queryByDisplayValue("Voce di un listino spento")).not.toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(screen.queryByText(/listini per questo fornitore/)).not.toBeInTheDocument();
  });

  it("fornitore senza nessun listino: scheda vuota, niente avvisi, niente date", async () => {
    m.listini = [];
    apri();
    await waitFor(() => expect(screen.getByText(/Nessuna voce/)).toBeInTheDocument());
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("In vigore dal")).not.toBeInTheDocument();
  });

  it("la data di scadenza si corregge da qui: senza questo campo l'avviso chiedeva l'impossibile", async () => {
    m.listini = [{ id: "contratto", nome: "Contratto 2026", sconto_default_pct: 0, valido_dal: "2026-05-13", valido_al: "2026-11-30", attivo: true }];
    m.voci = { contratto: [{ id: "v", codice: "", descrizione: "Calcestruzzo C25/30", unita: "mc", prezzo: 95, sconto_pct: 0 }] };
    apri();
    const al = await screen.findByLabelText("fino al");
    expect(al).toHaveValue("2026-11-30");
    fireEvent.change(al, { target: { value: "2027-06-30" } });
    fireEvent.blur(al);
    await waitFor(() => expect(m.aggiornamenti).toEqual([{ valido_al: "2027-06-30" }]));
  });

  it("mentre si riscrive una data il vuoto di passaggio non cancella la scadenza", async () => {
    // Il campo passa dal vuoto a ogni correzione: salvare subito vorrebbe dire
    // mettere il listino «senza scadenza» e rimetterlo in corso per sbaglio.
    m.listini = [{ id: "l", nome: "Listino", sconto_default_pct: 0, valido_dal: "2026-01-01", valido_al: "2026-12-31", attivo: true }];
    m.voci = { l: [] };
    apri();
    const al = await screen.findByLabelText("fino al");
    fireEvent.change(al, { target: { value: "" } });
    fireEvent.change(al, { target: { value: "2027-12-31" } });
    expect(m.aggiornamenti).toEqual([]);
    fireEvent.blur(al);
    await waitFor(() => expect(m.aggiornamenti).toEqual([{ valido_al: "2027-12-31" }]));
    // Una sola scrittura, non una per battuta.
    expect(m.aggiornamenti).toHaveLength(1);
  });

  it("spostare il periodo in avanti funziona in un gesto solo, anche passando da rovesciato", async () => {
    // Spostando l'inizio oltre la vecchia fine il periodo e' per forza
    // rovesciato per un istante: finche' si passa da un campo all'altro non
    // si salva niente, e non si viene fermati.
    m.listini = [{ id: "l", nome: "Listino", sconto_default_pct: 0, valido_dal: "2026-01-01", valido_al: "2026-12-31", attivo: true }];
    m.voci = { l: [] };
    apri();
    const dal = await screen.findByLabelText("In vigore dal");
    const al = screen.getByLabelText("fino al");

    fireEvent.change(dal, { target: { value: "2027-01-01" } });
    fireEvent.blur(dal, { relatedTarget: al });   // passo all'altra data
    expect(m.aggiornamenti).toEqual([]);
    expect(screen.getByText(/La fine viene prima dell’inizio/)).toBeInTheDocument();

    fireEvent.change(al, { target: { value: "2027-12-31" } });
    fireEvent.blur(al);                            // ho finito
    await waitFor(() => expect(m.aggiornamenti).toEqual([{ valido_dal: "2027-01-01", valido_al: "2027-12-31" }]));
    expect(screen.queryByText(/La fine viene prima dell’inizio/)).not.toBeInTheDocument();
  });

  it("chi scrive mentre il salvataggio è in volo non perde la sua modifica", async () => {
    // Prima: la seconda modifica restava solo a schermo — nessun errore,
    // nessun avviso, e nel database non ci arrivava mai.
    m.listini = [{ id: "l", nome: "Listino", sconto_default_pct: 0, valido_dal: "2026-01-01", valido_al: "2026-12-31", attivo: true }];
    m.voci = { l: [] };
    apri();
    const dal = await screen.findByLabelText("In vigore dal");
    m.trattieni = true;

    fireEvent.change(dal, { target: { value: "2026-02-01" } });
    fireEvent.blur(dal);                                    // parte la prima scrittura
    await waitFor(() => expect(m.aggiornamenti).toEqual([{ valido_dal: "2026-02-01" }]));

    const al = screen.getByLabelText("fino al");
    fireEvent.change(al, { target: { value: "2027-06-30" } });
    fireEvent.blur(al);                                     // mentre la prima è ancora in volo
    expect(m.aggiornamenti).toHaveLength(1);                // non si scrive due volte insieme

    m.trattieni = false;
    m.sblocca.forEach((f) => f());                          // la prima arriva a destinazione
    await waitFor(() => expect(m.aggiornamenti).toHaveLength(2));
    // La seconda scrittura porta la data nuova. Puo' riportare anche la prima,
    // se la rilettura non e' ancora tornata: riscrivere lo stesso valore e'
    // innocuo, perderlo no.
    expect(m.aggiornamenti[1]).toMatchObject({ valido_al: "2027-06-30" });
  });

  it("se si abbandona con le date rovesciate non si salva niente e tornano com'erano", async () => {
    m.listini = [{ id: "l", nome: "Listino", sconto_default_pct: 0, valido_dal: "2026-01-01", valido_al: "2026-12-31", attivo: true }];
    m.voci = { l: [] };
    apri();
    const dal = await screen.findByLabelText("In vigore dal");
    fireEvent.change(dal, { target: { value: "2027-06-30" } });
    fireEvent.blur(dal);
    await waitFor(() => expect(dal).toHaveValue("2026-01-01"));
    expect(m.aggiornamenti).toEqual([]);
  });

  it("non conferma né sovrascrive una scadenza modificata da un altro operatore", async () => {
    m.listini = [{ id: "l", nome: "Listino", sconto_default_pct: 0, valido_dal: "2026-01-01", valido_al: null, attivo: true }];
    apri();
    const al = await screen.findByLabelText("fino al");
    m.listini[0].valido_al = "2027-03-01";
    vi.mocked(toast.error).mockClear();
    vi.mocked(toast.success).mockClear();
    fireEvent.change(al, {target:{value:"2027-09-10"}});
    fireEvent.blur(al);
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Date non salvate", expect.anything()));
    expect(toast.success).not.toHaveBeenCalled();
    expect(m.listini[0].valido_al).toBe("2027-03-01");
  });

  it("lasciare il campo senza averlo cambiato non scrive niente nel database", async () => {
    m.listini = [{ id: "l", nome: "Listino", sconto_default_pct: 0, valido_dal: "2026-01-01", valido_al: "2026-12-31", attivo: true }];
    m.voci = { l: [] };
    apri();
    fireEvent.blur(await screen.findByLabelText("fino al"));
    await waitFor(() => expect(screen.getByLabelText("fino al")).toHaveValue("2026-12-31"));
    expect(m.aggiornamenti).toEqual([]);
  });

  it("svuotare la scadenza vuol dire «senza scadenza», non una data vuota", async () => {
    m.listini = [{ id: "l", nome: "Listino", sconto_default_pct: 0, valido_dal: "2026-01-01", valido_al: "2026-12-31", attivo: true }];
    m.voci = { l: [] };
    apri();
    const al = await screen.findByLabelText("fino al");
    fireEvent.change(al, { target: { value: "" } });
    fireEvent.blur(al);
    await waitFor(() => expect(m.aggiornamenti).toEqual([{ valido_al: null }]));
    expect(screen.getByText("senza scadenza")).toBeInTheDocument();
  });

  it("cambiando listino con voci non salvate chiede conferma invece di perderle", async () => {
    m.listini = [
      { id: "a", nome: "Listino A", sconto_default_pct: 0, valido_dal: "2026-02-01", valido_al: null, attivo: true },
      { id: "b", nome: "Listino B", sconto_default_pct: 0, valido_dal: "2025-02-01", valido_al: null, attivo: true },
    ];
    m.voci = {
      a: [{ id: "va", codice: "A1", descrizione: "Voce A", unita: "pz", prezzo: 1, sconto_pct: 0 }],
      b: [{ id: "vb", codice: "B1", descrizione: "Voce B", unita: "pz", prezzo: 2, sconto_pct: 0 }],
    };
    apri();
    const desc = await screen.findByDisplayValue("Voce A");
    fireEvent.change(desc, { target: { value: "Voce A corretta a mano" } });

    fireEvent.click(screen.getByRole("combobox"));
    fireEvent.click(await screen.findByText("Listino B"));
    expect(await screen.findByText("Modifiche non salvate")).toBeInTheDocument();
    expect(screen.getByDisplayValue("Voce A corretta a mano")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Resta qui" }));
    await waitFor(() => expect(screen.queryByText("Modifiche non salvate")).not.toBeInTheDocument());
    expect(screen.getByDisplayValue("Voce A corretta a mano")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("combobox"));
    fireEvent.click(await screen.findByText("Listino B"));
    fireEvent.click(await screen.findByRole("button", { name: "Cambia e perdi le modifiche" }));
    await waitFor(() => expect(screen.getByDisplayValue("Voce B")).toBeInTheDocument());
    // Le date devono seguire il listino scelto: se restassero quelle di prima,
    // una correzione scriverebbe sul listino giusto una data presa da un altro.
    expect(screen.getByLabelText("In vigore dal")).toHaveValue("2025-02-01");
  });

  it("scegliendo il listino scaduto dalla tendina compare l'avviso e cambiano le voci", async () => {
    m.listini = [
      { id: "nuovo", nome: "Listino 2026", sconto_default_pct: 0, valido_dal: "2026-02-01", valido_al: null, attivo: true },
      { id: "vecchio", nome: "Listino 2025", sconto_default_pct: 0, valido_dal: "2025-01-01", valido_al: "2025-12-31", attivo: true },
    ];
    m.voci = {
      nuovo: [{ id: "a", codice: "", descrizione: "Inerte 0-30 nuovo", unita: "t", prezzo: 11, sconto_pct: 0 }],
      vecchio: [{ id: "b", codice: "", descrizione: "Inerte 0-30 vecchio", unita: "t", prezzo: 9, sconto_pct: 0 }],
    };
    apri();
    await waitFor(() => expect(screen.getByDisplayValue("Inerte 0-30 nuovo")).toBeInTheDocument());
    expect(screen.queryByRole("status")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("combobox"));
    fireEvent.click(await screen.findByText("Listino 2025 — scaduto il 31/12/2025"));

    await waitFor(() => expect(screen.getByDisplayValue("Inerte 0-30 vecchio")).toBeInTheDocument());
    expect(screen.getByRole("status")).toHaveTextContent("scaduto il 31/12/2025");
  });
});

describe("Salvataggio delle voci", () => {
  function prepara(conSecondoListino = false) {
    m.listini = [{ id: "l1", nome: "Listino", sconto_default_pct: 0, valido_dal: null, valido_al: null, attivo: true }];
    m.voci.l1 = [{ id: "v1", codice: "X", descrizione: "Voce di prova", unita: "pz", prezzo: 10, sconto_pct: 0 }];
    if (conSecondoListino) {
      m.listini.push({ id: "l2", nome: "Listino B", sconto_default_pct: 0, valido_dal: "2027-01-01", valido_al: null, attivo: true });
      m.voci.l2 = [{ id: "v2", codice: "Y", descrizione: "Voce B", unita: "pz", prezzo: 19, sconto_pct: 0 }];
    }
    apri();
    return screen.findByRole("spinbutton", { name: "Prezzo voce X" });
  }

  it("svuotare il prezzo non registra uno zero", async () => {
    const prezzo = await prepara();
    fireEvent.change(prezzo, { target: { value: "" } });
    expect(prezzo).toHaveValue(null);
    fireEvent.click(screen.getByRole("button", { name: "Salva listino" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Salvataggio non riuscito", { description: "Prezzo non valido" }));
    expect(m.salva).not.toHaveBeenCalled();
  });

  it("mantiene le modifiche fatte dopo il clic e usa la nuova revisione per salvarle", async () => {
    let conferma!: (esito: { data: { id: string; revisione: number; totale: number }; error: null }) => void;
    m.salva.mockImplementationOnce(() => new Promise((ok) => { conferma = ok; }))
      .mockResolvedValueOnce({ data: { id: "l1", revisione: 2, totale: 1 }, error: null });
    const prezzo = await prepara(true);
    fireEvent.change(prezzo, { target: { value: "11" } });
    fireEvent.click(screen.getByRole("button", { name: "Salva listino" }));
    await waitFor(() => expect(m.salva).toHaveBeenCalledWith(expect.objectContaining({
      p_revisione: 0, p_voci: [expect.objectContaining({ id: "v1", prezzo: 11 })],
    })));
    fireEvent.change(prezzo, { target: { value: "12" } });
    conferma({ data: { id: "l1", revisione: 1, totale: 1 }, error: null });
    await waitFor(() => expect(screen.getByRole("button", { name: "Salva listino" })).toBeEnabled());
    expect(prezzo).toHaveValue(12);
    fireEvent.click(screen.getByRole("combobox"));
    fireEvent.click(await screen.findByText("Listino B — in vigore dal 01/01/2027"));
    expect(await screen.findByText("Modifiche non salvate")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Resta qui" }));
    fireEvent.click(screen.getByRole("button", { name: "Salva listino" }));
    await waitFor(() => expect(m.salva).toHaveBeenLastCalledWith(expect.objectContaining({
      p_revisione: 1, p_voci: [expect.objectContaining({ id: "v1", prezzo: 12 })],
    })));
  });

  it("con un conflitto conserva la bozza finché l’utente sceglie di ricaricare", async () => {
    m.salva.mockResolvedValue({ data: null, error: { code: "PT409", message: "Listino cambiato" } });
    const prezzo = await prepara();
    fireEvent.change(prezzo, { target: { value: "12" } });
    fireEvent.click(screen.getByRole("button", { name: "Salva listino" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Le tue modifiche sono ancora nella griglia");
    expect(prezzo).toHaveValue(12);
    expect(screen.getByRole("button", { name: "Salva listino" })).toBeDisabled();
    m.revisione = 1;
    m.voci.l1 = [{ ...m.voci.l1[0], prezzo: 11 }];
    fireEvent.click(screen.getByRole("button", { name: "Scarta la bozza e ricarica" }));
    await waitFor(() => expect(screen.getByRole("spinbutton", { name: "Prezzo voce X" })).toHaveValue(11));
  });
});
