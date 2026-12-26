import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

// Listino e prezzi: «Importare listino» negata spegne la pagina d'importazione.
const stato = vi.hoisted(() => ({ azioni: { read: true, crea: true, modifica: true, importa: true, archivia: true, modelli: true, hasOverride: false, loading: false } }));
vi.mock("@/hooks/useListinoAuthorization", () => ({ useListinoAuthorization: () => stato.azioni }));
vi.mock("@/components/listino-import/ListinoImportWizard", () => ({ ListinoImportWizard: () => <div>wizard</div> }));
vi.mock("@/components/listino-import/ListinoAIImport", () => ({ ListinoAIImport: () => <div>ai</div> }));
import SettingsCatalogImport from "@/pages/azienda/settings/SettingsCatalogImport";

const apri = () => render(<MemoryRouter><SettingsCatalogImport /></MemoryRouter>);
describe("Importazione del listino", () => {
  beforeEach(() => { stato.azioni = { ...stato.azioni, importa: true, crea: true }; });
  it("senza «nega» si importa", () => { apri(); expect(screen.getByText("wizard")).toBeTruthy(); });
  it.each(["importa", "crea"] as const)("«%s» negata: niente importazione, lo dice", chiave => {
    stato.azioni = { ...stato.azioni, [chiave]: false };
    apri();
    expect(screen.getByRole("alert").textContent).toMatch(/non consentita/);
    expect(screen.queryByText("wizard")).toBeNull();
  });
});
