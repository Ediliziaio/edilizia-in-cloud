import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ElencoUnita, MovimentoUnita, UnitaGenerale } from "@/lib/orders/generali/unita";
import type { RiepilogoGenerale, TotaliGenerale } from "@/lib/orders/commesseGenerali";

/**
 * Modulo «Unità e vendite» (30/10/2026): cosa vede chi vende. Da computer tabellone, tabella,
 * serie, divisione; da telefono (375 px) tabellone e schede di consultazione.
 */
const m = vi.hoisted(() => ({
  elenco: null as ElencoUnita | null,
  piano: {} as unknown,
  mobile: false,
  companyId: "azienda-1",
  cambia: vi.fn(),
  serie: vi.fn(),
  dividi: vi.fn(),
  salva: vi.fn(),
  aggiungi: vi.fn(),
  storna: vi.fn(),
}));

vi.mock("@/hooks/useGeneralePiano", () => ({ useGeneralePianoNumeri: () => m.piano }));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ effectiveCompany: { id: m.companyId }, user: { id: "utente-1" } }),
}));
vi.mock("@/hooks/useUnitaDalPiano", () => ({ useUnitaDalPiano: (): null => null }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => m.mobile }));
vi.mock("@/hooks/useCommesseGenerali", () => ({ messaggioGenerale: (_e: unknown, cosa: string) => `errore ${cosa}`, useCriterioRipartizione: () => ({ data: { criterio: "auto", disponibile: false } }) }));
// Fatture dei pagamenti (sessione cg-fatture): qui non si provano, il bottone resta spento.
vi.mock("@/hooks/useGeneraleFatture", () => ({ useFattureGenerale: () => ({ data: undefined as undefined }) }));
vi.mock("@/hooks/useGeneraleUnita", () => {
  return {
    useUnitaGenerale: () => ({ data: m.elenco, isLoading: false, isError: false, refetch: vi.fn() }),
    useCambiaStatoUnita: () => ({ mutate: m.cambia, isPending: false }),
    useCreaUnitaInSerie: () => ({ mutate: m.serie, isPending: false }),
    useDividiUnita: () => ({ mutate: m.dividi, isPending: false }),
    useOrdinaUnita: () => ({ mutate: m.salva, isPending: false }),
    useSalvaAffitto: () => ({ mutate: vi.fn(), isPending: false }),
    useSalvaUnita: () => ({ mutate: m.salva, isPending: false }),
    useAggiungiMovimento: () => ({ mutate: m.aggiungi, isPending: false }),
    useEliminaMovimento: () => ({ mutate: m.storna, isPending: false }),
  };
});
// Il materiale di vendita (planimetria, foto, scheda, listino) ha la sua prova: generaleVenditaUi.test.tsx.
vi.mock("@/components/orders/generali/vendita/MaterialeUnita", () => ({
  MaterialeUnita: ({ sigla, puoCaricare }: { sigla: string; puoCaricare: boolean }) => <p>{`Materiale di ${sigla}${puoCaricare ? ", si carica" : ""}`}</p>,
}));
vi.mock("@/components/orders/generali/vendita/SchedaVendita", () => ({ SchedaVendita: (): null => null }));
vi.mock("@/components/orders/generali/vendita/BottoneListino", () => ({ BottoneListino: () => <button type="button">Listino</button> }));
vi.mock("@/components/orders/generali/ScegliCliente", () => ({
  ScegliCliente: ({ id, valore, onCambia }: { id: string; valore: string | null; onCambia: (v: string | null) => void }) => (
    <select id={id} value={valore ?? ""} onChange={(e) => onCambia(e.target.value || null)}>
      <option value="">Cerca tra i clienti</option>
      <option value="cli-1">Mario Rossi</option>
    </select>
  ),
}));

import { modulo } from "@/components/orders/generali/moduli/UnitaScheda";
import { SchedaUnita } from "@/components/orders/generali/unita/SchedaUnita";
import { RiquadroUnita } from "@/components/orders/generali/unita/RiquadroUnita";

const mov = (tipo: MovimentoUnita["tipo"], importo: number): MovimentoUnita => ({ id: `${tipo}-${importo}`, tipo, importo, data: "2026-10-01", descrizione: null });
const unita = (sigla: string, over: Partial<UnitaGenerale> = {}): UnitaGenerale => ({
  orderId: `o-${sigla}`, codice: `O-${sigla}`, nome: sigla, scheda: true, id: `u-${sigla}`, sigla, edificio: null, piano: "1", tipologia: "Appartamento",
  mq: 100, millesimi: 250, listino: 300000, minimo: null, trattato: null, rogito: null, provvigione: null, stato: "libera",
  dataPrenotazione: null, dataCompromesso: null, rogitoPrevisto: null, dataRogito: null, acquirenteId: null, acquirente: null,
  agenzia: null, note: null, origineId: null, divisaIl: null, movimenti: [], importoCommessa: 300000, costoDiretto: 100000, ...over,
});

const elencoPieno = (): ElencoUnita => ({
  modello: "sviluppo",
  costiGenerale: 40000,
  permessi: { importi: true, costi: true, margini: true, modifica: true },
  unita: [
    unita("A1", { piano: "T" }),
    unita("A2", { piano: "1", stato: "compromesso", trattato: 290000, acquirenteId: "cli-1", acquirente: "Mario Rossi", movimenti: [mov("caparra", 30000), mov("acconto", 20000)] }),
    unita("A3", { piano: "1", stato: "rogitata", trattato: 310000, rogito: 310000, acquirente: "Anna Bianchi", movimenti: [mov("caparra", 30000), mov("saldo", 280000)] }),
    unita("A4", { piano: "2", stato: "prenotata", acquirente: "Luca Verdi" }),
  ],
});

const riepilogo = { generale: { id: "g", codice: "C-1", nome: "Residenza Via Roma", cliente: null, clienteId: null, modello: "sviluppo", creataIl: null, valore: null }, figlie: [], permessi: { importi: true, costi: true, margini: true } } as RiepilogoGenerale;
const totali = {} as TotaliGenerale;
const disegna = (puoModificare = true) => render(<MemoryRouter><SchedaUnita riepilogo={riepilogo} totali={totali} puoModificare={puoModificare} /></MemoryRouter>);
const casella = (sigla: string) => screen.getByRole("button", { name: new RegExp(`^${sigla},`) });

beforeEach(() => {
  localStorage.clear();
  m.elenco = elencoPieno();
  m.piano = {};
  m.mobile = false;
  m.companyId = "azienda-1";
  m.cambia.mockReset();
  m.serie.mockReset();
  m.dividi.mockReset();
  m.salva.mockReset();
  m.aggiungi.mockReset();
  m.storna.mockReset();
  Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: 1280 });
});
afterEach(cleanup);

describe("il modulo", () => {
  it("è pronto e compare anche da telefono, con il riquadro in Panoramica", () => {
    expect(modulo.pronto).toBe(true);
    expect(modulo.telefono).toBe(true);
    expect(modulo.titolo).toBe("Unità e vendite");
    expect(modulo.Riquadro).toBeDefined();
  });
});

describe("da computer", () => {
  it("mostra tutte le 26 unità in tabella al primo accesso", () => {
    m.elenco!.unita = Array.from({length:26},(_,i)=>unita("U"+(i+1)));
    disegna();
    expect(screen.getByRole("radio", {name:"Tabella"})).toHaveAttribute("data-state","on");
    expect(within(screen.getByRole("table")).getByText("U26")).toBeVisible();
  });
  it("la preferenza della vista non passa a un'altra azienda", () => {
    localStorage.setItem("vista-unita:azienda-1:utente-1", "tabella");
    m.companyId = "azienda-2";
    disegna();
    expect(screen.getByRole("radio", { name: "Tabellone" })).toHaveAttribute("data-state", "on");
  });
  it("il residuo totale include le prenotate e conserva i centesimi", () => {
    m.elenco!.unita = [unita("A1", { stato: "prenotata", trattato: 350250.50, movimenti: [mov("acconto", 25000)] }), unita("A2")];
    disegna();
    fireEvent.click(screen.getByRole("radio", { name: "Tabella" }));
    const tabella = screen.getByRole("table");
    expect(within(tabella).getByRole("columnheader", { name: /Residuo sul prezzo/ })).toBeVisible();
    expect(tabella.querySelector("tfoot")).toHaveTextContent("325.250,50 €");
    expect(screen.getByRole("button", { name: "Prezzo di vendita · A1" })).toHaveTextContent("350.250,50 €");
  });

  it("un errore di salvataggio conserva la bozza senza registrare incassi", () => {
    m.salva.mockImplementation((_dati, opzioni) => opzioni.onError(new Error("Prezzo inferiore al pagato")));
    disegna();
    fireEvent.click(screen.getByRole("radio", { name: "Tabella" }));
    fireEvent.click(screen.getByRole("button", { name: "Prezzo di vendita · A2" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Prezzo di vendita · A2" }), { target: { value: "24000" } });
    fireEvent.click(screen.getByRole("button", { name: "Salva" }));
    expect(screen.getByRole("textbox", { name: "Prezzo di vendita · A2" })).toHaveValue("24000");
    expect(m.aggiungi).not.toHaveBeenCalled();
  });

  it("la vista richiesta dal collegamento prevale sulla preferenza salvata", () => {
    localStorage.setItem("vista-unita:azienda-1:utente-1", "tabella");
    render(<MemoryRouter initialEntries={["/?vista-unita=tabellone"]}><SchedaUnita riepilogo={riepilogo} totali={totali} puoModificare /></MemoryRouter>);
    expect(screen.getByRole("radio", { name: "Tabellone" })).toHaveAttribute("data-state", "on");
  });

  it("ricorda la tabella tornando nella scheda senza parametri", () => {
    const pagina = disegna();
    fireEvent.click(screen.getByRole("radio", { name: "Tabella" }));
    pagina.unmount();
    disegna();
    expect(screen.getByRole("radio", { name: "Tabella" })).toHaveAttribute("data-state", "on");
    expect(screen.getByRole("table")).toBeVisible();
  });

  it("salva il listino dalla cella senza cambiare stato né registrare incassi", () => {
    disegna();
    fireEvent.click(screen.getByRole("radio", { name: "Tabella" }));
    fireEvent.click(screen.getByRole("button", { name: "Prezzo di listino · A1" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Prezzo di listino · A1" }), { target: { value: "315.500,25" } });
    fireEvent.click(screen.getByRole("button", { name: "Salva" }));
    expect(m.salva).toHaveBeenCalledWith({ orderId: "o-A1", dati: { prezzo_listino: 315500.25 } }, expect.any(Object));
    expect(m.cambia).not.toHaveBeenCalled();
    expect(m.aggiungi).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("il prezzo reale mancante resta vuoto; salva trattato e rogito nei campi distinti", () => {
    disegna();
    fireEvent.click(screen.getByRole("radio", { name: "Tabella" }));
    expect(screen.getByRole("button", { name: "Prezzo di vendita · A4" })).toHaveTextContent("Imposta");
    expect(screen.getByRole("button", { name: "Apri vendita · A1" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Prezzo di vendita · A1" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Prezzo di vendita · A2" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Prezzo di vendita · A2" }), { target: { value: "280000" } });
    fireEvent.click(screen.getByRole("button", { name: "Salva" }));
    expect(m.salva).toHaveBeenLastCalledWith({ orderId: "o-A2", dati: { prezzo_trattato: 280000 } }, expect.any(Object));
    fireEvent.click(screen.getByRole("button", { name: "Annulla" }));
    fireEvent.click(screen.getByRole("button", { name: "Prezzo di vendita · A3" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Prezzo di vendita · A3" }), { target: { value: "320000" } });
    fireEvent.click(screen.getByRole("button", { name: "Salva" }));
    expect(m.salva).toHaveBeenLastCalledWith({ orderId: "o-A3", dati: { prezzo_rogito: 320000 } }, expect.any(Object));
    expect(m.aggiungi).not.toHaveBeenCalled();
  });

  it("prezzi invalidi e annullamento non scrivono; zero e vuoto restano distinti", () => {
    m.elenco!.unita = [unita("A1")];
    disegna();
    fireEvent.click(screen.getByRole("radio", { name: "Tabella" }));
    fireEvent.click(screen.getByRole("button", { name: "Prezzo di listino · A1" }));
    const input = screen.getByRole("textbox", { name: "Prezzo di listino · A1" });
    for (const value of ["abc", "-10"]) {
      fireEvent.change(input, { target: { value } });
      expect(screen.getByRole("button", { name: "Salva" })).toBeDisabled();
    }
    fireEvent.change(input, { target: { value: "500" } });
    fireEvent.keyDown(input, { key: "Escape" });
    expect(m.salva).not.toHaveBeenCalled();
    for (const [value, expected] of [["0", 0], ["", null]] as const) {
      fireEvent.click(screen.getByRole("button", { name: "Prezzo di listino · A1" }));
      fireEvent.change(screen.getByRole("textbox", { name: "Prezzo di listino · A1" }), { target: { value } });
      fireEvent.click(screen.getByRole("button", { name: "Salva" }));
      expect(m.salva).toHaveBeenLastCalledWith({ orderId: "o-A1", dati: { prezzo_listino: expected } }, expect.any(Object));
      fireEvent.click(screen.getByRole("button", { name: "Annulla" }));
    }
  });

  it("senza permesso di modifica i prezzi sono solo leggibili", () => {
    m.elenco!.permessi.modifica = false;
    disegna();
    fireEvent.click(screen.getByRole("radio", { name: "Tabella" }));
    expect(screen.queryByRole("button", { name: /Prezzo di (listino|vendita) ·/ })).toBeNull();
  });
  it("il filtro per stato conserva le quote dei costi calcolate sull'intera operazione", () => {
    render(<MemoryRouter initialEntries={["/azienda/ordini/g?stato-vendita=rogitata"]}><SchedaUnita riepilogo={riepilogo} totali={totali} puoModificare={false} /></MemoryRouter>);
    expect(casella("A3")).toBeVisible();
    expect(screen.queryByRole("button", { name: /^A1,/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "Tabella" }));
    const riga = screen.getByRole("button", { name: "A3" }).closest("tr")!;
    expect(riga).toHaveTextContent("200.000 €");
    fireEvent.click(screen.getByRole("button", { name: "Azzera filtri" }));
    expect(screen.getByRole("button", { name: "A1" })).toBeVisible();
  });
  it("il tabellone: caselle per stato, piani dall'alto, contatori e avviso delle garanzie", () => {
    disegna();
    expect(casella("A1")).toHaveAccessibleName("A1, Libera");
    expect(casella("A2")).toHaveAccessibleName("A2, Compromesso, Mario Rossi");
    const tabellone = screen.getByRole("region", { name: "Unità" });
    const piani = within(tabellone).getAllByText(/° piano|Piano terra/).map(n => n.textContent);
    expect(piani).toEqual(["2° piano", "1° piano", "Piano terra"]);
    const legenda = screen.getByRole("list", { name: "Unità per stato" });
    expect(within(legenda).getByText("Libere").nextSibling).toHaveTextContent("1");
    // Il valore di tutto, non solo il venduto (07/12/2026).
    expect(screen.getByText(/venduto 600\.000 € \(\d+%\) · incassato 360\.000 €/)).toBeVisible();
    expect(screen.getByRole("note")).toHaveTextContent(/su A2 ci sono somme versate prima del rogito \(50\.000 €\).*fideiussione.*polizza assicurativa decennale/);
    expect(screen.getByRole("button", { name: /Nuove unità in serie/ })).toBeVisible();
  });

  it("niente avviso delle garanzie per la compravendita", () => {
    m.elenco = { ...elencoPieno(), modello: "compravendita" };
    disegna();
    expect(screen.queryByRole("note")).toBeNull();
  });

  it("modifica solo il minimo salvato, avvisa sul listino e mantiene invariato il prezzo", () => {
    m.elenco!.unita[0].minimo = 315000;
    disegna();
    fireEvent.click(screen.getByRole("radio", { name: "Tabella" }));
    expect(screen.getByText("Listino sotto il minimo")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Prezzo minimo · A1" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Prezzo minimo · A1" }), {target:{value:"270000,99"}});
    fireEvent.click(screen.getByRole("button", { name: "Salva" }));
    expect(m.salva).toHaveBeenCalledWith({orderId:"o-A1",dati:{prezzo_minimo:270000.99},precedente:315000}, expect.any(Object));
    expect(screen.getByRole("button", { name: "Prezzo di listino · A1" })).toHaveTextContent("300.000 €");
  });

  it("nasconde solo la colonna tagliata dal bordo fisso e la ripristina al ritorno", () => {
    disegna();
    fireEvent.click(screen.getByRole("radio", { name: "Tabella" }));
    const area = screen.getByRole("region", {name: "Tabella unità scorrevole"});
    const teste = area.querySelectorAll("th");
    Object.defineProperty(area, "clientWidth", {value: 900});
    vi.spyOn(teste[0], "getBoundingClientRect").mockReturnValue(new DOMRect(0,0,130,44));
    const col = vi.spyOn(teste[1], "getBoundingClientRect").mockReturnValue(new DOMRect(60,0,110,44));
    fireEvent.scroll(area);
    expect(area.style.getPropertyValue("--taglio-1")).toBe("inset(50%)");
    expect(teste[1].style.clipPath).toBe("inset(50%)");
    col.mockReturnValue(new DOMRect(130,0,110,44));
    fireEvent.scroll(area);
    expect(area.style.getPropertyValue("--taglio-1")).toBe("");
    expect(teste[1].style.clipPath).toBe("");
  });

  it("separa la percentuale dal margine e calcola i valori a metro quadro delle unità", () => {
    m.piano = { piano: { confronto: { totali: { costi: { stima: 800000 } } } }, inVista: { numero: 1, stato: "bozza" } };
    m.elenco!.unita[1].mq = 50;
    m.elenco!.unita[1].variantiAccettate = 10000;
    disegna();
    fireEvent.click(screen.getByRole("radio", { name: "Tabella" }));
    const tab = screen.getByRole("table") as HTMLTableElement;
    const valore = (r: number, titolo: string) => tab.rows[r].cells[Array.from(tab.rows[0].cells).findIndex(c => c.textContent === titolo)];
    expect(valore(1,"Margine stimato")).not.toHaveTextContent("%");
    expect(valore(1,"Margine %")).toHaveTextContent("33,3%");
    expect(valore(2,"Costo stimato €/m²")).toHaveTextContent("4.000 €");
    expect(valore(2,"Costo reale €/m²")).toHaveTextContent("2.200 €");
    expect(valore(2,"Vendita €/m²")).toHaveTextContent("5.800 €");
    expect(valore(2,"Ricavo previsto €/m²")).toHaveTextContent("6.000 €");
    expect(valore(2,"Margine stimato €/m²")).toHaveTextContent("2.000 €");
    expect(valore(5,"Costo stimato €/m²")).toHaveTextContent("2.285,71 €");
    fireEvent.click(screen.getByRole("button",{name:"Oggi"}));
    expect(valore(2,"Margine oggi €/m²")).toHaveTextContent("3.800 €");
    fireEvent.click(screen.getByRole("button",{name:"Modifica m² · A1"}));
    const input = screen.getByLabelText("Metri quadri di A1");
    fireEvent.change(input,{target:{value:"90.5"}});
    fireEvent.blur(input);
    expect(m.salva).toHaveBeenCalledWith({orderId:"o-A1",dati:{mq_commerciali:90.5}},expect.any(Object));
  });

  it("mostra costi, simulazioni e calcolo nella sola tabella delle unità", () => {
    m.piano = { piano: { confronto: { totali: { costi: { stima: 800000 } } } }, inVista: { numero: 1, stato: "bozza" } };
    disegna();
    fireEvent.click(screen.getByRole("radio", { name: "Tabella" }));
    expect(screen.getAllByRole("table")).toHaveLength(1);
    expect(screen.queryByText(/Confronta costi/)).toBeNull();
    const area = screen.getByRole("region", {name: "Tabella unità scorrevole"});
    expect(area.querySelectorAll("thead .unita-fissa, tfoot .unita-fissa")).toHaveLength(2);
    expect(area.querySelectorAll("tbody .unita-fissa")).toHaveLength(4);
    expect(screen.queryByText(/Listino − costo stimato/)).toBeNull();
    expect(screen.getByRole("button", { name: "Scorri a destra" })).toBeVisible();
    const riga = screen.getByRole("button", { name: "A1" }).closest("tr")!;
    expect(riga).toHaveTextContent("200.000 €");
    expect(riga).toHaveTextContent("100.000 €");
    fireEvent.click(screen.getByRole("button", { name: "Prezzo minimo · A1" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Prezzo minimo · A1" }), { target: { value: "315000" } });
    fireEvent.click(within(riga).getByRole("button", {name: "Annulla"}));
    fireEvent.change(screen.getByLabelText("Simula IVA"), { target: { value: "4" } });
    expect(riga).toHaveTextContent("312.000 €");
    const teste = screen.getAllByRole("columnheader").map(n => n.textContent);
    expect(teste.slice(teste.indexOf("Costo stimato"), teste.indexOf("Prezzo di listino")+1)).toEqual(["Costo stimato","Costo reale","Prezzo di listino"]);
    const iva = screen.getByRole("region", { name: "Totali IVA della selezione" });
    expect(iva).toHaveTextContent("Totale con IVA 4%");
    expect(iva).toHaveTextContent("Imponibile 1.200.000 € + IVA 4% 48.000 € = Totale con IVA 4% 1.248.000 €");
    expect(screen.getByRole("columnheader", { name: "Totale con IVA 4%" })).toBeVisible();
    fireEvent.click(screen.getByText(/Simula IVA a debito/));
    fireEvent.change(screen.getByLabelText(/IVA a credito ipotizzata/), {target:{value:"999999"}});
    expect(iva).toHaveTextContent("Saldo a credito");
    fireEvent.change(screen.getByLabelText(/IVA a credito ipotizzata/), {target:{value:"0"}});
    expect(iva).toHaveTextContent("Saldo a debito");
    expect(iva).toHaveTextContent("IVA 4% · Debito 48.000 €");
    expect(iva).toHaveTextContent("IVA 10% · Debito 120.000 €");
    const vista = screen.getByLabelText("Vista colonne unità");
    fireEvent.change(vista,{target:{value:"commerciale"}});
    expect(screen.queryByRole("columnheader",{name:"Costo reale"})).toBeNull();
    expect(screen.getByRole("columnheader",{name:"Agenzia"})).toBeVisible();
    fireEvent.change(vista,{target:{value:"economica"}});
    expect(screen.getByRole("columnheader",{name:"Costo reale"})).toBeVisible();
    expect(screen.queryByRole("columnheader",{name:"Agenzia"})).toBeNull();
    fireEvent.change(vista,{target:{value:"completa"}});
    fireEvent.click(screen.getByRole("button", { name: "Calcolo margine · A1" }));
    expect(riga.nextElementSibling).toHaveTextContent("Quota comune");
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Oggi" }));
    expect(riga).toHaveTextContent("190.000 €");
    expect(m.salva).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "A1" }));
    expect(screen.getByRole("dialog")).toBeVisible();
  });

  it("la tabella ha prezzi, pagato e margine con i costi comuni ripartiti", () => {
    disegna();
    fireEvent.click(screen.getByRole("radio", { name: "Tabella" }));
    const tabella = screen.getByRole("table");
    const a2 = within(tabella).getByRole("button", { name: "A2" }).closest("tr")!;
    // 290.000 − 100.000 di costi − 10.000 di costi comuni (40.000 per millesimi, 250 su 1000).
    expect(a2).toHaveTextContent("290.000 €");
    expect(a2).toHaveTextContent("50.000 €");
    expect(a2).toHaveTextContent("180.000 €");
    expect(within(tabella).getByText("Margine oggi")).toBeVisible();
  });

  it("tocco una casella → scelgo il compromesso → chiede acquirente, prezzo e caparra", () => {
    disegna();
    fireEvent.click(casella("A1"));
    const finestra = screen.getByRole("dialog");
    fireEvent.click(within(finestra).getByRole("button", { name: "Compromesso" }));
    expect(within(finestra).getByLabelText("Acquirente")).toBeVisible();
    expect(within(finestra).getByLabelText("Prezzo del compromesso")).toHaveValue("300000");
    const conferma = within(finestra).getByRole("button", { name: "Segna il compromesso" });
    expect(conferma).toBeDisabled();
    fireEvent.change(within(finestra).getByLabelText("Acquirente"), { target: { value: "cli-1" } });
    fireEvent.change(within(finestra).getByLabelText("Prezzo del compromesso"), { target: { value: "285.000" } });
    fireEvent.change(within(finestra).getByLabelText(/Caparra/), { target: { value: "25.000" } });
    fireEvent.change(within(finestra).getByLabelText(/Entrata effettiva/), { target: { value: "27500" } });
    fireEvent.click(conferma);
    expect(m.cambia).toHaveBeenCalledWith(
      { orderId: "o-A1", stato: "compromesso", dati: expect.objectContaining({ acquirenteId: "cli-1", prezzo: 285000, caparra: 25000 }) },
      expect.anything(),
    );
    expect(within(finestra).getByRole("button", { name: /Dividi A1/ })).toBeVisible();
  });

  it("strumento di vendita: listino in testa, planimetria e foto sotto lo stato, scheda vendita in una sua linguetta", () => {
    disegna();
    expect(screen.getByRole("button", { name: "Listino" })).toBeVisible();
    fireEvent.click(casella("A1"));
    const finestra = screen.getByRole("dialog");
    expect(within(finestra).getByLabelText("Importi dell’unità")).toHaveTextContent("300.000 €");
    expect(within(finestra).getByText("Materiale di A1, si carica")).toBeVisible();
    expect(within(finestra).getByRole("tab", { name: "Scheda vendita" })).toBeVisible();
  });

  it("il riepilogo del popup rispetta il permesso sugli importi", () => {
    m.elenco = { ...elencoPieno(), permessi: { importi: false, costi: false, margini: false, modifica: false } };
    disegna(false);
    fireEvent.click(casella("A2"));
    const finestra = within(screen.getByRole("dialog", { name: /^A2/ }));
    expect(finestra.queryByLabelText("Importi dell’unità")).toBeNull();
    expect(finestra.queryByRole("tab", { name: "Pagamenti" })).toBeNull();
    expect(finestra.getByText("Mario Rossi")).toBeVisible();
  });

  it("l’unità libera rimanda a Vendita e i dati in modifica restano passando da una scheda all’altra", () => {
    disegna();
    fireEvent.click(casella("A1"));
    const finestra = within(screen.getByRole("dialog", { name: /^A1/ }));
    fireEvent.mouseDown(finestra.getByRole("tab", { name: "Pagamenti" }), { button: 0, ctrlKey: false });
    expect(finestra.getByText("Nessun pagamento registrato")).toBeVisible();
    fireEvent.click(finestra.getByRole("button", { name: "Vai a Vendita" }));
    expect(finestra.getByRole("tab", { name: "Vendita" })).toHaveAttribute("aria-selected", "true");
    fireEvent.mouseDown(finestra.getByRole("tab", { name: "Dati" }), { button: 0, ctrlKey: false });
    const piano = finestra.getByLabelText("Piano", { exact: true });
    fireEvent.change(piano, { target: { value: "1" } });
    fireEvent.mouseDown(finestra.getByRole("tab", { name: "Margine" }), { button: 0, ctrlKey: false });
    expect(finestra.getByRole("region", { name: "Riparto dei costi comuni" })).toHaveTextContent("10.000 €");
    expect(finestra.getByLabelText("Riepilogo del margine")).toHaveTextContent("190.000 €");
    fireEvent.mouseDown(finestra.getByRole("tab", { name: "Dati" }), { button: 0, ctrlKey: false });
    expect(piano).toHaveValue("1");
    fireEvent.click(finestra.getByRole("button", { name: "Salva i dati" }));
    expect(m.salva).toHaveBeenCalledWith({ orderId: "o-A1", dati: { piano: "1" } }, expect.anything());
  });

  it("Pagamenti distingue quota prezzo e cassa e richiede la conferma dello storno", () => {
    const a2 = m.elenco!.unita[1];
    a2.movimenti = a2.movimenti.map(mm => ({ ...mm, primaNotaId: `pn-${mm.id}`, importoCassa: 33_000 }));
    disegna();
    fireEvent.click(casella("A2"));
    const finestra = within(screen.getByRole("dialog", { name: /^A2/ }));
    fireEvent.mouseDown(finestra.getByRole("tab", { name: "Pagamenti" }), { button: 0, ctrlKey: false });
    const riga = within(finestra.getByRole("row", { name: /Caparra/ }));
    expect(riga.getByText("30.000 €")).toBeVisible();
    expect(riga.getByRole("link", { name: /33.000/ })).toBeVisible();
    fireEvent.click(finestra.getByRole("button", { name: "Nuovo pagamento" }));
    const modulo = within(finestra.getByRole("form", { name: "Registra pagamento" }));
    fireEvent.change(modulo.getByLabelText(/Quota prezzo/), { target: { value: "1.000" } });
    fireEvent.change(modulo.getByLabelText("Entrata effettiva in cassa"), { target: { value: "1.100" } });
    fireEvent.click(modulo.getByRole("button", { name: "Registra" }));
    expect(m.aggiungi).toHaveBeenCalledWith(expect.objectContaining({ importo: 1_000, importoCassa: 1_100 }), expect.anything());
    fireEvent.click(modulo.getByRole("button", { name: "Annulla" }));
    fireEvent.click(riga.getByRole("button", { name: /Storna caparra/ }));
    expect(m.storna).not.toHaveBeenCalled();
    const conferma = within(screen.getByRole("alertdialog", { name: "Stornare il movimento?" }));
    expect(conferma.getByText(/30.000/)).toBeVisible();
    fireEvent.click(conferma.getByRole("button", { name: "Conferma storno" }));
    expect(m.storna).toHaveBeenCalledWith(a2.movimenti[0].id, expect.anything());
  });

  it("non si rimette in vendita un'unità con dei pagamenti", () => {
    disegna();
    fireEvent.click(casella("A2"));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Libera" }));
    expect(within(screen.getByRole("dialog")).getByRole("alert")).toHaveTextContent("Su A2 ci sono pagamenti registrati");
  });

  it("nuove unità in serie: incollo da Excel, vedo gli errori, creo", () => {
    disegna();
    fireEvent.click(screen.getByRole("button", { name: /Nuove unità in serie/ }));
    const finestra = screen.getByRole("dialog");
    fireEvent.paste(within(finestra).getByLabelText("Sigla, riga 1"), {
      clipboardData: { getData: () => "Sigla\tPiano\tMq\tListino\nB1\tT\t80\t200.000\nB2\t1\t90,5\t230.000\nA1\t2\t70\t180.000" },
    });
    expect(within(finestra).getByLabelText("Sigla, riga 2")).toHaveValue("B2");
    expect(within(finestra).getByLabelText("m² comm., riga 2")).toHaveValue("90,5");
    expect(within(finestra).getByRole("alert")).toHaveTextContent("Riga 3: C'è già un'unità A1.");
    expect(within(finestra).getByRole("button", { name: "Crea 3 unità" })).toBeDisabled();
    fireEvent.change(within(finestra).getByLabelText("Sigla, riga 3"), { target: { value: "B3" } });
    fireEvent.click(within(finestra).getByRole("button", { name: "Crea 3 unità" }));
    expect(m.serie.mock.calls[0][0]).toEqual([
      { sigla: "B1", edificio: null, piano: "T", tipologia: null, mq_commerciali: 80, millesimi: null, prezzo_listino: 200000 },
      { sigla: "B2", edificio: null, piano: "1", tipologia: null, mq_commerciali: 90.5, millesimi: null, prezzo_listino: 230000 },
      { sigla: "B3", edificio: null, piano: "2", tipologia: null, mq_commerciali: 70, millesimi: null, prezzo_listino: 180000 },
    ]);
  });

  it("dividi: A1 → A1a + A1b con m² e millesimi ripartiti", () => {
    disegna();
    fireEvent.click(casella("A1"));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: /Dividi A1/ }));
    const finestra = screen.getByRole("dialog", { name: "Dividi A1" });
    fireEvent.change(within(finestra).getByLabelText("m² della parte 1"), { target: { value: "60" } });
    expect(within(finestra).getByRole("alert")).toHaveTextContent("I m² delle parti (110) non tornano con quelli di A1 (100).");
    fireEvent.change(within(finestra).getByLabelText("m² della parte 2"), { target: { value: "40" } });
    fireEvent.click(within(finestra).getByRole("button", { name: "Dividi in 2" }));
    expect(m.dividi.mock.calls[0][0]).toEqual({
      orderId: "o-A1",
      parti: [
        { sigla: "A1a", tipologia: null, mq: 60, listino: 150000, millesimi: 150 },
        { sigla: "A1b", tipologia: null, mq: 40, listino: 150000, millesimi: 100 },
      ],
    });
  });

  it("senza permesso di modificare: si guarda e basta", () => {
    m.elenco = { ...elencoPieno(), permessi: { importi: true, costi: true, margini: true, modifica: false } };
    disegna(false);
    expect(screen.queryByRole("button", { name: /Nuove unità in serie/ })).toBeNull();
    fireEvent.click(casella("A1"));
    expect(within(screen.getByRole("dialog")).getByRole("button", { name: "Compromesso" })).toBeDisabled();
    expect(within(screen.getByRole("dialog")).queryByRole("button", { name: /Dividi/ })).toBeNull();
  });
});

describe("da telefono, a 375 px", () => {
  beforeEach(() => {
    m.mobile = true;
    Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: 375 });
  });

  it("solo il tabellone: niente serie, niente tabella, niente importi in testa", () => {
    disegna(false);
    expect(casella("A1")).toBeVisible();
    expect(screen.queryByRole("button", { name: /Nuove unità in serie/ })).toBeNull();
    expect(screen.queryByRole("radio", { name: "Tabella" })).toBeNull();
    expect(screen.queryByText(/Venduto/)).toBeNull();
    expect(casella("A2").closest("ul")).toHaveClass("grid-cols-3");
    const garanzie = screen.getByText("Garanzie pre-rogito · 1 unità interessata");
    expect(garanzie.closest("details")).not.toHaveAttribute("open");
    expect(garanzie.closest("details")).toHaveTextContent("A2.");
    // Il listino collettivo si prepara dal computer.
    expect(screen.queryByRole("button", { name: "Listino" })).toBeNull();
  });

  it("planimetria e foto si guardano, non si caricano", () => {
    disegna(true);
    fireEvent.click(casella("A1"));
    expect(within(screen.getByRole("dialog")).getByText("Materiale di A1")).toBeVisible();
  });

  it("si consulta il dettaglio e si cambia lo stato confermando il prezzo che c'è", () => {
    disegna(false);
    fireEvent.click(casella("A1"));
    const finestra = screen.getByRole("dialog");
    expect(within(finestra).getByRole("tab", { name: "Pagamenti" })).toBeVisible();
    expect(within(finestra).getByRole("tab", { name: "Margine" })).toBeVisible();
    expect(within(finestra).getByRole("tab", { name: "Scheda vendita" })).toBeVisible();
    expect(within(finestra).queryByRole("tab", { name: "Dati" })).toBeNull();
    expect(within(finestra).queryByRole("button", { name: /Dividi/ })).toBeNull();
    fireEvent.click(within(finestra).getByRole("button", { name: "Prenotata" }));
    expect(within(finestra).queryByLabelText(/Prezzo trattato/)).toBeNull();
    fireEvent.click(within(finestra).getByRole("button", { name: "Compromesso" }));
    expect(within(finestra).queryByLabelText(/Prezzo del compromesso/)).toBeNull();
    expect(within(finestra).getByText("Prezzo del compromesso: 300.000 €. Si cambia dal computer.")).toBeVisible();
    expect(within(finestra).queryByLabelText(/Rogito previsto/)).toBeNull();
    fireEvent.change(within(finestra).getByLabelText("Acquirente"), { target: { value: "cli-1" } });
    fireEvent.change(within(finestra).getByLabelText(/Caparra/), { target: { value: "10000" } });
    fireEvent.change(within(finestra).getByLabelText(/Entrata effettiva/), { target: { value: "11000" } });
    fireEvent.click(within(finestra).getByRole("button", { name: "Segna il compromesso" }));
    const [{ dati }] = m.cambia.mock.calls[0];
    expect(dati).toMatchObject({ acquirenteId: "cli-1", prezzo: null, caparra: 10000 });
    expect(dati.rogitoPrevisto).toBeUndefined();
  });
});

describe("il riquadro in Panoramica", () => {
  it("mostra i contatori e apre le unità filtrate per stato di vendita", () => {
    render(<MemoryRouter><RiquadroUnita riepilogo={riepilogo} totali={totali} puoModificare /></MemoryRouter>);
    expect(screen.getByRole("heading", { name: "Unità e vendite 4" })).toBeVisible();
    expect(screen.getByRole("link", { name: "Rogitate 1" })).toHaveAttribute("href", "/?scheda=unita&vista-unita=tabella&stato-vendita=rogitata");
  });

  it("da telefono solo i contatori; senza unità non c'è", () => {
    m.mobile = true;
    const { unmount } = render(<MemoryRouter><RiquadroUnita riepilogo={riepilogo} totali={totali} puoModificare={false} /></MemoryRouter>);
    expect(screen.queryByText("Venduto")).toBeNull();
    unmount();
    m.elenco = { ...elencoPieno(), unita: [] };
    const { container } = render(<MemoryRouter><RiquadroUnita riepilogo={riepilogo} totali={totali} puoModificare={false} /></MemoryRouter>);
    expect(container).toBeEmptyDOMElement();
  });
});

it("simula il prezzo senza salvare e azzera i costi residui al cambio unità", () => {
  disegna();
  fireEvent.click(screen.getByText("Simula il prezzo minimo di vendita"));
  const scelta = screen.getByLabelText("Unità da valutare");
  fireEvent.change(scelta, { target: { value: "o-A1" } });
  const costi = screen.getByLabelText(/Costi ancora da sostenere/);
  fireEvent.change(costi, { target: { value: "60000" } });
  expect(screen.getByText(/Prezzo minimo inclusi i lavori extra/)).toHaveTextContent(/200.000/);
  fireEvent.change(scelta, { target: { value: "o-A2" } });
  expect(costi).toHaveValue("");
  expect(m.salva).not.toHaveBeenCalled();
});

it("non mostra le simulazioni agli utenti senza accesso ai margini", () => {
  m.elenco!.permessi.margini = false;
  disegna(false);
  expect(screen.queryByText("Simula il prezzo minimo di vendita")).toBeNull();
});

it("filtra le verifiche di vendita senza alterare la lista delle unità",()=>{
  m.elenco=elencoPieno();
  m.elenco.unita[1].rogitoPrevisto="2020-05-01";
  m.elenco.unita[3].dataPrenotazione="2020-01-02";
  disegna();
  const titolo=screen.getByText(/Vendite da seguire/);
  fireEvent.click(titolo);
  const agenda=within(titolo.closest("details")!);
  fireEvent.click(agenda.getByText(/Clienti da ricontattare/));
  expect(agenda.getByText("A4")).toBeVisible();
  expect(agenda.queryByText("A2")).toBeNull();
  fireEvent.click(agenda.getByText(/Rogiti oggi o scaduti/));
  expect(agenda.getByText("A2")).toBeVisible();
  expect(agenda.queryByText("A4")).toBeNull();
});
