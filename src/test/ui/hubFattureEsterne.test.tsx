import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, within, waitFor } from "@testing-library/react";
import { MemoryRouter, Routes, Route, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import "@testing-library/jest-dom/vitest";
import sorgenteRotte from "@/routes/companyRoutes.tsx?raw";
import sorgenteMenu from "@/lib/sidebarConfig.ts?raw";
import { TIPI_ELENCO_FATTURE } from "@/lib/fatturazione/filtriDocumenti";

// Chi fattura con un altro programma vede l'hub fatture nativo, con le sue fatture
// importate, ma non crea documenti.
const s = vi.hoisted(() => ({
  mobile: false,
  paginaPrimaDeiDettagli: false,
  anagrafica: vi.fn(async () => null),
  conteggi: vi.fn(),
  mesi: vi.fn(),
  esterna: true,
  manage:true,
  conMemoria: false,
  filtri: [] as Record<string, unknown>[],
  documenti: [] as Record<string, unknown>[],
}));

vi.mock("@/contexts/BillingModeContext", () => ({
  useBillingMode: () => ({ mode: s.esterna ? "external" : "native", isExternal: s.esterna, isNative: !s.esterna, isLoading: false }),
}));
vi.mock("@/hooks/usePermissions",()=>({usePermissions:()=>({canManagePayments:s.manage,canViewBilling:s.manage})}));
vi.mock("@/components/fatturazione/CollegaEmessaDialog",()=>({CollegaEmessaDialog:({doc}:{doc:{numero:string}|null})=>doc?<p>Collegamento commessa per {doc.numero}</p>:null}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "c1" }, user: s.conMemoria ? { id: "u1" } : undefined }) }));
vi.mock("@/hooks/useIsMobile", () => ({ useIsMobile: () => s.mobile }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => s.mobile }));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "c1" }));
vi.mock("@/hooks/useSubscriptionLimits", () => ({ useSubscriptionLimits: () => ({ isScopriPlan: false }) }));
vi.mock("@/hooks/useAnagraficaAzienda", () => ({ useLeggiAnagraficaAzienda: () => s.anagrafica }));
vi.mock("@/hooks/useShipmentDDTPDF", () => ({ useShipmentDDTPDF: () => ({ generate: vi.fn(), uploadAndAttach: vi.fn(), isUploading: false }) }));
vi.mock("@/hooks/billing/useDocumentCounts", () => ({ useDocumentCounts: (enabled: boolean) => { s.conteggi(enabled); return { data: { fatture: 1, proforma: 0, nota_credito: 0, ddt: 0, preventivo: 0, annullate: 0, cestinati: 0 } }; } }));
vi.mock("@/hooks/billing/useMonthlyTimeline", () => ({ useMonthlyTimeline: (_tipi: unknown, _anno: number, options: { enabled: boolean }) => { s.mesi(options.enabled); return { data: [] as unknown[] }; } }));
vi.mock("@/hooks/useDocumentiFiscali", () => ({
  useDocumentiFiscali: (filtri: Record<string, unknown>, separa = false) => {
    s.paginaPrimaDeiDettagli = separa;
    s.filtri.push(filtri);
    return { data: { documenti: s.documenti, total: s.documenti.length }, isLoading: false, isError: false, isFetching: false, refetch: vi.fn() };
  },
  useDeleteDocumento: () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false }),
  useRipristinaDocumento: () => ({ mutate: vi.fn(), isPending: false }),
  useUpdateDocumento: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("@/components/fatturazione/GestionaleEsterno", async (orig) => ({
  ...(await orig<typeof import("@/components/fatturazione/GestionaleEsterno")>()),
  GestionaleEsternoAzioni: () => <button type="button">Sincronizza</button>,
  ImportInCorsoBanner: (): null => null,
  SegnaPagataImportataDialog: ({ fattura }: { fattura: { numero: string } | null }) => (fattura ? <p>Incasso di {fattura.numero}</p> : null),
}));
vi.mock("@/components/fatturazione/EmessaImportataDettaglio", () => ({
  EmessaImportataDettaglio: ({ id }: { id: string }) => <p>Dettaglio importata {id}</p>,
}));
vi.mock("@/components/fatture/AbbinaFattureCommesseDialog", () => ({ AbbinaFattureCommesseDialog: (): null => null }));
vi.mock("@/components/fatturazione/SegnaPagataDialog", () => ({ SegnaPagataDialog: ({open,fatture}:{open:boolean;fatture:{numero:string}[]})=>open?<p>Incasso nativo di {fatture[0]?.numero}</p>:null }));
vi.mock("@/components/fatturazione/HubEsterno", () => ({
  RegistroIncassiImportate: () => <p>Incassi delle importate</p>,
  CassettoSdiEsterno: () => <p>Cassetto del gestionale</p>,
  ClientiFiscaliImportatiTable: () => <p>Clienti delle importate</p>,
}));
vi.mock("@/pages/azienda/fatturazione/RegistroIncassi", () => ({ default: () => <p>Incassi nativi</p> }));
vi.mock("@/pages/azienda/fatturazione/CassettoSDI", () => ({ default: () => <p>Cassetto nativo</p> }));
vi.mock("@/pages/azienda/fatturazione/AnagraficheList", () => ({ default: () => <p>Anagrafiche</p> }));
vi.mock("@/components/fatturazione/FiscalWorkspace", () => ({ default: () => <p>Fiscalità</p> }));

import DocumentiFiscaliList from "@/pages/azienda/fatturazione/DocumentiFiscaliList";

const importata = {
  id: "inv-1", company_id: "c1", origine: "importata", external_provider: "fattureincloud",
  tipo: "fattura", numero: "FPR 12/26", numero_progressivo: 12, anno: 2026,
  data_emissione: "2026-09-01", data_scadenza: "2026-09-30",
  cliente_snapshot: { ragione_sociale: "Rossi Costruzioni" }, stato: "emessa",
  imponibile_totale: 1000, iva_totale: 220, totale_documento: 1220,
  totale_da_pagare: 1220, importo_pagato: 0, sdi_errori: [] as unknown[], righe: [] as unknown[], riepilogo_iva: [] as unknown[],
};

function Dove() {
  const l = useLocation();
  return <output data-testid="dove">{l.pathname + l.search}</output>;
}

function monta(url = "/azienda/documenti") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[url]}>
        <Routes><Route path="*" element={<><DocumentiFiscaliList /><Dove /></>} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  s.mobile = false;
  s.anagrafica.mockClear();
  s.conteggi.mockClear();
  s.mesi.mockClear();
  s.conMemoria = false;
  s.esterna = true;
  s.manage=true;
  s.filtri = [];
  s.documenti = [importata];
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(cleanup);

describe("Hub fatture per chi fattura con un altro programma", () => {
  it("vede l'hub con tutte le schede e le sue fatture importate", () => {
    monta();
    for (const scheda of ["Fatture", "Clienti fiscali", "Registro incassi", "Cassetto SDI", "Fiscalità"]) {
      expect(screen.getAllByRole("tab", { name: new RegExp(scheda) }).length).toBeGreaterThan(0);
    }
    expect(screen.getAllByText("Rossi Costruzioni").length).toBeGreaterThan(0);
    // Stessa intestazione del nativo, parola per parola.
    expect(screen.getByRole("heading", { name: "Fatturazione" })).toBeInTheDocument();
    // Stesse colonne della tabella nativa.
    for (const col of ["Numero", "Cliente", "Emessa il", "Imponibile", "Totale", "Netto a pagare", "SDI", "Incasso", "Incassato", "Residuo", "Prossima scadenza", "Collegata a", "Note", "Note interne", "Allegati"]) {
      expect(screen.getByRole("columnheader", { name: col })).toBeInTheDocument();
    }
    // L'elenco legge anche le importate.
    expect(s.filtri.at(-1)?.conImportate).toBe(true);
  });

  it("non vede «Nuovo documento» né la creazione dall'elenco vuoto, ma ha Sincronizza, Report e Abbina", async () => {
    s.documenti = [];
    monta();
    expect(screen.queryByRole("button", { name: /Nuovo documento/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Crea la tua prima fattura/ })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sincronizza" })).toBeInTheDocument();
    // Dal 25/11/2026 report, abbinamento, emesse importate e impostazioni stanno nel «⋯» della testata.
    fireEvent.keyDown(screen.getAllByRole("button", { name: "Altre azioni" })[0], { key: "Enter", code: "Enter" });
    expect(await screen.findByRole("menuitem", { name: /Report fiscali/ })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: /Abbina alle commesse/ })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: /Emesse importate/ })).toBeInTheDocument();
    // Le impostazioni sono quelle del collegamento al gestionale, non la numerazione nativa.
    expect(screen.getByRole("menuitem", { name: /Impostazioni/ })).toHaveAttribute("href", "/azienda/impostazioni/fatturazione");
  });

  it("una fattura importata si apre nel suo dettaglio, non nell'editor", () => {
    monta();
    fireEvent.click(screen.getAllByText("Rossi Costruzioni")[0]);
    expect(screen.getByTestId("dove")).toHaveTextContent("/azienda/documenti/importata/inv-1");
  });

  it("l'icona «Segna incassata» è nella riga e apre l'incasso della fattura", () => {
    monta();
    fireEvent.click(screen.getByRole("button", { name: /Segna incassata/ }));
    expect(screen.getByText("Incasso di FPR 12/26")).toBeInTheDocument();
  });

  it("«Sincronizza» sta dove il nativo ha «Nuovo documento»: ultimo pulsante della testata", () => {
    monta();
    const testata = screen.getByRole("heading", { name: "Fatturazione" }).closest("header") as HTMLElement;
    const pulsanti = Array.from(testata.querySelectorAll("button, a")).map((e) => e.textContent?.trim());
    expect(pulsanti.at(-1)).toBe("Sincronizza");
  });

  it("le schede senza dato nativo leggono le importate o lo dicono", () => {
    monta("/azienda/documenti?tab=incassi");
    expect(screen.getByText("Incassi delle importate")).toBeInTheDocument();
    cleanup();
    monta("/azienda/documenti?tab=sdi");
    expect(screen.getByText("Cassetto del gestionale")).toBeInTheDocument();
  });

  it("separa stato documento da SDI e incasso anche per le importate", () => {
    monta();
    expect(screen.getByRole("combobox", { name: "Filtra per SDI" })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Filtra per incasso" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("combobox", { name: "Filtra per stato" }));
    expect(screen.queryByRole("option", { name: "Da inviare SDI" })).not.toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Bozza" })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "Scaduta" })).not.toBeInTheDocument();
  });

  it("mantiene incasso e SDI indipendenti e cerca senza annullare i filtri", async () => {
    s.esterna = false;
    monta();
    fireEvent.click(screen.getByRole("combobox", { name: "Filtra per SDI" }));
    fireEvent.click(screen.getByRole("option", { name: "Da inviare SDI" }));
    fireEvent.click(screen.getByRole("combobox", { name: "Filtra per incasso" }));
    fireEvent.click(screen.getByRole("option", { name: "Incassata" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Cerca fatture per cliente, numero, importo, data o note" }), { target: { value: "3.235,00" } });
    await waitFor(() => expect(s.filtri.at(-1)).toMatchObject({ sdi: "da_inviare", incasso: "incassata", search: "3.235,00", page: 0 }));
  });

  it("una fattura incassata può ancora essere da inviare SDI", () => {
    s.documenti = [{ ...importata, origine: "nativa", stato: "pagata", importo_pagato: 1220 }];
    monta();
    const row = screen.getByRole("table").querySelector("tbody tr")! as HTMLElement;
    expect(within(row).getByText("Da inviare SDI")).toBeInTheDocument();
    expect(within(row).getByText("Incassata")).toBeInTheDocument();
  });

  it("apre note interne e documento senza navigare e conserva le commesse multiple", () => {
    s.documenti = [{ ...importata, note_documento: "Nota da stampare", note_interne: "Verificare il bonifico", commesse: [{ id: "o1", codice: "C-1", descrizione: "Tetto" }, { id: "o2", codice: "C-2", descrizione: "Facciata" }] }];
    monta();
    expect(screen.getByRole("table").querySelectorAll("tbody tr")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Leggi le note della fattura FPR 12/26" }));
    expect(screen.queryByText("Note interne · solo azienda")).not.toBeInTheDocument();
    expect(screen.getAllByText("Nota da stampare").length).toBeGreaterThan(0);
    fireEvent.keyDown(document,{key:"Escape"});
    fireEvent.click(screen.getByRole("button",{name:"Leggi le note interne della fattura FPR 12/26"}));
    expect(screen.getByText("Note interne · solo azienda")).toBeInTheDocument();
    expect(screen.getByTestId("dove")).toHaveTextContent("/azienda/documenti");
  });

  it("la vista DDT mantiene le sue colonne e azioni", () => {
    s.documenti = [{ ...importata, origine: "nativa", tipo: "ddt", numero: "DDT-1" }];
    monta("/azienda/documenti?tipo=ddt");
    for (const col of ["Stato", "Numero", "Data", "Fattura Collegata", "Importo"]) expect(screen.getByRole("columnheader", { name: col })).toBeInTheDocument();
    expect(screen.queryByRole("columnheader", { name: "SDI" })).not.toBeInTheDocument();
  });

  it("le colonne opzionali si possono attivare e restano scelte alla riapertura", () => {
    monta();
    expect(screen.queryByRole("columnheader", { name: "IVA" })).not.toBeInTheDocument();
    // Dal 26/11/2026 il pannellino è un popover con spunte vere, non un menu: il
    // trascinamento per riordinare non convive con un DropdownMenu di Radix.
    fireEvent.click(screen.getByRole("button", { name: "Colonne" }));
    fireEvent.click(screen.getByLabelText("IVA"));
    cleanup();
    monta();
    expect(screen.getByRole("columnheader", { name: "IVA" })).toBeInTheDocument();
  });

  it("l'ordine scelto resta alla riapertura", () => {
    monta();
    const prima = screen.getAllByRole("columnheader").map(th => th.textContent?.trim());
    fireEvent.click(screen.getByRole("button", { name: "Colonne" }));
    fireEvent.click(screen.getByRole("button", { name: /Sposta Totale a sinistra/ }));
    cleanup();
    monta();
    const dopo = screen.getAllByRole("columnheader").map(th => th.textContent?.trim());
    expect(dopo).not.toEqual(prima);
    expect(dopo.indexOf("Totale")).toBeLessThan(prima.indexOf("Totale"));
  });

  it("mostra tutti i lavori collegati senza aprire la fattura", () => {
    s.documenti = [{ ...importata, commesse: [{ id: "o1", codice: "C-1", descrizione: "Tetto" }, { id: "o2", codice: "C-2", descrizione: "Facciata" }] }];
    monta();
    fireEvent.click(screen.getByRole("button", { name: "Commesse della fattura FPR 12/26" }));
    expect(screen.getByRole("link", { name: /C-1.*Tetto/ })).toHaveAttribute("href", "/azienda/ordini/o1");
    expect(screen.getByRole("link", { name: /C-2.*Facciata/ })).toHaveAttribute("href", "/azienda/ordini/o2");
    expect(screen.getByTestId("dove")).toHaveTextContent("/azienda/documenti");
  });

  it("chi fattura con Edilizia in Cloud continua a creare e vede comunque lo storico importato", () => {
    s.esterna = false;
    monta();
    expect(screen.getByRole("button", { name: /Nuovo documento/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Sincronizza" })).not.toBeInTheDocument();
    // Chi passa a fatturare qui non perde l'elenco: lo storico sta in `invoices`
    // e il giorno del passaggio i documenti nativi sono zero.
    expect(s.filtri.at(-1)?.conImportate).toBe(true);
  });
});

describe("Fatture in bozza", () => {
  it("ha un accesso visibile che azzera la ricerca e apre la vista filtrata", () => {
    s.esterna = false;
    s.documenti = [];
    monta("/azienda/documenti?cerca=cliente");
    fireEvent.click(screen.getByRole("button", { name: "Fatture in bozza" }));
    expect(screen.getByRole("button", { name: "Fatture in bozza" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("dove")).toHaveTextContent("/azienda/documenti?stato=bozza");
    expect(screen.getByText("Nessuna fattura in bozza")).toBeInTheDocument();
    expect(s.filtri.at(-1)).toMatchObject({ stato: ["bozza"], ordinamento: "aggiornamento", page: 0, search: undefined });
  });

  it("il collegamento diretto apre la lista e consente di riprendere una bozza", () => {
    s.esterna = false;
    s.documenti = [{ ...importata, id: "b-1", origine: "nativa", numero: "Bozza B0000001", stato: "bozza" }];
    monta("/azienda/documenti?stato=bozza");
    expect(s.filtri.at(-1)).toMatchObject({ stato: ["bozza"], ordinamento: "aggiornamento" });
    fireEvent.click(screen.getAllByText("Bozza B0000001")[0]);
    expect(screen.getByTestId("dove")).toHaveTextContent("/azienda/documenti/b-1");
  });
});

describe("Navigazione documenti e azzeramento filtri", () => {
  it("Azzera filtri esce dalle bozze e toglie insieme ricerca, mese, SDI, incasso e pagina", async () => {
    s.esterna = false;
    s.documenti = [];
    monta("/azienda/documenti?stato=bozza&cerca=cliente&sdi=da_inviare&incasso=incassata&mese=2026-11&pagina=3&ordina=data");
    fireEvent.click(screen.getByRole("button", { name: "Azzera filtri" }));
    await waitFor(() => expect(screen.getByTestId("dove").textContent).toBe("/azienda/documenti"));
    expect(screen.getByRole("combobox", { name: "Filtra per stato" })).toHaveTextContent("Tutti i documenti");
    expect(screen.getByRole("textbox", { name: /Cerca fatture per cliente/ })).toHaveValue("");
    expect(s.filtri.at(-1)).toMatchObject({ stato: undefined, search: undefined, sdi: undefined, incasso: undefined, page: 0, ordinamento: "progressivo" });
  });

  it.each([
    ["Pro forma", "proforma", ["proforma"], false],
    ["Note di Credito", "nota_credito", ["nota_credito"], false],
    ["DDT", "ddt", ["ddt"], false],
    ["Cestino", "annullate", undefined, true],
    ["Fatture", "", TIPI_ELENCO_FATTURE, false],
  ] as const)("apre %s dalla vista bozza senza ripristinare i vecchi filtri", async (nome, tipo, tipi, cestino) => {
    s.esterna = false;
    s.documenti = [];
    monta(`/azienda/documenti?stato=bozza&cerca=cliente&sdi=da_inviare&pagina=3&commercialistaMode=1&tab=fatture${tipo ? "" : "&tipo=ddt"}`);
    fireEvent.click(within(screen.getByRole("group", { name: "Filtra per tipo di documento" })).getByRole("button", { name: new RegExp(`^${nome}(?:\\s+\\d+)?$`) }));
    await waitFor(() => {
      const params = new URLSearchParams(screen.getByTestId("dove").textContent!.split("?")[1]);
      expect(params.get("tipo")).toBe(tipo || null);
      for (const filtro of ["stato", "cerca", "sdi", "pagina"]) expect(params.has(filtro)).toBe(false);
      expect(params.get("commercialistaMode")).toBe("1");
      expect(params.get("tab")).toBe("fatture");
    });
    expect(s.filtri.at(-1)).toMatchObject({ tipo: tipi, showDeleted: cestino, stato: undefined, search: undefined, page: 0 });
  });

  it("azzera i filtri del DDT senza tornare alla scheda fatture", async () => {
    s.esterna = false;
    s.documenti = [];
    monta("/azienda/documenti?tipo=ddt&stato=bozza&cerca=cliente&pagina=2");
    fireEvent.click(screen.getByRole("button", { name: "Azzera filtri" }));
    await waitFor(() => expect(screen.getByTestId("dove").textContent).toBe("/azienda/documenti?tipo=ddt"));
    expect(s.filtri.at(-1)).toMatchObject({ tipo: ["ddt"], stato: undefined, page: 0, search: undefined });
  });

  it("ricorda il cambio di scheda e non rimette Bozza tornando all'elenco", async () => {
    s.esterna = false;
    s.conMemoria = true;
    s.documenti = [];
    const vista = monta("/azienda/documenti?stato=bozza");
    fireEvent.click(within(screen.getByRole("group", { name: "Filtra per tipo di documento" })).getByRole("button", { name: /^DDT$/ }));
    await waitFor(() => expect(screen.getByTestId("dove").textContent).toBe("/azienda/documenti?tipo=ddt"));
    vista.unmount();
    monta();
    await waitFor(() => expect(screen.getByTestId("dove").textContent).toBe("/azienda/documenti?tipo=ddt"));
    expect(s.filtri.at(-1)).toMatchObject({ tipo: ["ddt"], stato: undefined });
  });
});

describe("Rotte e menu: una pagina sola", () => {
  it("/azienda/documenti non chiede più il modo nativo; creare sì", () => {
    expect(sorgenteRotte).toMatch(/path="documenti" element=\{withCompanyPermissionOrCommercialista\("canViewBilling", <FeatureRoute featureKey="documenti"><DocumentiFiscaliList \/>/);
    expect(sorgenteRotte).toMatch(/path="documenti\/nuovo"[^\n]*BillingModeGuard requiredMode="native"/);
    expect(sorgenteRotte).toMatch(/path="documenti\/:id" [^\n]*BillingModeGuard requiredMode="native"/);
    for (const r of ["documenti\\/report", "documenti\\/registro-iva", "documenti\\/:id\\/dettaglio"]) {
      expect(sorgenteRotte).not.toMatch(new RegExp(`path="${r}"[^\\n]*BillingModeGuard`));
    }
  });

  it("/azienda/fatturazione porta all'hub tenendo i parametri", () => {
    expect(sorgenteRotte).toMatch(/path="fatturazione" element=\{<RimandoConParametri to="\/azienda\/documenti" \/>\}/);
    expect(sorgenteRotte).toContain("`${to}${location.search}${location.hash}`");
  });

  it("una sola voce «Fatture» per entrambi i modi", () => {
    expect(sorgenteMenu).not.toContain('featureKey: "billing_external"');
    expect(sorgenteMenu).not.toContain('url: "/azienda/fatturazione"');
    expect(sorgenteMenu).toMatch(/title: "Fatture", url: "\/azienda\/documenti"[^\n]*featureKey: "documenti"/);
  });
});

it("Da incassare apre la registrazione importata dalla cella senza navigare",()=>{
 monta();fireEvent.click(screen.getByRole("button",{name:"Registra incasso fattura FPR 12/26"}));expect(screen.getByText("Incasso di FPR 12/26")).toBeInTheDocument();expect(screen.getByTestId("dove")).toHaveTextContent("/azienda/documenti");
});
it("Da incassare nativa apre il dialogo nativo e Collega apre la scelta commessa",()=>{
 s.documenti=[{...importata,origine:"nativa"}];monta();fireEvent.click(screen.getByRole("button",{name:"Registra incasso fattura FPR 12/26"}));expect(screen.getByText("Incasso nativo di FPR 12/26")).toBeInTheDocument();
 fireEvent.click(screen.getByRole("button",{name:"Collega la fattura FPR 12/26 a una commessa"}));expect(screen.getByText("Collegamento commessa per FPR 12/26")).toBeInTheDocument();
});
it("lettura non propone nuove azioni di incasso o collegamento",()=>{s.manage=false;monta();expect(screen.queryByRole("button",{name:/Registra incasso fattura/})).not.toBeInTheDocument();expect(screen.queryByRole("button",{name:/Collega la fattura/})).not.toBeInTheDocument();});
it("le preferenze precedenti conservano le colonne e aggiungono Note interne",()=>{
 localStorage.setItem("fatture-emesse-colonne-v1:sessione:c1",JSON.stringify(["cliente","numero","iva"]));monta();expect(screen.getByRole("columnheader",{name:"IVA"})).toBeInTheDocument();expect(screen.getByRole("columnheader",{name:"Note interne"})).toBeInTheDocument();expect(screen.queryByRole("columnheader",{name:"Imponibile"})).not.toBeInTheDocument();
});

it.each([false, true])('importata storica pagata con residuo da verificare, mobile %s',async mobile=>{
 s.mobile=mobile;
 s.documenti=[{...importata,stato:'pagata',importo_pagato:200}];monta();
 expect((await screen.findAllByText('Da verificare')).length).toBeGreaterThan(0);
 expect(screen.queryByRole('button',{name:'Segna pagata'})).toBeNull();
 expect(s.documenti[0].stato).toBe('pagata');expect(s.documenti[0].importo_pagato).toBe(200);
});
it.each([false, true])('separa saldo locale parziale dalla verifica su Fatture in Cloud, mobile %s',async mobile=>{
 s.mobile=mobile;
 s.documenti=[{...importata,stato:'parzialmente_pagata',importo_pagato:300,incasso_esterno_da_verificare:true}];monta();
 expect((await screen.findAllByText('Da verificare · Fatture in Cloud')).length).toBeGreaterThan(0);
 expect(s.documenti[0].stato).toBe('parzialmente_pagata');expect(s.documenti[0].importo_pagato).toBe(300);
});

it("sul telefono carica solo le schede e il riepilogo delle fatture visibile", () => {
  s.mobile = true;
  monta();
  expect(screen.queryByRole("table", { hidden: true })).toBeNull();
  expect(s.conteggi).toHaveBeenLastCalledWith(false);
  expect(s.mesi.mock.calls.slice(-2)).toEqual([[true], [false]]);
  fireEvent.click(screen.getByText("Rossi Costruzioni"));
  expect(screen.getByTestId("dove")).toHaveTextContent("/azienda/documenti/importata/inv-1");
});

it("non carica statistiche mensili nel cestino", () => {
  monta("/azienda/documenti?tipo=annullate");
  expect(s.conteggi).toHaveBeenLastCalledWith(true);
  expect(s.mesi.mock.calls.slice(-2)).toEqual([[false], [false]]);
});

it("legge l'anagrafica solo alla richiesta dell'XML", async () => {
  s.esterna = false;
  s.documenti = [{ ...importata, origine: "nativa" }];
  monta();
  fireEvent.keyDown(within(screen.getByRole("table")).getByRole("button", { name: "Altre azioni" }), { key: "Enter" });
  const xml = await screen.findByText("Scarica XML");
  expect(s.anagrafica).not.toHaveBeenCalled();
  fireEvent.click(xml);
  expect(s.anagrafica).toHaveBeenCalledTimes(1);
});

it.each([true, false])("sceglie il caricamento delle fatture in base al gestionale esterno %s", (esterna) => {
  s.esterna = esterna;
  monta();
  expect(s.paginaPrimaDeiDettagli).toBe(!esterna);
});
