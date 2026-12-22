import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CommessaDelComputo } from "@/components/computo/CommessaDelComputo";
import { annullaVintoConLaCommessa, clienteSceltoPerLaCommessa, ricordaClientePerLaCommessa, segnaVintoConLaCommessa } from "@/lib/orders/vintoConLaCommessa";
import { diventaVintoConLaCommessa } from "@/lib/preventivi/prefillPreventivo";

const finti = vi.hoisted(() => ({ quote: null as Record<string, unknown> | null, ordine: null as { id: string } | null, totale: 100, righe: [{ version: 5 }] as { version: number }[],
  conferma: vi.fn(() => Promise.resolve(false)), update: vi.fn(), eq: vi.fn(), ordini: true }));
vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({ useT: () => (s: string, v?: Record<string, string>) => s.replace(/\{(\w+)\}/g, (_, k: string) => v?.[k] ?? "") }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canEditPreventivi: true, solaLettura: false, canEditOrders: finti.ordini, canViewOrders: true }) }));
vi.mock("@/components/ui/confirm-dialog", () => ({ useConfirm: () => finti.conferma }));
vi.mock("@/lib/moduli/quoteBridge", () => ({ getModuleQuote: () => Promise.resolve(finti.quote) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: (tabella: string) => {
  const q = { update: (v: unknown) => { finti.update(v); return q; }, eq: (...a: unknown[]) => { finti.eq(...a); return q; }, is: () => q, limit: () => q,
    select: (c: string) => c === "version" ? Promise.resolve({ data: finti.righe, error: null }) : q,
    maybeSingle: () => Promise.resolve({ data: tabella === "orders" ? finti.ordine : { total: finti.totale, signed_at: null }, error: null }) };
  return q;
} } }));

const prepara = vi.fn(() => Promise.resolve("q")), apri = vi.fn();
const monta = (vuoto = false) => render(<QueryClientProvider client={new QueryClient()}><MemoryRouter>
  <CommessaDelComputo companyId="a" draftId="d" vuoto={vuoto} totale={100} prepara={prepara} onApriCommessa={apri} /></MemoryRouter></QueryClientProvider>);
const premi = async () => { const b = await screen.findByRole("button", { name: "Crea commessa" }); await waitFor(() => expect(b).toBeEnabled()); fireEvent.click(b); };
beforeEach(() => { vi.clearAllMocks(); Object.assign(finti, { quote: null, ordine: null, totale: 100, righe: [{ version: 5 }], ordini: true }); });
afterEach(cleanup);

describe("Crea commessa nella testata del computo", () => {
  it("un preventivo in bozza apre subito la commessa: nessuna firma, e non lo segna ancora vinto", async () => {
    monta(); await premi();
    await waitFor(() => expect(apri).toHaveBeenCalledWith("q"));
    expect(finti.update).not.toHaveBeenCalled(); expect(finti.conferma).not.toHaveBeenCalled();
  });
  it("se la commessa c'è già, la apre invece di farne un'altra", async () => {
    finti.quote = { id: "q", status: "convertita" }; finti.ordine = { id: "o" };
    monta(); expect(await screen.findByRole("button", { name: "Apri commessa" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Crea commessa" })).toBeNull();
  });
  it("vinto e poi cambiato: dice con quale importo nasce prima di andare avanti", async () => {
    finti.quote = { id: "q", status: "accettata" }; finti.totale = 90;
    monta(); await premi();
    await waitFor(() => expect(finti.conferma).toHaveBeenCalled());
    expect(apri).not.toHaveBeenCalled();
  });
  it("perso, vuoto o senza permesso: non parte", async () => {
    finti.quote = { id: "q", status: "rifiutata" };
    monta(); const b = await screen.findByRole("button", { name: "Crea commessa" });
    await waitFor(() => expect(b).toHaveAttribute("title", expect.stringContaining("perso"))); expect(b).toBeDisabled();
    cleanup(); finti.quote = { id: "q", status: "annullata" }; monta(); const c = await screen.findByRole("button", { name: "Crea commessa" });
    await waitFor(() => expect(c).toHaveAttribute("title", expect.stringContaining("annullato"))); expect(c).toBeDisabled();
    cleanup(); finti.quote = { id: "q", status: "scaduta" }; monta(); const d = await screen.findByRole("button", { name: "Crea commessa" }); await waitFor(() => expect(d).toBeEnabled());
    cleanup(); finti.quote = null; monta(true); expect(await screen.findByRole("button", { name: "Crea commessa" })).toBeDisabled();
    cleanup(); finti.ordini = false; monta(); await waitFor(() => expect(screen.queryByRole("button")).toBeNull());
  });
});
describe("il preventivo passa a Vinto con la commessa", () => {
  it("solo se è ancora aperto e nasce da «Nuova commessa»", () => {
    for (const s of ["bozza", "inviata", "scaduta"]) expect(diventaVintoConLaCommessa(s, "modulo:computo:x")).toBe(true);
    expect(diventaVintoConLaCommessa("bozza", null)).toBe(true);
    for (const s of ["accettata", "convertita", "rifiutata", "annullata"]) expect(diventaVintoConLaCommessa(s, null)).toBe(false);
    expect(diventaVintoConLaCommessa("bozza", "modulo:rst:x")).toBe(false);
  });
  it("segna quello che si è letto; se nel frattempo è cambiato si ferma", async () => {
    await expect(segnaVintoConLaCommessa("a", "q", 4)).resolves.toBe(5);
    expect(finti.update).toHaveBeenCalledWith({ status: "accettata" }); expect(finti.eq).toHaveBeenCalledWith("version", 4);
    finti.righe = []; await expect(segnaVintoConLaCommessa("a", "q", 4)).rejects.toThrow("è cambiato");
  });
  it("se la commessa viene rifiutata il preventivo torna com'era, ma solo se è ancora quello segnato vinto", async () => {
    await expect(annullaVintoConLaCommessa("a", "q", 5, "inviata")).resolves.toBe(5);
    expect(finti.update).toHaveBeenCalledWith({ status: "inviata" });
    expect(finti.eq).toHaveBeenCalledWith("version", 5); expect(finti.eq).toHaveBeenCalledWith("status", "accettata");
    finti.righe = []; await expect(annullaVintoConLaCommessa("a", "q", 5, "inviata")).resolves.toBeNull();
  });
  it("ricorda il cliente scelto se l'app riparte, solo per quel preventivo", () => {
    ricordaClientePerLaCommessa("q", "c1");
    expect(clienteSceltoPerLaCommessa("q")).toBe("c1"); expect(clienteSceltoPerLaCommessa("altro")).toBeNull();
    ricordaClientePerLaCommessa("q", null); expect(clienteSceltoPerLaCommessa("q")).toBeNull();
  });
});
