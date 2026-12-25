import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SurveyEditorForm } from "@/pages/azienda/sopralluoghi/SopralluogoEditor";
import { chiaveModifiche, leggiModifiche } from "@/lib/surveys/modificheInAttesa";
import { makeSurveyDetail } from "../fixtures/surveyDetail";

const m = vi.hoisted(() => ({
  telefono: true, inLinea: true, salva: vi.fn(), detail: null as unknown, foto: [] as { id: string; tentativi: number }[], toast: vi.fn(), invia: vi.fn(),
}));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => m.telefono }));
vi.mock("@/hooks/useOnlineStatus", () => ({ useOnlineStatus: () => m.inLinea }));
vi.mock("@/hooks/useFotoInAttesa", () => ({ useFotoInAttesa: () => ({ foto: m.foto, inInvio: null as string | null }), fotoDelPosto: () => [] as unknown[], mettiAlSicuro: vi.fn() }));
vi.mock("@/lib/surveys/fotoInAttesa", () => ({ inviaFoto: m.invia }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "user1" }, effectiveCompany: { id: "company1" } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canViewSopralluoghi: true, solaLettura: false }) }));
vi.mock("@/hooks/useSurveyDetail", () => ({
  useSurveyDetail: () => ({ data: m.detail, isLoading: false, isError: false, refetch: vi.fn() }),
  useSurveyReferences: () => ({ data: null as unknown, isPending: false, isError: false }),
}));
vi.mock("@/lib/api/surveys", async (vero) => ({ ...(await vero<object>()), updateSurvey: m.salva, logActivity: vi.fn() }));
vi.mock("sonner", () => ({ toast: { error: m.toast, success: vi.fn() } }));

const apri = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter><SurveyEditorForm id="survey1" onBack={vi.fn()} embedded /></MemoryRouter>
  </QueryClientProvider>,
);
const note = () => screen.getByDisplayValue(/Verificare il supporto|Citofono rotto/);
const chiave = chiaveModifiche("user1", "survey1");

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  Object.assign(m, { telefono: true, inLinea: true, detail: makeSurveyDetail(), foto: [] });
  m.salva.mockResolvedValue(undefined);
});
afterEach(cleanup);

describe("Rilievo dal telefono", () => {
  it("dice sempre se è salvato, foto comprese, e non mostra la tendina degli stati", () => {
    apri();
    expect(screen.getByText("Tutto salvato")).toBeVisible();
    expect(screen.queryByRole("combobox", { name: /stato/i })).toBeNull();
    cleanup();
    m.foto = [{ id: "f1", tentativi: 0 }, { id: "f2", tentativi: 0 }];
    apri();
    expect(screen.getByText("2 foto da inviare, al sicuro su questo telefono")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Invia ora" }));
    expect(m.invia).toHaveBeenCalled();
  });

  it("se il salvataggio non riesce le note restano sul telefono, si rileggono alla riapertura e ripartono con la linea", async () => {
    m.salva.mockRejectedValue(new Error("Failed to fetch"));
    apri();
    fireEvent.change(note(), { target: { value: "Citofono rotto" } });
    await waitFor(() => expect(screen.getByText("Modifiche al sicuro su questo telefono")).toBeVisible(), { timeout: 5000 });
    expect(m.toast).not.toHaveBeenCalled();
    expect(leggiModifiche(chiave)).toMatchObject({ notes: "Citofono rotto" });

    cleanup(); // l'app si chiude
    m.salva.mockClear();
    apri();
    expect(note()).toHaveValue("Citofono rotto");
    await waitFor(() => expect(m.salva).toHaveBeenCalledWith("survey1", { notes: "Citofono rotto" }), { timeout: 5000 });
    m.salva.mockClear();
    m.salva.mockResolvedValue(undefined);
    act(() => { window.dispatchEvent(new Event("online")); });
    await waitFor(() => expect(m.salva).toHaveBeenCalledWith("survey1", { notes: "Citofono rotto" }), { timeout: 5000 });
  });

  it("senza linea lo dice e non fa aggiungere stanze", () => {
    m.inLinea = false;
    apri();
    expect(screen.getByText("Sei senza linea: foto e note restano su questo telefono e partono da sole.")).toBeVisible();
    expect(screen.getByRole("button", { name: /Aggiungi stanza/ })).toBeDisabled();
  });

  it("da computer niente riga del telefono e niente copia", async () => {
    m.telefono = false;
    apri();
    expect(screen.queryByText("Tutto salvato")).toBeNull();
    fireEvent.change(note(), { target: { value: "Citofono rotto" } });
    await waitFor(() => expect(m.salva).toHaveBeenCalled(), { timeout: 5000 });
    expect(leggiModifiche(chiave)).toBeNull();
  });
});
