/**
 * Copia del modulo fra aziende dall'area superadmin (lotto 7): non si sovrascrive mai in silenzio.
 * Il controllo dei permessi sta nel database (`modulo_cantiere_copia`); qui si prova la conferma.
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CopiaModuloCantiere } from "@/components/admin/company/CopiaModuloCantiere";
import { changeFormControl } from "@/test/helpers/changeFormControl";

const stato = vi.hoisted(() => ({ copia: vi.fn(async (_p: unknown) => ({})), moduli: [] as unknown[] }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/hooks/useLibreriaModuli", () => ({
  useModuliPiattaforma: () => ({ data: stato.moduli, isLoading: false }),
  useCopiaModulo: () => ({ isPending: false, mutateAsync: stato.copia }),
  chiedeConferma: (e: unknown) => (e as { code?: string })?.code === "23505",
}));

const MODULI = [
  { id: "m1", company_id: "altra", azienda: "Ke Bei Serramenti", settore: "serramenti", tipo: "rapportino", nome: "Rapportino", attivo: true, campi: 3, aggiornato_il: "2026-12-01" },
  { id: "m2", company_id: "c1", azienda: "Nuova Impresa", settore: "bagni", tipo: "rapportino", nome: "Rapportino", attivo: true, campi: 1, aggiornato_il: "2026-12-01" },
];

beforeEach(() => { vi.clearAllMocks(); stato.moduli = MODULI; });
afterEach(cleanup);

describe("copia del modulo fra aziende", () => {
  it("propone solo i moduli delle altre aziende", () => {
    const { container } = render(<CopiaModuloCantiere companyId="c1" companyName="Nuova Impresa" />);
    const select = container.querySelector("select") as HTMLSelectElement;
    const opzioni = Array.from(select.options).map(o => o.textContent);
    expect(opzioni.some(o => o?.includes("Ke Bei Serramenti"))).toBe(true);
    expect(opzioni.some(o => o?.includes("Nuova Impresa"))).toBe(false);
  });
  it("copia senza chiedere quando l'azienda non ha niente da perdere", async () => {
    stato.copia.mockResolvedValue({ ok: true, id: "x", tipo: "rapportino", nome: "Rapportino", sovrascritto: false, da: "Ke Bei", a: "Nuova" });
    render(<CopiaModuloCantiere companyId="c1" />);
    changeFormControl(screen.getByLabelText("Modulo da copiare"), { target: { value: "m1" } });
    fireEvent.click(screen.getByRole("button", { name: /Copia qui/ }));
    await waitFor(() => expect(stato.copia).toHaveBeenCalledWith({ sorgente: "m1", aCompany: "c1", sovrascrivi: false }));
  });
  it("se l'azienda ha già un modulo chiede, e solo col sì sovrascrive", async () => {
    const errore = Object.assign(new Error("«Nuova» ha già il modulo «Rapportino»: confermi di sostituirlo?"), { code: "23505" });
    stato.copia.mockRejectedValueOnce(errore);
    const conferma = vi.spyOn(window, "confirm").mockReturnValue(false);
    render(<CopiaModuloCantiere companyId="c1" />);
    changeFormControl(screen.getByLabelText("Modulo da copiare"), { target: { value: "m1" } });
    fireEvent.click(screen.getByRole("button", { name: /Copia qui/ }));
    await waitFor(() => expect(conferma).toHaveBeenCalled());
    expect(stato.copia).toHaveBeenCalledTimes(1);

    stato.copia.mockRejectedValueOnce(errore);
    stato.copia.mockResolvedValueOnce({ ok: true, id: "x", tipo: "rapportino", nome: "Rapportino", sovrascritto: true, da: "Ke Bei", a: "Nuova" });
    conferma.mockReturnValue(true);
    fireEvent.click(screen.getByRole("button", { name: /Copia qui/ }));
    await waitFor(() => expect(stato.copia).toHaveBeenLastCalledWith({ sorgente: "m1", aCompany: "c1", sovrascrivi: true }));
    conferma.mockRestore();
  });
});
