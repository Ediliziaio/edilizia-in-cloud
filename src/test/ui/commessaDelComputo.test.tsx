import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CommessaDelComputo } from "@/components/computo/CommessaDelComputo";
import { annullaVintoConLaCommessa, clienteDelPreventivo, clienteSceltoPerLaCommessa, ricordaClientePerLaCommessa, segnaVintoConLaCommessa } from "@/lib/orders/vintoConLaCommessa";
import { diventaVintoConLaCommessa, prefillDaPreventivo, preventivoNonVinto, SOLO_DA_UN_VINTO } from "@/lib/preventivi/prefillPreventivo";

const finti = vi.hoisted(() => ({ quote: null as Record<string, unknown> | null, ordine: null as { id: string } | null, totale: 100, righe: [{ version: 5 }] as { version: number }[],
  conferma: vi.fn(() => Promise.resolve(false)), update: vi.fn(), eq: vi.fn(), info: vi.fn(), errore: vi.fn(), serie: false, ordini: true }));
vi.mock("sonner", () => ({ toast: { info: finti.info, error: finti.errore } }));
vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({ useT: () => (s: string, v?: Record<string, string>) => s.replace(/\{(\w+)\}/g, (_, k: string) => v?.[k] ?? "") }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canEditPreventivi: true, solaLettura: false, canEditOrders: finti.ordini, canViewOrders: true }) }));
vi.mock("@/components/ui/confirm-dialog", () => ({ useConfirm: () => finti.conferma }));
vi.mock("@/lib/preventivi/versioniPreventivo", () => ({ SERIE_GIA_IN_COMMESSA: "serie già in commessa", serieGiaInCommessa: () => Promise.resolve(finti.serie) }));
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
beforeEach(() => { vi.clearAllMocks(); Object.assign(finti, { quote: null, ordine: null, totale: 100, righe: [{ version: 5 }], serie: false, ordini: true }); });
afterEach(cleanup);

describe("Crea commessa nella testata del computo", () => {
  it("da una bozza, un inviato o uno scaduto non parte: dice di segnarlo prima come vinto", async () => {
    for (const quote of [null, { id: "q", status: "bozza" }, { id: "q", status: "inviata" }, { id: "q", status: "scaduta" }]) {
      finti.quote = quote; finti.info.mockClear();
      monta(); await premi();
      await waitFor(() => expect(finti.info).toHaveBeenCalledWith("Preventivo non ancora vinto", { description: SOLO_DA_UN_VINTO }));
      expect(prepara).not.toHaveBeenCalled(); expect(apri).not.toHaveBeenCalled(); expect(finti.update).not.toHaveBeenCalled();
      cleanup();
    }
  });
  it("segnato vinto altrove a pagina aperta: al clic lo rilegge e va avanti", async () => {
    finti.quote = { id: "q", status: "inviata" };
    monta(); const b = await screen.findByRole("button", { name: "Crea commessa" });
    await waitFor(() => expect(b).toBeEnabled()); expect(b).toHaveAttribute("title", SOLO_DA_UN_VINTO);
    finti.quote = { id: "q", status: "accettata" }; fireEvent.click(b);
    await waitFor(() => expect(apri).toHaveBeenCalledWith("q")); expect(finti.info).not.toHaveBeenCalled();
  });
  it("un vinto apre subito la commessa, anche senza firma", async () => {
    finti.quote = { id: "q", status: "accettata" };
    monta(); await premi();
    await waitFor(() => expect(apri).toHaveBeenCalledWith("q"));
    expect(finti.conferma).not.toHaveBeenCalled(); expect(finti.info).not.toHaveBeenCalled();
  });
  it("un'altra versione è già una commessa: non ne nasce una seconda", async () => {
    finti.quote = { id: "q", status: "accettata" }; finti.serie = true;
    monta(); await premi();
    await waitFor(() => expect(finti.errore).toHaveBeenCalledWith("Commessa non preparata", { description: "serie già in commessa" }));
    expect(prepara).not.toHaveBeenCalled(); expect(apri).not.toHaveBeenCalled();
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
describe("quale preventivo diventa commessa", () => {
  it("la commessa nasce solo da un vinto: bozza, inviato, scaduto, perso e annullato no", () => {
    for (const s of ["bozza", "inviata", "scaduta", "rifiutata", "annullata", "", null]) expect(preventivoNonVinto(s)).toBe(true);
    for (const s of ["accettata", "accettato", "convertita"]) expect(preventivoNonVinto(s)).toBe(false);
  });
  it("al salvataggio si riscrive solo il vinto nella forma vecchia, mai una bozza", () => {
    expect(diventaVintoConLaCommessa("accettato", null)).toBe(true); expect(diventaVintoConLaCommessa("accettato", "modulo:computo:x")).toBe(true);
    for (const s of ["bozza", "inviata", "scaduta", "accettata", "convertita", "rifiutata", "annullata"]) expect(diventaVintoConLaCommessa(s, null)).toBe(false);
    expect(diventaVintoConLaCommessa("accettato", "modulo:rst:x")).toBe(false);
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
  it("usa il cliente del preventivo se è dell'azienda; «Nuovo cliente» solo se manca", () => {
    const clienti = [
      { id: "c1", first_name: "Mario", last_name: "Rossi", fiscal_code: "RSSMRA80A01F205X" },
      { id: "c2", first_name: null as string | null, last_name: null as string | null, business_name: "Verdi S.r.l.", vat_number: "IT01234567890" },
    ];
    const sul = (x: Partial<Parameters<typeof clienteDelPreventivo>[0]>) => ({ name: "Rossi Mario", company: "", fiscalCode: "", vatNumber: "", customerId: "c1" as string | null, ...x });
    expect(clienteDelPreventivo(sul({}), clienti, null)).toEqual({ id: "c1" });
    expect(clienteDelPreventivo(sul({}), clienti, "c2")).toEqual({ id: "c2" });
    expect(clienteDelPreventivo(sul({ name: "Luca Verdi", company: "Verdi srl", customerId: "c2" }), clienti, null)).toEqual({ id: "c2" });
    expect(clienteDelPreventivo(sul({ name: "Altro nome", vatNumber: "01234567890", customerId: "c2" }), clienti, null)).toEqual({ id: "c2" });
    expect(clienteDelPreventivo(sul({ customerId: "di-un-altra-azienda" }), clienti, null)).toBe("nuovo");
    expect(clienteDelPreventivo(sul({ customerId: null }), clienti, null)).toBe("nuovo");
    expect(clienteDelPreventivo(sul({ name: " ", customerId: null }), clienti, null)).toBeNull();
    // Cliente cambiato nel computo dopo l'invio: il preventivo tiene il collegamento vecchio, la commessa no.
    expect(clienteDelPreventivo(sul({ name: "Anna Bianchi" }), clienti, null)).toBe("nuovo");
    expect(clienteDelPreventivo(sul({ fiscalCode: "BNCNNA80A41F205X" }), clienti, null)).toBe("nuovo");
    expect(prefillDaPreventivo({ client_name: "Rossi", customer_id: "c1" }, []).client.customerId).toBe("c1");
  });
});
