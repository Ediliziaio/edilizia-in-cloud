import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AdminHubTabs } from "@/components/admin/AdminHubTabs";
import { CompanyActiveFilters } from "@/components/admin/company/CompanyActiveFilters";
import { readSavedCompanyViews } from "@/lib/admin/savedCompanyViews";
import { EMPTY_FILTERS } from "@/hooks/superadmin/useCompanyFilters";
afterEach(cleanup);
describe("Hub e filtri aziende", () => {
  it("un tab attivo non più disponibile lascia un ingresso da tastiera", () => {
    render(<AdminHubTabs activeTab="missing" onChange={vi.fn()} ariaLabel="Sezioni" tabs={[{ id: "blocked", label: "Non abilitato", disabled: true }, { id: "enabled", label: "Disponibile" }]} />);
    expect(screen.getByRole("tab", { name: "Disponibile" })).toHaveAttribute("tabindex", "0");
    expect(screen.getByRole("tab", { name: "Non abilitato" })).toHaveAttribute("tabindex", "-1");
  });
  it("frecce saltano i tab disabilitati; Alt+freccia resta al browser", () => {
    const change = vi.fn(); render(<AdminHubTabs activeTab="a" onChange={change} ariaLabel="Sezioni" tabs={[{ id: "a", label: "Primo" }, { id: "b", label: "Bloccato", disabled: true }, { id: "c", label: "Terzo" }]} />);
    const first = screen.getByRole("tab", { name: "Primo" }); first.focus();
    fireEvent.keyDown(first, { key: "ArrowRight", altKey: true }); expect(change).not.toHaveBeenCalled();
    fireEvent.keyDown(first, { key: "ArrowRight" }); expect(screen.getByRole("tab", { name: "Terzo" })).toHaveFocus(); expect(change).toHaveBeenLastCalledWith("c");
  });
  it("premere il tab già attivo non ricrea lo stato della sezione", () => {
    const change = vi.fn(); render(<AdminHubTabs activeTab="a" onChange={change} ariaLabel="Sezioni" tabs={[{ id: "a", label: "Attivo" }]} />);
    fireEvent.click(screen.getByRole("tab")); expect(change).not.toHaveBeenCalled();
  });
  it("rimozione filtro ha nome accessibile e agisce solo sul filtro scelto", () => {
    const clear = vi.fn(), all = vi.fn(); render(<CompanyActiveFilters filters={[{ key: "x", label: "Stato", value: "Attivo", onClear: clear }]} totalCount={2} filteredCount={1} onClearAll={all} />);
    fireEvent.click(screen.getByRole("button", { name: "Rimuovi filtro Stato: Attivo" })); expect(clear).toHaveBeenCalledOnce(); expect(all).not.toHaveBeenCalled();
  });
  it.each([null, 'null', '{}', 'true', 'broken'])('preferenze corrotte non bloccano la pagina: %s', stored => { expect(readSavedCompanyViews(stored)).toEqual([]); });
  it("conserva viste storiche valide e segmenti nuovi, ignorando solo record corrotti", () => {
    const segments = { ...EMPTY_FILTERS, regions: ["Lombardia"] };
    expect(readSavedCompanyViews(JSON.stringify([{ name: "Storica", params: "status=active" }, null, { name: "Regione", params: "", segments }]))).toEqual([{ name: "Storica", params: "status=active" }, { name: "Regione", params: "", segments }]);
  });
  it("un duplicato usa l'ultima versione valida e un segmento invalido non allarga il filtro", () => {
    expect(readSavedCompanyViews(JSON.stringify([{ name: "Vista", params: "old" }, { name: "Vista", params: "new" }, { name: "Corrotta", params: "", segments: {} }]))).toEqual([{ name: "Vista", params: "new" }]);
  });
});
