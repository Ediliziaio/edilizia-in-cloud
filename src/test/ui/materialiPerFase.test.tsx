import { scegliNelMenu, setupRadixMenus } from "@/test/helpers/radixMenus";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

const stato = vi.hoisted(() => ({
  permessi: { canEditOrders: true, canValidateBom: false, canManagePurchasing: false, canViewCosts: true, isAdmin: false },
  fasi: [] as unknown[],
  cambia: vi.fn(),
  quantita: vi.fn(),
  creaOrdini: vi.fn(),
  modificaMultipla: vi.fn(),
  richiediOfferta: vi.fn(),
  tabelle: {} as Record<string, unknown[]>,
  richieste: [] as unknown[],
  copertura: [{}] as unknown[],
  proposte: new Map<string, unknown>(),
  applica: vi.fn(),
  aggiorna: vi.fn(),
  allinea: vi.fn(),
  consumi: { rapportini: [] as unknown[], saldi: new Map<string, import("@/hooks/useConsumiMateriali").SaldoCantiere>() },
}));
setupRadixMenus();
vi.mock("@/hooks/useConsumiMateriali", () => ({ useConsumiMateriali: () => ({ data: stato.consumi }) }));

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/hooks/usePrezziMateriali", () => ({
  usePrezziProposti: () => ({ proposte: stato.proposte, isLoading: false, isError: false }),
  useApplicaPrezziProposti: () => ({ mutate: stato.applica, isPending: false }),
}));
// La finestra dell'articolo è quella del vecchio elenco: qui si guarda solo cosa le si chiede.
vi.mock("@/components/orders/OrderItemsList", async (importOriginal) => {
  const vero = await importOriginal<typeof import("@/components/orders/OrderItemsList")>();
  return {
    ...vero,
    OrderItemsList: (p: { richiesta: unknown; soloFinestra?: boolean; copertura?: unknown[] }) => {
      if (p.richiesta) stato.richieste.push(p.richiesta);
      return p.soloFinestra ? <div data-testid="finestra-articolo" data-ordini={p.copertura?.length ?? "non passati"} /> : null;
    },
  };
});

// La finestra di arrivo ha le sue prove (odaRicezioneAutonoma): qui conta quale ordine apre.
vi.mock("@/components/warehouse/OdaArrivoMerceSheet", () => ({
  OdaArrivoMerceSheet: (p: { odaId: string; onOpenChange: (v: boolean) => void }) => <button onClick={() => p.onOpenChange(false)}>{`arrivo ${p.odaId}`}</button>,
}));

vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "azienda" }, user: { id: "utente" } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => stato.permessi }));
vi.mock("@/hooks/useOperationalSuppliers", () => ({ useOperationalSuppliers: () => ({ suppliers: [{ id: "f1", name: "Elettroforniture Srl", is_active: true }, { id: "f2", name: "Fornitore Alternativo", is_active: true }] }) }));

vi.mock("@/hooks/useMaterialiPerFase", () => {
  const muta = (fn = vi.fn()) => ({ mutate: fn, isPending: false });
  return {
    useMaterialiPerFase: () => ({ fasi: stato.fasi, data: { copertura: stato.copertura }, isLoading: false, isError: false, refetch: vi.fn() }),
    useAzioniMateriali: () => ({
      cambiaStato: muta(stato.cambia), validaFasi: muta(), aggiornaMateriale: muta(stato.quantita), spostaInFase: muta(), assegnaFornitore: muta(),
      richiediOfferta: muta(stato.richiediOfferta), creaOrdini: muta(stato.creaOrdini), elimina: muta(), allineaUnita: muta(stato.allinea), modificaMultipla: muta(stato.modificaMultipla),
    }),
    chiaviMateriali: { commessa: (id: string) => ["materiali-per-fase", id] },
  };
});

import { MaterialiPerFase } from "@/components/orders/materiali/MaterialiPerFase";
import type { InfoStatoMateriale } from "@/lib/distinta/statoMateriale";

const materiale = (id: string, extra: Record<string, unknown> = {}) => ({
  id, order_id: "c1", name: `Materiale ${id}`, description: null as never, quantity: 37, status: "da_ordinare", supplier_id: null as never,
  purchase_price: 2, vat_rate: 22, phase_id: "fase-el", unita_misura: "pz", specifiche: null as never, origine_materiale: "computo",
  quantita_calcolata: 36.4, origini: [{ tipo: "computo", voce_id: "v", codice: "EL.05", descrizione: "Punto presa", quantita_voce: 37, unita_voce: "cad", quantita: 37 }],
  locale: null as never, supplier_rfq_item_id: null as never, stock_item_id: null as never, posizioni: null as never, stato: "da_ordinare", ordinabile: true, avviso: null as never, ...extra,
});

describe("Materiali per fase nella commessa", () => {
  beforeEach(() => {
    stato.cambia.mockReset();
    stato.quantita.mockReset();
    stato.creaOrdini.mockReset();
    stato.modificaMultipla.mockReset();
    stato.richiediOfferta.mockReset();
    stato.permessi = { canEditOrders: true, canValidateBom: false, canManagePurchasing: false, canViewCosts: true, isAdmin: false };
  });

  async function disegna() {
    return render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter><MaterialiPerFase orderId="c1" orderCode="C-001" /></MemoryRouter>
      </QueryClientProvider>,
    );
  }

  it("CHECK-98: in metri la quantità decimale si salva così com'è, senza troncarla", async () => {
    stato.fasi = [{ id: "fase-el", nome: "Impianto elettrico", posizione: 1, validazione: { stato: "bozza" },
      materiali: [materiale("a", { quantity: 2, unita_misura: "m", quantita_calcolata: 1.2 })] }];
    await disegna();
    const input = screen.getByLabelText(/Quantità di Materiale a/);
    // Tastiera con la virgola sul telefono.
    expect(input).toHaveAttribute("inputmode", "decimal");
    fireEvent.change(input, { target: { value: "1,2" } });
    fireEvent.blur(input);
    expect(stato.quantita).toHaveBeenCalledWith(expect.objectContaining({ modifica: { quantity: 1.2 } }));
  });

  it("una quantità decimale si legge con la virgola", async () => {
    stato.fasi = [{ id: "fase-el", nome: "Impianto elettrico", posizione: 1, validazione: { stato: "bozza" },
      materiali: [materiale("a", { quantity: 12.4, unita_misura: "kg" })] }];
    await disegna();
    expect(screen.getByLabelText(/Quantità di Materiale a/)).toHaveValue("12,4");
  });

  it("a pezzi (pz, cad) un decimale non si salva e non viene arrotondato in silenzio", async () => {
    stato.fasi = [{ id: "fase-el", nome: "Impianto elettrico", posizione: 1, validazione: { stato: "bozza" },
      materiali: [materiale("a", { quantity: 2, unita_misura: "pz" })] }];
    await disegna();
    const input = screen.getByLabelText(/Quantità di Materiale a/);
    for (const value of ["1,5", "1.5"]) {
      fireEvent.change(input, { target: { value } });
      fireEvent.blur(input);
      expect(input).toHaveValue("2");
      expect(stato.quantita).not.toHaveBeenCalled();
    }
    fireEvent.change(input, { target: { value: "3" } });
    fireEvent.blur(input);
    expect(stato.quantita).toHaveBeenCalledWith(expect.objectContaining({ modifica: { quantity: 3 } }));
  });

  it("fase in bozza: pillola, conteggi, provenienza dal computo, «Invia al tecnico» per chi prepara", async () => {
    stato.fasi = [{ id: "fase-el", nome: "Impianto elettrico", posizione: 1, validazione: { stato: "bozza", note_validazione: null, validata_il: null, inviata_il: null },
      materiali: [materiale("a"), materiale("b", { stato: "ordinato" })] }];
    await disegna();
    const fase = screen.getByRole("rowgroup", { name: "Fase Impianto elettrico" });
    expect(within(fase).getByText("Bozza")).toBeInTheDocument();
    expect(within(fase).getByText(/2 materiali/)).toHaveTextContent("2 materiali · 1 da ordinare · 1 ordinato");
    expect(within(fase).getAllByText("Computo · EL.05")).toHaveLength(2);
    expect(within(fase).getAllByText("calcolata 36,4")).toHaveLength(2);
    fireEvent.click(within(fase).getByRole("button", { name: /Invia al tecnico/ }));
    expect(stato.cambia).toHaveBeenCalledWith({ phaseId: "fase-el", azione: "invia_validazione" });
    expect(within(fase).getByRole("columnheader", { name: /Impianto elettrico/ })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Materiale" })).toBeInTheDocument();
    // Colonne a scelta e ordinamento col clic sulla testa, dentro la fase.
    expect(screen.getByRole("button", { name: "Colonne" })).toBeInTheDocument();
    const stati = () => within(fase).getAllByRole("row").filter((r) => r.querySelector("td")).map((r) => r.textContent?.includes("Ordinato") ? "ordinato" : "da ordinare");
    const statoTesta = screen.getByRole("button", { name: "Stato" });
    fireEvent.click(statoTesta);
    fireEvent.click(statoTesta);
    expect(stati()[0]).toBe("ordinato");
  });

  it("dal tecnico: valida o rimanda con nota; chi prepara non ha pulsanti e non ordina", async () => {
    stato.fasi = [{ id: "fase-el", nome: "Impianto elettrico", posizione: 1, validazione: { stato: "da_validare", note_validazione: null, validata_il: null, inviata_il: null },
      materiali: [materiale("a")] }];
    stato.permessi = { ...stato.permessi, canEditOrders: false, canValidateBom: true };
    await disegna();
    expect(screen.getByText("Da validare")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Valida$/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Rimanda indietro/ }));
    const dialogo = await screen.findByRole("dialog");
    const conferma = within(dialogo).getByRole("button", { name: "Rimanda indietro" });
    expect(conferma).toBeDisabled();
    fireEvent.change(within(dialogo).getByLabelText(/Nota/), { target: { value: "Mancano le cassette" } });
    fireEvent.click(conferma);
    expect(stato.cambia).toHaveBeenCalledWith({ phaseId: "fase-el", azione: "rimanda", nota: "Mancano le cassette" }, expect.anything());
  });

  it("selezione: i materiali di una fase non validata non si ordinano", async () => {
    stato.fasi = [{ id: "fase-el", nome: "Impianto elettrico", posizione: 1, validazione: { stato: "da_validare", note_validazione: null, validata_il: null, inviata_il: null },
      materiali: [materiale("a")] }];
    await disegna();
    fireEvent.click(screen.getByRole("checkbox", { name: "Seleziona Materiale a" }));
    expect(screen.getByText("1 selezionato")).toBeInTheDocument();
    expect(screen.getByText(/fase da validare/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Crea ordine/ })).toBeDisabled();
  });

  it("fase validata: «Ordina» seleziona i materiali da ordinare, poi si crea l'ordine", async () => {
    stato.fasi = [{ id: "fase-el", nome: "Impianto elettrico", posizione: 1, validazione: { stato: "validata", note_validazione: null, validata_il: "2026-10-22", inviata_il: null },
      materiali: [materiale("a", { supplier_id: "f1" }), materiale("b", { supplier_id: "f1", stato: "ordinato" })] }];
    await disegna();
    expect(screen.getByText("Validata")).toBeInTheDocument();
    expect(screen.getAllByText("Elettroforniture Srl").length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: /Invia al tecnico/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^Ordina$/ }));
    expect(screen.getByText("1 selezionato")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Crea ordine/ }));
    expect(stato.creaOrdini).toHaveBeenCalledWith({ materiali: [expect.objectContaining({ id: "a" })] }, expect.anything());
  });

  it("tutto ordinato o arrivato: nessun pulsante principale, la fase completa parte chiusa", async () => {
    stato.fasi = [
      { id: "fase-el", nome: "Impianto elettrico", posizione: 1, validazione: null,
        materiali: [materiale("a", { stato: "ordinato" }), materiale("b", { stato: "in_bozza_oda" })] },
      { id: "fase-pav", nome: "Pavimenti", posizione: 2, validazione: null,
        materiali: [materiale("c", { phase_id: "fase-pav", stato: "consegnato" }), materiale("d", { phase_id: "fase-pav", stato: "consegnato", status: "installato" })] },
      { id: "fase-vuota", nome: "Tinteggiature", posizione: 3, validazione: null, materiali: [] },
    ];
    await disegna();
    expect(screen.queryByRole("button", { name: /Invia al tecnico|^Ordina$/ })).not.toBeInTheDocument();
    // La fase completa è chiusa: le righe non si vedono finché non la si apre.
    const pav = screen.getByRole("rowgroup", { name: "Fase Pavimenti" });
    expect(within(pav).queryByText("Materiale c")).not.toBeInTheDocument();
    fireEvent.click(within(pav).getByRole("button", { name: "Apri la fase Pavimenti" }));
    expect(within(pav).getByText("Materiale c")).toBeInTheDocument();
    expect(within(pav).getByText("Installato")).toBeInTheDocument();
    fireEvent.click(within(pav).getByRole("button", { name: "Chiudi la fase Pavimenti" }));
    expect(within(pav).queryByText("Materiale c")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Apri tutte" }));
    expect(screen.getByText("Materiale c")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Chiudi tutte" }));
    expect(screen.queryByText("Materiale a")).not.toBeInTheDocument();
    // Le fasi senza materiali stanno dietro un pulsante.
    expect(screen.queryByRole("rowgroup", { name: "Fase Tinteggiature" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Mostra fasi senza materiali (1)" }));
    expect(screen.getByRole("rowgroup", { name: "Fase Tinteggiature" })).toBeInTheDocument();
  });

  it("un gruppo solo parte aperto anche con tutto arrivato, e si può chiudere", async () => {
    stato.fasi = [
      { id: "fase-el", nome: "Impianto elettrico", posizione: 1, validazione: null, materiali: [] },
      { id: null, nome: "Senza fase", posizione: null, validazione: null, materiali: ["c", "d"].map((id) => materiale(id, { phase_id: null, stato: "consegnato" })) },
    ];
    await disegna();
    expect(screen.getByText("Materiale c")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Chiudi la fase Senza fase" }));
    expect(screen.queryByText("Materiale c")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Apri tutte" }));
    expect(screen.getByText("Materiale d")).toBeInTheDocument();
  });

  it("numeri coerenti: la testata conta come le fasi e le righe, e i contatori filtrano", async () => {
    stato.fasi = [
      { id: "fase-el", nome: "Impianto elettrico", posizione: 1, validazione: null,
        // La riga dice ancora «da ordinare», ma l'ordine in bozza c'è: vale la scala unica.
        materiali: [materiale("a", { stato: "in_bozza_oda" }), materiale("b", { stato: "in_bozza_oda" }), materiale("c")] },
      { id: "fase-pav", nome: "Pavimenti", posizione: 2, validazione: null,
        materiali: [materiale("d", { phase_id: "fase-pav", stato: "ordinato" })] },
    ];
    await disegna();
    const filtri = screen.getByRole("group", { name: "Filtra per stato" });
    expect(within(filtri).getByRole("button", { name: "Tutti 4" })).toHaveAttribute("aria-pressed", "true");
    expect(within(filtri).getByRole("button", { name: "Da ordinare 1" })).toBeInTheDocument();
    expect(within(filtri).getByRole("button", { name: "In bozza d'ordine 2" })).toBeInTheDocument();
    expect(within(filtri).getByRole("button", { name: "Ordinato 1" })).toBeInTheDocument();
    expect(within(filtri).queryByRole("button", { name: /Consegnato/ })).not.toBeInTheDocument();
    const el = screen.getByRole("rowgroup", { name: "Fase Impianto elettrico" });
    expect(within(el).getByText(/3 materiali/)).toHaveTextContent("1 da ordinare · 2 in bozza d'ordine");
    expect(within(el).getAllByText("In bozza d'ordine")).toHaveLength(2);
    fireEvent.click(within(filtri).getByRole("button", { name: "In bozza d'ordine 2" }));
    expect(screen.queryByText("Materiale c")).not.toBeInTheDocument();
    expect(screen.getByText("Materiale a")).toBeInTheDocument();
    // La fase senza righe col filtro sparisce.
    expect(screen.queryByRole("rowgroup", { name: "Fase Pavimenti" })).not.toBeInTheDocument();
    fireEvent.click(within(filtri).getByRole("button", { name: "Tutti 4" }));
    expect(screen.getByText("Materiale c")).toBeInTheDocument();
  });

  it("unità dell'ordine da verificare: un solo riepilogo in alto, dettaglio a richiesta, «Allinea le unità» dove è sicuro", async () => {
    const scala = (allineaA: string | null, unitaRiga = "pz") => ({
      stato: "consegnato", dettaglio: null as string | null, ordini: [{ numero: "ODA-7", stato: "ricevuto", data: "2026-10-01", arrivo: null as string | null, arrivato: true }],
      unitaDaVerificare: { unitaRiga, unitaOrdine: ["corpo"] }, allineaA,
    });
    stato.fasi = [{ id: "fase-el", nome: "Impianto elettrico", posizione: 1, validazione: null,
      materiali: [
        materiale("a", { quantity: 1, unita_misura: null, scala: scala("corpo") }),
        materiale("b", { quantity: 4, unita_misura: "m", scala: scala(null, "m") }),
        materiale("c", { avviso: "La distinta non coincide con la quantità prevista" }),
      ] }];
    await disegna();
    expect(screen.getByRole("status")).toHaveTextContent("2 righe con l'unità dell'ordine da verificare");
    expect(screen.queryByText(/Unità di misura dell/)).not.toBeInTheDocument();
    // Gli altri avvisi restano sulla riga, piccoli.
    expect(screen.getAllByText("Da verificare")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Quali sono" }));
    expect(screen.getByText(/Materiale a: riga in «pz», ODA-7 in «corpo»/)).toHaveTextContent("si allinea");
    expect(screen.getByText(/Materiale b: riga in «m»/)).toHaveTextContent("da correggere a mano");
    fireEvent.click(screen.getByRole("button", { name: "Allinea le unità (1)" }));
    expect(stato.allinea).toHaveBeenCalledWith([{ id: "a", unita: "corpo" }]);
    // La riga 1 pezzo ordinata a corpo si legge «a corpo».
    expect(screen.getAllByText("a corpo").length).toBeGreaterThan(0);
  });

  it("righe pulite: niente etichette tecniche, descrizione solo se dice altro", async () => {
    stato.fasi = [{ id: "fase-el", nome: "Impianto elettrico", posizione: 1, validazione: null,
      materiali: [
        materiale("a", { description: "[DEMO HISTORY 2026 v1]" }),
        materiale("b", { description: "[DEMO HISTORY 2026 v1] Scatola da incasso 503" }),
      ] }];
    await disegna();
    expect(screen.queryByText(/DEMO HISTORY/)).not.toBeInTheDocument();
    expect(screen.getByText("Scatola da incasso 503")).toBeInTheDocument();
  });

  describe("la colonna delle fasi", () => {
    const larga = window.innerWidth;
    beforeEach(() => { window.innerWidth = 1440; });
    afterEach(() => { window.innerWidth = larga; });
    const fasi = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `f${i}`, nome: `Fase numero ${i}`, posizione: i, validazione: null as null,
      materiali: [materiale(`m${i}`, i ? { scala: { stato: "consegnato", dettaglio: null, ordini: [], unitaDaVerificare: null, allineaA: null } } : {})] }));
    const colonna = () => within(screen.getByRole("navigation", { name: "Fasi degli articoli" }));

    it("con molte fasi si cerca, e quella scelta resta in elenco e filtra la tabella", async () => {
      stato.fasi = fasi(100);
      await disegna();
      expect(colonna().getByRole("button", { name: /^Tutte le fasi ?100$/ })).toHaveAttribute("aria-current", "true");
      fireEvent.click(colonna().getByRole("button", { name: /^Fase numero 7 ?1$/ }));
      expect(screen.getByText("Materiale m7")).toBeInTheDocument();
      expect(screen.queryByText("Materiale m8")).not.toBeInTheDocument();
      // Il nome della fase si legge nella colonna e una volta sola nella tabella.
      expect(within(screen.getByRole("table")).getAllByText("Fase numero 7")).toHaveLength(1);
      fireEvent.change(colonna().getByRole("searchbox", { name: "Cerca una fase" }), { target: { value: "numero 42" } });
      expect(colonna().getAllByRole("button").map(b => b.title)).toEqual(["Tutte le fasi", "Fase numero 7", "Fase numero 42"]);
      fireEvent.change(colonna().getByRole("searchbox"), { target: { value: "inesistente" } });
      expect(colonna().getByText("Nessuna fase con questo nome.")).toBeInTheDocument();
      expect(colonna().getByRole("button", { name: /^Fase numero 7 ?1$/ })).toBeInTheDocument();
    });

    it("sotto i 1280 px la colonna lascia il posto alla tendina, come nelle Lavorazioni", async () => {
      window.innerWidth = 1279;
      stato.fasi = fasi(100);
      await disegna();
      expect(screen.queryByRole("navigation", { name: "Fasi degli articoli" })).not.toBeInTheDocument();
    });

    it("con poche fasi niente campo di ricerca; il puntino dice cosa resta da ordinare", async () => {
      stato.fasi = fasi(3);
      await disegna();
      expect(colonna().queryByRole("searchbox")).not.toBeInTheDocument();
      expect(colonna().getByTitle("1 da ordinare")).toBeInTheDocument();
    });
  });

  describe("segnare l'arrivo dalla scheda", () => {
    const riga = (item: string, oda: string, status: string, consegna: string) => ({ id: `${oda}-${item}`, order_item_id: item, quantity: 10, quantity_received: 0,
      purchase_orders: { id: oda, oda_number: oda.toUpperCase(), status, supplier_id: "f1", expected_delivery_date: consegna } });
    const ordinato = (oda: string, arrivo: string) => ({ stato: "ordinato", dettaglio: null as string | null, unitaDaVerificare: null as null, allineaA: null as string | null,
      ordini: [{ numero: oda, stato: "confermato", data: "2026-01-02", arrivo, arrivato: false }] });
    beforeEach(() => {
      stato.fasi = [{ id: "fase-el", nome: "Impianto elettrico", posizione: 1, validazione: null, materiali: [
        materiale("a", { status: "ordinato", scala: ordinato("ODA-A", "2020-01-10") }),
        materiale("b", { status: "ordinato", scala: ordinato("ODA-B", "2099-01-10") }),
        materiale("c"),
      ] }];
      stato.copertura = [riga("a", "oda-a", "confermato", "2020-01-10"), riga("b", "oda-b", "inviato", "2099-01-10"), riga("c", "oda-c", "bozza", "2099-01-10")];
    });
    afterEach(() => { stato.copertura = [{}]; });

    it("dalla riga apre l'arrivo del suo ordine, dall'alto fa scegliere quale", async () => {
      await disegna();
      expect(screen.queryByRole("button", { name: "Segna l'arrivo di Materiale c" })).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Segna l'arrivo di Materiale b" }));
      fireEvent.click(await screen.findByRole("button", { name: "arrivo oda-b" }));
      expect(screen.queryByRole("button", { name: "arrivo oda-b" })).not.toBeInTheDocument();
      fireEvent.keyDown(screen.getByRole("button", { name: "Segna l'arrivo (2)" }), { key: "Enter" });
      fireEvent.click(await screen.findByRole("menuitem", { name: /ODA-A.*Elettroforniture Srl · 1 materiale/ }));
      expect(await screen.findByRole("button", { name: "arrivo oda-a" })).toBeInTheDocument();
    });

    it("chi guarda soltanto non segna niente", async () => {
      stato.permessi = { ...stato.permessi, canEditOrders: false };
      await disegna();
      expect(screen.queryByRole("button", { name: /Segna l'arrivo/ })).not.toBeInTheDocument();
    });

    it("«In ritardo» filtra ciò che doveva essere già qui", async () => {
      await disegna();
      const filtri = screen.getByRole("group", { name: "Filtra per stato" });
      fireEvent.click(within(filtri).getByRole("button", { name: "In ritardo 1" }));
      expect(screen.getByText("Materiale a")).toBeInTheDocument();
      expect(screen.queryByText("Materiale b")).not.toBeInTheDocument();
      expect(screen.getByText(/· in ritardo/)).toBeInTheDocument();
    });
  });

  it("commessa senza materiali: spiega cosa fare e offre la generazione", async () => {
    stato.fasi = [];
    await disegna();
    expect(screen.getByText("Nessun articolo ancora")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Genera dal computo/ })).toBeInTheDocument();
  });
});

describe("Un solo elenco: tutti gli articoli per fase", () => {
  const editor = (items: { id: string; name: string }[]) => ({
    items: items.map((i, n) => ({ ...i, quantity: 1, status: "da_ordinare" as const, position: n })),
    onItemsChange: vi.fn(), onItemUpdate: stato.aggiorna, companyId: "azienda",
  });
  function disegna(conEditor = true) {
    return render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <MaterialiPerFase orderId="c1" orderCode="C-001" editor={conEditor ? editor([{ id: "a", name: "Materiale a" }, { id: "s", name: "Materiale s" }]) : undefined} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
  }
  beforeEach(() => {
    stato.richieste = [];
    stato.proposte = new Map();
    stato.applica.mockReset();
    stato.permessi = { canEditOrders: true, canValidateBom: false, canManagePurchasing: false, canViewCosts: true, isAdmin: false };
    stato.fasi = [
      { id: "fase-el", nome: "Impianto elettrico", posizione: 1, validazione: null,
        materiali: [materiale("a"), materiale("l", { name: "Posa canaline", natura_riga: "lavorazione", origine_materiale: null, origini: null })] },
      { id: null, nome: "Senza fase", posizione: 1e9, validazione: null,
        materiali: [materiale("s", { phase_id: null, origine_materiale: null, origini: null, purchase_price: 0, stock_item_id: "giac" })] },
    ];
  });

  it("gruppi per fase e «Senza fase»; le lavorazioni stanno nell'elenco ma non contano come materiali", () => {
    disegna();
    const fase = screen.getByRole("rowgroup", { name: "Fase Impianto elettrico" });
    expect(within(fase).getByText("Posa canaline")).toBeInTheDocument();
    expect(within(fase).getByText("Lavorazione")).toBeInTheDocument();
    // Una lavorazione non si ordina: lo stato con cui nasce la riga non si scrive.
    expect(within(within(fase).getByText("Posa canaline").closest("tr")!).queryByText("Da ordinare")).not.toBeInTheDocument();
    expect(within(fase).getByText(/1 materiale · 1 altra riga/)).toBeInTheDocument();
    const senza = screen.getByRole("rowgroup", { name: "Fase Senza fase" });
    expect(within(senza).getByText("Materiale s")).toBeInTheDocument();
    expect(within(senza).getByText("Da giacenza")).toBeInTheDocument();
    // Alla finestra arrivano gli ordini già letti: senza, un articolo arrivato era «Fornitore da scegliere».
    expect(screen.getByTestId("finestra-articolo")).toHaveAttribute("data-ordini", "1");
  });

  it("aggiunta manuale: dall'intestazione nasce senza fase, dalla fase nasce in quella fase", () => {
    disegna();
    fireEvent.click(screen.getByRole("button", { name: /Aggiungi articolo/ }));
    expect(stato.richieste.at(-1)).toMatchObject({ tipo: "nuovo", phaseId: null });
    fireEvent.click(screen.getByRole("button", { name: "Aggiungi un articolo in Impianto elettrico" }));
    expect(stato.richieste.at(-1)).toMatchObject({ tipo: "nuovo", phaseId: "fase-el" });
  });

  it("filtro «Da giacenza» e prezzo proposto con la fonte, da scrivere con un clic", async () => {
    stato.proposte = new Map([["s", { prezzo: 1.5, fonte: "ultimo_acquisto", dettaglio: "ODA-1" }]]);
    disegna();
    expect(screen.getByLabelText("Prezzo: Ultimo acquisto (proposto)")).toBeInTheDocument();
    expect(screen.getAllByText(/55,50/).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: /Usa i prezzi proposti \(1\)/ }));
    expect(stato.applica).toHaveBeenCalledWith([{ id: "s", prezzo: expect.objectContaining({ prezzo: 1.5 }) }]);
    await scegliNelMenu("Provenienza", "Da giacenza");
    expect(screen.queryByText("Materiale a")).not.toBeInTheDocument();
    expect(screen.getByText("Materiale s")).toBeInTheDocument();
  });

  it("lo stato si cambia dalla pillola; i passi decisi dai documenti restano spenti", () => {
    stato.aggiorna.mockReset();
    disegna();
    const pillola = screen.getByRole("button", { name: "Stato di Materiale a: Da ordinare. Cambia" });
    fireEvent.pointerDown(pillola, { button: 0, ctrlKey: false });
    expect(screen.getByRole("menuitem", { name: /In offerta/ })).toHaveAttribute("data-disabled");
    fireEvent.click(screen.getByRole("menuitem", { name: /^Installato/ }));
    expect(stato.aggiorna).toHaveBeenCalledWith(expect.objectContaining({ id: "a", status: "installato" }));
  });

  it("una fase con un solo materiale già avviato è una riga sola, con la fase sopra il nome", () => {
    stato.fasi = [
      { id: "fase-pav", nome: "Pavimenti", posizione: 1, validazione: null,
        materiali: [materiale("a", { phase_id: "fase-pav", stato: "consegnato", status: "installato" })] },
    ];
    disegna();
    const pav = screen.getByRole("rowgroup", { name: "Fase Pavimenti" });
    expect(within(pav).queryByRole("button", { name: /la fase Pavimenti/ })).not.toBeInTheDocument();
    expect(within(pav).getByText("Pavimenti")).toBeInTheDocument();
    expect(within(pav).getByText("Materiale a")).toBeInTheDocument();
    expect(within(pav).getByRole("button", { name: /Stato di Materiale a: Installato/ })).toBeInTheDocument();
    fireEvent.click(within(pav).getByRole("button", { name: "Aggiungi un articolo in Pavimenti" }));
    expect(stato.richieste.at(-1)).toMatchObject({ tipo: "nuovo", phaseId: "fase-pav" });
  });

  it("posati dai rapportini approvati, per fase; tutto posato propone «Installato»", () => {
    stato.aggiorna.mockReset();
    stato.fasi = [
      { id: "fase-el", nome: "Impianto elettrico", posizione: 1, validazione: null,
        materiali: [materiale("a", { quantity: 10, unita_misura: "sacco", stato: "consegnato", status: "in_magazzino" }), materiale("l", { natura_riga: "lavorazione" })] },
    ];
    const saldo = { riga: "a", consegnati: 10, usati: 8, rientrati: 0, disponibili: 2 };
    stato.consumi = { saldi: new Map([["a", saldo]]), rapportini: [
      { stato: "approvato", materiali_usati: [{ order_item_id: "a", quantita: 3, unita: "sacchi", fase_id: "fase-el" }] },
      { stato: "approvato", materiali_usati: [{ order_item_id: "a", quantita: 5, unita: "sacco", fase_id: "altra" }] },
    ] };
    const { unmount } = disegna();
    // Tutto consegnato, ma è l'unica fase: parte aperta.
    expect(screen.getByText(/Posati 8 di 10/)).toBeInTheDocument();
    expect(screen.getByText(/2 disponibili in cantiere/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Segna installato" })).not.toBeInTheDocument();
    // Senza un ordine emesso né il magazzino il costo sta nelle fatture: niente rientro da qui.
    expect(screen.queryByRole("button", { name: /Fai rientrare/ })).not.toBeInTheDocument();
    unmount();
    const conOrdine: InfoStatoMateriale = { stato: "consegnato", dettaglio: null, unitaDaVerificare: null, allineaA: null,
      ordini: [{ numero: "ODA-1", stato: "ricevuto", data: null, arrivo: null, arrivato: true }] };
    (stato.fasi[0] as { materiali: Record<string, unknown>[] }).materiali[0].scala = conOrdine;
    const secondo = disegna();
    expect(screen.getByRole("button", { name: "Fai rientrare 2" })).toBeInTheDocument();
    secondo.unmount();
    for (const [disponibili, testo] of [[1, /1 disponibili in cantiere/], [null, /Verifica quantità e unità/], [-2, /2 da riconciliare/]] as const) {
      stato.consumi.saldi.set("a", { ...saldo, consegnati: 8 + (disponibili ?? 0), disponibili });
      const parziale = disegna();
      expect(screen.getByText(testo)).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Fai rientrare 2" })).not.toBeInTheDocument();
      if (disponibili === 1) expect(screen.getByRole("button", { name: "Fai rientrare 1" })).toBeInTheDocument();
      else expect(screen.queryByRole("button", { name: /Fai rientrare/ })).not.toBeInTheDocument();
      parziale.unmount();
    }
    // I 2 avanzati rientrano in magazzino: l'articolo è chiuso e si segna installato.
    stato.consumi = { ...stato.consumi, saldi: new Map([["a", { ...saldo, rientrati: 2, disponibili: 0 }]]) };
    disegna();
    expect(screen.getByText(/0 disponibili in cantiere/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Segna installato" }));
    expect(stato.aggiorna).toHaveBeenCalledWith(expect.objectContaining({ id: "a", status: "installato" }));
    stato.consumi = { rapportini: [], saldi: new Map() };
  });

  it("modifica in blocco la data dei soli articoli selezionati e liberi", async () => {
    stato.fasi = [{ id: "fase-el", nome: "Impianto elettrico", posizione: 1, validazione: { stato: "bozza" },
      materiali: [materiale("a"), materiale("b"), materiale("c", { stock_item_id: "stock" })] }];
    await disegna();
    fireEvent.click(screen.getByRole("button", { name: /Seleziona da ordinare/ }));
    fireEvent.click(screen.getByRole("button", { name: "Modifica in blocco" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Imposta quando servono" }));
    fireEvent.change(screen.getByLabelText("Data di fabbisogno comune"), { target: { value: "2026-12-01" } });
    fireEvent.click(screen.getByRole("button", { name: "Applica a 2 articoli" }));
    expect(stato.modificaMultipla).toHaveBeenCalledWith({ ids: ["a", "b"], modifica: { data_fabbisogno: "2026-12-01" } }, expect.anything());
  });
  it("richiede offerte sugli stessi articoli a più fornitori senza dividere le quantità", async () => {
    stato.fasi = [{ id: "fase-el", nome: "Impianto elettrico", posizione: 1, validazione: { stato: "validata" },
      materiali: [materiale("a"), materiale("b")] }];
    await disegna();
    fireEvent.click(screen.getByRole("button", { name: /Seleziona da ordinare/ }));
    fireEvent.click(screen.getByRole("button", { name: "Confronta offerte" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Elettroforniture Srl" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Fornitore Alternativo" }));
    fireEvent.click(screen.getByRole("button", { name: "Crea richiesta d'offerta" }));
    expect(stato.richiediOfferta).toHaveBeenCalledWith(expect.objectContaining({ ids: ["a", "b"], fornitori: ["f1", "f2"] }), expect.anything());
    expect(stato.creaOrdini).not.toHaveBeenCalled();
  });
  it("un cambio di filtro annulla la selezione che potrebbe diventare nascosta", async () => {
    stato.fasi = [{ id: "fase-el", nome: "Impianto elettrico", posizione: 1, validazione: { stato: "bozza" }, materiali: [materiale("a")] }];
    await disegna();
    fireEvent.click(screen.getByRole("button", { name: /Seleziona da ordinare/ }));
    expect(screen.getByRole("button", { name: "Modifica in blocco" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Fornitori" }));
    expect(screen.queryByRole("button", { name: "Modifica in blocco" })).toBeNull();
  });
  it("il filtro dei dati mancanti limita la revisione e annulla le selezioni nascoste", async () => {
    const pendente = { tipo: "computo", voce_id: "v1", descrizione: "Serramento", quantita: 13, quantita_voce: 13, unita_voce: "pz",
      verifica_acquisto: { stato: "da_verificare", motivi: ["Modello da confermare"], campi_mancanti: ["modello"] } };
    stato.fasi = [{ id: "fase-el", nome: "Impianto elettrico", posizione: 1, validazione: { stato: "bozza" },
      materiali: [materiale("a", { origini: [pendente] }), materiale("b")] }];
    await disegna();
    fireEvent.click(screen.getByRole("button", { name: /Seleziona da ordinare/ }));
    expect(screen.getByRole("button", { name: "Modifica in blocco" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Solo da completare (1)" }));
    expect(screen.getByRole("button", { name: "Solo da completare (1)" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByLabelText("Seleziona Materiale b")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Seleziona Materiale a")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Modifica in blocco" })).not.toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Revisione dei dati mancanti" })).toHaveTextContent("1 articolo da completare");
    fireEvent.change(screen.getByLabelText("Cerca negli articoli della commessa"), { target: { value: "Materiale b" } });
    expect(screen.queryByRole("button", { name: "Inizia revisione" })).not.toBeInTheDocument();
  });
  it("spiega se l'acquisto attende i dati tecnici e porta al relativo filtro", async () => {
    stato.fasi = [{ id: "fase-el", nome: "Impianto elettrico", posizione: 1, validazione: { stato: "validata" },
      materiali: [materiale("a", { origini: [{ tipo: "computo", voce_id: "v1", descrizione: "Materiale", quantita: 1, quantita_voce: 1, unita_voce: "pz",
        verifica_acquisto: { stato: "da_verificare", motivi: ["Modello mancante"], campi_mancanti: ["modello"] } }] })] }];
    await disegna();
    fireEvent.click(screen.getByRole("checkbox", { name: "Seleziona Materiale a" }));
    expect(screen.getByText("1 con dati da completare")).toBeInTheDocument();
    expect(screen.queryByText(/con fase da validare/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Crea ordine/ })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Mostra da completare" }));
    expect(screen.getByRole("button", { name: "Solo da completare (1)" })).toHaveAttribute("aria-pressed", "true");
    expect(stato.creaOrdini).not.toHaveBeenCalled();
  });
  it("la ricerca per codice trova le righe del computo e le apre senza selezionarle", async () => {
    stato.fasi = [{ id: "fase-el", nome: "Impianto elettrico", posizione: 1, validazione: { stato: "bozza" },
      materiali: [materiale("a"), materiale("b", { origini: [] })] }];
    await disegna();
    fireEvent.change(screen.getByLabelText("Cerca negli articoli della commessa"), { target: { value: "EL.05" } });
    expect(screen.getByLabelText("Seleziona Materiale a")).toBeInTheDocument();
    expect(screen.queryByLabelText("Seleziona Materiale b")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Seleziona Materiale a")).not.toBeChecked();
  });
  it("azzera la ricerca e i filtri senza abbandonare la vista per fornitore", async () => {
    stato.fasi = [{ id: "fase-el", nome: "Impianto elettrico", posizione: 1, validazione: { stato: "bozza" }, materiali: [materiale("a", { supplier_id: "f1" })] }];
    await disegna();
    fireEvent.click(screen.getByRole("button", { name: "Fornitori" }));
    fireEvent.change(screen.getByLabelText("Cerca negli articoli della commessa"), { target: { value: "inesistente" } });
    expect(screen.getByText("Nessuna riga con questo filtro.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Azzera filtri" }));
    expect(screen.getByLabelText("Cerca negli articoli della commessa")).toHaveValue("");
    expect(screen.getByRole("button", { name: "Fornitori" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("rowgroup", { name: "Fornitore Elettroforniture Srl" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Azzera filtri" })).not.toBeInTheDocument();
  });
  it("senza permesso di modifica né costi: niente aggiunta, niente prezzi", () => {
    stato.permessi = { ...stato.permessi, canEditOrders: false, canViewCosts: false };
    stato.proposte = new Map([["s", { prezzo: 1.5, fonte: "ultimo_acquisto", dettaglio: null }]]);
    disegna();
    expect(screen.queryByRole("button", { name: /Aggiungi articolo/ })).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/proposto/)).not.toBeInTheDocument();
    expect(screen.queryByRole("columnheader", { name: "Importo" })).not.toBeInTheDocument();
  });

  describe("da telefono", () => {
    const larga = window.innerWidth;
    beforeEach(() => {
      window.innerWidth = 390;
      stato.fasi = [
        { id: "fase-a", nome: "Bagno", posizione: 1, validazione: null, materiali: ["finito", "arrivato"].map((id) => materiale(id, { phase_id: "fase-a", status: "consegnato", stato: "consegnato", ordinabile: false })) },
        { id: "fase-el", nome: "Impianto elettrico", posizione: 2, validazione: null, materiali: [materiale("cavo"), materiale("tubo")] },
        { id: "fase-p", nome: "Pavimenti", posizione: 3, validazione: null, materiali: [materiale("colla", { phase_id: "fase-p" }), materiale("fuga", { phase_id: "fase-p" })] },
      ];
    });
    afterEach(() => { window.innerWidth = larga; });

    it("è aperta solo la prima fase a cui manca qualcosa", async () => {
      await disegna();
      expect(screen.getByRole("button", { name: "Materiale cavo" })).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Materiale colla" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Materiale finito" })).not.toBeInTheDocument();
    });

    it("la riga chiusa non ha comandi; toccando il nome compaiono", async () => {
      await disegna();
      expect(screen.queryByRole("button", { name: /Azioni su Materiale cavo/ })).not.toBeInTheDocument();
      const nome = screen.getByRole("button", { name: "Materiale cavo" });
      expect(nome).toHaveAttribute("aria-expanded", "false");
      fireEvent.click(nome);
      expect(nome).toHaveAttribute("aria-expanded", "true");
      expect(screen.getByRole("button", { name: /Azioni su Materiale cavo/ })).toBeInTheDocument();
    });

    it("Fasi, Fornitori e Magazzino stanno negli altri strumenti", async () => {
      await disegna();
      expect(screen.queryByText("Fornitori")).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Altri strumenti" }));
      expect(screen.getByText("Fornitori")).toBeInTheDocument();
    });
  });
});
