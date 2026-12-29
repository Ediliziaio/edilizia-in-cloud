/** «Vedi come» nell'interfaccia: chi ha il pulsante, che cosa dice la finestra, la fascia, la frase al posto delle parti personali. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

const stato = vi.hoisted(() => ({
  auth: {} as Record<string, unknown>, isAdmin: true, motivo: null as string | null,
  permessi: {} as Record<string, unknown> | null, visita: null as unknown,
  entra: vi.fn(), esci: vi.fn(),
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => stato.auth }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ isAdmin: stato.isAdmin }) }));
vi.mock("@/lib/visita/entra", () => ({ motivoRifiuto: async () => stato.motivo, entraCome: (x: unknown) => stato.entra(x) }));
vi.mock("@/lib/visita/rete", () => ({ esciDallaVisita: () => stato.esci() }));
vi.mock("@/lib/visita/visita", async (vero) => ({ ...(await vero<object>()), visitaInCorso: () => stato.visita }));
vi.mock("@/integrations/supabase/client", () => {
  const b: Record<string, unknown> = {};
  for (const m of ["select", "eq", "order"]) b[m] = () => b;
  b.maybeSingle = async () => ({ data: stato.permessi, error: null as unknown });
  b.limit = async () => ({ error: null as unknown, data: [
    { id: "1", admin_nome: "Anna Rossi", persona_nome: "Bruno Verdi", iniziata_il: "2026-12-29T09:00:00Z", scade_il: "2026-12-29T09:30:00Z", finita_il: null as string | null, motivo_fine: null as string | null }] });
  return { supabase: { from: () => b } };
});

import { useVediCome } from "@/components/visita/useVediCome";
import { FasciaVisita, FasciaVisitaDiRiserva, SenzaPartiPersonali } from "@/components/visita/FasciaVisita";

const BRUNO = { id: "p1", effectiveRole: "company_staff", is_blocked: false };
function Prova() {
  const v = useVediCome();
  return <>
    {v.puoVedere(BRUNO) && <button onClick={() => v.apri({ id: "p1", nome: "Bruno Verdi", ruolo: "company_staff" })}>apri</button>}
    {v.disponibile && <button onClick={v.apriRegistro}>registro</button>}
    <output>{JSON.stringify([v.puoVedere({ ...BRUNO, id: "a1" }), v.puoVedere({ ...BRUNO, is_blocked: true }), v.puoVedere({ ...BRUNO, effectiveRole: "company_admin" })])}</output>
    {v.finestre}
  </>;
}
const mostra = (nodo: React.ReactNode, path = "/azienda") =>
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter initialEntries={[path]}>{nodo}</MemoryRouter></QueryClientProvider>);

beforeEach(() => {
  Object.assign(stato, { auth: { user: { id: "a1" }, role: "company_admin", isImpersonating: false, effectiveCompany: { id: "az" } }, isAdmin: true, motivo: null, visita: null, permessi: { can_view_orders: true } });
  stato.entra.mockReset(); stato.esci.mockReset();
});
afterEach(cleanup);

describe("chi vede il pulsante", () => {
  it("l'amministratore, ma non su sé stesso, su chi è bloccato o su un altro amministratore", () => {
    mostra(<Prova />);
    expect(screen.getByText("apri")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("[false,false,false]");
  });
  it.each([
    ["chi non è amministratore", () => { stato.isAdmin = false; }],
    ["il superadmin, che ha già il suo", () => { stato.auth.role = "super_admin"; }],
    ["il superadmin dentro un'azienda", () => { stato.auth.isImpersonating = true; }],
    ["chi è già in una visita", () => { stato.visita = {}; }],
  ])("non lo vede %s", (_chi, prepara) => {
    prepara();
    mostra(<Prova />);
    expect(screen.queryByText("apri")).toBeNull();
    expect(screen.queryByText("registro")).toBeNull();
  });
});

describe("la finestra", () => {
  it("dice che cosa può e non può, poi entra", async () => {
    mostra(<Prova />);
    fireEvent.click(screen.getByText("apri"));
    expect(await screen.findByText("Vede tutte le commesse", undefined, { timeout: 60_000 })).toBeTruthy();
    expect(screen.getByText("Non vede i costi")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Entra" }));
    await waitFor(() => expect(stato.entra).toHaveBeenCalledTimes(1));
    const x = stato.entra.mock.calls[0][0];
    expect(x).toMatchObject({ companyId: "az", personaId: "p1" });
    expect(x.testi("Bruno Verdi", new Date()).fascia).toBe("Stai vedendo come Bruno Verdi — sola lettura");
  });
  it("se il database dice di no mostra il motivo e non si entra", async () => {
    stato.motivo = "Questa persona lavora anche per un'altra azienda: non si può vedere quello che vede.";
    mostra(<Prova />);
    fireEvent.click(screen.getByText("apri"));
    expect((await screen.findByRole("alert", undefined, { timeout: 60_000 })).textContent).toBe(stato.motivo);
    expect((screen.getByRole("button", { name: "Entra" }) as HTMLButtonElement).disabled).toBe(true);
  });
  it("il registro dice chi, su chi e che si è chiusa da sola", async () => {
    mostra(<Prova />);
    fireEvent.click(screen.getByText("registro"));
    expect(await screen.findByText("Anna Rossi ha visto come Bruno Verdi", undefined, { timeout: 60_000 })).toBeTruthy();
    expect(screen.getByText(/chiusa da sola/)).toBeTruthy();
  });
});

describe("durante la visita", () => {
  const visita = { testi: { fascia: "Stai vedendo come Bruno Verdi — sola lettura", fino: "Si chiude da sola alle 10:30", esci: "Esci", personaleTitolo: "Questa parte è personale", personale: "Frase" } };
  it("una fascia sola, con Esci; la riserva compare solo dove manca", () => {
    stato.visita = visita;
    const r = mostra(<><FasciaVisita /><FasciaVisitaDiRiserva /></>);
    expect(screen.getAllByText(visita.testi.fascia)).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Esci" }));
    expect(stato.esci).toHaveBeenCalled();
    r.unmount();
    mostra(<FasciaVisitaDiRiserva />);
    expect(screen.getAllByText(visita.testi.fascia)).toHaveLength(1);
  });
  it("al posto della chat una frase; fuori dalla visita la chat resta", () => {
    stato.visita = visita;
    mostra(<SenzaPartiPersonali>chat vera</SenzaPartiPersonali>, "/azienda/chat");
    expect(screen.queryByText("chat vera")).toBeNull();
    expect(screen.getByText("Questa parte è personale")).toBeTruthy();
    cleanup();
    stato.visita = null;
    mostra(<><FasciaVisita /><FasciaVisitaDiRiserva /><SenzaPartiPersonali>chat vera</SenzaPartiPersonali></>, "/azienda/chat");
    expect(screen.getByText("chat vera")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Esci" })).toBeNull();
  });
});
