import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { NewQuoteDialog } from "@/components/marketing/preventivi/moduli/NewQuoteDialog";
import { MODULI_VENDITA, deriveModuloStato } from "@/lib/moduli-vendita/config";
import type { ModuloVenditaView } from "@/lib/moduli-vendita/useModuliVendita";
import Preventivi from "@/pages/azienda/marketing/Preventivi";
import { SALES_AREAS, type SalesArea } from "@/lib/moduli-vendita/areas";
import { GRUPPI_AREE } from "@/components/marketing/preventivi/moduli/sceltaPreventivo";

const state = vi.hoisted(() => ({ views: [] as ModuloVenditaView[], hidden: new Set<string>(), loading: false, error: false, visibleLoading: false, isMobile: false,
  company: "A", support: { supported: true, isLoading: false, isError: false }, permissions: { canEditPreventivi: true, canEditMarketingOpportunities: true, canEditSettingsPricing: false }, montaImportazione: vi.fn() }));
vi.mock("@/lib/moduli-vendita", () => ({ useModuliVendita: () => ({ moduli: state.views, isLoading: state.loading, isError: state.error }), useModuliVisibilita: () => ({ isAreaVisibile: (area: SalesArea) => !state.hidden.has(`area:${area.id}`) && !state.hidden.has(area.sourceModule), isLoading: state.visibleLoading }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => state.permissions }));
vi.mock("@/hooks/useSerramentiModelSupport", () => ({ useSerramentiModelSupport: () => state.support }));
vi.mock("@/hooks/useTettiModelSupport", () => ({ useTettiModelSupport: () => state.support }));
vi.mock("@/hooks/useSupportoModelliPreventivo", () => ({ useSupportoModelliPreventivo: () => ({ supportato: () => state.support.supported, isLoading: state.support.isLoading, isError: state.support.isError }) }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: state.company } }) }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => state.isMobile }));
vi.mock("@tanstack/react-query", () => ({ useQuery: () => ({ data: 0 }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/components/marketing/preventivi/UnifiedPreventiviList", () => ({ UnifiedPreventiviList: () => <p data-testid="unified-list">Offerte di tutti i moduli</p> }));
vi.mock("@/components/computo/ComputoUploadModal", () => ({
  ComputoUploadModal: ({ open, initialComputoId }: { open: boolean; initialComputoId: string | null }) => {
    state.montaImportazione(open, initialComputoId);
    return open ? <button>Seleziona il file del computo</button> : null;
  },
}));
vi.mock("@/components/quotes/QuoteFromCaptureDialog", () => ({ QuoteFromCaptureDialog: () : null => null }));
vi.mock("@/components/documenti/SmartDocumentInboxDialog", () => ({ SmartDocumentInboxDialog: () : null => null }));
vi.mock("@/components/documenti/SmartDocumentImportModal", () => ({ SmartDocumentImportModal: () : null => null }));
vi.mock("@/pages/azienda/marketing/AnalisiPreventivi", () => ({ default: () : null => null }));
vi.mock("@/pages/azienda/marketing/QuoteApprovals", () => ({ default: () : null => null }));

function Harness({ initial = "", ai = false }: { initial?: string; ai?: boolean }) {
  const [open, setOpen] = useState(false);
  const location = useLocation();
  return <><p>Lista Preventivi</p><NewQuoteDialog ai={ai} open={open} onOpenChange={setOpen} params={new URLSearchParams(initial)} trigger={<button>Nuovo preventivo</button>} /><output data-testid="route">{location.pathname}{location.search}</output></>;
}

describe("ingresso unificato preventivo / computo", () => {
  it("mostra lo stesso ingresso anche in produzione", () => {
    vi.stubEnv("DEV", false); state.company = "d2000000-0000-4000-a000-000000000002";
    try {
      render(<MemoryRouter><Harness /></MemoryRouter>);
      fireEvent.click(screen.getByRole("button", { name: "Nuovo preventivo" }));
      expect(screen.getByRole("link", { name: /^Preventivo \/ computo metrico/ })).toBeInTheDocument();
    } finally { vi.unstubAllEnvs(); }
  });
  it("propone il preventivo / computo anche alle altre aziende", () => {
    vi.stubEnv("DEV", false);
    try {
      render(<MemoryRouter><Harness /></MemoryRouter>);
      fireEvent.click(screen.getByRole("button", { name: "Nuovo preventivo" }));
      expect(screen.getByRole("link", { name: /^Preventivo \/ computo metrico/ })).toHaveAttribute("href", "/azienda/marketing/preventivi/nuovo");
    } finally { vi.unstubAllEnvs(); }
  });
  it("propone un solo ingresso comune, indipendente dalla commessa", () => {
    state.permissions.canEditPreventivi = true;
    render(<MemoryRouter><Harness /></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: "Nuovo preventivo" }));
    expect(screen.getByRole("link", { name: /^Preventivo \/ computo metrico/ })).toHaveAttribute("href", "/azienda/marketing/preventivi/nuovo");
    expect(screen.queryByRole("link", { name: /^Preventivo classico/ })).not.toBeInTheDocument();
  });
});
const mount = (initial = "") => { render(<MemoryRouter initialEntries={["/azienda/marketing/preventivi"]}><Harness initial={initial} /></MemoryRouter>); fireEvent.click(screen.getByRole("button", { name: "Nuovo preventivo" })); };
beforeEach(() => {
  state.montaImportazione.mockClear();
  state.company = "A";
  state.views = MODULI_VENDITA.map(modulo => ({ modulo, stato: deriveModuloStato(modulo, true), isEnabled: true, isLoading: false, isError: false, errorMessage: null as null, source: "plan" }));
  state.hidden.clear(); state.loading = false; state.visibleLoading = false; state.error = false; state.isMobile = false;
  state.permissions = { canEditPreventivi: true, canEditMarketingOpportunities: true, canEditSettingsPricing: false };
  state.support = { supported: true, isLoading: false, isError: false };
});
afterEach(() => { cleanup(); localStorage.clear(); });

it("da telefono carica la finestra d'importazione solo quando viene aperta", async () => {
  state.isMobile = true;
  render(<MemoryRouter initialEntries={["/azienda/marketing/preventivi"]}><Preventivi /></MemoryRouter>);
  expect(screen.getByTestId("unified-list")).toBeVisible();
  expect(state.montaImportazione).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Nuovo" }));
  expect(state.montaImportazione).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Computo metrico" }));
  expect(await screen.findByRole("button", { name: "Seleziona il file del computo" })).toBeVisible();
  expect(state.montaImportazione).toHaveBeenCalledWith(true, null);
});

it("riprende il computo indicato nel collegamento diretto alla finestra d'importazione", async () => {
  render(<MemoryRouter initialEntries={["/azienda/marketing/preventivi?action=import-computo&computo_id=computo-da-riprendere"]}><Preventivi /></MemoryRouter>);
  await screen.findByRole("button", { name: "Seleziona il file del computo" });
  expect(state.montaImportazione).toHaveBeenCalledWith(true, "computo-da-riprendere");
});

describe("popup unico di creazione preventivi", () => {
  it('apre Serramenti con il modello scelto e il suo assistente AI, non un documento generico', () => {
    render(<MemoryRouter><Harness ai initial="area=serramenti&contact_id=c1&token=non-copiare" /></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: 'Nuovo preventivo' }));
    const link = screen.getByRole('link', { name: 'Apri preventivatore Finestre e portefinestre' });
    expect(link).toHaveAttribute('href', '/azienda/serramenti/nuovo?modello=finestre&contact_id=c1&ai=1');
    expect(screen.getByRole('note')).toHaveTextContent('preventivatore Serramenti');
    expect(screen.getByRole('note')).toHaveTextContent('solo dopo la conferma');
  });
  it('sceglie il modello Bagni e apre il suo wizard, non la simulazione parallela', () => {
    render(<MemoryRouter><Harness ai initial="area=bagni&contact_id=c1&token=non-copiare" /></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: 'Nuovo preventivo' }));
    expect(screen.getByRole('note')).toHaveTextContent('solo dopo la conferma');
    const link = screen.getByRole('link', { name: 'Apri preventivatore Ristrutturazione completa del bagno' });
    expect(link).toHaveAttribute('href', '/azienda/bagni/nuovo?modello=completo&contact_id=c1');
    fireEvent.click(link);
    expect(screen.getByTestId('route')).toHaveTextContent('/azienda/bagni/nuovo?modello=completo&contact_id=c1');
  });
  it('sceglie il preventivo / computo prima della chat AI e conserva solo il contesto CRM consentito', () => {
    render(<MemoryRouter><Harness ai initial="contact_id=c1&opportunity_id=o1&scenario=tetti&token=non-copiare" /></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: 'Nuovo preventivo' }));
    const classic = screen.getByRole('link', { name: /^Preventivo \/ computo metrico/ });
    expect(classic).toHaveAttribute('href', '/azienda/marketing/preventivi/nuovo?contact_id=c1&opportunity_id=o1&ai=1');
    fireEvent.click(classic);
    expect(screen.getByTestId('route')).toHaveTextContent('/azienda/marketing/preventivi/nuovo?contact_id=c1&opportunity_id=o1&ai=1');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
  it('Fotovoltaico apre i modelli nativi con AI in Configurazione, non la simulazione parallela', () => {
    render(<MemoryRouter><Harness ai initial="area=fotovoltaico" /></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: 'Nuovo preventivo' }));
    expect(screen.getByRole('note')).toHaveTextContent('Nella fase Configurazione apri Silvio AI');
    expect(screen.getByRole('note')).toHaveTextContent('dopo la conferma');
    expect(screen.queryByText('Editor manuale · AI da collegare')).not.toBeInTheDocument();
    const module = screen.getByRole('link', { name: 'Apri preventivatore Nuovo impianto fotovoltaico' });
    expect(module).toHaveAttribute('href', '/azienda/marketing/fotovoltaico/nuovo?modello=nuovo&ai=1');
    expect(module.getAttribute('href')).not.toContain('simulazione-ai');
  });
  it("l'hub conserva la lista e rimuove la scheda parallela di creazione", () => {
    render(<MemoryRouter><Preventivi /></MemoryRouter>);
    expect(screen.queryByRole("tab", { name: "Nuovo preventivo" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Nuovo preventivo" }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByTestId("unified-list")).toBeInTheDocument();
  });
  it("i vecchi link all'area aprono il popup e chiudendolo ritornano alla lista", () => {
    render(<MemoryRouter initialEntries={["/azienda/marketing/preventivi?tab=moduli&area=tetti"]}><Preventivi /></MemoryRouter>);
    expect(screen.getByRole("dialog")).toHaveAccessibleName("Preventivo Tetti");
    fireEvent.click(screen.getByRole("button", { name: "Chiudi" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByTestId("unified-list")).toBeVisible();
  });
  it("apre sopra la lista, senza cambiare URL né mostrare le impostazioni", () => {
    mount();
    expect(screen.getByRole("dialog")).toHaveAccessibleName("Che preventivo vuoi creare?");
    expect(screen.getByTestId("route")).toHaveTextContent("/azienda/marketing/preventivi");
    expect(screen.getAllByRole("button", { name: /^Scegli area/ })).toHaveLength(50);
    expect(screen.getByRole("link", { name: /^Preventivo \/ computo metrico/ })).toHaveAttribute("href", "/azienda/marketing/preventivi/nuovo");
    expect(screen.queryByRole("link", { name: /PDF|Impostazioni/ })).not.toBeInTheDocument();
  });
  it.each([true,false])("con tutte le aree spente resta il computo e solo il gestore ha il link di attivazione (%s)",gestore=>{
    state.permissions.canEditSettingsPricing = gestore;
    for(const m of MODULI_VENDITA) state.hidden.add(m.slug);
    mount();
    expect(screen.queryAllByRole("button",{name:/^Scegli area/})).toHaveLength(0);
    expect(screen.getByRole("link",{name:/^Preventivo \/ computo metrico/})).toHaveAttribute("href","/azienda/marketing/preventivi/nuovo");
    const link=screen.queryByRole("link",{name:"Gestisci settori attivi"});
    if(gestore) expect(link).toHaveAttribute("href","/azienda/impostazioni/template-preventivi?tab=moduli-vendita");
    else expect(link).toBeNull();
  });
  it("mostra soltanto aree abilitate, visibili e consentite dal ruolo", () => {
    state.hidden.add("tetti");
    state.views.find(view => view.modulo.slug === "bagni")!.stato = "bloccato";
    state.views.find(view => view.modulo.slug === "serramenti")!.isError = true;
    mount();
    for (const title of ["Tetti", "Bagni", "Serramenti"]) expect(screen.queryByRole("button", { name: `Scegli area ${title}` })).not.toBeInTheDocument();
  });
  it.each([
    ["pergole", "Pergole e tende", ["Pareti e soffitti", "Ristrutturazioni", "Facciate e isolamento"]],
    ["giardini", "Giardini e verde", ["Pavimenti e rivestimenti"]],
    ["ristrutturazioni", "Ristrutturazioni", ["Pergole e tende", "Pareti e soffitti"]],
  ] as const)("nasconde solo %s anche nella creazione preventivo", (id, title, siblings) => {
    state.hidden.add(`area:${id}`); mount();
    expect(screen.queryByRole("button", { name: `Scegli area ${title}` })).not.toBeInTheDocument();
    for (const sibling of siblings) expect(screen.getByRole("button", { name: `Scegli area ${sibling}` })).toBeInTheDocument();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: title } });
    expect(screen.queryByRole("link", { name: /^Apri preventivatore/ })).not.toBeInTheDocument();
  });
  it("non espone moduli marketing a chi può creare soltanto classico e fotovoltaico", () => {
    state.permissions.canEditMarketingOpportunities = false;
    mount();
    expect(screen.getAllByRole("button", { name: /^Scegli area/ })).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Scegli area Fotovoltaico" })).toBeInTheDocument();
  });
  it("non mostra il classico senza il suo permesso", () => {
    state.permissions.canEditPreventivi = false; mount();
    expect(screen.queryByRole("link", { name: /^Preventivo \/ computo metrico/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Scegli area Fotovoltaico" })).not.toBeInTheDocument();
  });
  it("porta Ripasso al suo wizard e conserva soltanto il contesto CRM", () => {
    mount("contact_id=c1&opportunity_id=o1&section=page_cover&modello=sbagliato");
    fireEvent.click(screen.getByRole("button", { name: "Scegli area Tetti" }));
    expect(screen.getAllByRole("link", { name: /^Apri preventivatore/ })).toHaveLength(9);
    fireEvent.click(screen.getByRole("link", { name: "Apri preventivatore Ripasso del tetto" }));
    expect(screen.getByTestId("route")).toHaveTextContent("/azienda/tetti/nuovo?modello=ripasso&contact_id=c1&opportunity_id=o1");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
  it("cerca direttamente un intervento senza passare dall'area", () => {
    mount(); fireEvent.change(screen.getByRole("searchbox"), { target: { value: "PERSIÀNE" } });
    expect(screen.getAllByRole("link")).toHaveLength(2);
    expect(screen.getByRole("link", { name: "Apri preventivatore Restauro persiane" })).toHaveAttribute("href", expect.stringContaining("interni-legno-restauro-persiane"));
    expect(screen.getByRole("link", { name: "Apri preventivatore Persiane e scuri" })).toHaveAttribute("href", "/azienda/serramenti/nuovo?modello=persiane");
  });
  it("apre ogni intervento Serramenti col suo modello, e resta il preventivo generale", () => {
    // Dal 25/09/2026 anche avvolgibili, zanzariere e porte (prima solo tre su sette).
    mount("area=serramenti");
    expect(screen.getAllByRole("link", { name: /^Apri preventivatore/ })).toHaveLength(9);
    expect(screen.queryByLabelText(/^Intervento non disponibile/)).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /^Apri preventivatore Zanzariere/ })).toHaveAttribute("href", "/azienda/serramenti/nuovo?modello=zanzariere");
    expect(screen.getByRole("link", { name: /^Preventivo Serramenti generale/ })).toHaveAttribute("href", "/azienda/serramenti/nuovo");
  });
  it("porta ogni intervento Bagni al suo preventivatore col modello scelto", () => {
    mount("area=bagni&contact_id=c1");
    expect(screen.getAllByRole("link", { name: /^Apri preventivatore/ })).toHaveLength(6);
    expect(screen.queryByLabelText(/^Intervento non disponibile/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("link", { name: "Apri preventivatore Da vasca a doccia" }));
    expect(screen.getByTestId("route")).toHaveTextContent("/azienda/bagni/nuovo?modello=vasca-doccia&contact_id=c1");
  });
  it("porta gli interventi Giardini al preventivatore Pavimenti col modello scelto", () => {
    // Giardini è un'area a sé sul motore Pavimenti: la creazione resta semplice, apre lo stesso preventivatore.
    mount("area=giardini&contact_id=c1");
    expect(screen.getAllByRole("link", { name: /^Apri preventivatore/ })).toHaveLength(4);
    fireEvent.click(screen.getByRole("link", { name: "Apri preventivatore Realizzazione giardino" }));
    expect(screen.getByTestId("route")).toHaveTextContent("/azienda/pavimenti/nuovo?modello=giardino&contact_id=c1");
  });
  it.each([["sport", 18], ["termoidraulica", 13], ["elettrico", 11], ["ristrutturazioni", 10], ["giardini", 4], ["fotovoltaico", 7]] as const)("apre i preventivatori %s coi loro %i interventi", (area, quanti) => {
    mount(`area=${area}`);
    expect(screen.getAllByRole("link", { name: /^Apri preventivatore/ })).toHaveLength(quanti);
  });
  it.each([["Fotovoltaico aziende", "aziendale"], ["Fotovoltaico aziende · Noleggio operativo", "aziendale-noleggio"]])("apre il modello %s nel preventivatore fotovoltaico", (nome, modello) => {
    mount("area=fotovoltaico&contact_id=c1");
    fireEvent.click(screen.getByRole("link", { name: `Apri preventivatore ${nome}` }));
    expect(screen.getByTestId("route")).toHaveTextContent(`/azienda/marketing/fotovoltaico/nuovo?modello=${modello}&contact_id=c1`);
  });
  it("distingue accesso all'area da disponibilità del salvataggio", () => {
    state.support.supported = false; mount("area=tetti");
    expect(screen.getAllByText("Salvataggio da attivare")).toHaveLength(9);
    expect(screen.queryByText("Apri preventivatore", { exact: true })).not.toBeInTheDocument();
  });
  it.each(["loading", "visibleLoading", "error"] as const)("non presenta accessi confermati durante %s", key => {
    state[key] = true; mount();
    expect(screen.queryByRole("button", { name: /^Scegli area/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /^Apri preventivatore/ })).not.toBeInTheDocument();
  });
  it("chiude e riapre azzerando la ricerca e la selezione", () => {
    mount(); fireEvent.click(screen.getByRole("button", { name: "Scegli area Tetti" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Chiudi" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Nuovo preventivo" }));
    expect(screen.getByRole("dialog")).toHaveAccessibleName("Che preventivo vuoi creare?");
  });
  it("prevede scorrimento interno e miniature lazy senza immagini remote", () => {
    mount("area=tetti");
    expect(screen.getByTestId("quote-chooser-scroll")).toHaveClass("overflow-y-auto");
    for (const img of screen.getByRole("dialog").querySelectorAll("img")) {
      expect(img).toHaveAttribute("loading", "lazy");
      expect(img.getAttribute("src")).toMatch(/^\/quote-picker\/tetti-/);
    }
  });
  it("ogni area sta in un solo gruppo, e il filtro mostra solo le sue", () => {
    const inGruppo = GRUPPI_AREE.flatMap(gruppo => [...gruppo.aree] as string[]);
    expect([...inGruppo].sort()).toEqual(SALES_AREAS.map(area => area.id).sort());
    mount(); fireEvent.click(screen.getByRole("button", { name: "Involucro" }));
    expect(screen.getAllByRole("button", { name: /^Scegli area/ })).toHaveLength(4);
    fireEvent.click(screen.getByRole("button", { name: "Tutte" }));
    expect(screen.getAllByRole("button", { name: /^Scegli area/ })).toHaveLength(50);
  });
  it("ripropone l'ultima scelta col cliente di adesso, solo nella sua azienda e se l'area è ancora aperta", () => {
    mount("area=tetti"); fireEvent.click(screen.getByRole("link", { name: "Apri preventivatore Ripasso del tetto" })); cleanup();
    mount("contact_id=c2");
    expect(screen.getByRole("link", { name: "Ripasso del tetto" })).toHaveAttribute("href", "/azienda/tetti/nuovo?modello=ripasso&contact_id=c2"); cleanup();
    state.hidden.add("tetti"); mount();
    expect(screen.queryByText("Usati di recente")).not.toBeInTheDocument(); cleanup();
    state.hidden.clear(); state.company = "B"; mount();
    expect(screen.queryByText("Usati di recente")).not.toBeInTheDocument();
  });
});
