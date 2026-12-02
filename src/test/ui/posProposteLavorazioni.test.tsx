import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { FasiDaCommessaPos } from "@/components/sicurezza/pos/FasiDaCommessaPos";
import { valutaPropostaLavorazionePos } from "@/lib/sicurezza/proposteLavorazioniPos";
import type { Lavorazione } from "../../../supabase/functions/_shared/posModello";
const stato = vi.hoisted(() => ({
  company: "a1", lingua: "it-IT", perms: { isAdmin: false, canViewSicurezzaCantiere: true, canViewOrders: true, solaLettura: false },
  fasi: [{ id: "f1", name: "Demolizione muratura", company_id: "a1", order_id: "o1" }, { id: "f2", name: "Direzione lavori impianto elettrico", company_id: "a1", order_id: "o1" }],
  erroreFasi: false, leggi: vi.fn(), fasiHook: vi.fn(), aggiungi: vi.fn(),
}));
vi.mock("@/lib/campo/lingua/LinguaCampo", async original => ({ ...await original<typeof import("@/lib/campo/lingua/LinguaCampo")>(), intlCampo: () => stato.lingua }));
vi.mock("@/lib/sicurezza/proposteLavorazioniPos", async original => {
  const modulo = await original<typeof import("@/lib/sicurezza/proposteLavorazioniPos")>();
  return { ...modulo, valutaPropostaLavorazionePos: vi.fn(modulo.valutaPropostaLavorazionePos) };
});
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => stato.company }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => stato.perms }));
vi.mock("@/hooks/useFascicoloCantiere", () => ({ useFasiFascicolo: (...args: unknown[]) => { stato.fasiHook(...args); return { data: stato.fasi, isError: stato.erroreFasi, isLoading: false, refetch: vi.fn() }; } }));
vi.mock("../../../supabase/functions/_shared/posComputo", () => ({ leggiComputoPerPos: stato.leggi }));
const fonte = () => ({ fonte: { id: "c1", titolo: "Computo contrattuale piano 1", stato: "contrattuale", voci: [{ id: "r1", titolo: "Fornitura e posa serramenti", codice: "A.12", capitolo: "Piano primo", quantita: 25, unita: "mq" }] } });
let client: QueryClient;
const props = () => ({ companyId: "a1", orderId: "o1", puoLeggereComputo: true, lavorazioni: [] as Lavorazione[], ditte: ["Impresa B"], onAggiungi: stato.aggiungi });
const avvolgi = (p = props()) => <QueryClientProvider client={client}><FasiDaCommessaPos {...p} /></QueryClientProvider>;
const apri = () => fireEvent.click(screen.getByRole("button", { name: /Fasi e computo|Dalle fasi/ }));
const scegliFase = (titolo = "Demolizione muratura") => {
  fireEvent.click(screen.getByRole("checkbox", { name: titolo }));
  fireEvent.change(screen.getByRole("combobox", { name: `Chi svolge ${titolo}` }), { target: { value: "diretto" } });
};
const scegliComputo = async () => {
  fireEvent.click(screen.getByRole("button", { name: "Computo" }));
  fireEvent.click(await screen.findByRole("checkbox", { name: "Fornitura e posa serramenti" }));
  fireEvent.change(screen.getByRole("combobox", { name: "Chi svolge Fornitura e posa serramenti" }), { target: { value: "diretto" } });
};
beforeAll(() => {
  Element.prototype.hasPointerCapture ??= () => false; Element.prototype.setPointerCapture ??= () => {};
  Element.prototype.releasePointerCapture ??= () => {}; Element.prototype.scrollIntoView ??= () => {};
});
beforeEach(() => {
  vi.clearAllMocks(); client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  stato.company = "a1"; stato.lingua = "it-IT"; stato.perms = { isAdmin: false, canViewSicurezzaCantiere: true, canViewOrders: true, solaLettura: false };
  stato.erroreFasi = false; stato.fasi = [{ id: "f1", name: "Demolizione muratura", company_id: "a1", order_id: "o1" }, { id: "f2", name: "Direzione lavori impianto elettrico", company_id: "a1", order_id: "o1" }];
  stato.leggi.mockResolvedValue(fonte());
});
afterEach(() => { cleanup(); client.clear(); });

describe("scelta delle proposte POS da fonti reali", () => {
  it("non legge prima dell’apertura, mantiene i riferimenti e inserisce solo la scelta esplicita da verificare", () => {
    render(avvolgi()); expect(stato.fasiHook).not.toHaveBeenCalled(); expect(stato.leggi).not.toHaveBeenCalled();
    apri(); expect(stato.fasiHook).toHaveBeenCalledWith("a1", "o1");
    expect(screen.getByRole("button", { name: "Inserisci 0 lavorazioni" })).toBeDisabled();
    expect(screen.getByText(/Nessun modello individuato/)).toBeInTheDocument();
    scegliFase("Direzione lavori impianto elettrico");
    expect(screen.getByText(/Sarà inserito solo il titolo/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Inserisci 1 lavorazione" }));
    expect(stato.aggiungi).toHaveBeenCalledOnce(); expect(stato.aggiungi.mock.calls[0][0][0]).toMatchObject({ titolo: "Direzione lavori impianto elettrico", origine: "modello", verificata: false, fase_id: "f2" });
    expect(stato.leggi).not.toHaveBeenCalled();
  });
  it("mostra il computo, codice e capitolo e mantiene selezioni fuori ricerca e nell’altra fonte", async () => {
    render(avvolgi()); apri(); scegliFase(); await scegliComputo();
    expect(stato.leggi).toHaveBeenCalledWith(expect.anything(), "a1", "o1", true);
    expect(screen.getByText(/A.12 · Piano primo · 25 mq/)).toBeInTheDocument();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "nessuna corrispondenza" } });
    expect(screen.getByText(/2 selezionate fra fasi e computo/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Inserisci 2 lavorazioni" }));
    expect(stato.aggiungi.mock.calls[0][0]).toHaveLength(2);
    expect(stato.aggiungi.mock.calls[0][0][1].fonti_scheda.computo.voci[0]).toMatchObject({ id: "r1", codice: "A.12", quantita: 25 });
  });
  it("su20.000voci analizza solo quelle visibili e le selezionate, ricercando fino all’ultima", async () => {
    const grande = fonte(); grande.fonte.voci = Array.from({ length: 20_000 }, (_, i) => ({ ...grande.fonte.voci[0], id: `r${i}`, titolo: `Fornitura e posa serramenti numero${i}`, codice: `A.${i}` }));
    stato.leggi.mockResolvedValue(grande); render(avvolgi()); apri();
    fireEvent.click(screen.getByRole("button", { name: "Computo" }));
    await screen.findByRole("checkbox", { name: "Fornitura e posa serramenti numero0" });
    const lette = () => new Set(vi.mocked(valutaPropostaLavorazionePos).mock.calls.filter(([v]) => v.computo).map(([v]) => v.chiave));
    expect(lette().size).toBe(50);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "A.19999" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "Fornitura e posa serramenti numero19999" }));
    fireEvent.change(screen.getByRole("combobox", { name: "Chi svolge Fornitura e posa serramenti numero19999" }), { target: { value: "diretto" } });
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "zero risultati" } });
    expect(lette().size).toBe(51);
    fireEvent.click(screen.getByRole("button", { name: "Inserisci 1 lavorazione" }));
    expect(stato.aggiungi.mock.calls[0][0][0]).toMatchObject({ fonti_scheda: { standard: { id: "serramenti" }, computo: { voci: [{ id: "r19999" }] } }, verificata: false });
  });
  it("aggiorna quantità formattate quando cambia la lingua senza perdere la selezione", async () => {
    const dati = fonte(); dati.fonte.voci[0].quantita = 12345.5; stato.leggi.mockResolvedValue(dati);
    const p = props(), r = render(avvolgi(p)); apri(); await scegliComputo();
    expect(screen.getByText(/12.345,5 mq/)).toBeInTheDocument();
    stato.lingua = "en-US"; r.rerender(avvolgi(p));
    expect(screen.getByText(/12,345.5 mq/)).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Fornitura e posa serramenti" })).toBeChecked();
    expect(screen.getByRole("button", { name: "Inserisci 1 lavorazione" })).toBeEnabled();
  });
  it("revocando lettura computo elimina anche selezioni pendenti e non usa la cache", async () => {
    const p = props(), r = render(avvolgi(p)); apri(); await scegliComputo();
    stato.perms.canViewOrders = false; r.rerender(avvolgi(p));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument(); apri();
    expect(screen.queryByRole("button", { name: "Computo" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Inserisci 0 lavorazioni" })).toBeDisabled(); expect(stato.aggiungi).not.toHaveBeenCalled();
  });
  it("cambio tenant o sola lettura chiude le fonti e blocca l’inserimento", () => {
    const p = props(), r = render(avvolgi(p)); apri(); scegliFase();
    stato.company = "a2"; r.rerender(avvolgi(p));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument(); expect(screen.queryByRole("button", { name: /Fasi e computo/ })).not.toBeInTheDocument();
    stato.company = "a1"; stato.lingua = "it-IT"; stato.perms.solaLettura = true; r.rerender(avvolgi(p));
    expect(screen.queryByRole("button", { name: /Fasi e computo/ })).not.toBeInTheDocument(); expect(stato.aggiungi).not.toHaveBeenCalled();
  });
  it("cambio commessa azzera selezioni e scarta eventuali fasi di tenant/commessa diversi", () => {
    const p = props(), r = render(avvolgi(p)); apri(); scegliFase();
    r.rerender(avvolgi({ ...p, orderId: "o2" })); apri();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Inserisci 0 lavorazioni" })).toBeDisabled();
  });
  it("ditta rimossa mentre si sceglie richiede una nuova attribuzione", () => {
    const p = props(), r = render(avvolgi(p)); apri(); scegliFase();
    fireEvent.change(screen.getByRole("combobox", { name: "Chi svolge Demolizione muratura" }), { target: { value: "ditta:Impresa B" } });
    r.rerender(avvolgi({ ...p, ditte: [] }));
    expect(screen.getByRole("button", { name: "Inserisci 1 lavorazione" })).toBeDisabled();
    expect(screen.getByRole("combobox", { name: "Chi svolge Demolizione muratura" })).toHaveValue("");
    expect(stato.aggiungi).not.toHaveBeenCalled();
  });
  it("senza accesso computo una ditta rimossa resta correggibile verso l’impresa del POS", () => {
    const p = { ...props(), puoLeggereComputo: false }, r = render(avvolgi(p)); apri(); scegliFase();
    fireEvent.change(screen.getByRole("combobox", { name: "Chi svolge Demolizione muratura" }), { target: { value: "ditta:Impresa B" } });
    r.rerender(avvolgi({ ...p, ditte: [] }));
    expect(screen.getByRole("button", { name: "Inserisci 1 lavorazione" })).toBeDisabled();
    fireEvent.change(screen.getByRole("combobox", { name: "Chi svolge Demolizione muratura" }), { target: { value: "diretto" } });
    fireEvent.click(screen.getByRole("button", { name: "Inserisci 1 lavorazione" }));
    expect(stato.aggiungi.mock.calls[0][0][0]).toMatchObject({ svolgimento: "diretto", svolgimento_con: "", verificata: false });
  });
  it("errore di refetch nasconde le righe in cache e impedisce aggiunte parziali", async () => {
    render(avvolgi()); apri(); scegliFase(); await scegliComputo();
    stato.leggi.mockResolvedValue({ fonte: null, errore: true, avviso: "Fonte non raggiungibile" });
    await client.invalidateQueries({ queryKey: ["pos-computo", "a1", "o1"] });
    await waitFor(() => expect(screen.getByText("Impossibile caricare il computo.")).toBeInTheDocument());
    expect(screen.queryByRole("checkbox", { name: "Fornitura e posa serramenti" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Inserisci 1 lavorazione" })).toBeDisabled(); expect(stato.aggiungi).not.toHaveBeenCalled();
    stato.leggi.mockResolvedValue(fonte()); fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Inserisci 2 lavorazioni" })).toBeEnabled());
  });
  it("un refetch riuscito che rimuove una fonte blocca finché si rimuove esplicitamente solo quella scelta", async () => {
    const p = props(), r = render(avvolgi(p)); apri(); scegliFase(); await scegliComputo();
    stato.fasi = stato.fasi.filter(f => f.id !== "f1"); r.rerender(avvolgi(p));
    expect(screen.getByRole("button", { name: "Inserisci 1 lavorazione" })).toBeDisabled();
    expect(screen.getByText(/Una fonte selezionata non è disponibile/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Rimuovi scelte non disponibili" }));
    fireEvent.click(screen.getByRole("button", { name: "Inserisci 1 lavorazione" }));
    expect(stato.aggiungi.mock.calls[0][0]).toHaveLength(1);
    expect(stato.aggiungi.mock.calls[0][0][0].fonti_scheda.computo.id).toBe("c1");
  });
  it("un nuovo computo non sostituisce silenziosamente le voci selezionate nel precedente", async () => {
    render(avvolgi()); apri(); scegliFase(); await scegliComputo();
    const nuovo = fonte(); nuovo.fonte.id = "c2"; nuovo.fonte.titolo = "Computo aggiornato"; stato.leggi.mockResolvedValue(nuovo);
    await client.invalidateQueries({ queryKey: ["pos-computo", "a1", "o1"] });
    await waitFor(() => expect(screen.getAllByText(/Computo aggiornato/).length).toBeGreaterThan(0));
    expect(screen.getByRole("button", { name: "Inserisci 1 lavorazione" })).toBeDisabled();
    expect(screen.getByRole("checkbox", { name: "Fornitura e posa serramenti" })).not.toBeChecked();
    expect(stato.aggiungi).not.toHaveBeenCalled();
  });
  it("ripetere l’apertura riconosce le fonti già inserite senza duplicarle", () => {
    const p = props(), r = render(avvolgi(p)); apri(); scegliFase(); fireEvent.click(screen.getByRole("button", { name: "Inserisci 1 lavorazione" }));
    r.rerender(avvolgi({ ...p, lavorazioni: stato.aggiungi.mock.calls[0][0] })); apri();
    expect(screen.getByRole("checkbox", { name: "Demolizione muratura" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Inserisci 0 lavorazioni" })).toBeDisabled(); expect(stato.aggiungi).toHaveBeenCalledOnce();
  });
  it("ricerca la precisazione finale e non suggerisce posa quando esclusa dopo320caratteri", async () => {
    const dati = fonte();
    const integrale = "Fornitura e posa serramenti. " + "Dettagli documentali. ".repeat(25) + " Esclusa la posa: sola fornitura. CLAUSOLAFINALE";
    Object.assign(dati.fonte.voci[0], { titolo: integrale.slice(0, 320), descrizione_integrale: integrale });
    stato.leggi.mockResolvedValue(dati); render(avvolgi()); apri();
    fireEvent.click(screen.getByRole("button", { name: "Computo" }));
    await screen.findByRole("searchbox");
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "CLAUSOLAFINALE" } });
    const scelta = await screen.findByRole("checkbox", { name: integrale.slice(0, 320) });
    expect(screen.getByText(/Nessun modello individuato/)).toBeInTheDocument();
    fireEvent.click(scelta);
    expect(screen.getByRole("combobox", { name: /Testo di partenza/ })).toHaveValue("");
    fireEvent.click(screen.getByText("Mostra fonte"));
    expect(screen.getByText(integrale.replace(/\s+/g, " ").trim())).toBeInTheDocument();
  });

  it("accorpa due fonti complete attraverso l’anteprima e poi impedisce il reinserimento", async () => {
    const dati = fonte(), testo = "Demolizione controllata. " + "Precisazione. ".repeat(30) + " FINE DELLA FONTE";
    dati.fonte.voci = [0, 1].map(i => ({ ...dati.fonte.voci[0], id: `g${i}`, titolo: testo.slice(0, 320), descrizione_integrale: testo, codice: `G.${i}` }));
    stato.leggi.mockResolvedValue(dati); render(avvolgi()); apri();
    fireEvent.click(screen.getByRole("button", { name: "Computo" }));
    await waitFor(() => expect(screen.getAllByRole("checkbox")).toHaveLength(2));
    for (const c of screen.getAllByRole("checkbox")) fireEvent.click(c);
    fireEvent.click(screen.getByRole("button", { name: "Assegna le rimanenti all’impresa del POS" }));
    fireEvent.click(screen.getByRole("button", { name: "Rivedi accorpamento" }));
    expect(screen.getAllByText(testo.replace(/\s+/g, " ").trim())).toHaveLength(2);
    for (const [label, value] of [["Titolo della scheda accorpata", "Gruppo Nord"], ["Fase operativa comune", "Demolizioni"], ["Zona di esecuzione comune", "Nord"], ["Modalità operative comuni", "Manuale"]])
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "Conferma accorpamento" }));
    expect(stato.aggiungi).toHaveBeenCalledOnce();
    expect(stato.aggiungi.mock.calls[0][0]).toHaveLength(1);
    expect(stato.aggiungi.mock.calls[0][0][0]).toMatchObject({ titolo: "Gruppo Nord", verificata: false, fonti_scheda: { accorpamento: { zona: "Nord", confermato: true }, computo: { voci: [{ id: "g0" }, { id: "g1" }] } } });
  });

});
