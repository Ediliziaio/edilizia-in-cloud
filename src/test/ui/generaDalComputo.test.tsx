/**
 * «Genera dal computo» (31/10/2026: il computo si carica e si apre dal popup;
 * 14/11/2026: il file si legge con la stessa finestra di «Importa voci»).
 */
import { describe, expect, it, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { chiaveSospeso } from "@/lib/distinta/scelteInSospeso";
import type { ComputoCommessa } from "@/hooks/useComputoCommessa";

let computi: ComputoCommessa[];
let vociLette: unknown[] = [];
const salva = vi.hoisted(() => ({ mutate: vi.fn() }));

const contesto = vi.hoisted(() => ({ company: "c1", user: "u1", invoke: vi.fn(), rpc: vi.fn() }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: contesto.company }, user: { id: contesto.user } }) }));
const archivio = vi.hoisted(() => ({ righe: new Map<string, { raw: unknown; updated_at: string }>(), errore: false, scritture: 0 }));
vi.mock("@/hooks/usePianoRisorseComputo", () => ({ archivioRisorseComputo: (company: string, order: string, computo: string) => {
  const key = JSON.stringify([company, order, computo]);
  return { leggi: async () => { if (archivio.errore) throw new Error("Archivio non leggibile"); return archivio.righe.get(key) ?? { raw: null, updated_at: null }; },
    scrivi: async (raw: unknown, updatedAt: string | null) => { if ((archivio.righe.get(key)?.updated_at ?? null) !== updatedAt) return false; archivio.scritture++; archivio.righe.set(key, { raw, updated_at: String(archivio.scritture) }); return true; } };
} }));
const permessi = vi.hoisted(() => ({ listino: true }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canEditOrders: true, canViewOrderAmounts: true, canEditSettingsPricing: permessi.listino }) }));
vi.mock("@/hooks/useComputoCommessa", () => ({
  computoInLettura: (c: ComputoCommessa | null) => !!c && ["uploading", "extracting_text", "analyzing_ai", "validating"].includes(c.extraction_status),
  computoLetto: (c: ComputoCommessa | null) => !!c && ["review", "completed"].includes(c.extraction_status),
  useComputiCommessa: () => ({ data: computi, isLoading: false }),
  useVociComputo: () => ({ data: vociLette, isLoading: false }),
  useRiprovaLetturaComputo: () => ({ mutate: vi.fn(), isPending: false }),
  useSalvaComputoImportato: () => ({ mutate: salva.mutate, isPending: false }),
}));
const tabelle = vi.hoisted(() => ({
  fasi: [] as { id: string; name: string; position: number }[],
  articoli: [] as Record<string, unknown>[],
  fornitori: [] as { id: string; name: string }[],
  inseriti: [] as Record<string, unknown>[],
  erroreCatalogo: false,
}));
vi.mock("@/integrations/supabase/client", () => {
  const da = (tabella: string) => {
    const dati: Record<string, unknown[]> = { order_work_phases: tabelle.fasi, article_templates: tabelle.articoli, suppliers: tabelle.fornitori };
    const risposta = { data: (dati[tabella] ?? []) as unknown[], error: tabella === "article_templates" && tabelle.erroreCatalogo ? { message: "Catalogo temporaneamente indisponibile" } : null };
    const catena: Record<string, unknown> = {};
    for (const m of ["select", "eq", "neq", "gt", "order", "or", "limit", "not", "in"]) catena[m] = () => catena;
    let inserito: Record<string, unknown> | null = null;
    catena.insert = (r: Record<string, unknown>) => { inserito = { id: "nuovo-articolo", ...r }; tabelle.inseriti.push(inserito); return catena; };
    catena.single = () => Promise.resolve({ data: inserito, error: null });
    catena.then = (ok: (v: typeof risposta) => unknown) => Promise.resolve(risposta).then(ok);
    return catena;
  };
  return { supabase: { from: da, functions: { invoke: contesto.invoke }, rpc: contesto.rpc } };
});

import GeneraMaterialiDialog from "@/components/orders/materiali/GeneraMaterialiDialog";

const computo = (p: Partial<ComputoCommessa>): ComputoCommessa => ({
  id: "k1", titolo: "Computo esecutivo", file_name: "computo.pdf", file_type: "pdf", stato: "verificato",
  extraction_status: "review", extraction_error: null, extraction_method: "pdf_text", progresso: null, oggetto_lavori: null, committente: null,
  totale_dichiarato: null, totale_calcolato: null, controllo_totali: null, lavoro_pubblico: false, stazione_appaltante: null,
  cig: null, cup: null, ribasso_percentuale: null, oneri_sicurezza: null, created_at: null,
  variante_di: null, numero_variante: null, motivo_variante: null, contrattuale_dal: null, ...p,
});

/** Computo inventato, con una voce composta: nessun dato di clienti. */
const CSV = [
  "N.;Descrizione;U.M.;Quantità;Prezzo;Importo",
  "1;OPERE MURARIE;;;;",
  "1.1;Intonaco civile premiscelato spessore 2 cm;mq;100,00;24,00;2400,00",
  "1.2;Fornitura e posa in opera di piatto doccia 80x120, compreso piletta;cad;2,00;300,00;600,00",
  "1.3;Demolizione di tramezzi;mq;30,00;12,00;360,00",
].join("\n");

const apri = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <GeneraMaterialiDialog orderId="o1" orderCode="DEMO-1" open onOpenChange={() => {}} />
  </QueryClientProvider>,
);

beforeEach(() => { archivio.righe.clear(); archivio.errore = false; archivio.scritture = 0; contesto.company = "c1"; contesto.user = "u1"; contesto.rpc.mockReset().mockImplementation((nome, args) => Promise.resolve({ data: nome === "materiali_proposti_elenco" ? [] : { proposti: args?.p_righe?.length ?? 0, gia_decisi: 0, gia_articoli: 0 }, error: null })); contesto.invoke.mockReset().mockResolvedValue({ data: { proposte: [] }, error: null }); tabelle.erroreCatalogo = false; window.localStorage.clear(); computi = []; vociLette = []; tabelle.fasi = []; tabelle.articoli = []; tabelle.fornitori = []; tabelle.inseriti = []; permessi.listino = true; salva.mutate.mockReset(); });

describe("Genera dal computo", () => {
  it("senza computo apre la finestra di «Importa voci»: trascinamento, scelta e gli stessi formati", async () => {
    apri();
    expect(await screen.findByText("Trascina qui i file")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Genera dal computo" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Scegli file" })).toBeInTheDocument();
    const formati = within(screen.getByRole("list", { name: "Formati letti" })).getAllByRole("listitem").map((l) => l.textContent);
    expect(formati).toEqual(["PriMus (XPWE)", "PDF", "Excel", "CSV", "Word", "Foto"]);
    // La vecchia finestra (nome del computo, «Carica e leggi») non c'è più.
    expect(screen.queryByRole("button", { name: /Carica e leggi/ })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Nome del computo")).not.toBeInTheDocument();
  });

  it("legge il file, fa rivedere le voci e solo alla conferma salva il computo della commessa", async () => {
    apri();
    const input = await screen.findByLabelText("File da cui importare le voci") as HTMLInputElement;
    const file = new File([CSV], "computo-prova.csv", { type: "text/csv" });
    await act(async () => { fireEvent.change(input, { target: { files: [file] } }); });
    const avanti = await screen.findByRole("button", { name: "Avanti: materiali da 3 voci" }, { timeout: 3000 });
    expect(salva.mutate).not.toHaveBeenCalled();
    fireEvent.click(avanti);
    expect(salva.mutate).toHaveBeenCalledTimes(1);
    const [arg] = salva.mutate.mock.calls[0];
    expect(arg.voci.map((v: { descrizione: string }) => v.descrizione)).toEqual([
      "Intonaco civile premiscelato spessore 2 cm",
      "Fornitura e posa in opera di piatto doccia 80x120, compreso piletta",
      "Demolizione di tramezzi",
    ]);
    expect(arg.file[0]).toMatchObject({ formato: "CSV", via: "browser" });
    expect(arg.file[0].file.name).toBe("computo-prova.csv");
    expect(arg.sostituisce).toBeNull();
  });

  it("col computo letto lo nomina, lo fa aprire e «Carica un altro» riapre la stessa finestra", async () => {
    computi = [computo({})];
    apri();
    expect(await screen.findByText("Computo esecutivo")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Documento e misure" })).toBeInTheDocument();
    expect(screen.queryByText("Trascina qui i file")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Carica un altro/ }));
    expect(await screen.findByText("Trascina qui i file")).toBeInTheDocument();
    expect(screen.getByText(/«Computo esecutivo» resta archiviato/)).toBeInTheDocument();
  });

  it("mentre legge lo dice, senza chiedere un altro file", () => {
    computi = [computo({ extraction_status: "analyzing_ai", file_name: "lavori.pdf", titolo: null })];
    apri();
    expect(screen.getByText(/Sto leggendo «lavori.pdf»/)).toBeInTheDocument();
    expect(screen.queryByText("Trascina qui i file")).not.toBeInTheDocument();
  });

  it("se l'ultimo file non si è letto lo dice nella finestra e fa riprovare", async () => {
    computi = [computo({ extraction_status: "failed", extraction_error: "file vuoto", file_name: "rotto.pdf" })];
    apri();
    expect(await screen.findByRole("alert")).toHaveTextContent("«rotto.pdf») non si è letto: file vuoto");
    expect(screen.getByRole("button", { name: /Riprova la lettura/ })).toBeInTheDocument();
    expect(await screen.findByText("Trascina qui i file")).toBeInTheDocument();
  });

  it("dopo le voci, i materiali per fase: voce di provenienza, sicurezza, selezione per fase", async () => {
    computi = [computo({})];
    vociLette = [
      { id: "v1", codice_prezzario: "01.A10", descrizione_breve: "Intonaco civile premiscelato spessore 2 cm", unita_misura: "mq", quantita: 100, super_categoria: "Opere murarie" },
      { id: "v2", descrizione_breve: "Demolizione di tramezzi", unita_misura: "mq", quantita: 30, super_categoria: "Opere murarie" },
    ];
    apri();
    expect(await screen.findByText("Intonaco premiscelato di fondo")).toBeInTheDocument();
    expect(screen.getAllByText(/da 01\.A10 · Intonaco civile premiscelato/).length).toBeGreaterThan(0);
    expect(screen.getAllByLabelText("Da verificare").length).toBe(2);
    expect(screen.queryByLabelText(/70%/)).toBeNull();
    expect(screen.getByText(/Spessore 2 cm invece di 1,5/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Salva le proposte (2)" })).toBeEnabled();
    // A passi (17/11/2026): niente da controllare → si apre sui materiali; gli altri passi a un clic.
    const passi = screen.getByRole("tablist", { name: "Passi" });
    expect(within(passi).getByRole("tab", { name: /Materiali/ })).toHaveAttribute("aria-selected", "true");
    fireEvent.click(within(passi).getByRole("tab", { name: /Controllo/ }));
    expect(screen.getByText("Nei numeri del computo non c'è niente che non torni.")).toBeInTheDocument();
    fireEvent.click(within(passi).getByRole("tab", { name: /Fasi/ }));
    expect(screen.getByText("Opere murarie")).toBeInTheDocument();
    fireEvent.click(within(passi).getByRole("tab", { name: /Materiali/ }));
    expect(screen.queryByLabelText("Ricorda per i prossimi computi")).not.toBeInTheDocument();
    // Le ricette standard richiedono riscontri: nessuna riga selezionata senza revisione.
    fireEvent.click(screen.getByLabelText("Seleziona tutti i materiali"));
    fireEvent.click(screen.getByLabelText("Includi Paraspigolo"));
    expect(screen.getByRole("button", { name: "Salva le proposte (2)" })).toBeEnabled();
    // Tolto il paraspigolo, la finestra propone di ricordarlo per i prossimi computi.
    expect(screen.getByLabelText("Ricorda per i prossimi computi")).toBeChecked();
    expect(screen.getByLabelText("Ricorda per i prossimi computi").closest("label")).toHaveTextContent("«Intonaco premiscelato (1,5 cm)» senza Paraspigolo");
    fireEvent.click(screen.getByLabelText("Seleziona tutti i materiali"));
    expect(screen.getByRole("button", { name: "Salva le proposte (2)" })).toBeEnabled();
    fireEvent.click(screen.getByLabelText(/Seleziona i materiali di/));
    // Spenti restano proposte senza spunta: si salvano lo stesso, si decidono in Articoli.
    expect(screen.getByRole("button", { name: "Salva le proposte (2)" })).toBeEnabled();
    fireEvent.click(screen.getByText(/Voce per voce: che cosa nasce da ognuna/));
    expect(screen.getByText(/Demolizione, rimozione/)).toBeInTheDocument();
  });

  it("un computo senza capitoli («Opere edili» di riserva) va nelle fasi dei mestieri, senza creare una fase nuova", async () => {
    // Prova su Demo Azienda 2, 14/11/2026: 30 materiali finivano in «Opere edili (nuova)».
    tabelle.fasi = ["Intonaci e cartongessi", "Impianto idraulico", "Tinteggiature"].map((name, position) => ({ id: `f-${position}`, name, position }));
    computi = [computo({})];
    vociLette = [
      { id: "v1", descrizione_breve: "Controsoffitto in cartongesso con lastra da 12,5 mm", unita_misura: "mq", quantita: 35, super_categoria: "Opere edili", capitolo_nome: "Opere edili" },
      { id: "v2", descrizione_breve: "Fornitura e posa di vaso sospeso in ceramica", unita_misura: "cad", quantita: 2, super_categoria: "Opere edili", capitolo_nome: "Opere edili" },
      { id: "v3", descrizione_breve: "Fornitura di sacchi di sabbia lavata", unita_misura: "cad", quantita: 10, super_categoria: "Opere edili", capitolo_nome: "Opere edili" },
    ];
    apri();
    expect(await screen.findByText("Lastra in cartongesso")).toBeInTheDocument();
    // Ogni fase ha la sua spunta; il numero dei materiali è nella stessa riga.
    const fasi = screen.getAllByLabelText(/^Seleziona i materiali di /).map((e) => {
      const nome = e.getAttribute("aria-label")!.replace("Seleziona i materiali di ", "");
      const righe = e.closest("tbody")!.querySelectorAll("[data-materiale]").length;
      return `${nome} · ${righe}`;
    });
    expect(fasi).toEqual(expect.arrayContaining(["Intonaci e cartongessi · 5", "Impianto idraulico · 1", "Opere edili (nuova) · 1"]));
    expect(fasi).toHaveLength(3);
  });

  it("voce per voce: oneri di sicurezza e spese generali restano da chiarire, il subappalto è una ditta, nessun articolo improprio", async () => {
    computi = [computo({})];
    vociLette = [
      { id: "v1", numero_ordine: "1", descrizione_breve: "Fornitura di battiscopa in gres porcellanato h 8 cm", unita_misura: "m", quantita: 40, super_categoria: "Pavimenti" },
      { id: "v2", numero_ordine: "2", descrizione_breve: "Oneri di sicurezza", unita_misura: "a corpo", quantita: 1, a_corpo: true, super_categoria: "Sicurezza" },
      { id: "v3", numero_ordine: "3", descrizione_breve: "Spese generali e imprevisti", unita_misura: "a corpo", quantita: 1, a_corpo: true, super_categoria: "Varie" },
      { id: "v4", numero_ordine: "4", descrizione_breve: "Realizzazione di impianto elettrico completo affidato a ditta specializzata", unita_misura: "a corpo", quantita: 1, a_corpo: true, super_categoria: "Impianti" },
    ];
    apri();
    await screen.findByRole("tab", { name: /Controllo/ });
    fireEvent.click(screen.getByRole("tab", { name: /Materiali/ }));
    expect(await screen.findByText("Battiscopa in gres porcellanato h 8 cm")).toBeInTheDocument();
    // Le voci generiche non finiscono fra quelle «da scomporre» (cioè all'AI).
    expect(screen.queryByRole("region", { name: "Voci da scomporre" })).not.toBeInTheDocument();
    const elenco = screen.getByText(/Voce per voce: che cosa nasce da ognuna/).closest("details")!;
    expect(within(elenco).getByText("Oneri di sicurezza").closest("li")).toHaveTextContent("Voce economica + Da chiarire");
    expect(within(elenco).getByText(/impianto elettrico completo/).closest("li")).toHaveTextContent("Ditta esterna");
    expect(within(elenco).getByText(/^Fornitura di battiscopa/).closest("li")).toHaveTextContent("Materiale da fornire");
    // Nel controllo: le domande a cui rispondere prima di comprare, con il rimando alla voce.
    fireEvent.click(screen.getByRole("tab", { name: /Controllo/ }));
    const daChiarire = screen.getByRole("region", { name: "Voci da chiarire" });
    expect(daChiarire).toHaveTextContent("Da chiarire prima di comprare (2)");
    expect(daChiarire).toHaveTextContent(/serve l'elenco degli apprestamenti/);
    expect(within(daChiarire).getByRole("button", { name: "Apri voce 3" })).toBeInTheDocument();
  });

  it("chiusa a metà e riaperta: ritrova la riga spenta e lo dice; «Ricomincia da capo» la riaccende", async () => {
    computi = [computo({})];
    vociLette = [{ id: "v1", descrizione_breve: "Fornitura di battiscopa in gres porcellanato h 8 cm", unita_misura: "m", quantita: 40, super_categoria: "Pavimenti" }];
    const prima = apri();
    const casella = async () => within((await screen.findByText("Battiscopa in gres porcellanato h 8 cm")).closest("tr")!).getAllByRole("checkbox")[0];
    expect(await casella()).toBeChecked();
    fireEvent.click(await casella());
    expect(await casella()).not.toBeChecked();
    prima.unmount();
    apri();
    expect(await casella()).not.toBeChecked();
    expect(screen.getByRole("status")).toHaveTextContent(/Riprese le scelte che avevi lasciato/);
    fireEvent.click(screen.getByRole("button", { name: "Ricomincia da capo" }));
    expect(await casella()).toBeChecked();
    expect(window.localStorage.getItem(chiaveSospeso("c1", "u1", "o1", "k1"))).toBeNull();
  });

  it("l'articolo si sceglie nella riga fra quelli simili: prezzo, fornitore, confezioni e totale cambiano", async () => {
    tabelle.fornitori = [{ id: "f1", name: "Edilmarket" }];
    tabelle.articoli = [
      { id: "a1", name: "Adesivo cementizio C2TE sacco 25 kg", unit_of_measure: "sacco", supplier_id: "f1", prezzo_acquisto_netto: 9.5 },
      { id: "a2", name: "Adesivo cementizio bianco C2 sacco 25 kg", unit_of_measure: "sacco", supplier_id: "f1", prezzo_acquisto_netto: 11 },
    ];
    computi = [computo({})];
    vociLette = [{ id: "v1", descrizione_breve: "Pavimento in gres porcellanato 60x60", unita_misura: "mq", quantita: 45, super_categoria: "Pavimenti" }];
    apri();
    expect(await screen.findByText("Adesivo cementizio per piastrelle")).toBeInTheDocument();
    const riga = () => screen.getByText("Adesivo cementizio per piastrelle").closest("tr")!;
    // Simile ma non abbastanza da collegarlo da solo: si propone, in confezioni d'uso comune.
    expect(riga()).toHaveTextContent("Scegli fra 2 simili");
    expect(riga()).toHaveTextContent("8 sacco");
    fireEvent.click(within(riga()).getByRole("button", { name: /Scegli l'articolo di Adesivo cementizio per piastrelle/ }));
    const scelta = screen.getByRole("list", { name: "Abbinamenti possibili" });
    expect(within(scelta).getAllByRole("button").length).toBe(2);
    fireEvent.click(within(scelta).getByText("Adesivo cementizio bianco C2 sacco 25 kg"));
    expect(riga()).toHaveTextContent("Adesivo cementizio bianco C2 sacco 25 kg");
    expect(riga()).toHaveTextContent("Edilmarket");
    expect(riga()).toHaveTextContent("88,00 €"); // 8 sacchi × 11 €
    // La scelta a mano si ricorda per i prossimi computi.
    expect(screen.getByLabelText("Ricorda per i prossimi computi").closest("label")).toHaveTextContent("«Adesivo cementizio per piastrelle» → Adesivo cementizio bianco C2 sacco 25 kg");
    // I filtri come pastiglie: senza articolo restano le piastrelle e lo stucco.
    fireEvent.click(screen.getByRole("button", { name: /^Senza articolo 2$/ }));
    expect(screen.queryByText("Adesivo cementizio per piastrelle")).not.toBeInTheDocument();
    expect(screen.getByText("Stucco per fughe")).toBeInTheDocument();
  });

  it("«Aggiungi al catalogo» crea l'articolo documentato, lo collega e lo ricorda senza inventare confezioni", async () => {
    preparaBattiscopa(); apri();
    const riga = await rigaBattiscopa();
    fireEvent.click(within(riga).getByRole("button", { name: /Scegli l'articolo di Battiscopa/ }));
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Aggiungi «Battiscopa in gres porcellanato h 8 cm» al catalogo" })); });
    expect(tabelle.inseriti[0]).toMatchObject({ company_id: "c1", name: "Battiscopa in gres porcellanato h 8 cm", unit_of_measure: "m" });
    expect(await within(riga).findByRole("button", { name: "Cambia l'articolo di Battiscopa in gres porcellanato h 8 cm" })).toBeInTheDocument();
    expect(screen.getByLabelText("Ricorda per i prossimi computi").closest("label")).toHaveTextContent("«Battiscopa in gres porcellanato h 8 cm» → Battiscopa in gres porcellanato h 8 cm");
  });

  it("senza il permesso del listino «Aggiungi al catalogo» non c'è (il database lo rifiuterebbe)", async () => {
    // Prova su Demo Azienda 2, 14/11/2026: «Non hai i permessi per questa operazione».
    permessi.listino = false;
    computi = [computo({})];
    vociLette = [{ id: "v1", descrizione_breve: "Pavimento in gres porcellanato 60x60", unita_misura: "mq", quantita: 45, super_categoria: "Pavimenti" }];
    apri();
    expect(await screen.findByText("Adesivo cementizio per piastrelle")).toBeInTheDocument();
    const riga = screen.getByText("Adesivo cementizio per piastrelle").closest("tr")!;
    fireEvent.click(within(riga).getByRole("button", { name: /Scegli l'articolo di Adesivo cementizio per piastrelle/ }));
    expect(screen.getByRole("button", { name: /Nessun articolo/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /al catalogo/ })).not.toBeInTheDocument();
  });
});


it("apre il Controllo anche quando mancano chiarimenti semantici ma i numeri quadrano", async () => {
  computi = [computo({})];
  vociLette = [{ id: "v1", numero_ordine: "1", descrizione_breve: "Spese generali e imprevisti", unita_misura: "a corpo", quantita: 1, a_corpo: true, super_categoria: "Varie" }];
  apri();
  const tab = await screen.findByRole("tab", { name: /Controllo/ });
  expect(tab).toHaveAttribute("aria-selected", "true");
  expect(within(tab).queryByLabelText("Niente da controllare")).toBeNull();
  expect(screen.getByRole("region", { name: "Voci da chiarire" })).toBeVisible();
});

it("propone le fasi con AI solo dopo un click esplicito, senza chiamate all’apertura", async () => {
  computi = [computo({})];
  tabelle.fasi = [{ id: "fase-1", name: "Opere speciali", position: 0 }];
  vociLette = [{ id: "v1", descrizione_breve: "Fornitura battiscopa in gres h8", unita_misura: "m", quantita: 10, super_categoria: "Capitolo da associare" }];
  apri(); await screen.findByRole("tab", { name: /Fasi/ });
  expect(contesto.invoke).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("tab", { name: /Fasi/ }));
  fireEvent.click(screen.getByRole("button", { name: "Proponi fasi con l’AI" }));
  await vi.waitFor(() => expect(contesto.invoke).toHaveBeenCalledTimes(1));
  expect(contesto.invoke).toHaveBeenCalledWith("distinta-proponi-fasi", expect.objectContaining({ body: expect.objectContaining({ company_id: "c1", order_id: "o1" }) }));
});

it("un catalogo non letto viene segnalato e può essere ricaricato senza inventare assenze", async () => {
  computi = [computo({})]; tabelle.erroreCatalogo = true;
  vociLette = [{ id: "v1", descrizione_breve: "Fornitura battiscopa in gres h8", unita_misura: "m", quantita: 10, super_categoria: "Pavimenti" }];
  apri();
  expect(await screen.findByText("Il catalogo è incompleto: alcuni dati non sono stati letti. I materiali restano proposte e le corrispondenze potrebbero mancare.")).toBeVisible();
  tabelle.erroreCatalogo = false;
  fireEvent.click(screen.getByRole("button", { name: "Riprova catalogo" }));
  await vi.waitFor(() => expect(screen.queryByText("Il catalogo è incompleto: alcuni dati non sono stati letti. I materiali restano proposte e le corrispondenze potrebbero mancare.")).toBeNull());
});

const preparaBattiscopa = () => {
  computi = [computo({ provenienze_importazione: [{ ordine: 0, documento_ref: "Doc QA", posizione_ref: "Riga 7", provenienza_documentale: { file: "computo-qa.xlsx", foglio: "Opere", cella: "D7", versione: 2 } }] })];
  vociLette = [{ id: "v1", ordine: 0, codice_prezzario: "QA.01", descrizione_breve: "Fornitura di battiscopa in gres porcellanato h 8 cm", unita_misura: "m", quantita: 40, super_categoria: "Pavimenti" }];
};
const rigaBattiscopa = async () => (await screen.findByText("Battiscopa in gres porcellanato h 8 cm")).closest("tr")!;
const apriRettifica = async () => { const r = await rigaBattiscopa(); fireEvent.click(within(r).getByText("Rettifica il fabbisogno")); return within(r).getByRole("group", { name: /Rettifica di/ }); };

it("mostra il calcolo e la posizione originale senza percentuali di probabilità", async () => {
  preparaBattiscopa(); apri();
  const r = await rigaBattiscopa(); fireEvent.click(within(r).getByText("Origine e calcolo"));
  expect(r).toHaveTextContent("computo-qa.xlsx · Foglio Opere · Cella D7 · 2");
  expect(r).toHaveTextContent("Quantità tecnica netta: 40 m");
  expect(r).toHaveTextContent("Calcolo: 40 × 1 × 1");
  expect(r).toHaveTextContent("Regola di calcolo v1");
  expect(r.querySelectorAll("[data-evidenza-materiale]").length).toBe(1);
  expect(r.querySelector("[data-evidenza-materiale]")).not.toHaveTextContent(/\d+%/);
});

it("rettifica prima delle confezioni, richiede nuova selezione e salva l’audit senza modificare il computo", async () => {
  preparaBattiscopa(); apri(); const g = await apriRettifica();
  fireEvent.change(within(g).getByLabelText(/Quantità tecnica netta/), { target: { value: "50" } });
  fireEvent.change(within(g).getByLabelText(/Sfrido/), { target: { value: "10" } });
  fireEvent.change(within(g).getByLabelText("Motivazione della rettifica"), { target: { value: "Rilievo aggiornato" } });
  fireEvent.change(within(g).getByLabelText("Fonte tecnica della rettifica"), { target: { value: "Misura tecnico QA" } });
  expect(g).toHaveTextContent("Dopo: 50 nette, 55 lorde");
  fireEvent.click(within(g).getByRole("button", { name: "Applica la rettifica" }));
  const r = await rigaBattiscopa(); expect(r).toHaveTextContent("55 m");
  expect(within(r).getByRole("checkbox")).not.toBeChecked();
  fireEvent.click(within(r).getByRole("checkbox"));
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Salva le proposte (1)" })); });
  await vi.waitFor(() => expect(contesto.rpc).toHaveBeenCalledWith("materiali_proponi", expect.anything()));
  const saved = contesto.rpc.mock.calls.find(c => c[0] === "materiali_proponi")![1].p_righe[0];
  expect(saved).toMatchObject({ quantita_calcolata: 55, consigliata: true, origini: [expect.objectContaining({ rettifica_fabbisogno: expect.objectContaining({ quantita_netta: 50, sfrido_percentuale: 10, utente: "u1", motivazione: "Rilievo aggiornato" }) })] });
  expect(vociLette[0]).toMatchObject({ quantita: 40 });
});

it("fornitura del committente: mantiene la quantità tecnica, impedisce acquisto e salvataggio a quantità zero", async () => {
  preparaBattiscopa(); apri(); const g = await apriRettifica();
  fireEvent.change(within(g).getByLabelText("Responsabile della fornitura"), { target: { value: "committente" } });
  fireEvent.change(within(g).getByLabelText("Motivazione della rettifica"), { target: { value: "Acquisto a carico del cliente" } });
  fireEvent.click(within(g).getByRole("button", { name: "Applica la rettifica" }));
  const r = await rigaBattiscopa(); expect(within(r).getByRole("checkbox")).toBeDisabled();
  fireEvent.click(screen.getByLabelText("Seleziona tutti i materiali"));
  expect(within(r).getByRole("checkbox")).not.toBeChecked();
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Salva le proposte (1)" })); });
  await vi.waitFor(() => expect(contesto.rpc).toHaveBeenCalledWith("materiali_proponi", expect.objectContaining({ p_righe: [] })));
});

it("un cambio di azienda o attore non eredita le scelte e una fonte cambiata sospende la rettifica", async () => {
  preparaBattiscopa(); const prima = apri(); const g = await apriRettifica();
  fireEvent.change(within(g).getByLabelText(/Quantità tecnica netta/), { target: { value: "50" } });
  fireEvent.change(within(g).getByLabelText("Motivazione della rettifica"), { target: { value: "Rilievo" } });
  fireEvent.click(within(g).getByRole("button", { name: "Applica la rettifica" }));
  prima.unmount();
  contesto.company = "c2"; const seconda = apri();
  expect(await rigaBattiscopa()).not.toHaveTextContent("Rettifica manuale: Rilievo"); seconda.unmount();
  contesto.company = "c1"; contesto.user = "u2"; const terza = apri();
  expect(await rigaBattiscopa()).not.toHaveTextContent("Rettifica manuale: Rilievo"); terza.unmount();
  contesto.user = "u1";
  vociLette = [{ ...(vociLette[0] as Record<string, unknown>), quantita: 60 }]; apri();
  const r = await rigaBattiscopa(); expect(r).toHaveTextContent("Rettifica sospesa");
  expect(within(r).getByRole("checkbox")).toBeDisabled();
  fireEvent.click(within(r).getByText("Rettifica il fabbisogno"));
  fireEvent.click(within(r).getByRole("button", { name: "Ripristina il calcolo originale" }));
  expect(within(await rigaBattiscopa()).getByRole("checkbox")).toBeEnabled();
});

it("ignora una risposta AI in ritardo quando cambia azienda e non la richiede da sola nella nuova azienda", async () => {
  computi = [computo({})]; tabelle.fasi = [{ id: "f1", name: "Opere speciali", position: 0 }];
  vociLette = [{ id: "v1", descrizione_breve: "Fornitura battiscopa gres", unita_misura: "m", quantita: 10, super_categoria: "Capitolo incerto" }];
  let risolvi!: (x: unknown) => void; contesto.invoke.mockImplementationOnce(() => new Promise(resolve => { risolvi = resolve; }));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const componente = () => <QueryClientProvider client={client}><GeneraMaterialiDialog orderId="o1" open onOpenChange={vi.fn()} /></QueryClientProvider>;
  const view = render(componente()); await screen.findByRole("tab", { name: /Fasi/ });
  fireEvent.click(screen.getByRole("tab", { name: /Fasi/ })); fireEvent.click(screen.getByRole("button", { name: "Proponi fasi con l’AI" }));
  await vi.waitFor(() => expect(contesto.invoke).toHaveBeenCalledTimes(1)); contesto.company = "c2"; view.rerender(componente());
  await act(async () => risolvi({ data: { proposte: [{ capitolo: "Capitolo incerto", fase_id: "f1", motivo: "RISPOSTA VECCHIA" }] }, error: null }));
  expect(screen.queryByText("RISPOSTA VECCHIA")).toBeNull(); expect(contesto.invoke).toHaveBeenCalledTimes(1);
});


it("non crea un articolo da una ricetta ancora da verificare", async () => {
  computi = [computo({})]; vociLette = [{ id: "v1", descrizione_breve: "Pavimento in gres porcellanato 60x60", unita_misura: "mq", quantita: 45, super_categoria: "Pavimenti" }];
  apri(); const r = (await screen.findByText("Adesivo cementizio per piastrelle")).closest("tr")!;
  fireEvent.click(within(r).getByRole("button", { name: /Scegli l'articolo/ }));
  expect(screen.queryByRole("button", { name: /Aggiungi.*al catalogo/ })).toBeNull();
  expect(tabelle.inseriti).toEqual([]);
});

it("riprende la rettifica dalle proposte salvate ma non riconferma la selezione", async () => {
  preparaBattiscopa(); const prima = apri(); const g = await apriRettifica();
  fireEvent.change(within(g).getByLabelText(/Quantità tecnica netta/), { target: { value: "50" } });
  fireEvent.change(within(g).getByLabelText("Motivazione della rettifica"), { target: { value: "Rilievo salvato" } });
  fireEvent.click(within(g).getByRole("button", { name: "Applica la rettifica" }));
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Salva le proposte (1)" })));
  const saved = contesto.rpc.mock.calls.find(c => c[0] === "materiali_proponi")![1].p_righe[0]; prima.unmount(); window.localStorage.clear();
  contesto.rpc.mockImplementation((name: string) => Promise.resolve({ data: name === "materiali_proposti_elenco" ? [{ origini: saved.origini }] : [], error: null }));
  apri(); const r = await rigaBattiscopa(); await vi.waitFor(() => expect(r).toHaveTextContent("Rettifica manuale: Rilievo salvato"));
  expect(within(r).getByRole("checkbox")).not.toBeChecked();
});

it("un errore nella lettura delle rettifiche precedenti impedisce di sovrascrivere le proposte", async () => {
  preparaBattiscopa(); contesto.rpc.mockResolvedValue({ data: null, error: { message: "Rettifiche non disponibili" } }); apri();
  expect(await screen.findByText("Le rettifiche salvate non sono state lette. Riprova prima di sostituire le proposte.")).toBeVisible();
  expect(screen.getByRole("button", { name: "Salva le proposte (1)" })).toBeDisabled();
  expect(contesto.rpc.mock.calls.every(c => c[0] === "materiali_proposti_elenco")).toBe(true);
});

it("l’esclusione del committente resta sul computo dopo salvataggio senza articoli e riapertura da altro dispositivo", async () => {
  preparaBattiscopa(); const prima = apri(); const g = await apriRettifica();
  fireEvent.change(within(g).getByLabelText("Responsabile della fornitura"), { target: { value: "committente" } });
  fireEvent.change(within(g).getByLabelText("Motivazione della rettifica"), { target: { value: "Fornisce il cliente" } });
  fireEvent.click(within(g).getByRole("button", { name: "Applica la rettifica" }));
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Salva le proposte (1)" })));
  expect(contesto.rpc).toHaveBeenCalledWith("materiali_proponi", expect.objectContaining({ p_righe: [] }));
  expect(archivio.scritture).toBe(1); prima.unmount(); window.localStorage.clear();
  apri(); const r = await rigaBattiscopa(); await vi.waitFor(() => expect(r).toHaveTextContent("Fornisce il cliente"));
  expect(within(r).getByRole("checkbox")).toBeDisabled(); expect(within(r).getByRole("checkbox")).not.toBeChecked();
});

it("la lettura dell’archivio fallita blocca il salvataggio e il retry non perde le scelte", async () => {
  preparaBattiscopa(); archivio.errore = true; apri();
  expect(await screen.findByText("Le rettifiche salvate non sono state lette. Riprova prima di sostituire le proposte.")).toBeVisible();
  expect(screen.getByRole("button", { name: "Salva le proposte (1)" })).toBeDisabled();
  archivio.errore = false; fireEvent.click(screen.getByRole("button", { name: "Riprova la lettura" }));
  await vi.waitFor(() => expect(screen.getByRole("button", { name: "Salva le proposte (1)" })).toBeEnabled());
  expect(archivio.scritture).toBe(0); expect(contesto.rpc.mock.calls.every(c => c[0] === "materiali_proposti_elenco")).toBe(true);
});

it("l’errore dopo il CAS conserva la rettifica esclusa e non la perde alla riapertura", async () => {
  preparaBattiscopa(); const prima = apri(); const g = await apriRettifica();
  fireEvent.change(within(g).getByLabelText("Responsabile della fornitura"), { target: { value: "recupero" } });
  fireEvent.change(within(g).getByLabelText("Motivazione della rettifica"), { target: { value: "Materiale già recuperato" } });
  fireEvent.click(within(g).getByRole("button", { name: "Applica la rettifica" }));
  contesto.rpc.mockResolvedValue({ data: null, error: { message: "Salvataggio proposte interrotto" } });
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Salva le proposte (1)" })));
  expect(archivio.scritture).toBe(1); expect(window.localStorage.length).toBeGreaterThan(0);
  prima.unmount(); window.localStorage.clear(); contesto.rpc.mockResolvedValue({ data: [], error: null }); apri();
  const r = await rigaBattiscopa(); await vi.waitFor(() => expect(r).toHaveTextContent("Materiale già recuperato"));
  expect(within(r).getByRole("checkbox")).toBeDisabled();
});

it("il ripristino salva un piano vuoto e non eredita la vecchia rettifica dalle origini", async () => {
  preparaBattiscopa(); const prima = apri(); const g = await apriRettifica();
  fireEvent.change(within(g).getByLabelText("Responsabile della fornitura"), { target: { value: "committente" } });
  fireEvent.change(within(g).getByLabelText("Motivazione della rettifica"), { target: { value: "Fornitura esterna" } });
  fireEvent.click(within(g).getByRole("button", { name: "Applica la rettifica" }));
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Salva le proposte (1)" })));
  fireEvent.click((await rigaBattiscopa()).querySelectorAll('summary')[1]);
  fireEvent.click(screen.getByRole("button", { name: "Ripristina il calcolo originale" }));
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Salva le proposte (1)" })));
  const raw = [...archivio.righe.values()][0].raw as { _rettifiche_fabbisogno_v1: { correzioni: unknown; revisione: number } };
  expect(raw._rettifiche_fabbisogno_v1).toMatchObject({ correzioni: {}, revisione: 2 });
  prima.unmount(); window.localStorage.clear(); apri(); const r = await rigaBattiscopa();
  await vi.waitFor(() => expect(within(r).getByRole("checkbox")).toBeEnabled());
  expect(r).not.toHaveTextContent("Fornitura esterna");
});

it("il nuovo utente della stessa azienda non eredita il consenso all’AI", async () => {
  computi = [computo({})]; tabelle.fasi = [{ id: "f1", name: "Opere speciali", position: 0 }];
  vociLette = [{ id: "v1", descrizione_breve: "Fornitura battiscopa gres", unita_misura: "m", quantita: 10, super_categoria: "Capitolo incerto" }];
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const componente = () => <QueryClientProvider client={client}><GeneraMaterialiDialog orderId="o1" open onOpenChange={vi.fn()} /></QueryClientProvider>;
  const view = render(componente()); await screen.findByRole("tab", { name: /Fasi/ });
  fireEvent.click(screen.getByRole("tab", { name: /Fasi/ })); fireEvent.click(screen.getByRole("button", { name: "Proponi fasi con l’AI" }));
  await vi.waitFor(() => expect(contesto.invoke).toHaveBeenCalledTimes(1)); contesto.user = "u2"; view.rerender(componente());
  expect(contesto.invoke).toHaveBeenCalledTimes(1); expect(screen.getByRole("button", { name: "Proponi fasi con l’AI" })).toBeEnabled();
});

async function conflittoTraDispositivi() {
  preparaBattiscopa(); const prima = apri(); const g = await apriRettifica();
  fireEvent.change(within(g).getByLabelText(/Quantità tecnica netta/), { target: { value: "50" } });
  fireEvent.change(within(g).getByLabelText("Motivazione della rettifica"), { target: { value: "Rilievo locale" } });
  fireEvent.change(within(g).getByLabelText("Fonte tecnica della rettifica"), { target: { value: "Tavola locale" } });
  fireEvent.change(within(g).getByLabelText(/Sfrido/), { target: { value: "0" } });
  expect(within(g).getByRole("button", { name: "Applica la rettifica" })).toBeEnabled();
  fireEvent.click(within(g).getByRole("button", { name: "Applica la rettifica" }));
  expect(await rigaBattiscopa()).toHaveTextContent("Rettifica manuale: Rilievo locale");
  await vi.waitFor(() => expect(window.localStorage.length).toBeGreaterThan(0)); prima.unmount();
  const key = chiaveSospeso("c1", "u1", "o1", "k1");
  expect(window.localStorage.getItem(key)).not.toBeNull();
  const bozza = JSON.parse(window.localStorage.getItem(key)!);
  const [chiave, c] = Object.entries(bozza.correzioni)[0] as [string, Record<string, unknown>];
  archivio.righe.set(JSON.stringify(["c1", "o1", "k1"]), { updated_at: "server-2", raw: {
    _rettifiche_fabbisogno_v1: { versione: 1, revisione: 1, company_id: "c1", order_id: "o1", computo_id: "k1", salvato_da: "u2", salvato_il: new Date().toISOString(),
      correzioni: { [chiave]: { ...c, quantita_netta: 70, motivazione: "Rilievo salvato da altro dispositivo", fonte_tecnica: "Tavola server", utente: "u2" } } },
  } });
  return apri();
}

it("una bozza diversa dal piano salvato blocca Salva anche dopo riapertura, poi consente di usare il piano salvato", async () => {
  const prima = await conflittoTraDispositivi();
  const regione = await screen.findByRole("region", { name: "Rettifiche diverse tra dispositivo e computo" });
  expect(regione).toHaveTextContent("Rilievo locale"); expect(regione).toHaveTextContent("Rilievo salvato da altro dispositivo");
  expect(screen.getByRole("button", { name: "Salva le proposte (1)" })).toBeDisabled();
  expect(contesto.rpc.mock.calls.every(c => c[0] === "materiali_proposti_elenco")).toBe(true);
  prima.unmount(); apri(); await screen.findByRole("region", { name: "Rettifiche diverse tra dispositivo e computo" });
  expect(screen.getByRole("button", { name: "Salva le proposte (1)" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Usa rettifica salvata" }));
  expect(screen.queryByRole("region", { name: "Rettifiche diverse tra dispositivo e computo" })).toBeNull();
  const r = await rigaBattiscopa(); expect(r).toHaveTextContent("70 m"); expect(within(r).getByRole("checkbox")).not.toBeChecked();
  expect(screen.getByRole("button", { name: "Salva le proposte (1)" })).toBeEnabled(); expect(vociLette[0]).toMatchObject({ quantita: 40 });
});

it("usa la bozza locale solo dopo decisione esplicita, senza preselezionarla né modificare la voce originaria", async () => {
  await conflittoTraDispositivi(); await screen.findByRole("region", { name: "Rettifiche diverse tra dispositivo e computo" });
  fireEvent.click(screen.getByRole("button", { name: "Usa bozza locale" }));
  const r = await rigaBattiscopa(); expect(r).toHaveTextContent("50 m"); expect(within(r).getByRole("checkbox")).not.toBeChecked();
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Salva le proposte (1)" })));
  expect(contesto.rpc).toHaveBeenCalledWith("materiali_proponi", expect.objectContaining({ p_righe: [expect.objectContaining({ quantita_calcolata: 50, consigliata: false })] }));
  const piano = ([...archivio.righe.values()][0].raw as { _rettifiche_fabbisogno_v1: { correzioni: Record<string, { quantita_netta: number }> } })._rettifiche_fabbisogno_v1;
  expect(Object.values(piano.correzioni)[0].quantita_netta).toBe(50); expect(vociLette[0]).toMatchObject({ quantita: 40 });
});
