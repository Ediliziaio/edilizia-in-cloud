import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AnteprimaHub } from "@/components/marketing/preventivi/AnteprimaHub";
import { costoDalleRighe, type RigaCosto } from "@/components/marketing/preventivi/datiAnteprimaHub";
import { bozzaVuota, voceVuota } from "@/lib/computo/editorNativo";
import { progressioneIniziale } from "@/lib/preventivi/progressioneVoce";
import type { UnifiedRow } from "@/components/marketing/preventivi/UnifiedPreventiviList";

const finti = vi.hoisted(() => ({ righe: {} as Record<string, unknown>, permessi: {} as Record<string, boolean>, genera: vi.fn(), apri: vi.fn(), lette: [] as string[] }));
vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({ intlCampo: () => "it-IT", useT: () => (s: string, v?: Record<string, string>) => s.replace(/\{(\w+)\}/g, (_, k: string) => v?.[k] ?? "") }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => finti.permessi }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "u" }, effectiveCompany: { id: "a" } }) }));
vi.mock("@/components/marketing/preventivi/CronologiaInvii", () => ({ CronologiaInvii: (): null => null }));
vi.mock("@/components/tasks/LinkedTasks", () => ({ LinkedTasks: (): null => null }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: (tabella: string) => {
  const riga = finti.righe[tabella] ?? null;
  const lista = { data: riga ? [riga] : [], error: null as null };
  const q: Record<string, unknown> = { maybeSingle: () => Promise.resolve({ data: riga, error: null }), then: (f: (v: unknown) => unknown) => Promise.resolve(lista).then(f) };
  for (const m of ["select", "eq", "is", "in", "or", "order", "limit", "range"]) q[m] = (c?: unknown) => { if (m === "select") finti.lette.push(`${tabella}: ${String(c)}`); return q; };
  return q;
} } }));

vi.mock("@/lib/preventivi/pdfDalPopup", async (vero) => ({ ...(await vero<object>()), generaPdfDalPopup: finti.genera }));
vi.mock("@/components/ui/pdf-viewer", () => ({ PdfViewer: ({ nomeFile }: { nomeFile: string }) => <p>{`Visore di ${nomeFile}`}</p> }));
vi.mock("@/components/orders/filePreviewUtils", () => ({ openAttachmentInTab: finti.apri }));

const computo: UnifiedRow = {
  id: "d", tipo: "computo", numero: "OFF-1", cliente: "Rossi", commerciale_id: null, commerciale_nome: null,
  stato_unif: "bozza", stato_raw: "bozza", totale: 100, data: "2026-12-22", href: "/computo",
};
const sposta = vi.fn(() => Promise.resolve());
const monta = (r: UnifiedRow, azienda = "a") => render(<QueryClientProvider client={new QueryClient()}><MemoryRouter>
  <AnteprimaHub r={r} company={azienda} chiudi={() => undefined} sposta={sposta} targaStato={{ label: "Vinto", className: "" }} />
</MemoryRouter></QueryClientProvider>);

beforeEach(() => {
  vi.clearAllMocks();
  finti.lette = [];
  finti.permessi = { canEditPreventivi: true, canViewMarketingContacts: true, canViewMarketingOpportunities: true, canViewCustomers: true, canViewOrders: true };
  finti.righe = {
    computo_preventivo_drafts: { contatto: "c1", cliente: "", opportunita: "o1", indirizzo: "Via Roma 1", voci: [] },
    marketing_contacts: { id: "c1", first_name: "Mario", last_name: "Rossi", company_name: "Rossi Srl", phone: "333", email: null },
    marketing_opportunities: { id: "o1", name: "Tetto Rossi", value: 5000, contact_id: "c1", stage: { name: "Trattativa" } },
  };
});
afterEach(cleanup);

it("contatto, opportunità e telefono del computo si vedono e si aprono", async () => {
  monta(computo);
  expect(await screen.findByRole("link", { name: /Mario Rossi · Rossi Srl/ })).toHaveAttribute("href", "/azienda/marketing/contatti/c1");
  expect(screen.getByRole("link", { name: /Tetto Rossi/ })).toHaveAttribute("href", "/azienda/marketing/opportunita?apri=o1");
  expect(screen.getByText(/Opportunità · Trattativa/)).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "333" })).toHaveAttribute("href", "tel:333");
});

it("chi non può aprire le schede vede il nome, senza un collegamento morto", async () => {
  finti.permessi = { canEditPreventivi: false };
  monta(computo);
  expect(await screen.findByText(/Mario Rossi · Rossi Srl/)).toBeInTheDocument();
  expect(screen.queryByRole("link", { name: /Mario Rossi|Tetto Rossi/ })).toBeNull();
});

it("computo coi costi nelle righe: il popup li somma, con il margine sull'imponibile", async () => {
  finti.permessi = { ...finti.permessi, canViewCosts: true, canViewMargins: true };
  finti.righe.quotes = { id: "q1", status: "convertita", total: 2928, subtotal: 2400, totale_costo_interno: 0, margine_totale_percentuale: 0 };
  finti.righe.quote_items = { quantity: 100, prezzo_acquisto: 12, is_optional: false, description: null };
  monta(computo);
  expect((await screen.findAllByText(/1\.?200,00/)).length).toBeGreaterThan(0);
  expect(screen.getAllByText("50%").length).toBeGreaterThan(0);
  expect(screen.queryByText("Da verificare")).toBeNull();
});

it("computo senza costi: non dice «0,00 €»; chi non li può vedere non li chiede nemmeno", async () => {
  finti.righe.quotes = { id: "q1", status: "bozza", total: 122, subtotal: 100, totale_costo_interno: 0 };
  finti.righe.quote_items = { quantity: 1, prezzo_acquisto: 0, is_optional: false, description: null };
  monta(computo);
  expect(await screen.findByText(/Mario Rossi · Rossi Srl/)).toBeInTheDocument();
  expect(finti.lette.join("\n")).not.toMatch(/prezzo_acquisto/);
  cleanup();
  finti.permessi = { ...finti.permessi, canViewCosts: true, canViewMargins: true };
  monta(computo);
  expect((await screen.findAllByText("Costi delle voci non scritti")).length).toBeGreaterThan(0);
  expect(screen.queryByText("Da verificare")).toBeNull();
});

it("computo inviato con una voce a corpo: il costo vale una volta, non per la quantità", async () => {
  finti.permessi = { ...finti.permessi, canViewCosts: true, canViewMargins: true };
  finti.righe.quotes = { id: "q1", status: "inviata", total: 2440, subtotal: 2000, totale_costo_interno: 0, margine_totale_percentuale: 0 };
  finti.righe.quote_items = { name: "Ponteggio", unit_of_measure: "mq", quantity: 100, prezzo_acquisto: 1000, is_optional: false, description: null };
  finti.righe.computo_preventivo_drafts = { ...(finti.righe.computo_preventivo_drafts as object), voci: [{ descrizione: "Ponteggio", progressione_dati: progressioneIniziale({ quantita: 100, vendita: 2000, costo: 1000, basePrezzo: "corpo" }) }] };
  monta(computo);
  expect((await screen.findAllByText(/^1\.?000,00/)).length).toBeGreaterThan(0);
  expect(screen.getAllByText("50%").length).toBeGreaterThan(0);
});

it("la commessa nel cestino si dice: non è «nessuna», e non si apre", async () => {
  finti.righe.quotes = { id: "d", status: "convertita", total: 100 };
  finti.righe.orders = { id: "o", order_code: "LAV-1", deleted_at: "2026-10-10T10:00:00Z" };
  monta({ ...computo, tipo: "classico", stato_unif: "vinto", stato_raw: "convertita" });
  expect(await screen.findByText("Commessa nel cestino: LAV-1")).toBeInTheDocument();
  expect(screen.queryByText("Nessuna commessa")).toBeNull();
  expect(screen.queryByRole("link", { name: /Apri la commessa/ })).toBeNull();
  expect(screen.queryByRole("button", { name: /Vai alla commessa/ })).toBeNull();
  cleanup();
  finti.righe.orders = { id: "o", order_code: "LAV-1", deleted_at: null };
  monta({ ...computo, tipo: "classico", stato_unif: "vinto", stato_raw: "convertita" });
  expect(await screen.findByRole("link", { name: /Apri la commessa/ })).toHaveAttribute("href", "/azienda/ordini/o");
});

it("computo mai inviato: i costi si leggono dalla sua bozza", async () => {
  const id = "11111111-1111-4111-8111-111111111111", voce = "22222222-2222-4222-8222-222222222222";
  finti.permessi = { ...finti.permessi, canViewCosts: true, canViewMargins: true };
  finti.righe.computo_preventivo_drafts = { id, revision: 1, updated_at: "2026-12-28T00:00:00Z", payload: { ...bozzaVuota(), voci: [{ ...voceVuota(), id: voce, descrizione: "Scavo", unita: "mc", quantita: "100", prezzo: "24", costo: "" }] } };
  finti.righe.computo_preventivo_costi = { draft_id: id, costi: { [voce]: "12" } };
  monta({ ...computo, id }, "33333333-3333-4333-8333-333333333333");
  expect((await screen.findAllByText(/1\.?200,00/)).length).toBeGreaterThan(0);
  expect(screen.getAllByText("50%").length).toBeGreaterThan(0);
});

it("computo mai inviato: una voce a corpo costa una volta sola", async () => {
  const id = "11111111-1111-4111-8111-111111111111", voce = "22222222-2222-4222-8222-222222222222";
  finti.permessi = { ...finti.permessi, canViewCosts: true, canViewMargins: true };
  finti.righe.computo_preventivo_drafts = { id, revision: 1, updated_at: "2026-12-28T00:00:00Z", payload: { ...bozzaVuota(), voci: [{ ...voceVuota(), id: voce, descrizione: "Ponteggio", unita: "corpo", quantita: "100", prezzo: "2000",
    progressione_dati: progressioneIniziale({ quantita: 100, vendita: 2000, costo: 1000, basePrezzo: "corpo" }) }] } };
  finti.righe.computo_preventivo_costi = { draft_id: id, costi: { [voce]: "1000" } };
  monta({ ...computo, id }, "33333333-3333-4333-8333-333333333333");
  expect((await screen.findAllByText(/^1\.?000,00/)).length).toBeGreaterThan(0);
  expect(screen.getAllByText("50%").length).toBeGreaterThan(0);
});

it("classico con costo 0 in testata: conta le righe, lo sconto e le spese generali", async () => {
  finti.permessi = { ...finti.permessi, canViewCosts: true, canViewMargins: true };
  const riga = { id: "i1", quantity: 10, unit_price: 100, discount_percent: 0, vat_rate: 10, prezzo_acquisto: 50, is_optional: false, item_category: "prodotto", progressione_dati: null as null };
  finti.righe.quotes = { id: "d", status: "accettata", total: 880, subtotal: 1000, totale_costo_interno: 0, margine_totale_percentuale: 0, discount_percent: 20, prezzo_manuale: null };
  finti.righe.quote_items = riga;
  finti.righe.preventivo_impostazioni = { overhead_percentuale: 10 };
  monta({ ...computo, tipo: "classico" });
  expect((await screen.findAllByText(/500,00/)).length).toBeGreaterThan(0);
  // 800 netti − 500 − 50 di spese generali.
  expect(screen.getAllByText(/^31,[23]%$/).length).toBeGreaterThan(0);
  cleanup();
  finti.righe.quote_items = { ...riga, prezzo_acquisto: 0 };
  monta({ ...computo, tipo: "classico" });
  expect((await screen.findAllByText("Costi delle voci non scritti")).length).toBeGreaterThan(0);
});

it("costo dalle righe: parziale se ne manca uno, senza opzionali né righe di sconto", () => {
  const riga = (x: Partial<RigaCosto>): RigaCosto => ({ quantity: 10, prezzo_acquisto: 5, is_optional: false, description: null, ...x });
  expect(costoDalleRighe([riga({}), riga({ is_optional: true }), riga({ prezzo_acquisto: null, description: "Sulle voci con IVA 10%" })], 100))
    .toEqual({ costo: 50, vociSenzaCosto: 0, marginePct: 50 });
  expect(costoDalleRighe([riga({}), riga({ prezzo_acquisto: 0 })], 100)).toEqual({ costo: 50, vociSenzaCosto: 1, marginePct: null });
  expect(costoDalleRighe([riga({}), riga({ quantity: 0 })], 100)).toMatchObject({ costo: 50, vociSenzaCosto: 1, marginePct: null });
  expect(costoDalleRighe([], 100)).toEqual({ costo: null, vociSenzaCosto: 0, marginePct: null });
});

it("venditore senza costi, margini e commesse: non li riceve e il popup non dice che non esistono", async () => {
  finti.permessi = { canEditPreventivi: true, canViewMarketingContacts: true };
  finti.righe = { fv_progetti: { id: "f", cliente_id: "c9", opportunita_crm_id: "o9", ordine_id: null } };
  monta({ ...computo, id: "f", tipo: "fotovoltaico", stato_raw: "emesso", stato_unif: "in_corso", firmaIgnota: true });
  expect(await screen.findByText("Contatto collegato, ma non visibile da qui")).toBeInTheDocument();
  expect(screen.getByText("Opportunità collegata, ma non visibile da qui")).toBeInTheDocument();
  expect(screen.getByText("Non visibile per il tuo ruolo")).toBeInTheDocument();
  expect(screen.queryByText("Nessuna commessa")).toBeNull();
  expect(screen.queryByText(/Collega quello che manca/)).toBeNull();
  expect(screen.getByRole("button", { name: "Stato commerciale: In corso" })).toBeInTheDocument();
  expect(finti.lette.join("\n")).toMatch(/fv_progetti/);
  expect(finti.lette.join("\n")).not.toMatch(/costo_(?!kwh)|costi|margine/);
});

it("amministratore con la scheda eliminata: lo dice, e propone di ricollegarla", async () => {
  finti.permessi = { ...finti.permessi, isAdmin: true };
  finti.righe = { sr_progetti: { id: "s", cliente_id: "c9", opportunita_id: "o9" } };
  monta({ ...computo, id: "s", tipo: "serramenti" });
  expect(await screen.findByText("La scheda del contatto non esiste più")).toBeInTheDocument();
  expect(screen.getByText("L'opportunità collegata non esiste più")).toBeInTheDocument();
  expect(screen.getAllByRole("link", { name: /Collega quello che manca/ }).length).toBeGreaterThan(0);
  expect(screen.queryByText(/ma non visibile da qui/)).toBeNull();
});

it("fotovoltaico: con la firma chiesta è «Inviato al cliente», con la data", async () => {
  finti.righe = { fv_progetti: { id: "f" } };
  monta({ ...computo, id: "f", tipo: "fotovoltaico", stato_raw: "emesso", stato_unif: "in_corso", inviatoIl: "2026-12-20T10:00:00Z" });
  expect(await screen.findByText("Firma chiesta al cliente il 20/12/2026.")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Stato commerciale: Inviato al cliente" })).toBeInTheDocument();
});

it("fotovoltaico in bozza: i dati dell'impianto sono nel popup e il bottone porta alla modifica", async () => {
  finti.righe = {
    fv_progetti: { id: "f", potenza_kwp: 6.3, payback_anni: 7.4, risparmio_anno1: 1840, numero_pannelli_scelti: 14, consumo_annuo_kwh: 5200, capienza_irpef_warning: "Reddito basso" },
    fv_componenti_progetto: { id: "c", descrizione: "Inverter ibrido", quantita: 1, prezzo_unitario_vendita: 0 },
  };
  monta({ ...computo, id: "f", tipo: "fotovoltaico", stato_raw: "bozza", href: "/azienda/marketing/fotovoltaico/f/modifica" });
  expect(await screen.findByText("6,3 kWp")).toBeInTheDocument();
  expect(screen.getByText("7,4 anni")).toBeInTheDocument();
  expect(screen.getByText("5.200 kWh")).toBeInTheDocument();
  expect(screen.getByText("Reddito basso")).toBeInTheDocument();
  expect(screen.getByText("Inverter ibrido")).toBeInTheDocument();
  expect(screen.queryByText("0,00 €")).toBeNull();
  expect(screen.getByRole("link", { name: "Modifica preventivo" })).toHaveAttribute("href", "/azienda/marketing/fotovoltaico/f/modifica");
});

it("un computo vinto a mano si riapre dal popup, agendo sul documento del cliente", async () => {
  finti.righe.quotes = { id: "q1", status: "accettata", signed_at: null, refused_at: null, total: 100 };
  monta({ ...computo, stato_unif: "vinto", stato_raw: "accettata", senzaFirma: true });
  const menu = await screen.findByRole("button", { name: "Stato commerciale: Vinta (Senza Firma digitale)" });
  await waitFor(() => expect(menu).toBeEnabled());
  fireEvent.keyDown(menu, { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitem", { name: "Riapri il preventivo" }));
  fireEvent.click(await screen.findByRole("button", { name: "Conferma" }));
  await waitFor(() => expect(sposta).toHaveBeenCalledWith(
    expect.objectContaining({ id: "q1", tipo: "classico" }), "in_corso", expect.objectContaining({ tabella: "quotes", da: "accettata", a: "bozza" })));
});

const firmata = { id: "q1", status: "accettata", signed_at: "2026-12-20T11:00:00Z", signed_by_name: "Mario Rossi", total: 100 };

it("il contratto caricato resta nel popup, si riapre, e il preventivo è «senza firma digitale»", async () => {
  finti.righe.quotes = { ...firmata, firma_modo: "carta", contratto_firmato: { bucket: "quote-pdfs", path: "a/contratti-carta/q1/1-c.pdf", name: "c.pdf" } };
  monta({ ...computo, stato_unif: "vinto", stato_raw: "accettata" });
  fireEvent.click(await screen.findByRole("button", { name: "Apri il contratto firmato" }));
  expect(finti.apri).toHaveBeenCalledWith("a/contratti-carta/q1/1-c.pdf", "quote-pdfs");
  expect(screen.getByText("Firmato su carta")).toBeInTheDocument();
  expect(screen.getByText("Vinta (Senza Firma digitale)")).toBeInTheDocument();
});

it("la firma fatta dal link si chiama «con Firma digitale»", async () => {
  finti.righe.quotes = { ...firmata, firma_modo: "digitale" };
  monta({ ...computo, stato_unif: "vinto", stato_raw: "accettata" });
  expect(await screen.findByText("Vinta con Firma digitale")).toBeInTheDocument();
});

it("serramento firmato ma documento non leggibile: mai dichiarata una firma digitale", async () => {
  finti.righe = { sr_progetti: { id: "s", firmato_il: "2026-11-21", stato: "accettato" } };
  monta({ ...computo, id: "s", tipo: "serramenti", stato_unif: "vinto", stato_raw: "accettato" });
  expect(await screen.findByText("21/11/2026")).toBeInTheDocument();
  expect(screen.getByText("Vinta (Senza Firma digitale)")).toBeInTheDocument();
  expect(screen.queryByText("Vinta con Firma digitale")).toBeNull();
});

it("«Stampa PDF» offre le versioni e mostra quella scelta", async () => {
  finti.genera.mockResolvedValue({ blob: new Blob(["%PDF-"]), nomeFile: "x.pdf" });
  URL.createObjectURL = vi.fn(() => "blob:x"); URL.revokeObjectURL = vi.fn();
  monta(computo);
  fireEvent.keyDown(await screen.findByRole("button", { name: "Stampa PDF" }), { key: "Enter" });
  expect(await screen.findAllByRole("menuitem")).toHaveLength(5);
  fireEvent.click(screen.getByRole("menuitem", { name: /Computo senza prezzi/ }));
  expect(await screen.findByText("Visore di x.pdf")).toBeInTheDocument();
  // «Stampa» usa la stampa dei PDF del browser: il riquadro c'è, fuori dallo schermo.
  expect(screen.getByTitle("Stampa")).toHaveAttribute("src", expect.stringMatching(/^blob:x/));
  expect(screen.getByRole("button", { name: "Stampa" })).toBeInTheDocument();
  expect(finti.genera).toHaveBeenCalledWith(expect.objectContaining({ tipo: "computo", id: "d", versione: "senza-prezzi" }));
});

it("chiuso con Esc, il cursore torna sul preventivo da cui si era aperto", async () => {
  function Elenco() {
    const [aperto, apri] = useState(false);
    return <><button onClick={() => apri(true)}>OFF-1 riga</button>{aperto && <AnteprimaHub r={computo} company="a" chiudi={() => apri(false)} />}</>;
  }
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><Elenco /></MemoryRouter></QueryClientProvider>);
  const riga = screen.getByRole("button", { name: "OFF-1 riga" });
  riga.focus();
  fireEvent.click(riga);
  fireEvent.keyDown(await screen.findByRole("dialog"), { key: "Escape" });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await waitFor(() => expect(riga).toHaveFocus());
});

it("computo scontato dopo l'invio: il popup mostra il totale di adesso e non lo segna vinto col prezzo vecchio", async () => {
  finti.righe.quotes = { id: "q1", status: "inviata", total: 1220, subtotal: 1000 };
  monta({ ...computo, stato_unif: "in_corso", stato_raw: "inviata", totale: 1098, computoCambiato: true });
  await screen.findByText(/Mario Rossi · Rossi Srl/);
  expect(screen.getAllByText(/1\.?098,00/).length).toBeGreaterThan(0);
  expect(screen.queryByText(/1\.?220,00/)).toBeNull();
  const menu = screen.getByRole("button", { name: /^Stato commerciale/ });
  await waitFor(() => expect(menu).toBeEnabled());
  fireEvent.keyDown(menu, { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitem", { name: /Segna come vinto/ }));
  expect((await screen.findByText(/Il computo è cambiato/)).parentElement).toHaveTextContent("Il computo è cambiato");
  expect(screen.getByRole("link", { name: "Apri il computo" })).toHaveAttribute("href", "/computo");
  expect(sposta).not.toHaveBeenCalled();
});
