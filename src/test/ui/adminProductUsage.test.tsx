import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Clock } from "lucide-react";
import type { AdminCompany } from "@/lib/admin/dashboardPayloads";
import { accessTime, selectUsageCompanies, usageMatches } from "@/lib/admin/productUsage";
import { ProductUsage } from "@/components/admin/dashboard/ProductUsage";
import { CompanyFilterPresets } from "@/components/admin/company/CompanyFilterPresets";
const now = Date.parse("2026-12-10T12:00:00Z");
function company(id: number, patch: Partial<AdminCompany> = {}): AdminCompany {
  return { id: `c${id}`, nome: `Impresa ${String(id).padStart(2, "0")}`, stato: "active", piano: "Base", stripe: null, creata_il: null, ultimo_accesso: "2026-12-01T10:00:00Z", utenti_totali: 5, utenti_attivi_7g: 0, ordini_30g: 0, preventivi_30g: 0, salute: null, insoluto: false, mrr_listino: 0, mrr_incassato: 0, ...patch };
}
afterEach(() => { cleanup(); vi.useRealTimers(); });
function show(rows: AdminCompany[], canCreate = false) { return render(<MemoryRouter><ProductUsage rows={rows} canCreate={canCreate} /></MemoryRouter>); }
function usageTable() { return screen.getByRole("table", { name: "Utilizzo del prodotto per azienda" }); }

describe("Utilizzo: accessi distinti dai documenti", () => {
  it("non presenta accessi come lavoro e non tratta documenti senza login come login", () => {
    const row = company(1, { ordini_30g: 2 });
    expect(usageMatches(row, "recent", now)).toBe(false);
    expect(usageMatches(row, "documents", now)).toBe(true);
    expect(usageMatches(company(2, { utenti_attivi_7g: 1 }), "recent", now)).toBe(true);
  });
  it("la soglia di inattività include esattamente 21 giorni, non i sospesi e non i recenti", () => {
    const cutoff = new Date(now - 21 * 86_400_000).toISOString();
    expect(usageMatches(company(1, { ultimo_accesso: cutoff }), "quiet", now)).toBe(true);
    expect(usageMatches(company(1, { ultimo_accesso: cutoff, stato: "suspended" }), "quiet", now)).toBe(false);
    expect(usageMatches(company(1, { ultimo_accesso: cutoff, utenti_attivi_7g: 1 }), "quiet", now)).toBe(false);
    expect(usageMatches(company(1, { ultimo_accesso: new Date(now - 21 * 86_400_000 + 1).toISOString() }), "quiet", now)).toBe(false);
  });
  it.each([null, "invalid", "2030-01-01"])("date non note o future non diventano ferme: %s", value => {
    expect(accessTime(value, now)).toBeNull();
    expect(usageMatches(company(1, { ultimo_accesso: value }), "quiet", now)).toBe(false);
    expect(usageMatches(company(1, { ultimo_accesso: value }), "never", now)).toBe(value === null);
  });
  it("ricerca nome/piano senza mutare i dati e ordina gli sconosciuti in fondo", () => {
    const rows = [company(2, { ultimo_accesso: null }), company(1), company(3, { ultimo_accesso: "invalid" })];
    expect(selectUsageCompanies(rows, "all", " BASE ", "access", now).map(row => row.id)).toEqual(["c1", "c2", "c3"]);
    expect(rows.map(row => row.id)).toEqual(["c2", "c1", "c3"]);
    expect(selectUsageCompanies(rows, "all", "IMPRESA 02", "name", now)).toHaveLength(1);
  });
  it("mostra tutte le aziende e riparte dalla prima cambiando dimensione", () => {
    show(Array.from({length:60}, (_,i)=>company(i)));
    fireEvent.click(screen.getByRole("button",{name:"Successive"}));
    Element.prototype.scrollIntoView=vi.fn(); fireEvent.click(screen.getByLabelText("Aziende per pagina")); fireEvent.click(screen.getByRole("option",{name:"Tutte"}));
    expect(within(usageTable()).getAllByRole("row")).toHaveLength(61);
    expect(screen.queryByRole("button",{name:"Successive"})).toBeNull();
    Element.prototype.scrollIntoView=vi.fn(); fireEvent.click(screen.getByLabelText("Aziende per pagina")); fireEvent.click(screen.getByRole("option",{name:"10"}));
    expect(within(usageTable()).getAllByRole("row")).toHaveLength(11);
    expect(screen.getByText("Impresa 00")).toBeVisible();
  });
  it("impagina venti aziende, riparte dalla prima su ricerca e recupera una pagina svuotata", () => {
    const rows = Array.from({ length: 23 }, (_, i) => company(i));
    const view = show(rows);
    expect(within(usageTable()).getAllByRole("row")).toHaveLength(21);
    fireEvent.click(screen.getByRole("button", { name: "Successive" }));
    expect(screen.getByRole("link", { name: "Impresa 20" })).toBeVisible();
    fireEvent.change(screen.getByRole("textbox", { name: "Cerca nell’utilizzo aziende" }), { target: { value: "Impresa 02" } });
    expect(within(usageTable()).getAllByRole("row")).toHaveLength(2);
    expect(screen.queryByRole("button", { name: "Successive" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Azzera filtri utilizzo" }));
    fireEvent.click(screen.getByRole("button", { name: "Successive" }));
    view.rerender(<MemoryRouter><ProductUsage rows={[company(0)]} canCreate={false} /></MemoryRouter>);
    expect(screen.getByRole("link", { name: "Impresa 00" })).toBeVisible();
  });
  it.each([["Aziende","In prova"],["Utilizzo","Con ordini · 30g"],["Economia","Con insoluti"]])("filtri rapidi in %s", (mode,label)=>{
    render(<MemoryRouter><ProductUsage mode={mode} canCreate rows={[company(1),company(2,{stato:"trial",ordini_30g:1,insoluto:true})]}/></MemoryRouter>);
    const button=screen.getByRole("button",{name:new RegExp("^"+label+" 1$")});
    fireEvent.click(button);
    expect(screen.queryByText("Impresa 01")).toBeNull();
    expect(screen.getByText("Impresa 02")).toBeVisible();
    fireEvent.click(button);
    expect(screen.getByText("Impresa 01")).toBeVisible();
  });
  it("filtra per stato e ripristina le aziende", () => {
    show([company(1), company(2, { stato: "trial" })]);
    Element.prototype.scrollIntoView=vi.fn(); fireEvent.click(screen.getByLabelText("Stato azienda")); fireEvent.click(screen.getByRole("option",{name:"In prova"}));
    expect(screen.queryByText("Impresa 01")).toBeNull();
    expect(screen.getByText("Impresa 02")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Azzera filtri utilizzo" }));
    expect(screen.getByText("Impresa 01")).toBeVisible();
  });
  it("filtri, ricerca e ordinamento restano locali e mantengono i link alle aziende", () => {
    show([company(1), company(2, { utenti_attivi_7g: 3 }), company(3, { ordini_30g: 2 })]);
    fireEvent.click(screen.getByRole("button", { name: /Con accessi 7g/ }));
    expect(screen.getByRole("link", { name: "Impresa 02" })).toHaveAttribute("href", "/admin/aziende/c2");
    expect(screen.queryByRole("link", { name: "Impresa 03" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Con documenti 30g/ }));
    expect(screen.getByRole("link", { name: "Impresa 03" })).toBeVisible();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "assente" } });
    expect(screen.getByText("Nessuna azienda corrisponde ai filtri di utilizzo.")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Azzera filtri utilizzo" }));
    Element.prototype.scrollIntoView=vi.fn(); fireEvent.click(screen.getByRole("combobox", { name: "Ordina utilizzo aziende" })); fireEvent.click(screen.getByRole("option",{name:"Utenti con accesso 7g"}));
    expect(within(usageTable()).getAllByRole("row")[1]).toHaveTextContent("Impresa 02");
  });
  it("non chiama Mai una data invalida o contraddetta da accessi e non inventa un punteggio salute", () => {
    show([company(1, { ultimo_accesso: "invalid" }), company(2, { ultimo_accesso: null, utenti_attivi_7g: 1 }), company(3, { ultimo_accesso: null, salute: 1000 })]);
    expect(screen.getAllByText("Data non disponibile")).toHaveLength(2);
    expect(within(usageTable()).getAllByText("Mai entrata")).toHaveLength(1);
    expect(within(usageTable()).getAllByText("N/D")).toHaveLength(3);
  });
  it("la lista vuota non espone creazione senza privilegio", () => {
    const view = show([]); expect(screen.queryByRole("link", { name: "Crea la prima" })).not.toBeInTheDocument();
    view.rerender(<MemoryRouter><ProductUsage rows={[]} canCreate /></MemoryRouter>);
    expect(screen.getByRole("link", { name: "Crea la prima" })).toHaveAttribute("href", "/admin/aziende/nuova");
  });
});

describe("Priorità aziende compatte", () => {
  const presets = Array.from({ length: 7 }, (_, index) => ({ key: String(index), label: `Priorità ${index}`, description: "Filtro sintetico", icon: Clock, color: "", count: index + 1, apply: vi.fn() }));
  it("mostra quattro priorità ed espande senza perdere i comandi", () => {
    render(<CompanyFilterPresets activePreset={null} onClearPreset={vi.fn()} presets={presets} />);
    expect(screen.queryByRole("button", { name: /Priorità 6/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Altre 3 priorità" }));
    fireEvent.click(screen.getByRole("button", { name: /Priorità 6/ }));
    expect(presets[6].apply).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "Mostra meno priorità" }));
    expect(screen.queryByRole("button", { name: /Priorità 6/ })).not.toBeInTheDocument();
  });
  it("mantiene visibile il filtro selezionato fuori dai primi quattro e non mostra Altre zero", () => {
    render(<CompanyFilterPresets activePreset="4" onClearPreset={vi.fn()} presets={presets.slice(0, 5)} />);
    expect(screen.getByRole("button", { name: /Priorità 4/ })).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByRole("button", { name: /Altre 0/ })).not.toBeInTheDocument();
  });
  it("un filtro attivo resta rimuovibile quando il suo conteggio scende a zero", () => {
    const clear = vi.fn();
    render(<CompanyFilterPresets activePreset="0" onClearPreset={clear} presets={[{ ...presets[0], count: 0 }]} />);
    expect(screen.getByRole("button", { name: /Priorità 0/ })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "Rimuovi filtro" }));
    expect(clear).toHaveBeenCalledOnce();
  });
  it("nessun contenitore vuoto se non ci sono priorità", () => {
    render(<CompanyFilterPresets activePreset={null} onClearPreset={vi.fn()} presets={[]} />);
    expect(screen.queryByRole("region", { name: "Priorità aziende" })).not.toBeInTheDocument();
  });
});
